import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { getClientIp } from "./lib/admin-auth";
import { recordAnalyticsEvent } from "./lib/admin-store";
import downloadPdfRouter from "./routes/download-pdf";
import reviewsRouter from "./routes/reviews";

const app: Express = express();

// Behind a Render reverse proxy, trust one proxy hop. Use 2 if Vercel rewrites
// add another proxy hop; verify with req.ip before changing this value.
app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());

const reviewsAllowedOrigins = [
  "https://pdfkira.com",
  "https://www.pdfkira.com",
  ...(process.env.NODE_ENV !== "production"
    ? ["http://localhost:5173", "http://localhost:3000"]
    : []),
];

app.use(
  "/api/reviews",
  cors({
    origin(origin, callback) {
      if (!origin || reviewsAllowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error("Origin not allowed"));
    },
    methods: ["GET", "POST", "OPTIONS"],
  }),
  reviewsRouter,
);

// Increase body size limit to allow receiving base64-encoded PDF payloads from the editor
app.use(express.json({ limit: '60mb' }));
app.use(express.urlencoded({ extended: true, limit: '60mb' }));
// Accept raw PDF uploads (binary) so editors can POST a Blob directly.
app.use(express.raw({ type: 'application/pdf', limit: '60mb' }));

app.use((req, res, next) => {
  const startedAt = Date.now();
  const path = req.originalUrl.split("?")[0];
  const toolName = inferToolName(path);
  const isApiRequest = path.startsWith("/api");
  const ipAddress = getClientIp(req);
  const userAgent = req.get("user-agent") || undefined;
  const referrer = req.get("referer") || undefined;
  const country = req.get("x-forwarded-country") || req.get("cf-ipcountry") || undefined;
  let completed = false;

  const finalize = () => {
    if (completed) return;
    completed = true;
    const statusCode = res.statusCode || 500;
    const success = statusCode < 400;
    recordAnalyticsEvent({
      type: toolName ? "tool_use" : isApiRequest ? "api_request" : "page_view",
      path,
      method: req.method,
      tool: toolName,
      statusCode,
      responseTimeMs: Date.now() - startedAt,
      ipAddress,
      country,
      userAgent,
      referrer,
      success,
      fileSize: typeof req.headers["content-length"] === "string" ? Number(req.headers["content-length"]) : undefined,
    });
  };

  res.once("finish", finalize);
  res.once("close", finalize);
  next();
});

app.use("/api", router);

function inferToolName(path: string) {
  const mapping: Record<string, string> = {
    "/api/merge-pdf": "Merge PDF",
    "/api/split-pdf": "Split PDF",
    "/api/compress-pdf": "Compress PDF",
    "/api/convert-pdf-to-word": "PDF to Word",
    "/api/convert-word-to-pdf": "Word to PDF",
    "/api/convert-jpg-to-pdf": "JPG to PDF",
    "/api/convert-pdf-to-jpg": "PDF to JPG",
    "/api/convert-image": "Image Converter",
    "/api/image-resize": "Image Resizer",
    "/api/image-compress": "Image Compressor",
    "/api/image-upscale": "Image Upscaler",
    "/api/ocr-image-to-text": "OCR Image to Text",
    "/api/protect-pdf": "Protect PDF",
    "/api/unlock-pdf": "Unlock PDF",
    "/api/watermark-pdf": "Watermark PDF",
    "/api/add-page-numbers": "Add Page Numbers",
    "/api/organize-pdf": "Organize PDF",
    "/api/delete-pages": "Delete Pages",
    "/api/extract-pages": "Extract Pages",
    "/api/download-pdf": "Download PDF from URL",

  };
  return mapping[path] || null;
}

export default app;
