import { Router, type NextFunction, type Request, type Response } from "express";
import { createRequire } from "node:module";
import path from "node:path";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { pathToFileURL } from "node:url";
import { getPdfInfo, PdfValidationError } from "../lib/pdf-validation";
import { getSingleUploadedFile } from "./upload-shape";
import { logger } from "../lib/logger";
import {
  analyzeResearchPaperWithGemini,
  GeminiConfigurationError,
  GeminiProviderError,
  GeminiQuotaError,
  MAX_RESEARCH_EXTRACTED_CHARS,
  MAX_RESEARCH_PDF_BYTES,
  MAX_RESEARCH_PDF_PAGES,
  MIN_RESEARCH_EXTRACTED_CHARS,
  type ExtractedResearchPage,
} from "../lib/research-paper-analysis";

const router = Router();
const require = createRequire(import.meta.url);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_RESEARCH_PDF_BYTES, files: 1, fields: 10 },
});

const analyzeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({ error: "Too many research-paper analyses. Please try again later." });
  },
});

const concurrentUpload = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  upload.fields([
    { name: "files", maxCount: 1 },
    { name: "file", maxCount: 1 },
  ])(req, res, (error) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({ error: "The PDF exceeds the 20 MB limit." });
      return;
    }
    if (error instanceof multer.MulterError) {
      res.status(400).json({ error: "Invalid PDF upload." });
      return;
    }
    res.status(500).json({ error: "The PDF upload could not be processed." });
  });
};

async function extractPages(buffer: Buffer): Promise<ExtractedResearchPage[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
    require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs"),
  ).href;
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    standardFontDataUrl: `${path.dirname(require.resolve("pdfjs-dist/standard_fonts/FoxitSerif.pfb"))}${path.sep}`,
    useWorkerFetch: false,
    stopAtErrors: true,
  });

  try {
    const pdf = await loadingTask.promise;
    const pages: ExtractedResearchPage[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const text = content.items
          .map((item: any) => typeof item?.str === "string" ? item.str : "")
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        pages.push({ pageNumber, text });
      } finally {
        await page.cleanup();
      }
    }
    return pages;
  } finally {
    await loadingTask.destroy();
  }
}

router.post("/research-paper/analyze", analyzeLimiter, concurrentUpload, async (req, res): Promise<void> => {
  const file = getSingleUploadedFile(req);
  if (!file || file.size === 0) {
    res.status(400).json({ error: "Upload a non-empty PDF using the files field." });
    return;
  }

  if (!["application/pdf", "application/x-pdf", "application/octet-stream", ""].includes(file.mimetype)) {
    res.status(415).json({ error: "Unsupported file type. Upload a PDF." });
    return;
  }
  if (!file.buffer.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
    res.status(400).json({ error: "The uploaded file is not a valid PDF." });
    return;
  }

  try {
    const info = await getPdfInfo(file.buffer);
    if (info.encrypted) {
      res.status(400).json({ error: "Password-protected PDFs are not supported. Remove the password and try again." });
      return;
    }
    if (info.pageCount > MAX_RESEARCH_PDF_PAGES) {
      res.status(413).json({
        error: `This PDF has ${info.pageCount} pages. Research analysis supports up to ${MAX_RESEARCH_PDF_PAGES} pages.`,
      });
      return;
    }

    const pages = await extractPages(file.buffer);
    if (pages.length !== info.pageCount) {
      throw new PdfValidationError("Could not extract all PDF pages.");
    }

    const totalTextLength = pages.reduce((sum, page) => sum + page.text.length, 0);
    const sampleLength = pages.slice(0, 3).reduce((sum, page) => sum + page.text.length, 0);
    if (totalTextLength < MIN_RESEARCH_EXTRACTED_CHARS || sampleLength < 80) {
      res.status(422).json({
        code: "OCR_REQUIRED",
        error: "This PDF appears to be scanned or image-only. Run OCR to extract searchable text, then upload the OCR-enabled PDF.",
      });
      return;
    }
    if (totalTextLength > MAX_RESEARCH_EXTRACTED_CHARS) {
      res.status(413).json({
        error: `The extracted text exceeds the ${MAX_RESEARCH_EXTRACTED_CHARS.toLocaleString()} character analysis limit. Upload a shorter paper or split the PDF.`,
      });
      return;
    }

    const analysis = await analyzeResearchPaperWithGemini(pages);
    res.json({ ok: true, analysis });
  } catch (error) {
    if (error instanceof PdfValidationError) {
      res.status(400).json({ error: error.message });
      return;
    }
    if (error instanceof GeminiConfigurationError) {
      logger.error(
        { providerStatus: error.statusCode, providerMessage: error.providerMessage },
        "Gemini configuration was rejected",
      );
      if (
        error.statusCode === 403 &&
        /free tier is not available|set up billing|billing.*upgrade/i.test(error.providerMessage || "")
      ) {
        res.status(503).json({
          code: "GEMINI_BILLING_REQUIRED",
          error: "AI analysis is unavailable because billing must be enabled for the Gemini project.",
        });
        return;
      }
      res.status(503).json({ error: "AI analysis is temporarily unavailable because server configuration is incomplete." });
      return;
    }
    if (error instanceof GeminiQuotaError) {
      logger.warn(
        { providerStatus: 429, providerMessage: error.providerMessage },
        "Gemini quota or rate limit reached",
      );
      if (error.retryAfterSeconds) res.set("Retry-After", String(error.retryAfterSeconds));
      res.status(429).json({ error: "The AI provider quota or rate limit was reached. Please try again later." });
      return;
    }
    if (error instanceof GeminiProviderError) {
      logger.error(
        { providerStatus: error.statusCode, providerMessage: error.providerMessage },
        "Gemini provider response failed validation or availability",
      );
      res.status(502).json({ error: "The AI provider could not complete the analysis. Please try again." });
      return;
    }
    if (error instanceof Error && (error.name === "TimeoutError" || error.message.includes("timed out") || error.message.includes("timeout"))) {
      logger.warn("Gemini analysis timed out");
      res.status(504).json({ error: "AI analysis timed out. Please try again with a smaller PDF." });
      return;
    }

    logger.error({ err: error }, "Research-paper analysis failed");
    res.status(500).json({ error: "The research paper could not be analyzed. Please try another PDF." });
  }
});

export default router;
