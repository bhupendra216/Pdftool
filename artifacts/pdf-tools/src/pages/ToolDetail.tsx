import { lazy, Suspense, useState, useEffect, useMemo, useRef } from "react";
import { useParams, Link } from "wouter";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useGetTool, useGetBlogPost, useListTools, useListFaqs, useOcrImageToText } from "@workspace/api-client-react";
import { useSEOAdvanced } from "@/hooks/use-seo";
import { SITE_URL } from "@/lib/site-config";
import { formatBytes } from "@/lib/utils";
import { UploadArea } from "@/components/shared/UploadArea";
const DownloadPdfPage = lazy(() => import("@/pages/download-pdf"));
const SearchFreePdfsPage = lazy(() => import("@/pages/search-free-pdfs"));
import { FilePreviewList } from "@/components/shared/FilePreviewList";
import { createImageBatchZip } from "@/lib/image-batch-zip";
import { FaqSection } from "@/components/shared/FaqSection";
import ToolSeoSection from '@/components/Content/ToolSeoSection';
import { TOOL_SEO_CONTENT } from '@/data/toolSeoContent';
import { toolContent } from '@/data/toolContent';
import { resolveToolOgImage } from '@/data/seoConfig';
import { getToolSeoContent } from '@/lib/toolSeoContent';
import { ToolCard } from "@/components/shared/ToolCard";
import { hasDistinctBlogDescription } from "@/lib/blog-content";
import { getToolPath } from "../../../api-server/src/lib/content";
import { Button } from "@/components/ui/button";
import OrganizeGrid from "@/components/organize/OrganizeGrid";
import { Icon } from "@/components/ui/icon";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, ChevronRight, Settings2, Download, AlertCircle, MoveUp, MoveDown, RotateCcw, RotateCw, Trash2, GripVertical, Check, FileMinus, FilePlus, ShieldCheck, Zap, Sparkles, Layers3 } from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
const QrCodeGeneratorTool = lazy(() => import("@/components/shared/QrCodeGeneratorTool").then((module) => ({ default: module.QrCodeGeneratorTool })));
const SignPdfTool = lazy(() => import("@/components/shared/SignPdfTool").then((module) => ({ default: module.SignPdfTool })));
import NotFoundPage from "@/pages/not-found";
import { removePagesById } from "@/lib/page-state";
import { parsePageRanges } from "@workspace/pdf-pages";
import { Checkbox } from "@/components/ui/checkbox";
import { markdownForDisplay, withPageMarkers } from "@/lib/pdf-markdown-display";
import type { MarkdownImage } from "@/lib/pdfToMarkdown";
import { MAX_PDF_SIZE_MB } from "@/lib/pdfToMarkdownConfig";
import { PDF_TO_MARKDOWN_CONTENT } from "../../../api-server/src/lib/pdfToMarkdownContent";
import { tools as staticToolCatalog } from "../../../api-server/src/lib/content";

let pdfJsModulePromise: Promise<typeof import("pdfjs-dist")> | null = null;

async function loadPdfJs() {
  if (!pdfJsModulePromise) {
    pdfJsModulePromise = import("pdfjs-dist").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      return pdfjs;
    });
  }
  return pdfJsModulePromise;
}

const TRUST_POINTS = [
  "Secure processing",
  "Fast",
  "Free",
  "No registration",
];

type UploadConfig = {
  accept: string;
  maxSizeMB: number;
  label: string;
  description: string;
  supportedFormats: string[];
  highlights: string[];
};

const stripExtension = (filename: string) => filename.replace(/\.[^/.]+$/, "");

type BatchItemStatus = "preparing" | "pending" | "converting" | "done" | "failed";
const heicDecodeCache = new WeakMap<File, Map<string, Promise<File>>>();

type ImageBatchItem = {
  file: File;
  status: BatchItemStatus;
  error: string | null;
  blob?: Blob;
  outputName?: string;
};

const getUploadConfig = (slug?: string): UploadConfig => {
  switch (slug) {
    case "image-converter":
      return {
        accept: "image/png,image/jpeg,image/webp,image/bmp,image/tiff,image/gif,image/svg+xml,image/heic,image/heif,.png,.jpg,.jpeg,.webp,.bmp,.tiff,.tif,.gif,.svg,.heic,.heif",
        maxSizeMB: 20,
        label: "image files",
        description: "or drop up to 100 images here.",
        supportedFormats: ["PNG", "JPG", "JPEG", "WebP", "BMP", "TIFF", "GIF", "SVG", "HEIC", "HEIF"],
        highlights: ["Preserve quality", "Batch convert up to 100 images", "Preview before download"],
      };
    case "image-resize":
    case "image-compress":
    case "image-upscale":
      return {
        accept: "image/png,image/jpeg,image/webp,image/bmp,image/tiff,image/gif,image/svg+xml,image/heic,image/heif,.png,.jpg,.jpeg,.webp,.bmp,.tiff,.tif,.gif,.svg,.heic,.heif",
        maxSizeMB: 20,
        label: "image file",
        description: "or drop an image here.",
        supportedFormats: ["PNG", "JPG", "JPEG", "WebP", "BMP", "TIFF", "GIF", "SVG", "HEIC", "HEIF"],
        highlights: ["Preserve quality", "Batch-friendly workflow", "Preview before download"],
      };
    case "word-to-pdf":
      return {
        accept: "application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.doc,.docx",
        maxSizeMB: 50,
        label: "Word file",
        description: "or drop a Word document here.",
        supportedFormats: ["DOC", "DOCX"],
        highlights: ["Convert documents to PDF", "Keep layout consistent", "Fast upload and download"],
      };
    case "pdf-to-word":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop a PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Extract editable content", "Retain readable structure", "Supports up to 20 pages"],
      };
    case "pdf-to-markdown":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: MAX_PDF_SIZE_MB,
        label: "PDF file",
        description: "or drop a PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Convert directly in the browser", "Download a Markdown (.md) file", "No file upload required"],
      };
    case "ocr-image-to-text":
      return {
        accept: "image/png,image/jpeg,image/webp,image/bmp,image/tiff,application/pdf,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.pdf",
        maxSizeMB: 20,
        label: "image or PDF",
        description: "or drop an image or scanned PDF here.",
        supportedFormats: ["PNG", "JPEG", "WEBP", "BMP", "TIFF", "PDF"],
        highlights: ["Extract text from scans", "Copy or download OCR output", "Works on mobile and desktop"],
      };
    case "jpg-to-pdf":
      return {
        accept: "image/png,image/jpeg,image/jpg,.png,.jpg,.jpeg",
        maxSizeMB: 20,
        label: "image file",
        description: "or drop one or more images here.",
        supportedFormats: ["JPG", "JPEG", "PNG"],
        highlights: ["Combine photos into one PDF", "Drag to reorder pages", "Ideal for scans and receipts"],
      };
    case "merge-pdf":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop multiple PDFs here.",
        supportedFormats: ["PDF"],
        highlights: ["Merge files in order", "Rearrange before download", "Supports multiple uploads"],
      };
    case "split-pdf":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop a PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Split by page range", "Preview before export", "Create focused PDFs quickly"],
      };
    case "edit-pdf":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop a PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Edit pages locally", "Keep files on-device", "Download a cleaned PDF"],
      };
    case "organize-pdf":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop a PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Drag to reorder pages", "Rotate or delete pages", "Preview every page before saving"],
      };
    case "rotate-pdf":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop a PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Rotate the full document in one step", "Preview every page before download", "Professional one-click export"],
      };
    case "delete-pages":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop a PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Mark pages for removal", "Review thumbnails first", "Download a trimmed PDF"],
      };
    case "extract-pages":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop a PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Select pages to keep", "Build a new document fast", "Reorder before export"],
      };
    case "protect-pdf":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop a PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Add password protection", "Keep confidential files secure", "Simple one-step flow"],
      };
    case "unlock-pdf":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop a locked PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Remove password protection", "Recover access quickly", "Keep your workflow moving"],
      };
    case "watermark-pdf":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop a PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Add text or logo watermarks", "Choose placement and opacity", "Professional branding for documents"],
      };
    case "add-page-numbers":
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop a PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Add sequential page numbers", "Choose placement", "Keep documents organized"],
      };
    default:
      return {
        accept: "application/pdf,.pdf",
        maxSizeMB: 50,
        label: "PDF file",
        description: "or drop PDF here.",
        supportedFormats: ["PDF"],
        highlights: ["Secure processing", "Fast results", "Designed for easy review"],
      };
  }
};

function resolveToolSlug(rawSlug: string | undefined, catalogTools?: Array<{ slug: string; name: string }>) {
  const input = (rawSlug || '').trim().toLowerCase();
  if (!input) return undefined;

  if (!catalogTools || catalogTools.length === 0) {
    return input;
  }

  const exact = catalogTools.find((tool) => tool.slug.toLowerCase() === input);
  if (exact) return exact.slug;

  const baseInput = input.replace(/-pdf$/, '');
  const aliasMatch = catalogTools.find((tool) => tool.slug.toLowerCase() === `${baseInput}-pdf` || tool.slug.toLowerCase() === `${input}-pdf`);
  if (aliasMatch) return aliasMatch.slug;

  const nameMatch = catalogTools.find((tool) => {
    const nameSlug = tool.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return nameSlug === input || nameSlug === baseInput;
  });

  if (nameMatch) return nameMatch.slug;

  return input;
}

export function ToolDetail(props?: any) {
  const params = useParams<{ slug: string }>();
  const forcedSlug = props?.forcedSlug;
  const rawSlug = forcedSlug ?? params.slug ?? props?.params?.slug;
  const { data: catalogTools = [] } = useListTools();
  const slug = resolveToolSlug(rawSlug, catalogTools);
  const staticTool = staticToolCatalog.find((catalogTool) => catalogTool.slug === slug);
  const fallbackTool = staticTool ?? {
    slug: slug ?? "",
    name: "",
    status: "comingSoon",
    icon: "",
    shortDescription: "",
    seoTitle: "",
    seoDescription: "",
    blogSlug: "",
    description: "",
  } as any;
  const { data: apiTool, isLoading, isError } = useGetTool(slug ?? "", {
    query: { enabled: !!slug, queryKey: ["getTool", slug ?? ""] },
  });
  const tool = apiTool ?? fallbackTool;
  const { data: siteFaqs } = useListFaqs();
  const { data: blogPost } = useGetBlogPost(tool?.blogSlug || "", {
    query: { enabled: !!tool?.blogSlug, queryKey: ["getBlogPost", tool?.blogSlug] } as any,
  });

  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState<"idle" | "options" | "processing" | "success">("idle");
  useEffect(() => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    } catch (e) {
      // ignore (server-side rendering or environments without window)
    }
  }, [status]);
  const [progress, setProgress] = useState(0);
  const [progressStage, setProgressStage] = useState("Preparing...");
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadFileName, setDownloadFileName] = useState("processed.pdf");
  const [downloadShortName, setDownloadShortName] = useState<string | null>(null);
  const [downloadSizeBytes, setDownloadSizeBytes] = useState<number | null>(null);
  const [processingTimeMs, setProcessingTimeMs] = useState<number | null>(null);
  const [pageRange, setPageRange] = useState("");
  const [pageRangeError, setPageRangeError] = useState<string | null>(null);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [pdfPages, setPdfPages] = useState<Array<{ id: string; pageNumber: number; originalPageNumber: number; sourcePageIndex: number; rotation: number; selected: boolean; thumbnailUrl?: string | null }>>([]);
  const thumbnailCacheRef = useRef<Map<string, Array<string | null>>>(new Map());
  const [thumbnailZoom, setThumbnailZoom] = useState<number>(100);
  const [draggedPageIndex, setDraggedPageIndex] = useState<number | null>(null);

  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageWidth, setImageWidth] = useState<number | null>(null);
  const [imageHeight, setImageHeight] = useState<number | null>(null);
  const [imageFormat, setImageFormat] = useState<string | null>(null);
  const [imageBatchItems, setImageBatchItems] = useState<ImageBatchItem[]>([]);
  const [imageBatchEntryCount, setImageBatchEntryCount] = useState(0);
  const [outputFormat, setOutputFormat] = useState<string>("png");
  const [imageConverterFormats, setImageConverterFormats] = useState<Array<{
    format: string;
    extension: string;
    mimeType: string;
  }>>([]);
  const [svgMode, setSvgMode] = useState<"embed" | "trace">("embed");
  const [resizeWidth, setResizeWidth] = useState<string>("");
  const [resizeHeight, setResizeHeight] = useState<string>("");
  const [resizeMode, setResizeMode] = useState<"pixels" | "percent">("pixels");
  const [resizePercent, setResizePercent] = useState<number>(100);
  const [resizeAspectLocked, setResizeAspectLocked] = useState<boolean>(true);
  const [resizePreset, setResizePreset] = useState<string>("");
  const [resizeOutputFormat, setResizeOutputFormat] = useState<"original" | "jpg" | "png" | "webp">("original");
  const [resizeQuality, setResizeQuality] = useState<number>(88);
  const [preventUpscaling, setPreventUpscaling] = useState<boolean>(true);
  const [resizeOrientation, setResizeOrientation] = useState<number>(1);
  const [compressQuality, setCompressQuality] = useState<number>(78);
  const [upscaleFactor, setUpscaleFactor] = useState<number>(4);
  const [upscaleWidth, setUpscaleWidth] = useState<string>("");
  const [upscaleHeight, setUpscaleHeight] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [ocrText, setOcrText] = useState<string>("");
  const [markdownResult, setMarkdownResult] = useState<string>("");
  const [extractedImageCount, setExtractedImageCount] = useState<number>(0);
  const [skippedImageCount, setSkippedImageCount] = useState<number>(0);
  const [markdownPages, setMarkdownPages] = useState<string[]>([]);
  const [markdownImages, setMarkdownImages] = useState<MarkdownImage[]>([]);
  const [markdownBaseName, setMarkdownBaseName] = useState("document");
  const [markdownTextFound, setMarkdownTextFound] = useState(false);
  const [markdownNoTextWarning, setMarkdownNoTextWarning] = useState(false);
  const [includeImageReferences, setIncludeImageReferences] = useState(true);
  const [addPageMarkers, setAddPageMarkers] = useState(false);
  const [markdownEmpty, setMarkdownEmpty] = useState(false);
  const [markdownCopied, setMarkdownCopied] = useState(false);
  const [watermarkText, setWatermarkText] = useState<string>("CONFIDENTIAL");
  const [watermarkPosition, setWatermarkPosition] = useState<string>("bottom-right");
  const [watermarkRotation, setWatermarkRotation] = useState<number>(-30);
  const [watermarkLogo, setWatermarkLogo] = useState<File | null>(null);
  const [pageNumberStart, setPageNumberStart] = useState<string>("1");
  const [pageNumberPosition, setPageNumberPosition] = useState<string>("bottom-right");
  const [pdfToWordPreserveLayout, setPdfToWordPreserveLayout] = useState(true);
  const [pdfToWordExtractImages, setPdfToWordExtractImages] = useState(true);
  const [pdfToWordOcr, setPdfToWordOcr] = useState(false);
  const [pdfToWordOutputFormat, setPdfToWordOutputFormat] = useState<"docx" | "doc">("docx");
  const [pdfToWordPageCount, setPdfToWordPageCount] = useState<number | null>(null);
  const uploadConfig = useMemo(() => getUploadConfig(tool?.slug), [tool?.slug]);
  const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, "") || (import.meta.env.DEV ? "http://localhost:3000" : "");
  const apiUrl = (path: string) => `${apiBaseUrl}${path}`;
  useEffect(() => {
    if (tool?.slug !== "image-converter") return;
    let cancelled = false;
    void fetch(apiUrl("/api/image-converter/formats"))
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load image formats.");
        return response.json();
      })
      .then((result: { formats?: Array<{ format?: unknown; extension?: unknown; mimeType?: unknown }> }) => {
        const formats = Array.isArray(result.formats)
          ? result.formats.flatMap((entry) =>
              typeof entry?.format === "string" &&
              typeof entry.extension === "string" &&
              typeof entry.mimeType === "string"
                ? [{ format: entry.format, extension: entry.extension, mimeType: entry.mimeType }]
                : [])
          : [];
        if (cancelled) return;
        setImageConverterFormats(formats);
        setOutputFormat((current) => formats.some(({ format }) => format === current) ? current : formats[0]?.format ?? "png");
        setErrorMessage(formats.length === 0
          ? "Image conversion is temporarily unavailable."
          : null);
      })
      .catch(() => {
        if (!cancelled) {
          setImageConverterFormats([]);
          setErrorMessage("Image conversion formats are temporarily unavailable.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tool?.slug]);
  const relatedTools = useMemo(() => {
    if (!Array.isArray(catalogTools) || !tool) return [];

    return catalogTools
      .filter((candidate) => candidate.slug !== "edit-pdf" && candidate.slug !== tool.slug && candidate.status === "available" && candidate.category === tool.category)
      .slice(0, 4);
  }, [catalogTools, tool]);
  const landingSteps = tool?.steps?.length ? tool.steps.slice(0, 3) : ["Upload your file", "Adjust the options", "Download the result"];
  const fallbackFaqs = Array.isArray(siteFaqs) ? siteFaqs.slice(0, 5) : [];
  const faqsToShow = tool?.faqs && tool.faqs.length > 0 ? tool.faqs : fallbackFaqs;
  const supportedFormats = uploadConfig.supportedFormats;
  const highlights = uploadConfig.highlights;
  const trustedPoints = TRUST_POINTS;
  const SUPPORTED_OUTPUT = imageConverterFormats.map(({ format }) => format);
  const getImageOutputExtension = (format: string) =>
    imageConverterFormats.find((entry) => entry.format === format)?.extension ?? format;
  const resizePresetOptions = [
    { value: "instagram-post", label: "Instagram Post 1080×1080", width: 1080, height: 1080 },
    { value: "instagram-story", label: "Instagram Story 1080×1920", width: 1080, height: 1920 },
    { value: "hd-landscape", label: "HD 1920×1080", width: 1920, height: 1080 },
    { value: "passport", label: "Passport Photo 600×900", width: 600, height: 900 },
    { value: "thumbnail", label: "Thumbnail 150×150", width: 150, height: 150 },
  ];

  const compressionPresets = [
    { id: "best", label: "Best Quality", quality: 92, estimateFactor: 0.88, description: "Keep more detail and color fidelity while still shaving off noticeable size." },
    { id: "balanced", label: "Balanced", quality: 78, estimateFactor: 0.65, description: "A practical middle ground for everyday sharing and storage." },
    { id: "max", label: "Maximum Compression", quality: 55, estimateFactor: 0.4, description: "Prioritize small file sizes for uploads, email, and web delivery." },
  ] as const;

  const activeCompressionPreset = compressionPresets.find((preset) => preset.quality === compressQuality) ?? compressionPresets[1];

  const [compressionEstimate, setCompressionEstimate] = useState<{ originalSize: number; estimatedSize: number; savedPercent: number } | null>(null);

  useEffect(() => {
    const file = files[0];
    if (!file || tool?.slug !== "image-compress") {
      setCompressionEstimate(null);
      return;
    }

    let cancelled = false;

    const estimateCompressionSize = async () => {
      try {
        const imageUrl = URL.createObjectURL(file);
        try {
          const image = await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error("Unable to decode image for compression estimate."));
            img.src = imageUrl;
          });

          const maxDimension = 1600;
          const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
          const width = Math.max(1, Math.round(image.width * scale));
          const height = Math.max(1, Math.round(image.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;

          const context = canvas.getContext("2d");
          if (!context) throw new Error("Canvas is unavailable for compression estimate.");

          context.drawImage(image, 0, 0, width, height);

          const mimeType = file.type.includes("webp")
            ? "image/webp"
            : file.type.includes("png")
            ? "image/png"
            : "image/jpeg";

          const qualityValue = mimeType === "image/png" ? undefined : activeCompressionPreset.quality / 100;
          const sampleBlob = await new Promise<Blob | null>((resolve) => {
            canvas.toBlob(resolve, mimeType, qualityValue);
          });

          const sampleSize = sampleBlob?.size ?? file.size;
          const originalPixels = image.width * image.height;
          const samplePixels = width * height;
          const estimatedSize = Math.max(
            1024,
            Math.round(sampleSize * (originalPixels / Math.max(1, samplePixels)) * 1.04),
          );

          if (!cancelled) {
            const savedPercent = file.size > 0 ? Math.max(0, Math.round(((file.size - estimatedSize) / file.size) * 100)) : 0;
            setCompressionEstimate({
              originalSize: file.size,
              estimatedSize,
              savedPercent,
            });
          }
        } finally {
          URL.revokeObjectURL(imageUrl);
        }
      } catch {
        if (!cancelled) {
          setCompressionEstimate(null);
        }
      }
    };

    void estimateCompressionSize();

    return () => {
      cancelled = true;
    };
  }, [activeCompressionPreset.quality, files, tool?.slug]);

  const upscalePreviewStats = useMemo(() => {
    if (tool?.slug !== "image-upscale" || !files[0] || imageWidth == null || imageHeight == null) {
      return null;
    }

    const originalWidth = imageWidth;
    const originalHeight = imageHeight;
    const originalPixels = originalWidth * originalHeight;
    const outputWidth = Math.round(originalWidth * upscaleFactor);
    const outputHeight = Math.round(originalHeight * upscaleFactor);
    const outputPixels = outputWidth * outputHeight;
    const originalMegapixels = originalPixels / 1_000_000;
    const outputMegapixels = outputPixels / 1_000_000;
    const approximateOutputSize = Math.max(1024, Math.round(files[0].size * (outputPixels / originalPixels)));
    const estimatedProcessingTimeSeconds = Math.max(8, Math.min(60, Math.round(outputMegapixels * 6 + (upscaleFactor >= 8 ? 8 : 0))));

    return {
      originalWidth,
      originalHeight,
      outputWidth,
      outputHeight,
      originalMegapixels,
      outputMegapixels,
      approximateOutputSize,
      estimatedProcessingTimeSeconds,
    };
  }, [files, imageHeight, imageWidth, tool?.slug, upscaleFactor]);

  const resizePreviewStats = useMemo(() => {
    if (tool?.slug !== "image-resize" || !files[0] || imageWidth == null || imageHeight == null) {
      return null;
    }

    const originalWidth = imageWidth;
    const originalHeight = imageHeight;
    const originalPixels = originalWidth * originalHeight;
    const scale = resizeMode === "percent" ? Number(resizePercent || 100) / 100 : 1;
    const targetWidth = resizeMode === "percent"
      ? Math.max(1, Math.round(originalWidth * scale))
      : Math.max(1, Math.round(Number(resizeWidth || originalWidth)));
    const targetHeight = resizeMode === "percent"
      ? Math.max(1, Math.round(originalHeight * scale))
      : Math.max(1, Math.round(Number(resizeHeight || originalHeight)));

    const outputPixels = targetWidth * targetHeight;
    const estimateMultiplier = Math.max(0.05, outputPixels / originalPixels);
    const approximateOutputSize = Math.max(1024, Math.round(files[0].size * estimateMultiplier));

    return {
      width: targetWidth,
      height: targetHeight,
      approximateOutputSize,
      outputPixels,
    };
  }, [files, imageHeight, imageWidth, resizeHeight, resizeMode, resizePercent, resizeWidth, tool?.slug]);

  const estimateCompressedSize = (size: number, quality: number) => {
    const factor = quality >= 90 ? 0.95
      : quality >= 80 ? 0.85
      : quality >= 70 ? 0.75
      : quality >= 60 ? 0.65
      : quality >= 50 ? 0.55
      : quality >= 40 ? 0.45
      : quality >= 30 ? 0.35
      : quality >= 20 ? 0.30
      : 0.25;
    return Math.max(1024, Math.round(size * factor));
  };

  const allowsMultipleFiles = tool?.slug === "merge-pdf" || tool?.slug === "jpg-to-pdf" || tool?.slug === "image-converter";
  const requiredFileCount = tool?.slug === "merge-pdf" ? 2 : 1;

  const actionLabelBySlug: Record<string, string> = {
    "merge-pdf": "Merge PDF",
    "split-pdf": "Split PDF",
    "compress-pdf": "Compress PDF",
    "edit-pdf": "Edit PDF",
    "rotate-pdf": "Rotate PDF",
    "unlock-pdf": "Unlock PDF",
    "protect-pdf": "Protect PDF",
    "watermark-pdf": "Watermark PDF",
    "add-page-numbers": "Add Page Numbers",
    "image-converter": "Convert Image",
    "pdf-to-word": "Convert to Word",
    "pdf-to-markdown": "Convert to Markdown",
    "word-to-pdf": "Convert to PDF",
    "jpg-to-pdf": "Convert to PDF",
    "pdf-to-jpg": "Convert to JPG",
    "image-resize": "Resize Image",
    "image-compress": "Compress Image",
    "image-upscale": "Upscale Image",
    "organize-pdf": "Save Organized PDF",
    "delete-pages": "Delete Pages",
    "extract-pages": "Extract Pages",
    "ocr-image-to-text": "Extract text",
  };

  const actionLabel = actionLabelBySlug[tool?.slug ?? ""] ?? "Process PDF";

  const buttonLabel = status === "options" ? actionLabel : "Process";
  const isProcessing = status === "processing";
  const selectedPageCount = pdfPages.filter((page) => page.selected).length;
  const uploadHintBySlug: Record<string, string> = {
    "image-converter": "Upload up to 100 image files at once to convert them in a batch.",
    "pdf-to-word": "Upload a PDF with 20 pages or fewer to convert it into a Word document.",
    "pdf-to-markdown": "Upload a PDF and convert it into Markdown text right in your browser.",
    "word-to-pdf": "Upload a Word document to convert it into a PDF.",
    "jpg-to-pdf": "Upload one or more image files to convert them into a PDF.",
    "pdf-to-jpg": "Upload a PDF to convert its pages into JPG images.",
    "image-resize": "Upload an image to resize its dimensions while preserving quality.",
    "image-compress": "Upload an image to reduce file size while keeping it sharp.",
    "image-upscale": "Upload an image to increase resolution for larger displays.",
    "organize-pdf": "Upload a PDF to reorder, rotate, and remove pages before saving.",
    "delete-pages": "Upload a PDF and select pages you want to remove.",
    "extract-pages": "Upload a PDF and choose pages to extract into a new file.",
    "unlock-pdf": "Upload a password-protected PDF and enter its current password.",
    "protect-pdf": "Upload a PDF and enter a password to secure it.",
  };

  const uploadHint = uploadHintBySlug[tool?.slug ?? ""] ?? (allowsMultipleFiles
    ? `Upload ${requiredFileCount}+ PDF files to ${actionLabel.toLowerCase()}.`
    : `Upload a single PDF file to ${actionLabel.toLowerCase()}.`);

  const showCompactUploadLayout = files.length > 0 && (
    tool?.slug === "image-resize" ||
    tool?.slug === "image-upscale" ||
    tool?.slug === "image-compress" ||
    tool?.slug === "image-converter" ||
    tool?.slug === "pdf-to-jpg" ||
    tool?.slug === "jpg-to-pdf"
  );

  const ocrMutation = useOcrImageToText();

  // Reset state when slug changes
  useEffect(() => {
    setFiles([]);
    setStatus("idle");
    setProgress(0);
    setProgressStage("Preparing...");
    setDownloadUrl(null);
    setDownloadShortName(null);
    setDownloadFileName("processed.pdf");
    setDownloadSizeBytes(null);
    setProcessingTimeMs(null);
    setPdfPages([]);
    setDraggedPageIndex(null);
    setTotalPages(null);
    setPdfToWordPageCount(null);
    setPageRangeError(null);
    setErrorMessage(null);
    setPdfToWordPreserveLayout(true);
    setPdfToWordExtractImages(true);
    setPdfToWordOcr(false);
    setPdfToWordOutputFormat("docx");
    setImageBatchItems([]);
    setMarkdownResult("");
    setMarkdownPages([]);
    setMarkdownImages([]);
    setMarkdownBaseName("document");
    setMarkdownTextFound(false);
    setMarkdownNoTextWarning(false);
    setSkippedImageCount(0);
    setIncludeImageReferences(true);
    setAddPageMarkers(false);
    setMarkdownEmpty(false);
    setMarkdownCopied(false);
  }, [slug]);

  const completeMarkdown = useMemo(
    () => withPageMarkers(markdownPages, addPageMarkers),
    [markdownPages, addPageMarkers],
  );
  const visibleMarkdown = useMemo(
    () => markdownForDisplay(completeMarkdown, includeImageReferences),
    [completeMarkdown, includeImageReferences],
  );

  useEffect(() => {
    setMarkdownResult(visibleMarkdown);
  }, [visibleMarkdown]);

  useEffect(() => {
    if (tool?.slug !== "pdf-to-markdown" || status !== "success" || markdownPages.length === 0) return;
    let isCurrent = true;
    const createDownload = async () => {
      const { createMarkdownDownload } = await import("@/lib/pdfToMarkdown");
      const download = await createMarkdownDownload(markdownPages, markdownImages, markdownBaseName, addPageMarkers);
      if (!isCurrent) return;
      setDownloadUrl(URL.createObjectURL(download.blob));
      setDownloadFileName(download.fileName);
      setDownloadSizeBytes(download.blob.size);
    };
    void createDownload().catch((error) => {
      console.error("Could not prepare the Markdown download.", error);
      setErrorMessage("Could not prepare the Markdown download. Try again.");
      setStatus("options");
    });
    return () => {
      isCurrent = false;
    };
  }, [tool?.slug, status, markdownPages, markdownImages, markdownBaseName, addPageMarkers]);

  useEffect(() => {
    return () => {
      if (downloadUrl) {
        URL.revokeObjectURL(downloadUrl);
      }
    };
  }, [downloadUrl]);

  const mergePdfOnServer = async (filesToMerge: File[]): Promise<Blob> => {
    const formData = new FormData();
    filesToMerge.forEach((file) => formData.append("files", file));

    const response = await fetch(apiUrl("/api/merge-pdf"), {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`Merge failed with HTTP ${response.status}`);
    }

    return await response.blob();
  };

  const normalizeRotation = (value: number) => (value % 360 + 360) % 360;
  const getThumbnailCacheKey = (file: File) => `${file.name}:${file.size}:${file.lastModified}`;

  const renderPdfThumbnails = async (file: File, pageCount: number) => {
    const cacheKey = getThumbnailCacheKey(file);
    const cached = thumbnailCacheRef.current.get(cacheKey);
    if (cached) {
      setPdfPages((currentPages) => currentPages.map((page) => ({ ...page, thumbnailUrl: cached[page.sourcePageIndex] ?? page.thumbnailUrl ?? null })));
      return;
    }

    const placeholders: Array<string | null> = Array.from({ length: pageCount }, () => null);
    setPdfPages((currentPages) => currentPages.map((page) => ({ ...page, thumbnailUrl: placeholders[page.sourcePageIndex] ?? page.thumbnailUrl ?? null })));

    try {
      const bytes = await file.arrayBuffer();
      const pdfjs = await loadPdfJs();
      const pdf = await pdfjs.getDocument({ data: bytes }).promise;
      const thumbnails: Array<string | null> = Array.from({ length: pageCount }, () => null);

      for (let index = 0; index < pageCount; index += 1) {
        const page = await pdf.getPage(index + 1);
        const viewport = page.getViewport({ scale: 1.8 });
        const canvas = document.createElement("canvas");
        const targetScale = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.floor(viewport.width * targetScale));
        canvas.height = Math.max(1, Math.floor(viewport.height * targetScale));
        const context = canvas.getContext("2d");
        if (!context) {
          continue;
        }
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: context, viewport: page.getViewport({ scale: 1.8 * targetScale }) }).promise;
        thumbnails[index] = canvas.toDataURL("image/png");
        setPdfPages((currentPages) => currentPages.map((pageItem) => pageItem.sourcePageIndex === index ? { ...pageItem, thumbnailUrl: thumbnails[index] } : pageItem));
      }

      thumbnailCacheRef.current.set(cacheKey, thumbnails);
      setPdfPages((currentPages) => currentPages.map((page) => ({ ...page, thumbnailUrl: thumbnails[page.sourcePageIndex] ?? page.thumbnailUrl ?? null })));
    } catch (error) {
      console.error("Unable to render page thumbnails", error);
      setPdfPages((currentPages) => currentPages.map((page) => ({ ...page, thumbnailUrl: placeholders[page.sourcePageIndex] ?? page.thumbnailUrl ?? null })));
    }
  };

  const initializePdfPages = async (file: File) => {
    try {
      const bytes = await file.arrayBuffer();
      const { PDFDocument } = await import("pdf-lib");
      const pdf = await PDFDocument.load(bytes);
      const pageCount = pdf.getPageCount();

      setTotalPages(pageCount);
      const pageSetId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setPdfPages(
        Array.from({ length: pageCount }, (_, index) => ({
          id: `${pageSetId}-${index + 1}`,
          pageNumber: index + 1,
          originalPageNumber: index + 1,
          sourcePageIndex: index,
          rotation: 0,
          selected: false,
          thumbnailUrl: null,
        })),
      );
      if (["rotate-pdf", "organize-pdf", "edit-pdf", "delete-pages", "extract-pages"].includes(tool?.slug ?? "")) {
        void renderPdfThumbnails(file, pageCount);
      }
    } catch (error: any) {
      setPageRangeError("Unable to read PDF pages for validation");
      setPdfPages([]);
      setTotalPages(null);
      console.error(error);
    }
  };

  const getSelectedPageCount = () => pdfPages.filter((page) => page.selected).length;

  const hasValidResizeTarget =
    tool?.slug === "image-resize"
      ? resizeMode === "percent"
        ? Number(resizePercent) > 0
        : (Number(resizeWidth) > 0 || Number(resizeHeight) > 0)
      : true;

  const getResizeDimensions = () => {
    if (!imageWidth || !imageHeight) return { width: null, height: null };

    if (resizeMode === "percent") {
      const percent = Number(resizePercent || 100) / 100;
      return {
        width: Math.max(1, Math.round(imageWidth * percent)),
        height: Math.max(1, Math.round(imageHeight * percent)),
      };
    }

    const originalRatio = imageWidth / imageHeight;
    const hasWidth = resizeWidth !== "" && Number(resizeWidth) > 0;
    const hasHeight = resizeHeight !== "" && Number(resizeHeight) > 0;

    let width = hasWidth ? Number(resizeWidth) : imageWidth;
    let height = hasHeight ? Number(resizeHeight) : imageHeight;

    if (resizeAspectLocked && hasWidth && !hasHeight) {
      height = width / originalRatio;
    }

    if (resizeAspectLocked && hasHeight && !hasWidth) {
      width = height * originalRatio;
    }

    if (resizeAspectLocked && hasWidth && hasHeight) {
      const ratio = width / height;
      if (Math.abs(ratio - originalRatio) > 0.01) {
        height = width / originalRatio;
      }
    }

    if (preventUpscaling) {
      width = Math.min(width, imageWidth);
      height = Math.min(height, imageHeight);
    }

    return {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
    };
  };

  const canProcess =
    files.length >= requiredFileCount &&
    hasValidResizeTarget &&
    (tool?.slug === "delete-pages" || tool?.slug === "extract-pages"
      ? getSelectedPageCount() > 0
      : tool?.slug === "organize-pdf"
      ? pdfPages.length > 0
      : tool?.slug === "watermark-pdf"
      ? Boolean(watermarkLogo || watermarkText.trim())
      : tool?.slug === "protect-pdf"
      ? [...password.normalize("NFC")].length >= 6 && new TextEncoder().encode(password.normalize("NFC")).length <= 127
      : tool?.slug === "unlock-pdf"
      ? password.length > 0 && new TextEncoder().encode(password.normalize("NFC")).length <= 127
      : true);
  const normalizedPassword = password.normalize("NFC");
  const passwordCharacterCount = [...normalizedPassword].length;
  const passwordByteLength = new TextEncoder().encode(normalizedPassword).length;
  const passwordHasCharacterVariety = [
    /[a-z]/u.test(password),
    /[A-Z]/u.test(password),
    /\d/u.test(password),
    /[^\p{L}\p{N}]/u.test(password),
  ].filter(Boolean).length;
  const passwordStrength = passwordCharacterCount >= 14 && passwordHasCharacterVariety >= 3
    ? "Strong"
    : passwordCharacterCount >= 10 && passwordHasCharacterVariety >= 2
      ? "Moderate"
      : "Weak";

  async function postFormDataForBlob(url: string, formData: FormData, errorPrefix: string): Promise<Blob> {
    const response = await fetch(url, { method: "POST", body: formData });
    if (!response.ok) {
      const text = await response.text().catch(() => null);
      let message: string | undefined;
      if (text) {
        try {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed.error === "string") {
            message = parsed.error;
          }
        } catch {}
      }
      throw new Error(message || `${errorPrefix} failed. Please try again.`);
    }
    return await response.blob();
  }

  const splitPdfOnServer = async (fileToSplit: File, range: string): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToSplit);
    formData.append("pageRange", range);

    return postFormDataForBlob(apiUrl("/api/split-pdf"), formData, "Split");
  };

  const convertPdfToWordOnServer = async (fileToConvert: File): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToConvert);

    formData.append("outputFormat", pdfToWordOutputFormat);
    formData.append("preserveLayout", String(pdfToWordPreserveLayout));
    formData.append("extractImages", String(pdfToWordExtractImages));
    formData.append("ocr", String(pdfToWordOcr));

    // Start job
    const startRes = await fetch(apiUrl("/api/pdf-to-word"), { method: "POST", body: formData });
    if (!startRes.ok) {
      const text = await startRes.text().catch(() => null);
      throw new Error(text || `Failed to start PDF->Word conversion (HTTP ${startRes.status})`);
    }

    const { jobId } = await startRes.json();
    if (!jobId) throw new Error("No job id returned");

    // Poll status
    const poll = async (): Promise<void> => {
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const statusRes = await fetch(apiUrl(`/api/pdf-to-word/status/${jobId}`));
        if (!statusRes.ok) throw new Error(`Job status failed (HTTP ${statusRes.status})`);
        const json = await statusRes.json();
        const { status, currentPage, totalPages, error } = json as any;
        if (status === "processing") {
          setProgressStage(`Converting page ${currentPage} of ${totalPages}...`);
        }
        if (status === "done") return;
        if (status === "error") throw new Error(error || "Conversion failed");
        // wait before next poll
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, 900));
      }
    };

    await poll();

    // Fetch result
    const resultRes = await fetch(apiUrl(`/api/pdf-to-word/result/${jobId}`));
    if (!resultRes.ok) {
      const text = await resultRes.text().catch(() => null);
      throw new Error(text || `Conversion result fetch failed (HTTP ${resultRes.status})`);
    }

    return await resultRes.blob();
  };

  const convertWordToPdfOnServer = async (fileToConvert: File): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToConvert);

  
    return postFormDataForBlob(apiUrl("/api/convert-word-to-pdf"), formData, "Word to PDF conversion");
  };

  const convertJpgToPdfOnServer = async (filesToConvert: File[]): Promise<Blob> => {
    const formData = new FormData();
    filesToConvert.forEach((file) => formData.append("files", file));

    return postFormDataForBlob(apiUrl("/api/convert-jpg-to-pdf"), formData, "JPG to PDF conversion");
  };

  const convertPdfToJpgOnClient = async (fileToConvert: File): Promise<{ blob: Blob; filename: string }> => {
    const bytes = await fileToConvert.arrayBuffer();
    const pdfjs = await loadPdfJs();
    const pdf = await pdfjs.getDocument({ data: bytes }).promise;
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    const pageCount = pdf.numPages;

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      setProgressStage(`Converting page ${pageNumber} of ${pageCount}...`);
      setProgress(Math.round((pageNumber / pageCount) * 90));

      const page = await pdf.getPage(pageNumber);
      const scale = 1.8;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("Unable to create a canvas for JPG conversion.");
      }

      const pixelRatio = 2;
      canvas.width = Math.max(1, Math.ceil(viewport.width * pixelRatio));
      canvas.height = Math.max(1, Math.ceil(viewport.height * pixelRatio));
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";

      await page.render({
        canvas,
        canvasContext: context,
        viewport,
      }).promise;

      const jpegBlob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.92);
      });

      if (!jpegBlob) {
        throw new Error(`Unable to render page ${pageNumber} to a JPG.`);
      }

      zip.file(`page-${pageNumber}.jpg`, jpegBlob, { binary: true });
    }

    const zipBlob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
    const outputName = `${stripExtension(fileToConvert.name)}.zip`;
    setProgress(100);
    setProgressStage("Ready to download");
    return { blob: zipBlob, filename: outputName };
  };

  const protectPdfOnServer = async (fileToConvert: File, password: string): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToConvert);
    formData.append("password", password);

    return postFormDataForBlob(apiUrl("/api/protect-pdf"), formData, "Protect PDF");
  };

  const unlockPdfOnServer = async (fileToConvert: File, password: string): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToConvert);
    formData.append("password", password);

    return postFormDataForBlob(apiUrl("/api/unlock-pdf"), formData, "Unlock PDF");
  };

  const watermarkPdfOnServer = async (fileToWatermark: File, text: string, position: string, logoFile: File | null, rotation: number): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToWatermark);
    formData.append("text", text);
    formData.append("position", position);
    if (logoFile) {
      formData.append("logo", logoFile);
    }

    formData.append("rotation", String(rotation));

    return postFormDataForBlob(apiUrl("/api/watermark-pdf"), formData, "Watermark PDF");
  };

  const addPageNumbersOnServer = async (fileToNumber: File, startNumber: number, position: string): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToNumber);
    formData.append("startNumber", String(startNumber));
    formData.append("position", position);

    return postFormDataForBlob(apiUrl("/api/add-page-numbers"), formData, "Add Page Numbers");
  };

  const convertImageOnServer = async (fileToConvert: File, outFormat: string, svgModeChoice: "embed" | "trace" = "embed"): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToConvert);
    formData.append("outputFormat", outFormat);
    if (outFormat === "svg") {
      formData.append("svgMode", svgModeChoice);
    }

    return postFormDataForBlob(apiUrl("/api/convert-image"), formData, "Image conversion");
  };

  const isHeicByNameOrType = (file: File) => {
    const name = file.name.toLowerCase();
    const type = (file.type || "").toLowerCase();
    return name.endsWith(".heic") || name.endsWith(".heif") || type.includes("heic") || type.includes("heif");
  };

  const decodeHeicInBrowser = async (file: File, targetType: "image/png" | "image/jpeg" | "image/webp", quality: number): Promise<File> => {
    try {
      const { heicTo, isHeic } = await import("heic-to");
      if (!(await isHeic(file)) && !isHeicByNameOrType(file)) return file;

      const blob = await heicTo({ blob: file, type: targetType, quality });
      const extension = targetType === "image/png" ? ".png" : targetType === "image/webp" ? ".webp" : ".jpg";
      return new File([blob], file.name.replace(/\.(heic|heif)$/i, extension), {
        type: targetType,
        lastModified: file.lastModified,
      });
    } catch (error) {
      const errorName = error instanceof Error ? error.name : "UnknownError";
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error("HEIC browser decode failed:", errorName, errorMessage);
      throw error;
    }
  };

  const resolveHeicInput = (
    file: File,
    targetType: "image/png" | "image/jpeg" | "image/webp" = "image/png",
    quality = 0.92,
  ): Promise<File> => {
    let fileCache = heicDecodeCache.get(file);
    if (!fileCache) {
      fileCache = new Map();
      heicDecodeCache.set(file, fileCache);
    }
    const cacheKey = `${targetType}:${quality}`;
    const cached = fileCache.get(cacheKey);
    if (cached) return cached;

    const decodePromise = (async () => {
      try {
        return await decodeHeicInBrowser(file, targetType, quality);
      } catch (browserError) {
        try {
          const blob = await convertImageOnServer(file, "png");
          return new File([blob], file.name.replace(/\.(heic|heif)$/i, ".png"), {
            type: "image/png",
            lastModified: file.lastModified,
          });
        } catch (serverError) {
          const browserMessage = browserError instanceof Error ? browserError.message : String(browserError);
          const serverMessage = serverError instanceof Error ? serverError.message : String(serverError);
          throw new Error(`HEIC browser decode failed: ${browserMessage}; HEIC server fallback failed: ${serverMessage}`);
        }
      }
    })();

    fileCache.set(cacheKey, decodePromise);
    void decodePromise.catch(() => {
      if (fileCache?.get(cacheKey) === decodePromise) fileCache.delete(cacheKey);
    });
    return decodePromise;
  };

  const getHeicTargetType = (outFormat: string): "image/png" | "image/jpeg" | "image/webp" =>
    outFormat === "jpg" || outFormat === "jpeg" ? "image/jpeg" : outFormat === "webp" ? "image/webp" : "image/png";

  // Convert an image locally using canvas to avoid roundtrip to server for common raster formats.
  const convertImageOnClient = async (fileToConvert: File, outFormat: string): Promise<{ blob: Blob; filename: string }> => {
    const source = await resolveHeicInput(fileToConvert, getHeicTargetType(outFormat), 0.92);

    // For SVG output (vector), fallback to server-side conversion because canvas cannot produce proper SVG.
    if (outFormat === "svg" || outFormat === "bmp" || outFormat === "gif") {
      const blob = await convertImageOnServer(source, outFormat, svgMode);
      return { blob, filename: `${stripExtension(fileToConvert.name)}.${getImageOutputExtension(outFormat)}` };
    }

    const mime = outFormat === "png" ? "image/png" : outFormat === "webp" ? "image/webp" : "image/jpeg";
    const ext = outFormat;

    if (source !== fileToConvert && source.type === mime) {
      return {
        blob: source,
        filename: `${stripExtension(fileToConvert.name)}.${getImageOutputExtension(outFormat)}`,
      };
    }

    const bitmap = await createImageBitmap(source);
    try {
      const orientation = source === fileToConvert ? await readExifOrientation(source) : 1;
      const srcW = bitmap.width;
      const srcH = bitmap.height;

      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable for conversion.");

      if (orientation >= 5 && orientation <= 8) {
        canvas.width = Math.max(1, srcH);
        canvas.height = Math.max(1, srcW);
      } else {
        canvas.width = Math.max(1, srcW);
        canvas.height = Math.max(1, srcH);
      }

      ctx.save();
      switch (orientation) {
        case 2: ctx.translate(canvas.width, 0); ctx.scale(-1,1); break;
        case 3: ctx.translate(canvas.width, canvas.height); ctx.rotate(Math.PI); break;
        case 4: ctx.translate(0, canvas.height); ctx.scale(1,-1); break;
        case 5: ctx.rotate(0.5 * Math.PI); ctx.scale(1,-1); break;
        case 6: ctx.translate(canvas.width, 0); ctx.rotate(0.5 * Math.PI); break;
        case 7: ctx.translate(canvas.width, 0); ctx.rotate(0.5 * Math.PI); ctx.scale(-1,1); break;
        case 8: ctx.translate(0, canvas.height); ctx.rotate(-0.5 * Math.PI); break;
        default: break;
      }

      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      ctx.restore();

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), mime, mime === "image/jpeg" ? 0.92 : undefined));
      if (!blob) throw new Error("Conversion failed to produce output blob.");

      // release heavy resources
      try { bitmap.close?.(); } catch (e) { /* ignore */ }
      canvas.width = 0; canvas.height = 0;

      return { blob, filename: `${stripExtension(fileToConvert.name)}.${ext}` };
    } finally {
      // allow references to be GC'd by the caller
    }
  };

  const resizeImageOnServer = async (fileToResize: File, width: number | null, height: number | null): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToResize);
    if (width != null) formData.append("width", String(width));
    if (height != null) formData.append("height", String(height));

    return postFormDataForBlob(apiUrl("/api/image-resize"), formData, "Image resize");
  };

  const readExifOrientation = async (file: File): Promise<number> => {
    const type = (file.type || "").toLowerCase();
    if (!type.includes("jpeg") && !type.includes("jpg")) return 1;

    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;

      let offset = 2;
      while (offset + 1 < bytes.length) {
        const marker = (bytes[offset] << 8) | bytes[offset + 1];
        offset += 2;

        if (marker === 0xffe1) {
          if (offset + 2 > bytes.length) break;
          const length = (bytes[offset] << 8) | bytes[offset + 1];
          if (length < 8 || offset + length > bytes.length) break;
          const exifHeader = Array.from(bytes.slice(offset + 2, offset + 6)).map((byte) => String.fromCharCode(byte)).join("");
          if (exifHeader !== "Exif\0\0") break;

          const tiffOffset = offset + 8;
          const tiffView = new DataView(buffer, tiffOffset, Math.min(buffer.byteLength - tiffOffset, 1024));
          if (tiffView.byteLength < 10) return 1;

          const littleEndian = String.fromCharCode(bytes[tiffOffset], bytes[tiffOffset + 1]) === "II";
          const ifdOffset = tiffView.getUint32(4, littleEndian);
          const ifdEntryCount = tiffView.getUint16(ifdOffset, littleEndian);

          for (let index = 0; index < ifdEntryCount; index += 1) {
            const entryOffset = ifdOffset + 2 + index * 12;
            const tag = tiffView.getUint16(entryOffset, littleEndian);
            if (tag === 0x0112) {
              return tiffView.getUint16(entryOffset + 8, littleEndian) || 1;
            }
          }

          return 1;
        }

        if ((marker >= 0xffc0 && marker <= 0xffdf) || marker === 0xffda) {
          if (offset + 2 > bytes.length) break;
          const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
          offset += segmentLength - 2;
        } else if (marker === 0xffd9) {
          break;
        }
      }
    } catch (error) {
      console.warn("EXIF orientation read failed", error);
    }

    return 1;
  };

  const resizeImageOnClient = async (
    fileToResize: File,
    opts: {
      width: number | null;
      height: number | null;
      outputFormat: "original" | "jpg" | "png" | "webp";
      quality: number;
      preventUpscaling: boolean;
    },
  ): Promise<{ blob: Blob; filename: string }> => {
    const originalWidth = imageWidth ?? 0;
    const originalHeight = imageHeight ?? 0;
    const displayWidth = resizeOrientation >= 5 && resizeOrientation <= 8 ? originalHeight : originalWidth;
    const displayHeight = resizeOrientation >= 5 && resizeOrientation <= 8 ? originalWidth : originalHeight;

    let nextWidth = opts.width ?? displayWidth;
    let nextHeight = opts.height ?? displayHeight;

    if (opts.preventUpscaling) {
      nextWidth = Math.min(nextWidth, displayWidth || nextWidth);
      nextHeight = Math.min(nextHeight, displayHeight || nextHeight);
    }

    const imageObject = await createImageBitmap(fileToResize);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Your browser does not support canvas resizing.");
    }

    canvas.width = Math.max(1, Math.round(nextWidth));
    canvas.height = Math.max(1, Math.round(nextHeight));
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";

    context.save();
    context.translate(canvas.width / 2, canvas.height / 2);

    switch (resizeOrientation) {
      case 2:
        context.scale(-1, 1);
        break;
      case 3:
        context.rotate(Math.PI);
        break;
      case 4:
        context.scale(1, -1);
        break;
      case 5:
        context.rotate(Math.PI / 2);
        context.scale(1, -1);
        break;
      case 6:
        context.rotate(Math.PI / 2);
        break;
      case 7:
        context.rotate(-Math.PI / 2);
        context.scale(1, -1);
        break;
      case 8:
        context.rotate(-Math.PI / 2);
        break;
      default:
        break;
    }

    context.translate(-canvas.width / 2, -canvas.height / 2);
    context.drawImage(imageObject, 0, 0, canvas.width, canvas.height);
    context.restore();

    const mime = opts.outputFormat === "original"
      ? (
          fileToResize.type === "image/png"
            ? "image/png"
            : fileToResize.type === "image/webp"
            ? "image/webp"
            : "image/jpeg"
        )
      : opts.outputFormat === "png"
      ? "image/png"
      : opts.outputFormat === "webp"
      ? "image/webp"
      : "image/jpeg";

    const extension = opts.outputFormat === "original"
      ? (fileToResize.name.match(/\.[^.]+$/)?.[0] || ".png")
      : opts.outputFormat === "png"
      ? ".png"
      : opts.outputFormat === "webp"
      ? ".webp"
      : ".jpg";

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error("Unable to resize the image."));
      }, mime, Math.min(1, Math.max(0, opts.quality / 100)));
    });

    imageObject.close?.();

    return {
      blob,
      filename: `${stripExtension(fileToResize.name)}-resized${extension}`,
    };
  };

  const compressImageOnServer = async (fileToCompress: File, quality: number): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToCompress);
    formData.append("quality", String(quality));

    return postFormDataForBlob(apiUrl("/api/image-compress"), formData, "Image compression");
  };

  const compressPdfOnServer = async (fileToCompress: File, compressionLevel: string): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToCompress);
    formData.append("compressionLevel", compressionLevel);

    return postFormDataForBlob(apiUrl("/api/compress-pdf"), formData, "PDF compression");
  };

  const upscaleImageOnServer = async (fileToUpscale: File, scale: number, width: number | null, height: number | null): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToUpscale);
    formData.append("scale", String(scale));
    if (width != null) formData.append("width", String(width));
    if (height != null) formData.append("height", String(height));

    return postFormDataForBlob(apiUrl("/api/image-upscale"), formData, "Image upscale");
  };

  const organizePdfOnServer = async (fileToOrganize: File, pageOrder: number[], rotations: number[]): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToOrganize);
    formData.append("pageOrder", JSON.stringify(pageOrder));
    formData.append("rotations", JSON.stringify(rotations));

    return postFormDataForBlob(apiUrl("/api/organize-pdf"), formData, "Organize PDF");
  };

  const rotatePdfOnServer = async (fileToRotate: File, rotations: number[]): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToRotate);
    formData.append("rotations", JSON.stringify(rotations));

    return postFormDataForBlob(apiUrl("/api/rotate-pdf"), formData, "Rotate PDF");
  };

  const deletePagesOnServer = async (fileToDeleteFrom: File, pagesToDelete: number[]): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToDeleteFrom);
    formData.append("pages", pagesToDelete.join(","));

    return postFormDataForBlob(apiUrl("/api/delete-pages"), formData, "Delete Pages");
  };

  const extractPagesOnServer = async (fileToExtractFrom: File, pages: number[]): Promise<Blob> => {
    const formData = new FormData();
    formData.append("files", fileToExtractFrom);
    formData.append("pages", pages.join(","));

    return postFormDataForBlob(apiUrl("/api/extract-pages"), formData, "Extract Pages");
  };

  const editPdfOnClient = async (fileToEdit: File, pagesToDelete: number[]): Promise<Blob> => {
    if (!pagesToDelete.length) {
      return new Blob([await fileToEdit.arrayBuffer()], { type: fileToEdit.type || "application/pdf" });
    }

    const bytes = await fileToEdit.arrayBuffer();
    const { PDFDocument } = await import("pdf-lib");
    const pdf = await PDFDocument.load(bytes);
    const pageIndicesToDelete = [...new Set(pagesToDelete)]
      .map((pageNumber) => Number(pageNumber) - 1)
      .filter((pageIndex) => pageIndex >= 0 && pageIndex < pdf.getPageCount())
      .sort((a, b) => b - a);

    for (const pageIndex of pageIndicesToDelete) {
      pdf.removePage(pageIndex);
    }

    const editedBytes = await pdf.save();
    return new Blob([new Uint8Array(editedBytes)], { type: "application/pdf" });
  };

  const movePage = (index: number, direction: "up" | "down") => {
    setPdfPages((pages) => {
      const next = [...pages];
      const target = direction === "up" ? index - 1 : index + 1;
      if (target < 0 || target >= next.length) return next;
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const rotatePage = (index: number, delta: number) => {
    setPdfPages((pages) => {
      const next = [...pages];
      const page = next[index];
      if (!page) return next;
      page.rotation = normalizeRotation(page.rotation + delta);
      return next;
    });
  };

  const applyRotationToPages = (indices: number[], rotation: number) => {
    setPdfPages((pages) => pages.map((page, index) => (indices.includes(index) ? { ...page, rotation } : page)));
  };

  const rotateAllPages = (delta: number) => {
    const indices = pdfPages.map((_, index) => index);
    setPdfPages((pages) => pages.map((page, index) => (indices.includes(index) ? { ...page, rotation: normalizeRotation(page.rotation + delta) } : page)));
  };

  const applyWholeDocumentRotation = (delta: number) => {
    setPdfPages((pages) => pages.map((page) => ({ ...page, rotation: normalizeRotation(page.rotation + delta) })));
  };

  const rotateSelectedPages = (delta: number) => {
    const selectedIndexes = pdfPages.map((page, index) => (page.selected ? index : -1)).filter((index) => index >= 0);
    if (selectedIndexes.length === 0) {
      return;
    }

    setPdfPages((pages) => pages.map((page, index) => (selectedIndexes.includes(index) ? { ...page, rotation: normalizeRotation(page.rotation + delta) } : page)));
  };

  const resetSelectedPages = () => {
    const selectedIndexes = pdfPages.map((page, index) => (page.selected ? index : -1)).filter((index) => index >= 0);
    if (selectedIndexes.length === 0) {
      return;
    }

    setPdfPages((pages) => pages.map((page, index) => (selectedIndexes.includes(index) ? { ...page, rotation: 0 } : page)));
  };

  const resetAllPages = () => {
    setPdfPages((pages) => pages.map((page) => ({ ...page, rotation: 0 })));
  };

  const togglePageSelection = (index: number) => {
    setPdfPages((pages) => {
      const next = [...pages];
      const page = next[index];
      if (!page) return next;
      page.selected = !page.selected;
      return next;
    });
  };

  const prepareLocalDownload = async (): Promise<void> => {
    const rawFile = files[0];
    const baseName = stripExtension(rawFile.name);
    let outputName = `${baseName}-${tool?.slug}.pdf`;

    switch (tool?.slug) {
      case "split-pdf":
        outputName = `${baseName}-split.pdf`;
        break;
      case "compress-pdf":
        outputName = `${baseName}-compressed.pdf`;
        break;
      case "rotate-pdf":
        outputName = `${baseName}-rotated.pdf`;
        break;
      case "unlock-pdf":
        outputName = `${baseName}-unlocked.pdf`;
        break;
      case "protect-pdf":
        outputName = `${baseName}-protected.pdf`;
        break;
      case "watermark-pdf":
        outputName = `${baseName}-watermarked.pdf`;
        break;
      case "add-page-numbers":
        outputName = `${baseName}-numbered.pdf`;
        break;
      default:
        outputName = `${baseName}-${tool?.slug}.pdf`;
    }

    const blob = new Blob([await rawFile.arrayBuffer()], {
      type: rawFile.type || "application/pdf",
    });

    setDownloadUrl(URL.createObjectURL(blob));
    setDownloadFileName(outputName);
  };

  const parseFilenameFromDisposition = (contentDisposition: string | null, fallback: string) => {
    if (!contentDisposition) return fallback;
    const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
    if (utf8Match?.[1]) {
      try {
        return decodeURIComponent(utf8Match[1]);
      } catch {
        return utf8Match[1];
      }
    }

    const asciiMatch = contentDisposition.match(/filename\s*=\s*"?([^";]+)"?/i);
    return asciiMatch?.[1] || fallback;
  };

  // Returns an array of { text: string, y: number } where y is the vertical position
  const extractTextLinesFromPage = async (page: any) => {
    const textContent = await page.getTextContent();
    const items = (textContent.items || []) as any[];

    const normalizedItems = items
      .map((item) => {
        const [a, b, c, d, x, y] = item.transform || [];
        return {
          str: String(item.str || "").replace(/\s+/g, " ").trim(),
          x: typeof x === "number" ? x : 0,
          y: typeof y === "number" ? y : 0,
        };
      })
      .filter((item) => item.str.length > 0);

    const groupedByLine = new Map<number, Array<{ x: number; str: string }>>();
    const getLineKey = (y: number) => Math.round(y / 3) * 3;

    normalizedItems.forEach((item) => {
      const key = getLineKey(item.y);
      const group = groupedByLine.get(key) ?? [];
      group.push({ x: item.x, str: item.str });
      groupedByLine.set(key, group);
    });

    return Array.from(groupedByLine.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([key, group]) => ({ text: group.sort((a, b) => a.x - b.x).map((item) => item.str).join(" ").trim(), y: key }))
      .filter((line) => line.text.length > 0);
  };

  const toolUrl = `${SITE_URL}${tool ? getToolPath(tool.slug) : "/tools"}`;

  const pageHeading = useMemo(() => {
    switch (tool?.slug) {
      case "pdf-to-markdown":
        return PDF_TO_MARKDOWN_CONTENT.title;
      case "add-page-numbers":
        return "Add Page Numbers to PDF";
      case "image-converter":
        return "Image Converter";
      case "qr-code-generator":
        return "QR Code Generator";
      case "merge-pdf":
        return "Merge PDF Files Online";
      case "compress-pdf":
        return "Compress PDF Files Online";
      case "split-pdf":
        return "Split PDF Files Online";
      case "organize-pdf":
        return "Organize PDF Pages Online";
      case "pdf-to-jpg":
        return "Convert PDF to JPG Online";
      case "ocr-image-to-text":
        return "Extract Text from Images and PDFs";
      default:
        return `${tool?.name || "PDF tool"} Online`;
    }
  }, [tool?.slug, tool?.name]);

  const pageIntro = useMemo(() => {
    if (!tool) {
      return "Process your PDF with fast, private browser-based tools. Get the job done quickly with an intuitive interface and no account required.";
    }

    switch (tool.slug) {
      case "pdf-to-markdown":
        return <p>{PDF_TO_MARKDOWN_CONTENT.intro}</p>;
      case "merge-pdf":
        return "Combine multiple PDFs into one polished document with a simple drag-and-drop workflow. Ideal for assembling invoices, contracts, presentations, and reports, this tool keeps your files private while letting you reorder content before download. PDFKira makes merging fast and reliable, so you can create a single, shareable PDF in seconds. If you want to continue refining output, related tools below help you split, compress, or organize the final file.";
      case "compress-pdf":
        return "Reduce PDF file size with a privacy-first compression workflow that keeps your content on your side. PDFKira helps shrink documents for email, web sharing, or archiving while preserving visual clarity and text readability. Use the tool to optimize scan-heavy files, reports, and presentations without sacrificing layout. The result is a smaller PDF that is easier to store, transmit, and preview across devices.";
      case "split-pdf":
        return "Split a large PDF into smaller, usable pieces without installing software. This tool makes it easy to isolate chapters, forms, or sections from a longer document while keeping the operation private and browser-based. Use it to extract pages for review, share just the portion you need, or create separate files for printing and distribution. The interface is intentionally simple so you can complete the task in a few clicks.";
      case "organize-pdf":
        return "Reorder, rotate, and manage PDF pages in a clean browser interface that feels fast and dependable. Whether you need to rearrange a report, remove blank pages, or prepare a print-ready document, PDFKira gives you direct control without accounts or bloat. Drag pages into the right order, apply rotation, and download the finished PDF once it matches your target layout.";
      case "pdf-to-jpg":
        return "Convert PDF pages into high-quality JPG images in a private, browser-based workflow. This tool is ideal for extracting visuals, diagrams, and scanned pages from reports or presentations into editable image files. PDFKira keeps the process fast and secure, producing clean JPG output that is ready to save, share, or insert into documents and slides.";
      case "ocr-image-to-text":
        return "Extract searchable text from images and scanned PDFs without extra software. PDFKira OCR turns printed documents into editable text that you can copy, edit, and reuse. It works directly in the browser and is designed to preserve privacy while making scanned content easier to search and work with. Use it for receipts, screenshots, forms, and scanned pages.";
      default:
        return `${tool.shortDescription || "Process your PDF with fast, private browser-based tools."} Get the job done quickly with an intuitive interface and no account required.`;
    }
  }, [tool]);

  const breadcrumbJsonLd = useMemo(() => ({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    'itemListElement': [
      {
        '@type': 'ListItem',
        'position': 1,
        'name': 'Home',
        'item': `${SITE_URL}/`
      },
      {
        '@type': 'ListItem',
        'position': 2,
        'name': 'Tools',
        'item': `${SITE_URL}/tools`
      },
      {
        '@type': 'ListItem',
        'position': 3,
        'name': tool?.slug === "pdf-to-markdown" ? PDF_TO_MARKDOWN_CONTENT.title : tool?.name || 'Tool',
        'item': toolUrl
      }
    ]
  }), [tool?.name, tool?.slug, toolUrl]);

  const applicationJsonLd = useMemo(() => ({
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: tool?.slug === "pdf-to-markdown" ? PDF_TO_MARKDOWN_CONTENT.title : tool?.name || 'PDFKira Tool',
    description: tool?.slug === "pdf-to-markdown" ? PDF_TO_MARKDOWN_CONTENT.metaDescription : tool?.seoDescription || tool?.shortDescription || '',
    applicationCategory: 'Utility',
    operatingSystem: 'Web',
    url: toolUrl,
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
    ...(tool?.slug === "pdf-to-markdown" ? {
      isAccessibleForFree: true,
      featureList: [...PDF_TO_MARKDOWN_CONTENT.socialFeatureList],
    } : {}),
  }), [tool?.name, tool?.seoDescription, tool?.shortDescription, tool?.slug, toolUrl]);

  const toolOgImage = tool?.slug ? resolveToolOgImage(tool.slug) : `${SITE_URL}/og/logo.webp`;

  useSEOAdvanced({
    title: tool?.slug === "pdf-to-markdown" ? PDF_TO_MARKDOWN_CONTENT.seoTitle : tool?.seoTitle || "Loading...",
    description: tool?.slug === "pdf-to-markdown" ? PDF_TO_MARKDOWN_CONTENT.metaDescription : tool?.seoDescription || "PDF tool",
    canonical: toolUrl,
    ogImage: toolOgImage,
    ogImageWidth: tool?.slug === "pdf-to-markdown" ? "1200" : undefined,
    ogImageHeight: tool?.slug === "pdf-to-markdown" ? "630" : undefined,
    ogImageAlt: tool?.slug === "pdf-to-markdown" ? "PDF to Markdown Converter on PDFKira" : undefined,
    jsonLd: [applicationJsonLd, breadcrumbJsonLd],
    appendSiteName: tool?.slug !== "pdf-to-markdown",
  });

  if (isLoading && !staticTool) {
    return (
      <div className="container mx-auto px-4 py-20 max-w-4xl space-y-8">
        <BrandMark className="justify-center" logoClassName="h-10" wordmarkClassName="text-lg" />
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-[400px] w-full rounded-3xl" />
      </div>
    );
  }

  // If the API errored or tool data is missing, only show the NotFound page
  // when we have no static SEO fallback content for the requested slug.
  if (isError || !tool) {
    const fallbackSlug = resolveToolSlug(rawSlug, catalogTools) || tool?.slug;
    const hasStaticFallback = !!(fallbackSlug && TOOL_SEO_CONTENT[fallbackSlug]);
    const prerenderedFallbackExists = typeof window !== 'undefined' && !!document.getElementById('seo-fallback');
    if (!staticTool && !hasStaticFallback && !prerenderedFallbackExists) return <NotFoundPage />;
    // otherwise continue rendering so the static `ToolSeoSection` or prerendered fallback can show SEO content
  }

  const isComingSoon = tool.status === "comingSoon";

  if (tool.slug === "qr-code-generator") {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <div className="border-b border-border bg-card/90 pt-8 pb-10">
          <div className="container mx-auto max-w-6xl px-4 md:px-6">
            <nav className="mb-8 flex items-center text-sm font-medium text-muted-foreground">
              <Link href="/tools" className="transition-colors hover:text-primary">Tools</Link>
              <ChevronRight className="mx-2 h-4 w-4 opacity-50" />
              <span className="text-foreground">{tool.name}</span>
            </nav>

            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="flex items-center gap-4">
                <div className="rounded-2xl bg-primary p-4 text-primary-foreground shadow-sm">
                  <Icon name={tool.icon} className="h-8 w-8" />
                </div>
                <div>
                  <h1 className="text-3xl font-bold tracking-tight text-foreground md:text-4xl">{tool.name}</h1>
                  <p className="mt-2 max-w-2xl text-lg text-muted-foreground">{tool.shortDescription}</p>
                </div>
              </div>
              <Badge variant="secondary" className="w-fit rounded-full border border-border/60 bg-background/80 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                Live preview • Print ready
              </Badge>
            </div>
          </div>
        </div>

        <div className="container mx-auto flex-1 px-4 py-8 md:px-6 md:py-12">
          <Suspense fallback={<div className="min-h-64" />}>
            <QrCodeGeneratorTool />
          </Suspense>
        </div>
      </div>
    );
  }

  if (tool.slug === "sign-pdf") {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <div className="border-b border-border bg-card/90 pt-8 pb-10">
          <div className="container mx-auto max-w-6xl px-4 md:px-6">
            <nav className="mb-8 flex items-center text-sm font-medium text-muted-foreground">
              <Link href="/tools" className="transition-colors hover:text-primary">Tools</Link>
              <ChevronRight className="mx-2 h-4 w-4 opacity-50" />
              <span className="text-foreground">{tool.name}</span>
            </nav>

            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="flex items-center gap-4">
                <div className="rounded-2xl bg-primary p-4 text-primary-foreground shadow-sm">
                  <Icon name={tool.icon} className="h-8 w-8" />
                </div>
                <div>
                  <h1 className="text-3xl font-bold tracking-tight text-foreground md:text-4xl">{tool.name}</h1>
                  <p className="mt-2 max-w-2xl text-lg text-muted-foreground">{tool.shortDescription}</p>
                </div>
              </div>
              <Badge variant="secondary" className="w-fit rounded-full border border-border/60 bg-background/80 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                Live preview • PDF ready
              </Badge>
            </div>
          </div>
        </div>

        <div className="container mx-auto flex-1 px-4 py-8 md:px-6 md:py-12">
          <Suspense fallback={<div className="min-h-64" />}>
            <SignPdfTool />
          </Suspense>
        </div>
      </div>
    );
  }

  const resetImagePreviewState = () => {
    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl);
    }
    setImagePreviewUrl(null);
    setImageWidth(null);
    setImageHeight(null);
    setImageFormat(null);
  };

  const prepareSingleImagePreview = async (file: File) => {
    let fileForPreview = file;
    try {
      fileForPreview = await resolveHeicInput(file, "image/jpeg", 0.7);
    } catch (err) {
      console.error("HEIC preview error", err);
      setErrorMessage("Unable to generate preview for HEIC/HEIF file. You can still try converting the file.");
      fileForPreview = file;
    }

    resetImagePreviewState();
    const url = URL.createObjectURL(fileForPreview);
    setImagePreviewUrl(url);
    const inferredFormat = (fileForPreview.type.replace(/^image\//, "") || fileForPreview.name.split(".").pop() || "unknown").toUpperCase();
    setImageFormat(inferredFormat);
    setImageWidth(null);
    setImageHeight(null);
    setResizeOrientation(1);
    setResizePreset("");
    setUpscaleFactor(4);
    const img = new Image();
    img.onload = async () => {
      const naturalWidth = img.naturalWidth || img.width;
      const naturalHeight = img.naturalHeight || img.height;
      setImageWidth(naturalWidth);
      setImageHeight(naturalHeight);
      const orientation = await readExifOrientation(fileForPreview);
      setResizeOrientation(orientation);
      const effectiveWidth = orientation >= 5 && orientation <= 8 ? naturalHeight : naturalWidth;
      const effectiveHeight = orientation >= 5 && orientation <= 8 ? naturalWidth : naturalHeight;
      setResizeWidth(String(Math.round(effectiveWidth)));
      setResizeHeight(String(Math.round(effectiveHeight)));
      setResizePercent(100);
    };
    img.onerror = () => {
      setImageWidth(null);
      setImageHeight(null);
    };
    img.src = url;
  };

  const syncImageBatchItems = (nextFiles: File[], itemStatus: BatchItemStatus = "pending") => {
    setImageBatchItems(
      nextFiles.map((file) => ({
        file,
        status: itemStatus,
        error: null,
      })),
    );
  };

  const handleFilesSelected = async (newFiles: File[]) => {
    if (tool?.slug === "image-converter") {
      const combinedFiles = [...files, ...newFiles];
      const limitedFiles = combinedFiles.slice(0, 100);
      if (combinedFiles.length > 100) {
        setErrorMessage("You can upload up to 100 images at once. The extra files were ignored.");
      } else {
        setErrorMessage(null);
      }
      setFiles(limitedFiles);
      syncImageBatchItems(limitedFiles, "preparing");
      setPdfPages([]);
      setTotalPages(null);
      setPageRangeError(null);
      setStatus("options");
      await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      if (limitedFiles.length === 1) {
        await prepareSingleImagePreview(limitedFiles[0]);
      } else {
        resetImagePreviewState();
      }
      setImageBatchItems((prev) => prev.map((item) => item.status === "preparing" ? { ...item, status: "pending" } : item));
      return;
    }

    if (!allowsMultipleFiles) {
      const first = newFiles[0];
      setFiles([first]);
      setPdfPages([]);
      setTotalPages(null);
      setPageRangeError(null);
      if (tool?.slug === "pdf-to-word") {
        (async () => {
          try {
            const bytes = await first.arrayBuffer();
            const { PDFDocument } = await import("pdf-lib");
            const pdf = await PDFDocument.load(bytes);
            const pageCount = pdf.getPageCount();
            setTotalPages(pageCount);
            setPageRangeError(pageCount > 20 ? "PDFs with more than 20 pages are not supported for Word conversion." : null);
            if (pageCount > 20) {
              setErrorMessage("PDFs with more than 20 pages are not supported for Word conversion.");
            } else {
              setErrorMessage(null);
            }
          } catch (error: any) {
            setTotalPages(null);
            setPageRangeError("Unable to read PDF pages for validation");
            setErrorMessage("Unable to validate the PDF before conversion.");
          }
        })();
      }
      if (tool?.slug === "image-converter" || tool?.slug === "image-upscale" || tool?.slug === "image-compress" || tool?.slug === "image-resize") {
        await prepareSingleImagePreview(first);
      } else if (tool?.slug === "split-pdf" || tool?.slug === "compress-pdf") {
        (async () => {
          try {
            const bytes = await first.arrayBuffer();
            const { PDFDocument } = await import("pdf-lib");
            const pdf = await PDFDocument.load(bytes);
            setTotalPages(pdf.getPageCount());
            setPageRangeError(null);
          } catch (e) {
            setTotalPages(null);
            setPageRangeError("Unable to read PDF pages for validation");
          }
        })();
      } else if (
        tool?.slug === "organize-pdf" ||
        tool?.slug === "rotate-pdf" ||
        tool?.slug === "edit-pdf" ||
        tool?.slug === "delete-pages" ||
        tool?.slug === "extract-pages"
      ) {
        initializePdfPages(first);
      }
    } else {
      setFiles(prev => [...prev, ...newFiles]);
    }
    setStatus("options");
  };

  const handleRemoveFile = (index: number) => {
    setFiles(prev => {
      const updated = [...prev];
      updated.splice(index, 1);
        if (updated.length === 0) {
          setStatus("idle");
          setPdfPages([]);
          resetImagePreviewState();
          setDownloadUrl(null);
          setMarkdownResult("");
          setImageBatchItems([]);
          setDownloadShortName(null);
      } else if (tool?.slug === "image-converter") {
        if (updated.length === 1) {
          void prepareSingleImagePreview(updated[0]);
        } else {
          resetImagePreviewState();
          syncImageBatchItems(updated);
        }
        setStatus("options");
      } else if (tool?.slug === "pdf-to-markdown") {
        setMarkdownResult("");
      }
      return updated;
    });
  };

  const handleReorderFiles = (fromIndex: number, toIndex: number) => {
    setFiles((prev) => {
      if (prev.length < 2) return prev;
      if (fromIndex === toIndex) return prev;
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= prev.length || toIndex >= prev.length) return prev;

      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return prev;
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const triggerFileDownload = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyMarkdown = async () => {
    if (!markdownResult) return;
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(markdownResult);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = markdownResult;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        let copied = false;
        try {
          textarea.select();
          copied = document.execCommand("copy");
        } finally {
          textarea.remove();
        }
        if (!copied) throw new Error("Clipboard copy was not permitted.");
      }
      setMarkdownCopied(true);
      window.setTimeout(() => setMarkdownCopied(false), 2000);
    } catch (error) {
      console.error("Could not copy Markdown to the clipboard.", error);
      setErrorMessage("Could not copy Markdown. Select and copy the text manually.");
    }
  };

  const handleProcess = async () => {
    if (!canProcess || !tool) return;

    const startTime = Date.now();
    setErrorMessage(null);
    setStatus("processing");
    setProgress(0);
    setDownloadUrl(null);
    setDownloadShortName(null);
    setPassword("");
    setExtractedImageCount(0);
    setSkippedImageCount(0);
    setMarkdownNoTextWarning(false);
    setMarkdownEmpty(false);

    const interval = tool.slug === "pdf-to-markdown" ? undefined : setInterval(() => {
      setProgress((prev) => {
        const next = prev + Math.floor(Math.random() * 8) + 5;
        const capped = Math.min(95, next);
        if (tool.slug === "rotate-pdf") {
          if (capped < 35) {
            setProgressStage("Uploading file...");
          } else if (capped < 75) {
            setProgressStage("Applying rotations...");
          } else {
            setProgressStage("Generating PDF...");
          }
        } else if (tool.slug === "compress-pdf") {
          if (capped < 35) {
            setProgressStage("Analyzing document structure...");
          } else if (capped < 75) {
            setProgressStage("Compressing pages and streams...");
          } else {
            setProgressStage("Finalizing download package...");
          }
        } else {
          if (capped < 35) {
            setProgressStage("Preparing optimized output...");
          } else if (capped < 75) {
            setProgressStage("Applying quality-preserving compression...");
          } else {
            setProgressStage("Finishing the optimized file...");
          }
        }
        return capped;
      });
    }, 400);

    try {
      let blob: Blob;
      let outputName = "processed.pdf";

      if (tool.slug === "pdf-to-word") {
        const bytes = await files[0].arrayBuffer();
        const { PDFDocument } = await import("pdf-lib");
        const pdf = await PDFDocument.load(bytes);
        const pageCount = pdf.getPageCount();
        if (pageCount > 20) {
          throw new Error("PDFs with more than 20 pages are not supported for Word conversion.");
        }
        blob = await convertPdfToWordOnServer(files[0]);
        outputName = stripExtension(files[0].name) + ".docx";
      } else if (tool.slug === "image-converter" && files.length > 1) {
        // Client-side, chunked conversion to avoid holding many images/canvases in memory.
        const SIZE_LIMIT_BYTES = 500 * 1024 * 1024; // 500MB
        const totalSize = files.reduce((s, f) => s + (f?.size || 0), 0);
        if (totalSize > SIZE_LIMIT_BYTES) {
          const mb = Math.round((totalSize / (1024 * 1024)) * 10) / 10;
          const proceed = window.confirm(
            `The selected images total ${mb} MB. This may cause crashes on low-memory devices. Continue?`
          );
          if (!proceed) {
            if (interval) clearInterval(interval);
            setStatus("options");
            return;
          }
        }

        syncImageBatchItems(files);
        setImageBatchEntryCount(0);
        const successfulResults: Array<{ blob: Blob; outputName: string; fileIndex: number }> = [];
        const failedItems: Array<{ fileName: string; message: string }> = [];
        const totalFiles = files.length;
        const batchSize = 5;
        let processedCount = 0;

        for (let start = 0; start < totalFiles; start += batchSize) {
          const chunk = files.slice(start, Math.min(start + batchSize, totalFiles));
          for (let i = 0; i < chunk.length; i += 1) {
            const currentIndex = start + i;
            const currentFile = chunk[i];
            if (!currentFile) continue;

            setImageBatchItems((prev) => prev.map((item, index) => (index === currentIndex ? { ...item, status: "converting", error: null } : item)));
            setProgressStage(`Converting ${processedCount + 1} of ${totalFiles}...`);
            await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

            try {
              let converted: { blob: Blob; filename?: string; outputName?: string };
              if (["svg", "bmp", "gif"].includes(outputFormat)) {
                const source = await resolveHeicInput(currentFile, getHeicTargetType(outputFormat), 0.92);
                const blobResult = await convertImageOnServer(source, outputFormat, svgMode);
                const resolvedName = `${stripExtension(currentFile.name)}.${getImageOutputExtension(outputFormat)}`;
                converted = { blob: blobResult, outputName: resolvedName };
              } else {
                const clientResult = await convertImageOnClient(currentFile, outputFormat);
                converted = { blob: clientResult.blob, outputName: clientResult.filename };
              }

              successfulResults.push({
                blob: converted.blob,
                outputName: converted.outputName || converted.filename || `${stripExtension(currentFile.name)}.${getImageOutputExtension(outputFormat)}`,
                fileIndex: currentIndex,
              });
              setImageBatchItems((prev) => prev.map((item, index) => (index === currentIndex ? { ...item, status: "done", error: null, blob: converted.blob, outputName: converted.outputName || converted.filename } : item)));
            } catch (error: any) {
              console.error("Image conversion failed:", currentFile.name, error);
              const isHeicFailure = isHeicByNameOrType(currentFile) || /HEIC/i.test(error instanceof Error ? error.message : String(error));
              const message = isHeicFailure
                ? "Could not decode this HEIC file. Try re-exporting it as JPEG from your Photos app."
                : "Could not convert this image. Please try again.";
              failedItems.push({ fileName: currentFile.name, message });
              setImageBatchItems((prev) => prev.map((item, index) => (index === currentIndex ? { ...item, status: "failed", error: message } : item)));
            }

            processedCount += 1;
            const nextProgress = Math.min(95, Math.round((processedCount / totalFiles) * 100));
            setProgress(nextProgress);
            setProgressStage(`Processed ${processedCount}/${totalFiles} files`);
          }
          // allow a short break for GC and event loop
          // eslint-disable-next-line no-await-in-loop
          await new Promise((r) => setTimeout(r, 50));
        }

        if (successfulResults.length > 1) {
          const archive = await createImageBatchZip(successfulResults.map(({ outputName, blob }) => ({
            fileName: outputName,
            blob,
          })));
          if (archive.entryCount !== successfulResults.length) {
            throw new Error("Could not package every converted image. Please try again.");
          }
          setImageBatchEntryCount(archive.entryCount);
          setImageBatchItems((prev) => {
            const next = [...prev];
            successfulResults.forEach((result, index) => {
              const item = next[result.fileIndex];
              if (item) next[result.fileIndex] = { ...item, outputName: archive.fileNames[index] };
            });
            return next;
          });
          setDownloadUrl(URL.createObjectURL(archive.blob));
          setDownloadFileName(`converted-images-${Date.now()}.zip`);
          setDownloadSizeBytes(archive.blob.size);
          setProgress(100);
          setProgressStage("Ready to download");
        } else if (successfulResults.length === 1) {
          const firstResult = successfulResults[0];
          if (firstResult) {
            setImageBatchEntryCount(1);
            setDownloadUrl(URL.createObjectURL(firstResult.blob));
            setDownloadFileName(firstResult.outputName);
            setDownloadSizeBytes(firstResult.blob.size);
            setProgress(100);
            setProgressStage("Ready to download");
          }
        }

        if (successfulResults.length > 0) {
          setStatus("success");
        } else {
          const failureSummary = failedItems
            .map(({ fileName, message }) => `${fileName}: ${message}`)
            .join(" ");
          setErrorMessage(`0 of ${totalFiles} converted. ${failureSummary}`);
          setStatus("options");
        }

        if (failedItems.length > 0 && successfulResults.length > 0) {
          const failureSummary = failedItems
            .map(({ fileName, message }) => `${fileName}: ${message}`)
            .join(" ");
          setErrorMessage(`${successfulResults.length} of ${totalFiles} converted. ${failureSummary}`);
        }

        if (interval) clearInterval(interval);
        return;
      } else if (tool.slug === "merge-pdf") {
        blob = await mergePdfOnServer(files);
        outputName = "merged.pdf";
      } else if (tool.slug === "split-pdf") {
        // Validate page range before sending
        try {
          if (!pageRange || pageRange.trim() === "") throw new Error("Empty input");
          if (!totalPages) throw new Error("Unable to read PDF pages");
          parsePageRanges(pageRange, totalPages);
        } catch (err: any) {
          setPageRangeError(err.message || "Invalid page range");
          setStatus("options");
          return;
        }

        blob = await splitPdfOnServer(files[0], pageRange);
        outputName = stripExtension(files[0].name) + `-split.pdf`;
      } else if (tool.slug === "edit-pdf") {
        if (!totalPages) throw new Error("Unable to read PDF pages.");
        const visiblePageIndexes = new Set(pdfPages.map((page) => page.sourcePageIndex));
        const selectedPageIndexes = new Set(pdfPages.filter((page) => page.selected).map((page) => page.sourcePageIndex));
        const pagesToDelete = Array.from({ length: totalPages }, (_, index) => index)
          .filter((index) => !visiblePageIndexes.has(index) || selectedPageIndexes.has(index))
          .map((index) => index + 1);
        if (pagesToDelete.length >= totalPages) {
          throw new Error("Cannot delete all pages from the PDF.");
        }
        blob = await editPdfOnClient(files[0], pagesToDelete);
        outputName = stripExtension(files[0].name) + "-edited.pdf";
      } else if (tool.slug === "image-converter") {
        const source = await resolveHeicInput(files[0], getHeicTargetType(outputFormat), 0.92);
        const isDirectRasterOutput = ["png", "jpg", "jpeg", "webp"].includes(outputFormat);
        blob = isDirectRasterOutput && source !== files[0] && source.type === getHeicTargetType(outputFormat)
          ? source
          : await convertImageOnServer(source, outputFormat, svgMode);
        const baseName = stripExtension(files[0].name);
        const ext = getImageOutputExtension(outputFormat);
        outputName = `${baseName}.${ext}`;
      } else if (tool.slug === "pdf-to-word") {
        blob = await convertPdfToWordOnServer(files[0]);
        outputName = stripExtension(files[0].name) + ".docx";
      } else if (tool.slug === "pdf-to-markdown") {
        const markdownModule = await import("@/lib/pdfToMarkdown");
        const result = await markdownModule.extractMarkdownFromPdf(files[0], {
          onPage: (pageNumber, pageCount) => {
            setProgressStage(`Reading page ${pageNumber} of ${pageCount}`);
            setProgress(Math.round(((pageNumber - 1) / pageCount) * 100));
          },
          onTextStatus: (textFound) => setMarkdownNoTextWarning(!textFound),
        });
        const images = result.images;
        const baseName = markdownModule.sanitizeMarkdownBaseName(files[0].name);
        setMarkdownPages(result.pages);
        setMarkdownImages(images);
        setMarkdownBaseName(baseName);
        setMarkdownTextFound(result.textFound);
        setMarkdownNoTextWarning(!result.textFound);
        setIncludeImageReferences(true);
        setAddPageMarkers(false);
        setExtractedImageCount(images.length);
        setSkippedImageCount(result.skippedImageCount);

        if (!result.textFound && images.length === 0) {
          setMarkdownEmpty(true);
          throw new Error("No text found. This PDF may be scanned or image-only. Run it through the OCR PDF tool first.");
        }

        const download = await markdownModule.createMarkdownDownload(result.pages, images, baseName);
        blob = download.blob;
        outputName = download.fileName;
        setDownloadShortName(baseName);
      } else if (tool.slug === "word-to-pdf") {
        blob = await convertWordToPdfOnServer(files[0]);
        outputName = stripExtension(files[0].name) + ".pdf";
      } else if (tool.slug === "jpg-to-pdf") {
        blob = await convertJpgToPdfOnServer(files);
        outputName = "images.pdf";
      } else if (tool.slug === "pdf-to-jpg") {
        const pdfResult = await convertPdfToJpgOnClient(files[0]);
        blob = pdfResult.blob;
        outputName = pdfResult.filename;
      } else if (tool.slug === "image-resize") {
        const dimensions = getResizeDimensions();
        const width = dimensions.width ?? null;
        const height = dimensions.height ?? null;
        const sizeOptions = {
          width,
          height,
          outputFormat: resizeOutputFormat,
          quality: resizeQuality,
          preventUpscaling,
        };
        const resized = await resizeImageOnClient(files[0], sizeOptions);
        blob = resized.blob;
        outputName = resized.filename;
      } else if (tool.slug === "image-compress") {
        blob = await compressImageOnServer(files[0], compressQuality);
        outputName = stripExtension(files[0].name) + "-compressed" + files[0].name.match(/\.[^.]+$/)?.[0];
      } else if (tool.slug === "compress-pdf") {
        const compressionPreset = compressionPresets.find((preset) => preset.quality === compressQuality);
        const compressionLevel = compressionPreset?.id === "max" ? "maximum" : "balanced";
        blob = await compressPdfOnServer(files[0], compressionLevel);
        outputName = stripExtension(files[0].name) + "-compressed.pdf";
      } else if (tool.slug === "image-upscale") {
        const width = upscaleWidth ? Number(upscaleWidth) : null;
        const height = upscaleHeight ? Number(upscaleHeight) : null;
        blob = await upscaleImageOnServer(files[0], upscaleFactor, width, height);
        outputName = stripExtension(files[0].name) + "-upscaled" + files[0].name.match(/\.[^.]+$/)?.[0];
      } else if (tool.slug === "protect-pdf") {
        blob = await protectPdfOnServer(files[0], password);
        outputName = stripExtension(files[0].name) + "-protected.pdf";
      } else if (tool.slug === "unlock-pdf") {
        blob = await unlockPdfOnServer(files[0], password);
        outputName = stripExtension(files[0].name) + "-unlocked.pdf";
      } else if (tool.slug === "watermark-pdf") {
        blob = await watermarkPdfOnServer(files[0], watermarkText, watermarkPosition, watermarkLogo, watermarkRotation);
        outputName = stripExtension(files[0].name) + "-watermarked.pdf";
      } else if (tool.slug === "add-page-numbers") {
        const startNumber = Number(pageNumberStart || 1);
        blob = await addPageNumbersOnServer(files[0], Number.isFinite(startNumber) ? startNumber : 1, pageNumberPosition);
        outputName = stripExtension(files[0].name) + "-numbered.pdf";
      } else if (tool.slug === "rotate-pdf") {
        blob = await rotatePdfOnServer(files[0], pdfPages.map((page) => page.rotation));
        outputName = stripExtension(files[0].name) + "-rotated.pdf";
      } else if (tool.slug === "organize-pdf") {
        const pageOrder = pdfPages.map((page) => page.sourcePageIndex + 1);
        const rotations = pdfPages.map((page) => page.rotation);
        blob = await organizePdfOnServer(files[0], pageOrder, rotations);
        outputName = stripExtension(files[0].name) + "-organized.pdf";
      } else if (tool.slug === "delete-pages") {
        const pagesToDelete = pdfPages.filter((page) => page.selected).map((page) => page.sourcePageIndex + 1);
        blob = await deletePagesOnServer(files[0], pagesToDelete);
        outputName = stripExtension(files[0].name) + "-deleted-pages.pdf";
      } else if (tool.slug === "extract-pages") {
        const pages = pdfPages.filter((page) => page.selected).map((page) => page.sourcePageIndex + 1);
        blob = await extractPagesOnServer(files[0], pages);
        outputName = stripExtension(files[0].name) + "-extracted-pages.pdf";
      } else if (tool.slug === "ocr-image-to-text") {
        const form = new FormData();
        form.append("files", files[0]);
        const res = await ocrMutation.mutateAsync({ data: form });
        const text = res?.text || "";
        setOcrText(text);
        // create a small blob so users can download if needed
        const blobRes = new Blob([text], { type: "text/plain" });
        blob = blobRes;
        outputName = stripExtension(files[0].name) + "-ocr.txt";
      } else {
        const rawFile = files[0];
        outputName = stripExtension(rawFile.name) + `-${tool.slug}.pdf`;
        blob = new Blob([await rawFile.arrayBuffer()], {
          type: rawFile.type || "application/pdf",
        });
      }

      setDownloadUrl(URL.createObjectURL(blob));
      setDownloadFileName(outputName);
      setDownloadSizeBytes(blob.size);
      setProcessingTimeMs(Date.now() - startTime);
      setStatus("success");
      setProgress(100);
      setProgressStage(tool.slug === "rotate-pdf" ? "Preparing download" : "Ready to download");
    } catch (error: any) {
      console.error(error);
      const errorData = error && typeof error === "object" && "data" in error ? error.data : undefined;
      const serverMessage =
        errorData && typeof errorData === "object" && "error" in errorData && typeof errorData.error === "string"
          ? errorData.error
          : undefined;
      setErrorMessage(
        serverMessage ||
          (error?.message === "Failed to fetch"
            ? "The server could not be reached. Please try again."
            : error?.message || "Failed to process the file. Please try again."),
      );
      setStatus("options");
    } finally {
      if (interval) clearInterval(interval);
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-background">
      {/* Breadcrumb & Header */}
      <div className="bg-card border-b border-border pt-6 pb-8 md:pt-8 md:pb-12">
        <div className="container mx-auto px-4 md:px-6 max-w-5xl">
          <nav className="flex items-center text-sm font-medium text-muted-foreground mb-8">
            <Link href="/tools" className="hover:text-primary transition-colors">Tools</Link>
            <ChevronRight className="w-4 h-4 mx-2 opacity-50" />
            <span className="text-foreground">{tool.name}</span>
          </nav>
          
          <div className="flex items-center gap-5 mb-4">
            <div className="p-3 md:p-4 bg-primary text-primary-foreground rounded-2xl shadow-sm">
              <Icon name={tool.icon} className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-3xl md:text-5xl font-bold flex items-center gap-3">
                {pageHeading}
                {isComingSoon && (
                  <span className="text-sm font-medium px-3 py-1 bg-muted text-muted-foreground rounded-full border">
                    {tool.slug === "word-to-pdf" ? "Temporarily unavailable" : "Coming Soon"}
                  </span>
                )}
              </h1>
            </div>
          </div>
          {/* pageIntro intentionally moved below the interactive workspace on mobile to prioritize the upload area */}
        </div>
      </div>

      {/* Short SEO / intro moved below the interactive area on mobile so the upload area appears first */}
      <section className="py-6 lg:py-12">
        <div className="container mx-auto max-w-5xl px-4 md:px-6">
          <div className="prose prose-sm max-w-none text-muted-foreground">
            {pageIntro}
          </div>
        </div>
      </section>

      {/* Main Workspace Area */}
      <div className="container mx-auto px-4 md:px-6 py-12 max-w-5xl flex-1">
        
        {isComingSoon ? (
          <div className="bg-secondary/30 rounded-3xl p-12 text-center border border-border">
            <div className="w-20 h-20 bg-secondary text-primary mx-auto rounded-full flex items-center justify-center mb-6">
              <AlertCircle className="w-10 h-10" />
            </div>
            <h2 className="text-2xl font-bold mb-4">
              {tool.slug === "word-to-pdf" ? "Word to PDF is temporarily unavailable" : "We're working on this tool"}
            </h2>
            <p className="text-lg text-muted-foreground max-w-lg mx-auto">
              {tool.slug === "word-to-pdf"
                ? "This conversion service is temporarily offline. Please try again later."
                : "This feature is currently in development and will be available soon. Check back later!"}
            </p>
          </div>
        ) : status === "idle" ? (
          tool?.slug === 'search-free-pdfs' ? (
            <div className="relative overflow-hidden rounded-3xl border border-border/70 bg-card/90 p-6 md:p-10 shadow-sm">
              <div className="max-w-6xl mx-auto">
                <Suspense fallback={<div className="min-h-32" />}>
                  <SearchFreePdfsPage />
                </Suspense>

                <div className="mt-8">
                  <Badge variant="secondary" className="rounded-full border border-border/60 bg-background/80 px-4 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted-foreground whitespace-normal max-w-full">
                    Secure processing · Fast · Free · No registration
                  </Badge>

                  <div className="mt-6 grid gap-3 md:grid-cols-3">
                    {highlights.map((highlight) => (
                      <div key={highlight} className="rounded-2xl border border-border/70 bg-background/80 p-4 shadow-sm">
                        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                          <Sparkles className="h-5 w-5" />
                        </div>
                        <p className="text-sm font-medium text-foreground">{highlight}</p>
                      </div>
                    ))}
                  </div>

                  <div className="mt-6 grid gap-3 md:grid-cols-3">
                    {landingSteps.map((step: string, index: number) => (
                      <div key={step} className="rounded-2xl border border-border/70 bg-background/80 p-4 shadow-sm transition-transform duration-200 hover:-translate-y-0.5">
                        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                          {index + 1}
                        </div>
                        <p className="text-sm leading-relaxed text-muted-foreground">{step}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="relative overflow-hidden rounded-3xl border border-border/70 bg-card/90 p-6 md:p-10 shadow-sm">
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,theme(colors.primary/12),transparent_32%),radial-gradient(circle_at_bottom_left,theme(colors.accent/10),transparent_28%)] opacity-80" />
              <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1.25fr)_360px] lg:items-start">
                <div className="space-y-8 order-2 lg:order-1 min-w-0">
                  <Badge variant="secondary" className="rounded-full border border-border/60 bg-background/80 px-4 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted-foreground whitespace-normal max-w-full">
                    Secure processing · Fast · Free · No registration
                  </Badge>

                  <div className="flex items-start gap-4">
                    <div className="rounded-3xl bg-primary p-4 text-primary-foreground shadow-lg shadow-primary/20">
                      <Icon name={tool.icon} className="h-8 w-8" />
                    </div>
                    <div className="space-y-4">
                      <h2 className="text-4xl font-bold tracking-tight text-foreground md:text-5xl">
                        {tool.name}
                      </h2>
                      <p className="max-w-2xl text-lg leading-relaxed text-muted-foreground md:text-xl">
                        {tool.shortDescription}
                      </p>
                    </div>
                  </div>

                  {/* Above-the-fold kept intentionally minimal: title + short description only. */}
                </div>

                <div className="space-y-4 rounded-[28px] border border-border/70 bg-background/90 p-5 shadow-sm backdrop-blur-sm order-1 lg:order-2 min-w-0">
                  {tool?.slug === 'download-pdf' ? (
                    <Suspense fallback={<div className="min-h-32" />}>
                      <DownloadPdfPage />
                    </Suspense>
                  ) : (
                    <UploadArea
                      onFilesSelected={handleFilesSelected}
                      onError={setErrorMessage}
                      multiple={allowsMultipleFiles}
                      accept={uploadConfig.accept}
                      maxSizeMB={uploadConfig.maxSizeMB}
                      label={uploadConfig.label}
                      description={uploadConfig.description}
                      selectedCount={files.length}
                      maxFiles={allowsMultipleFiles ? Infinity : 1}
                    />
                  )}

                  {errorMessage && (
                    <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                      {errorMessage}
                      {markdownEmpty && <> <Link className="underline" href={getToolPath("ocr-pdf")}>Open OCR PDF</Link></>}
                      {tool?.slug === "pdf-to-markdown" && /password-protected/i.test(errorMessage) && <> <Link className="underline" href={getToolPath("unlock-pdf")}>Open Unlock PDF</Link></>}
                      {tool?.slug === "pdf-to-markdown" && /damaged or is not a valid PDF/i.test(errorMessage) && <> If this is an image-only scan, try <Link className="underline" href={getToolPath("ocr-pdf")}>OCR PDF</Link>.</>}
                      {tool?.slug === "pdf-to-markdown" && skippedImageCount > 0 && <> {extractedImageCount} images extracted. {skippedImageCount} could not be extracted.</>}
                    </div>
                  )}

                  {tool?.slug === 'search-free-pdfs' ? null : (
                  <div className="grid gap-3 rounded-2xl border border-border/70 bg-card/80 p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <ShieldCheck className="h-4 w-4 text-primary" />
                      Supported formats
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {supportedFormats.map((format) => (
                        <Badge key={format} variant="secondary" className="rounded-full px-3 py-1 text-xs">
                          {format}
                        </Badge>
                      ))}
                    </div>
                    <div className="grid gap-2 text-sm text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <Zap className="h-4 w-4 text-primary" />
                        Smooth drag-and-drop upload
                      </div>
                      <div className="flex items-center gap-2">
                        <img src="/logo.webp" alt="PDFKira" width={80} height={64} className="h-4 w-4 object-cover rounded-sm" />
                        Friendly preview before processing
                      </div>
                      <div className="flex items-center gap-2">
                        <Layers3 className="h-4 w-4 text-primary" />
                        Built for desktop and mobile
                      </div>
                    </div>
                  </div>
                  )}
                </div>
              </div>
            </div>
          )
        ) : (
          <div className="bg-card rounded-3xl shadow-sm border border-border p-6 md:p-10 transition-all">
            
            {status === "options" && (
              <div className={showCompactUploadLayout ? "animate-in fade-in slide-in-from-bottom-4 duration-500 grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_360px] xl:items-start" : "animate-in fade-in slide-in-from-bottom-4 duration-500"}>
                <div className={showCompactUploadLayout ? "min-w-0 space-y-6" : ""}>
                  {tool?.slug === 'download-pdf' ? (
                    <Suspense fallback={<div className="min-h-32" />}>
                      <DownloadPdfPage />
                    </Suspense>
                  ) : tool?.slug === 'search-free-pdfs' ? (
                    <Suspense fallback={<div className="min-h-32" />}>
                      <SearchFreePdfsPage />
                    </Suspense>
                  ) : (
                    <UploadArea
                      onFilesSelected={handleFilesSelected}
                      onError={setErrorMessage}
                      multiple={allowsMultipleFiles}
                      accept={uploadConfig.accept}
                      maxSizeMB={uploadConfig.maxSizeMB}
                      label={uploadConfig.label}
                      description={uploadConfig.description}
                      compact={showCompactUploadLayout}
                      selectedCount={files.length}
                      maxFiles={allowsMultipleFiles ? Infinity : 1}
                    />
                  )}

                  <p className="mt-4 text-sm text-muted-foreground text-center">
                    {uploadHint}
                  </p>

                  <div className="flex-1">
                    {tool.slug === "image-converter" && imageBatchItems.length > 0 ? (
                      <div className="w-full space-y-3 mt-8">
                        <div className="flex items-center justify-between gap-3">
                          <h4 className="font-semibold text-sm text-muted-foreground uppercase tracking-wider">
                            Conversion queue ({files.length})
                          </h4>
                          <Badge variant="secondary" className="rounded-full border border-border/60 bg-background/80 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                            Up to 30 files
                          </Badge>
                        </div>
                        <div className="space-y-2">
                          {imageBatchItems.map((item, index) => {
                            const extension = item.file.name.split(".").pop()?.toUpperCase() || "FILE";
                            const statusTone = item.status === "done"
                              ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                              : item.status === "failed"
                              ? "border-destructive/20 bg-destructive/10 text-destructive"
                              : item.status === "converting" || item.status === "preparing"
                              ? "border-primary/20 bg-primary/10 text-primary"
                              : "border-border/70 bg-background/80 text-muted-foreground";
                            const statusLabel = item.status === "preparing" ? "Preparing" : item.status === "converting" ? "Converting..." : item.status;

                            return (
                              <div key={`${item.file.name}-${index}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card/90 p-3 shadow-sm">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <p className="truncate text-sm font-medium text-foreground" title={item.file.name}>{item.file.name}</p>
                                    <Badge variant="outline" className="rounded-full px-2 py-0.5 text-[10px] uppercase tracking-[0.2em]">
                                      {extension}
                                    </Badge>
                                  </div>
                                  <p className="mt-1 text-xs text-muted-foreground">{formatBytes(item.file.size)}</p>
                                  {item.error ? <p className="mt-1 text-xs text-destructive">{item.error}</p> : null}
                                </div>
                                <div className="flex items-center gap-2">
                                  <Badge variant="outline" className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] ${statusTone}`}>
                                    {statusLabel}
                                  </Badge>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 rounded-full border border-border/70 bg-background/95 hover:bg-destructive hover:text-destructive-foreground hover:border-destructive"
                                    onClick={() => handleRemoveFile(index)}
                                    aria-label={`Remove ${item.file.name}`}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <FilePreviewList 
                        files={files} 
                        onRemove={handleRemoveFile} 
                        onReorder={tool.slug === "merge-pdf" || tool.slug === "jpg-to-pdf" ? handleReorderFiles : undefined}
                        status="options" 
                      />
                    )}
                  </div>

                  {(tool.slug === "organize-pdf" || tool.slug === "rotate-pdf" || tool.slug === "edit-pdf" || tool.slug === "delete-pages" || tool.slug === "extract-pages") && (
                    <div className="mt-6 space-y-3">
                      {tool.slug === "rotate-pdf" ? (
                        <div className="space-y-4">
                          {files[0] ? (
                            <>
                              <div className="rounded-[28px] border border-border/70 bg-background/70 p-5 shadow-sm">
                                <div className="flex flex-wrap items-start justify-between gap-4">
                                  <div>
                                    <h3 className="text-lg font-semibold text-foreground">Rotate PDF</h3>
                                    <p className="mt-1 text-sm text-muted-foreground">Choose specific pages or rotate the entire document in one step.</p>
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    <Button variant="outline" size="sm" className="rounded-full" onClick={() => applyWholeDocumentRotation(-90)}>90° Left</Button>
                                    <Button variant="outline" size="sm" className="rounded-full" onClick={() => applyWholeDocumentRotation(90)}>90° Right</Button>
                                    <Button variant="outline" size="sm" className="rounded-full" onClick={() => applyWholeDocumentRotation(180)}>180°</Button>
                                  </div>
                                </div>

                                <div className="mt-5 grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
                                  <div className="rounded-[24px] border border-border/60 bg-card/80 p-4 shadow-sm">
                                    <div className="flex items-center justify-between gap-3">
                                      <div>
                                        <p className="text-sm font-semibold text-foreground">Upload details</p>
                                        <p className="text-sm text-muted-foreground">Review the file before saving the rotated PDF.</p>
                                      </div>
                                      <Badge variant="secondary" className="rounded-full border border-border/60 bg-background/80 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                                        {files[0].name}
                                      </Badge>
                                    </div>
                                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                                      <div className="rounded-2xl border border-border/60 bg-background/80 p-3">
                                        <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">File name</p>
                                        <p className="mt-1 font-semibold text-foreground">{files[0].name}</p>
                                      </div>
                                      <div className="rounded-2xl border border-border/60 bg-background/80 p-3">
                                        <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Pages</p>
                                        <p className="mt-1 font-semibold text-foreground">{totalPages ?? "—"}</p>
                                      </div>
                                      <div className="rounded-2xl border border-border/60 bg-background/80 p-3">
                                        <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Size</p>
                                        <p className="mt-1 font-semibold text-foreground">{formatBytes(files[0].size)}</p>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="rounded-[24px] border border-border/60 bg-card/80 p-4 shadow-sm">
                                    <p className="text-sm font-semibold text-foreground">Quick actions</p>
                                    <div className="mt-3 space-y-2">
                                      <Button variant="outline" className="w-full justify-start rounded-2xl" onClick={() => applyWholeDocumentRotation(90)}>Rotate all pages 90° right</Button>
                                      <Button variant="outline" className="w-full justify-start rounded-2xl" onClick={() => applyWholeDocumentRotation(-90)}>Rotate all pages 90° left</Button>
                                      <Button variant="outline" className="w-full justify-start rounded-2xl" onClick={() => applyWholeDocumentRotation(180)}>Rotate all pages 180°</Button>
                                      <Button variant="outline" className="w-full justify-start rounded-2xl" onClick={() => resetAllPages()}>Reset all pages</Button>
                                    </div>
                                  </div>
                                </div>
                              </div>

                              <OrganizeGrid
                                pages={pdfPages}
                                onUpdate={(next) => setPdfPages(next)}
                                onRotate={(indexes, delta) => {
                                  setPdfPages((pages) => pages.map((page, index) => (indexes.includes(index) ? { ...page, rotation: normalizeRotation(page.rotation + delta) } : page)));
                                }}
                                onDelete={() => undefined}
                                onExtract={() => undefined}
                                onSaveChanges={handleProcess}
                                zoom={thumbnailZoom}
                                setZoom={setThumbnailZoom}
                                alwaysShowActions
                                mode="rotate"
                                enableRotateControls={true}
                                thumbnailUrls={pdfPages.map((page) => page.thumbnailUrl ?? null)}
                              />
                            </>
                          ) : (
                            <div className="rounded-[28px] border border-dashed border-border/70 bg-background/70 p-10 text-center shadow-sm">
                              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary overflow-hidden">
                                <img src="/logo.webp" alt="PDFKira" width={80} height={64} className="h-10 w-10 object-cover rounded-lg" />
                              </div>
                              <h3 className="mt-4 text-xl font-semibold text-foreground">Upload a PDF to start rotating</h3>
                              <p className="mt-2 text-sm text-muted-foreground">Use the full-document controls to rotate everything in one step.</p>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <h3 className="text-lg font-semibold text-foreground">Page preview</h3>
                          </div>
                          <OrganizeGrid
                            pages={pdfPages}
                            onUpdate={(next) => setPdfPages(next)}
                            onRotate={(indexes, delta) => {
                              setPdfPages((pages) => {
                                const next = pages.slice();
                                indexes.forEach((i) => {
                                  next[i] = { ...next[i], rotation: ((next[i].rotation + delta) % 360 + 360) % 360 };
                                });
                                return next;
                              });
                            }}
                            onDelete={(pageIds) => {
                              setPdfPages((pages) => removePagesById(pages, pageIds).pages);
                            }}
                            onExtract={(indexes) => {
                              setPdfPages((pages) => pages.map((p, i) => ({ ...p, selected: indexes.includes(i) || p.selected })));
                            }}
                            onSaveChanges={handleProcess}
                            zoom={thumbnailZoom}
                            setZoom={setThumbnailZoom}
                            thumbnailUrls={pdfPages.map((page) => page.thumbnailUrl ?? null)}
                            enableRotateControls={tool.slug !== "delete-pages"}
                            allowPerCardDelete={tool.slug !== "delete-pages"}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {(tool.slug === "image-upscale" || tool.slug === "image-compress" || tool.slug === "compress-pdf" || (tool.slug === "image-converter" && files.length === 1)) && files[0] && (
                    <div className="mt-6 rounded-3xl border border-border/70 bg-background/80 p-5 shadow-sm">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <h3 className="text-lg font-semibold text-foreground">
                            {tool.slug === "image-upscale"
                              ? "Image details & upscale preview"
                              : tool.slug === "image-compress"
                              ? "Image details & compression preview"
                              : tool.slug === "compress-pdf"
                              ? "PDF details & compression preview"
                              : "Image details"}
                          </h3>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {tool.slug === "image-upscale"
                              ? "Review the source image and estimate the output before processing."
                              : tool.slug === "image-compress"
                              ? "Review the source image and estimate the optimized output before compression."
                              : tool.slug === "compress-pdf"
                              ? "Review the source document and estimate the optimized size before compression."
                              : "Preview the uploaded image and confirm the file details before conversion."}
                          </p>
                        </div>
                        {tool.slug === "image-upscale" && (
                          <Badge variant="secondary" className="rounded-full border border-primary/20 bg-primary/10 text-primary">
                            AI-ready preview
                          </Badge>
                        )}
                      </div>

                      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card/70 p-3">
                          {tool.slug === "compress-pdf" ? (
                            <div className="flex h-[260px] flex-col items-center justify-center gap-3 rounded-2xl bg-muted/50 px-4 text-center">
                              <img src="/logo.webp" alt="PDFKira" width={80} height={64} className="h-12 w-12 object-cover" />
                              <div>
                                <p className="font-semibold text-foreground">{files[0].name}</p>
                                <p className="mt-1 text-sm text-muted-foreground">PDF preview will be generated after compression.</p>
                              </div>
                            </div>
                          ) : imagePreviewUrl ? (
                            <img src={imagePreviewUrl} alt={`${tool.name} preview showing the generated output before download`} className="h-full max-h-[320px] w-full object-contain" />
                          ) : (
                            <div className="flex h-[240px] items-center justify-center rounded-2xl bg-muted/60 text-sm text-muted-foreground">
                              Preview unavailable
                            </div>
                          )}
                        </div>

                        <div className="space-y-4">
                          {tool.slug === "image-upscale" && (
                            <div className="rounded-2xl border border-border/70 bg-background/90 p-4">
                              <div className="flex items-center gap-2">
                                <Sparkles className="h-4 w-4 text-primary" />
                                <p className="text-sm font-semibold text-foreground">Scale factor</p>
                              </div>
                              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                                {[2, 4, 8].map((value) => (
                                  <button
                                    key={value}
                                    type="button"
                                    onClick={() => setUpscaleFactor(value)}
                                    className={`rounded-2xl border px-3 py-3 text-left transition-all ${upscaleFactor === value ? "border-primary bg-primary/10 shadow-sm" : "border-border/70 bg-background/70 hover:border-primary/40"}`}
                                  >
                                    <div className="flex items-center justify-between">
                                      <span className="font-semibold text-foreground">{value}×</span>
                                      {value === 4 && (
                                        <Badge variant="outline" className="rounded-full border-primary/20 bg-primary/5 text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">
                                          Recommended
                                        </Badge>
                                      )}
                                    </div>
                                  </button>
                                ))}
                              </div>
                              <p className="mt-3 text-xs text-muted-foreground">Choose the target enlargement before processing. Higher values increase detail synthesis and processing time.</p>
                            </div>
                          )}

                          {(tool.slug === "image-compress" || tool.slug === "compress-pdf") && (
                            <div className="rounded-2xl border border-border/70 bg-background/90 p-4 min-w-0 max-w-full">
                              <div className="flex items-center gap-2">
                                <Sparkles className="h-4 w-4 text-primary" />
                                <p className="text-sm font-semibold text-foreground">Compression preset</p>
                              </div>
                              <div className="mt-3 grid gap-2 md:grid-cols-3">
                                {compressionPresets.map((preset) => (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => setCompressQuality(preset.quality)}
                                    className={`min-w-0 break-words rounded-2xl border px-3 py-3 text-left transition-all ${compressQuality === preset.quality ? "border-primary bg-primary/10 shadow-sm" : "border-border/70 bg-background/70 hover:border-primary/40"}`}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold text-foreground">{preset.label}</span>
                                      {preset.id === "balanced" && (
                                        <Badge variant="outline" className="rounded-full border-primary/20 bg-primary/5 text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">
                                          Preferred
                                        </Badge>
                                      )}
                                    </div>
                                  </button>
                                ))}
                              </div>
                              <p className="mt-3 text-xs text-muted-foreground break-words leading-relaxed">{activeCompressionPreset.description}</p>
                            </div>
                          )}

                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="rounded-2xl border border-border/70 bg-card/80 p-3">
                              <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">{tool.slug === "compress-pdf" ? "Pages" : "Resolution"}</p>
                              <p className="mt-1 font-semibold text-foreground">{tool.slug === "compress-pdf" ? (totalPages ? `${totalPages} pages` : "Loading...") : imageWidth && imageHeight ? `${imageWidth} × ${imageHeight}` : "Loading..."}</p>
                            </div>
                            <div className="rounded-2xl border border-border/70 bg-card/80 p-3">
                              <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Format</p>
                              <p className="mt-1 font-semibold text-foreground">{imageFormat || (tool.slug === "compress-pdf" ? "PDF" : "Unknown")}</p>
                            </div>
                            <div className="rounded-2xl border border-border/70 bg-card/80 p-3">
                              <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">{tool.slug === "compress-pdf" ? "Document size" : "Megapixels"}</p>
                              <p className="mt-1 font-semibold text-foreground">{tool.slug === "compress-pdf" ? formatBytes(files[0].size) : imageWidth && imageHeight ? `${((imageWidth * imageHeight) / 1_000_000).toFixed(2)} MP` : "Loading..."}</p>
                            </div>
                            <div className="rounded-2xl border border-border/70 bg-card/80 p-3">
                              <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">File size</p>
                              <p className="mt-1 font-semibold text-foreground">{formatBytes(files[0].size)}</p>
                            </div>
                          </div>

                          {tool.slug === "image-upscale" && upscalePreviewStats && (
                            <div className="rounded-3xl border border-primary/20 bg-primary/5 p-4">
                              <div className="mb-3 flex items-center gap-2">
                                <Zap className="h-4 w-4 text-primary" />
                                <p className="text-sm font-semibold text-foreground">Estimated output</p>
                              </div>
                              <div className="grid gap-3 md:grid-cols-2">
                                <div className="rounded-2xl border border-border/70 bg-background/80 p-3">
                                  <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Output resolution</p>
                                  <p className="mt-1 font-semibold text-foreground">{upscalePreviewStats.outputWidth} × {upscalePreviewStats.outputHeight}</p>
                                </div>
                                <div className="rounded-2xl border border-border/70 bg-background/80 p-3">
                                  <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Estimated megapixels</p>
                                  <p className="mt-1 font-semibold text-foreground">{upscalePreviewStats.outputMegapixels.toFixed(2)} MP</p>
                                </div>
                                <div className="rounded-2xl border border-border/70 bg-background/80 p-3">
                                  <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Approx. output size</p>
                                  <p className="mt-1 font-semibold text-foreground">{formatBytes(upscalePreviewStats.approximateOutputSize)}</p>
                                </div>
                                <div className="rounded-2xl border border-border/70 bg-background/80 p-3">
                                  <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Estimated time</p>
                                  <p className="mt-1 font-semibold text-foreground">~{upscalePreviewStats.estimatedProcessingTimeSeconds}s</p>
                                </div>
                              </div>
                              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                                AI upscaling improves resolution and perceived quality, but it cannot recreate details that do not exist in the original image.
                              </p>
                            </div>
                          )}
                        </div>
                      </div>

                      {tool.slug === "image-upscale" && upscalePreviewStats && (
                        <div className="mt-6 grid gap-4 lg:grid-cols-2">
                          <div className="rounded-3xl border border-border/70 bg-card/80 p-4">
                            <div className="mb-3 flex items-center gap-2">
                              <Badge variant="outline" className="rounded-full border-border/70">Original</Badge>
                              <p className="text-sm font-semibold text-foreground">Source image metrics</p>
                            </div>
                            <div className="space-y-2 text-sm">
                              <div className="flex items-center justify-between rounded-2xl bg-background/80 px-3 py-2">
                                <span className="text-muted-foreground">Resolution</span>
                                <span className="font-medium text-foreground">{upscalePreviewStats.originalWidth} × {upscalePreviewStats.originalHeight}</span>
                              </div>
                              <div className="flex items-center justify-between rounded-2xl bg-background/80 px-3 py-2">
                                <span className="text-muted-foreground">Megapixels</span>
                                <span className="font-medium text-foreground">{upscalePreviewStats.originalMegapixels.toFixed(2)} MP</span>
                              </div>
                              <div className="flex items-center justify-between rounded-2xl bg-background/80 px-3 py-2">
                                <span className="text-muted-foreground">File size</span>
                                <span className="font-medium text-foreground">{formatBytes(files[0].size)}</span>
                              </div>
                              <div className="flex items-center justify-between rounded-2xl bg-background/80 px-3 py-2">
                                <span className="text-muted-foreground">Format</span>
                                <span className="font-medium text-foreground">{imageFormat || "Unknown"}</span>
                              </div>
                            </div>
                          </div>

                          <div className="rounded-3xl border border-primary/20 bg-primary/5 p-4">
                            <div className="mb-3 flex items-center gap-2">
                              <Badge variant="secondary" className="rounded-full border-primary/20 bg-primary/10 text-primary">Upscaled</Badge>
                              <p className="text-sm font-semibold text-foreground">Estimated output metrics</p>
                            </div>
                            <div className="space-y-2 text-sm">
                              <div className="flex items-center justify-between rounded-2xl bg-background/80 px-3 py-2">
                                <span className="text-muted-foreground">Resolution</span>
                                <span className="font-medium text-foreground">{upscalePreviewStats.outputWidth} × {upscalePreviewStats.outputHeight}</span>
                              </div>
                              <div className="flex items-center justify-between rounded-2xl bg-background/80 px-3 py-2">
                                <span className="text-muted-foreground">Megapixels</span>
                                <span className="font-medium text-foreground">{upscalePreviewStats.outputMegapixels.toFixed(2)} MP</span>
                              </div>
                              <div className="flex items-center justify-between rounded-2xl bg-background/80 px-3 py-2">
                                <span className="text-muted-foreground">Approx. output size</span>
                                <span className="font-medium text-foreground">{formatBytes(upscalePreviewStats.approximateOutputSize)}</span>
                              </div>
                              <div className="flex items-center justify-between rounded-2xl bg-background/80 px-3 py-2">
                                <span className="text-muted-foreground">Estimated time</span>
                                <span className="font-medium text-foreground">~{upscalePreviewStats.estimatedProcessingTimeSeconds}s</span>
                              </div>
                            </div>
                            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                              Final file size can vary depending on image content, color depth, and compression settings.
                            </p>
                          </div>
                        </div>
                      )}

                      {(tool.slug === "image-compress" || tool.slug === "compress-pdf") && compressionEstimate && (
                        <div className="rounded-3xl border border-primary/20 bg-primary/5 p-4">
                          <div className="mb-3 flex items-center gap-2">
                            <Zap className="h-4 w-4 text-primary" />
                            <p className="text-sm font-semibold text-foreground">Original vs estimated output</p>
                          </div>
                          <div className="grid gap-3 md:grid-cols-2">
                            <div className="rounded-2xl border border-border/70 bg-background/80 p-3">
                              <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Original</p>
                              <p className="mt-1 font-semibold text-foreground">{formatBytes(compressionEstimate.originalSize)}</p>
                            </div>
                            <div className="rounded-2xl border border-border/70 bg-background/80 p-3">
                              <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Estimated output</p>
                              <p className="mt-1 font-semibold text-foreground">{formatBytes(compressionEstimate.estimatedSize)}</p>
                            </div>
                          </div>
                          <div className="mt-3 flex items-center justify-between rounded-2xl bg-background/80 px-3 py-2 text-sm">
                            <span className="text-muted-foreground">Estimated savings</span>
                            <span className="font-semibold text-foreground">{compressionEstimate.savedPercent}% smaller</span>
                          </div>
                          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                            Final output size may shift slightly depending on file content, color depth, and the way the source is encoded.
                          </p>
                        </div>
                      )}

                      <div className="mt-6 flex gap-3">
                        <Button variant="outline" onClick={() => {
                          setFiles([]);
                          setImageFormat(null);
                          if (imagePreviewUrl) {
                            URL.revokeObjectURL(imagePreviewUrl);
                          }
                          setImagePreviewUrl(null);
                          setImageWidth(null);
                          setImageHeight(null);
                          setStatus('idle');
                          setDownloadUrl(null);
                          setDownloadShortName(null);
                        }} className="rounded-xl h-12">
                          Reset
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="mt-8">
                    <Button
                      onClick={handleProcess}
                      className="w-full rounded-xl h-12 text-lg shadow-md shadow-primary/20"
                      disabled={!canProcess || (tool.slug === "image-converter" && isProcessing)}
                    >
                      {buttonLabel}
                    </Button>
                  </div>
                  {errorMessage && (
                    <p role="alert" className="mt-4 text-sm text-destructive">
                      {errorMessage}
                      {markdownEmpty && <> <Link className="underline" href={getToolPath("ocr-pdf")}>Open OCR PDF</Link></>}
                      {tool.slug === "pdf-to-markdown" && /password-protected/i.test(errorMessage) && <> <Link className="underline" href={getToolPath("unlock-pdf")}>Open Unlock PDF</Link></>}
                      {tool.slug === "pdf-to-markdown" && /damaged or is not a valid PDF/i.test(errorMessage) && <> If this is an image-only scan, try <Link className="underline" href={getToolPath("ocr-pdf")}>OCR PDF</Link>.</>}
                      {tool.slug === "pdf-to-markdown" && skippedImageCount > 0 && <> {extractedImageCount} images extracted. {skippedImageCount} could not be extracted.</>}
                    </p>
                  )}
                </div>

                <div className={showCompactUploadLayout ? "w-full h-fit shrink-0 min-w-0 max-w-full rounded-2xl border border-border/70 bg-background/90 p-6 shadow-sm xl:sticky xl:top-6" : "w-full md:w-80 h-fit shrink-0 min-w-0 max-w-full rounded-2xl border border-border/70 bg-background/90 p-6 shadow-sm"}>
                  <div className="mb-6 flex items-center gap-2 border-b border-border/70 pb-4 font-semibold text-foreground">
                    <Settings2 className="h-5 w-5 text-primary" />
                    Tool options
                  </div>

                  <div className="space-y-5 min-w-0 max-w-full">
                    {(tool.slug === "merge-pdf" || tool.slug === "jpg-to-pdf") && (
                      <div className="rounded-2xl border border-border/70 bg-card/80 p-4">
                        <p className="text-sm font-medium text-foreground">Upload order</p>
                        <p className="mt-1 text-sm text-muted-foreground">Drag files into the order you want before processing.</p>
                        <div className="mt-4 rounded-xl border border-dashed border-border/70 bg-background/80 px-3 py-2 text-sm text-muted-foreground">
                          {files.length} file{files.length === 1 ? "" : "s"} selected
                        </div>
                      </div>
                    )}

                    {tool.slug === "split-pdf" && (
                      <div className="rounded-2xl border border-border/70 bg-card/80 p-4">
                        <label className="mb-2 block text-sm font-medium text-foreground">Page ranges</label>
                        <input
                          value={pageRange}
                          onChange={(e) => { setPageRange(e.target.value); setPageRangeError(null); }}
                          placeholder="e.g. 1-3,5,7-9"
                          className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          aria-label="Page ranges"
                        />
                        {pageRangeError ? (
                          <p className="mt-2 text-sm text-destructive">{pageRangeError}</p>
                        ) : (
                          <p className="mt-2 text-xs text-muted-foreground">Enter pages or ranges to keep in the split output.</p>
                        )}
                      </div>
                    )}

                    {(tool.slug === "protect-pdf" || tool.slug === "unlock-pdf") && (
                      <div className="rounded-2xl border border-border/70 bg-card/80 p-4">
                        <label className="mb-2 block text-sm font-medium text-foreground">Password</label>
                        <input
                          type="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          minLength={tool.slug === "protect-pdf" ? 6 : undefined}
                          maxLength={127}
                          placeholder={tool.slug === "protect-pdf" ? "At least 6 characters" : "Enter the current password"}
                          className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          aria-label="PDF password"
                        />
                        {tool.slug === "protect-pdf" ? (
                          <p className="mt-2 text-xs text-muted-foreground">
                            {passwordCharacterCount > 0 ? `Strength: ${passwordStrength}. ` : ""}
                            Use at least 6 characters; longer, unique passwords are safer.
                            {passwordByteLength > 127 ? " Passwords must be 127 UTF-8 bytes or fewer." : ""}
                          </p>
                        ) : (
                          <p className="mt-2 text-xs text-muted-foreground">
                            Passwords can contain Unicode characters and must be 127 UTF-8 bytes or fewer.
                          </p>
                        )}
                      </div>
                    )}

                    {tool.slug === "watermark-pdf" && (
                      <div className="space-y-4 rounded-2xl border border-border/70 bg-card/80 p-4">
                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">Watermark text</label>
                          <input
                            value={watermarkText}
                            onChange={(e) => setWatermarkText(e.target.value)}
                            placeholder="Enter watermark text"
                            maxLength={100}
                            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                            aria-label="Watermark text"
                          />
                          {!watermarkLogo && !watermarkText.trim() && (
                            <p role="alert" className="mt-2 text-sm text-destructive">Enter the watermark text.</p>
                          )}
                        </div>
                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">Logo</label>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={(e) => setWatermarkLogo(e.target.files?.[0] || null)}
                            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground file:mr-3 file:rounded-full file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary-foreground"
                          />
                        </div>
                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">Position</label>
                          <select
                            value={watermarkPosition}
                            onChange={(e) => setWatermarkPosition(e.target.value)}
                            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          >
                            <option value="top-left">Top left</option>
                            <option value="top-center">Top center</option>
                            <option value="top-right">Top right</option>
                            <option value="center-left">Center left</option>
                            <option value="center">Center</option>
                            <option value="center-right">Center right</option>
                            <option value="bottom-left">Bottom left</option>
                            <option value="bottom-center">Bottom center</option>
                            <option value="bottom-right">Bottom right</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">
                            Rotation: {watermarkRotation}°
                          </label>
                          <input
                            type="range"
                            min="-180"
                            max="180"
                            step="5"
                            value={watermarkRotation}
                            onChange={(e) => setWatermarkRotation(Math.max(-180, Math.min(180, Number(e.target.value))))}
                            className="w-full"
                            aria-label="Watermark rotation"
                          />
                        </div>
                      </div>
                    )}

                    {tool.slug === "add-page-numbers" && (
                      <div className="space-y-4 rounded-2xl border border-border/70 bg-card/80 p-4">
                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">Starting number</label>
                          <input
                            type="number"
                            min="1"
                            value={pageNumberStart}
                            onChange={(e) => setPageNumberStart(e.target.value)}
                            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                            aria-label="Starting page number"
                          />
                        </div>
                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">Position</label>
                          <select
                            value={pageNumberPosition}
                            onChange={(e) => setPageNumberPosition(e.target.value)}
                            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          >
                            <option value="top-left">Top left</option>
                            <option value="top-right">Top right</option>
                            <option value="bottom-left">Bottom left</option>
                            <option value="bottom-right">Bottom right</option>
                          </select>
                        </div>
                      </div>
                    )}

                    {tool.slug === "image-converter" && (
                      <div className="space-y-3 rounded-2xl border border-border/70 bg-card/80 p-4">
                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">Output format</label>
                          <select value={outputFormat} onChange={(e) => setOutputFormat(e.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30">
                            {SUPPORTED_OUTPUT.map((fmt) => (
                              <option key={fmt} value={fmt}>{fmt.toUpperCase()}</option>
                            ))}
                          </select>
                        </div>
                        {outputFormat === "svg" && (
                          <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
                            <p className="text-sm font-medium text-foreground">SVG export mode</p>
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              <button
                                type="button"
                                onClick={() => setSvgMode("embed")}
                                className={`rounded-xl border px-3 py-2 text-left text-sm transition-all ${svgMode === "embed" ? "border-primary bg-primary/10 shadow-sm" : "border-border/70 bg-background/70 hover:border-primary/40"}`}
                              >
                                <span className="block font-semibold text-foreground">Embed image</span>
                                <span className="mt-1 block text-xs text-muted-foreground">Default and recommended. Works for photos and preserves the raster image inside SVG.</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setSvgMode("trace")}
                                className={`rounded-xl border px-3 py-2 text-left text-sm transition-all ${svgMode === "trace" ? "border-primary bg-primary/10 shadow-sm" : "border-border/70 bg-background/70 hover:border-primary/40"}`}
                              >
                                <span className="block font-semibold text-foreground">Trace to vector paths</span>
                                <span className="mt-1 block text-xs text-muted-foreground">Best for simple logos or line art. Photos may look poor, which is expected.</span>
                              </button>
                            </div>
                          </div>
                        )}
                        <p className="text-xs text-muted-foreground">Choose the output file format before conversion.</p>
                      </div>
                    )}

                    {tool.slug === "image-resize" && (
                      <div className="space-y-4 rounded-2xl border border-border/70 bg-card/80 p-4">
                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">Presets</label>
                          <select
                            value={resizePreset}
                            onChange={(e) => {
                              setResizePreset(e.target.value);
                              const preset = resizePresetOptions.find((option) => option.value === e.target.value);
                              if (preset) {
                                setResizeWidth(String(preset.width));
                                setResizeHeight(String(preset.height));
                              }
                            }}
                            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          >
                            <option value="">Custom size</option>
                            {resizePresetOptions.map((preset) => (
                              <option key={preset.value} value={preset.value}>{preset.label}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">Mode</label>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setResizeMode("pixels")}
                              className={`rounded-xl border px-3 py-2 text-sm ${resizeMode === "pixels" ? "border-primary bg-primary/10 text-primary" : "border-border/70 bg-background/70 text-foreground"}`}
                            >
                              Pixels
                            </button>
                            <button
                              type="button"
                              onClick={() => setResizeMode("percent")}
                              className={`rounded-xl border px-3 py-2 text-sm ${resizeMode === "percent" ? "border-primary bg-primary/10 text-primary" : "border-border/70 bg-background/70 text-foreground"}`}
                            >
                              Percentage
                            </button>
                          </div>
                        </div>

                        {resizeMode === "pixels" ? (
                          <>
                            <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
                              <div>
                                <label className="mb-2 block text-sm font-medium text-foreground">Width</label>
                                <input
                                  value={resizeWidth}
                                  onChange={(e) => {
                                    const next = e.target.value;
                                    setResizeWidth(next);
                                    if (resizeAspectLocked && imageWidth && imageHeight && next !== "") {
                                      const widthNumber = Number(next);
                                      if (Number.isFinite(widthNumber) && widthNumber > 0) {
                                        const aspect = imageWidth / imageHeight;
                                        setResizeHeight(String(Math.max(1, Math.round(widthNumber / aspect))));
                                      }
                                    }
                                  }}
                                  placeholder="Width"
                                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                                  type="number"
                                  min={1}
                                />
                              </div>

                              <button
                                type="button"
                                onClick={() => setResizeAspectLocked((prev) => !prev)}
                                className="rounded-xl border border-border/70 bg-background/80 p-2 text-muted-foreground transition hover:text-foreground"
                                aria-label={resizeAspectLocked ? "Unlock aspect ratio" : "Lock aspect ratio"}
                                title={resizeAspectLocked ? "Aspect ratio locked" : "Aspect ratio unlocked"}
                              >
                                {resizeAspectLocked ? "🔒" : "🔓"}
                              </button>

                              <div>
                                <label className="mb-2 block text-sm font-medium text-foreground">Height</label>
                                <input
                                  value={resizeHeight}
                                  onChange={(e) => {
                                    const next = e.target.value;
                                    setResizeHeight(next);
                                    if (resizeAspectLocked && imageWidth && imageHeight && next !== "") {
                                      const heightNumber = Number(next);
                                      if (Number.isFinite(heightNumber) && heightNumber > 0) {
                                        const aspect = imageWidth / imageHeight;
                                        setResizeWidth(String(Math.max(1, Math.round(heightNumber * aspect))));
                                      }
                                    }
                                  }}
                                  placeholder="Height"
                                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                                  type="number"
                                  min={1}
                                />
                              </div>
                            </div>
                          </>
                        ) : (
                          <div>
                            <label className="mb-2 block text-sm font-medium text-foreground">Scale percentage</label>
                            <div className="flex items-center gap-3">
                              <input
                                type="range"
                                min={1}
                                max={400}
                                step={1}
                                value={resizePercent}
                                onChange={(e) => setResizePercent(Number(e.target.value))}
                                className="w-full accent-primary"
                              />
                              <input
                                type="number"
                                min={1}
                                max={400}
                                step={1}
                                value={resizePercent}
                                onChange={(e) => setResizePercent(Math.max(1, Math.min(400, Number(e.target.value) || 1)))}
                                className="w-20 rounded-xl border border-border bg-background px-2 py-2 text-sm text-foreground"
                              />
                              <span className="text-sm text-muted-foreground">%</span>
                            </div>
                          </div>
                        )}

                        <label className="flex items-center gap-2 text-sm text-foreground">
                          <input
                            type="checkbox"
                            checked={preventUpscaling}
                            onChange={(e) => setPreventUpscaling(e.target.checked)}
                            className="h-4 w-4 rounded border-border text-primary"
                          />
                          Don’t enlarge if smaller than original
                        </label>

                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">Output format</label>
                          <select
                            value={resizeOutputFormat}
                            onChange={(e) => setResizeOutputFormat(e.target.value as "original" | "jpg" | "png" | "webp")}
                            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          >
                            <option value="original">Keep original format</option>
                            <option value="jpg">JPG</option>
                            <option value="png">PNG</option>
                            <option value="webp">WebP</option>
                          </select>
                        </div>

                        {(resizeOutputFormat === "jpg" || resizeOutputFormat === "webp") && (
                          <div>
                            <div className="mb-2 flex items-center justify-between text-sm font-medium text-foreground">
                              <span>Quality</span>
                              <span>{resizeQuality}%</span>
                            </div>
                            <input
                              type="range"
                              min={10}
                              max={100}
                              step={1}
                              value={resizeQuality}
                              onChange={(e) => setResizeQuality(Number(e.target.value))}
                              className="w-full accent-primary"
                            />
                          </div>
                        )}

                        {resizePreviewStats && files[0] && (
                          <div className="rounded-2xl border border-primary/20 bg-primary/5 p-3">
                            <p className="text-xs uppercase tracking-[0.2em] text-primary">Live preview</p>
                            <p className="mt-2 text-sm font-semibold text-foreground">
                              New size: {resizePreviewStats.width} × {resizePreviewStats.height} px
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              Estimated output: {formatBytes(resizePreviewStats.approximateOutputSize)}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {tool.slug === "image-upscale" && (
                      <div className="space-y-4 rounded-2xl border border-border/70 bg-card/80 p-4">
                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">Width</label>
                          <input
                            value={upscaleWidth}
                            onChange={(e) => setUpscaleWidth(e.target.value)}
                            placeholder="Optional width"
                            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                            aria-label="Image width"
                            type="number"
                            min={1}
                          />
                        </div>
                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">Height</label>
                          <input
                            value={upscaleHeight}
                            onChange={(e) => setUpscaleHeight(e.target.value)}
                            placeholder="Optional height"
                            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                            aria-label="Image height"
                            type="number"
                            min={1}
                          />
                        </div>
                        <div>
                          <label className="mb-2 block text-sm font-medium text-foreground">Scale factor</label>
                          <div className="grid gap-2 sm:grid-cols-3">
                            {[2, 4, 8].map((value) => (
                              <button
                                key={value}
                                type="button"
                                onClick={() => setUpscaleFactor(value)}
                                className={`rounded-2xl border px-3 py-3 text-left transition-all ${upscaleFactor === value ? "border-primary bg-primary/10 shadow-sm" : "border-border/70 bg-background/70 hover:border-primary/40"}`}
                              >
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold text-foreground">{value}×</span>
                                  {value === 4 && (
                                    <Badge variant="outline" className="rounded-full border-primary/20 bg-primary/5 text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">
                                      Recommended
                                    </Badge>
                                  )}
                                </div>
                              </button>
                            ))}
                          </div>
                          <p className="mt-2 text-xs text-muted-foreground">4× is recommended for a balanced quality boost.</p>
                        </div>
                      </div>
                    )}

                    {(tool.slug === "organize-pdf" || tool.slug === "edit-pdf" || tool.slug === "delete-pages" || tool.slug === "extract-pages") && (
                      <div className="rounded-2xl border border-border/70 bg-card/80 p-4">
                        <p className="text-sm font-medium text-foreground">Selection summary</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {selectedPageCount > 0
                            ? `${selectedPageCount} page${selectedPageCount === 1 ? "" : "s"} selected`
                            : "Select pages in the preview grid to enable page actions."}
                        </p>
                        <div className="mt-4 grid gap-2 text-sm text-muted-foreground">
                          <div className="flex items-center justify-between rounded-xl bg-background px-3 py-2">
                            <span>Pages loaded</span>
                            <span className="font-medium text-foreground">{pdfPages.length}</span>
                          </div>
                          <div className="flex items-center justify-between rounded-xl bg-background px-3 py-2">
                            <span>Zoom level</span>
                            <span className="font-medium text-foreground">{thumbnailZoom}%</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {tool.slug === "ocr-image-to-text" && (
                      <div className="rounded-2xl border border-border/70 bg-card/80 p-4">
                        <p className="text-sm font-medium text-foreground">OCR output</p>
                        <p className="mt-1 text-sm text-muted-foreground">Text extraction starts after you process the uploaded file.</p>
                      </div>
                    )}

                    {![
                      "merge-pdf",
                      "jpg-to-pdf",
                      "split-pdf",
                      "protect-pdf",
                      "unlock-pdf",
                      "watermark-pdf",
                      "add-page-numbers",
                      "image-converter",
                      "image-resize",
                      "image-compress",
                      "image-upscale",
                      "organize-pdf",
                      "delete-pages",
                      "extract-pages",
                      "ocr-image-to-text",
                    ].includes(tool.slug) && (
                      <div className="rounded-2xl border border-border/70 bg-card/80 p-4">
                        <p className="text-sm font-medium text-foreground">Ready to process</p>
                        <p className="mt-1 text-sm text-muted-foreground">Upload your file and review the built-in processing settings before downloading the result.</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {status === "processing" && (
              <div className="py-20 animate-in fade-in duration-500 max-w-2xl mx-auto">
                <div className="rounded-3xl border border-border/70 bg-background/90 p-8 shadow-sm">
                  <div className="flex items-center justify-center mb-8">
                    <div className="rounded-2xl bg-primary/10 p-4 text-primary">
                      <Icon name={tool.icon} className="w-10 h-10 animate-pulse" />
                    </div>
                  </div>
                  <h3 className="text-2xl font-bold mb-3 text-center">Processing your file...</h3>
                  <p aria-live="polite" className="text-center text-muted-foreground mb-6">{progressStage}</p>
                  {tool.slug === "pdf-to-markdown" && markdownNoTextWarning && (
                    <p role="status" className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-center">
                      No text found. This PDF may be scanned or image-only. Run it through the <Link className="underline" href={getToolPath("ocr-pdf")}>OCR PDF tool</Link> first.
                    </p>
                  )}
                  <Progress aria-label="Conversion progress" value={progress} className="h-3 mb-4" />
                  <p className="text-center text-sm font-medium text-muted-foreground">{progress}% complete</p>
                  {tool.slug === "image-converter" && imageBatchItems.length > 0 && (
                    <div className="mt-6 space-y-2" aria-live="polite">
                      {imageBatchItems.map((item, index) => (
                        <div key={`${item.file.name}-${index}`} className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/80 px-3 py-2">
                          <span className="truncate text-sm text-foreground" title={item.file.name}>{item.file.name}</span>
                          <span className={`shrink-0 text-xs font-medium ${item.status === "converting" || item.status === "preparing" ? "text-primary" : "text-muted-foreground"}`}>
                            {item.status === "preparing" ? "Preparing" : item.status === "converting" ? "Converting..." : item.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-6 grid gap-3 sm:grid-cols-3">
                    {[
                      tool.slug === "compress-pdf" ? "Analyzing document" : "Preparing source",
                      tool.slug === "compress-pdf" ? "Reducing file size" : "Applying compression",
                      "Finalizing download",
                    ].map((step, index) => {
                      const isActive = progress < 35 ? index === 0 : progress < 75 ? index === 1 : index === 2;
                      const isComplete = index < (progress < 35 ? 0 : progress < 75 ? 1 : 2);
                      return (
                        <div key={step} className={`rounded-2xl border px-3 py-3 text-sm ${isComplete || isActive ? "border-primary/30 bg-primary/10 text-foreground" : "border-border/70 bg-background/70 text-muted-foreground"}`}>
                          <div className="font-semibold">{step}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {status === "success" && (() => {
              if (tool.slug === "ocr-image-to-text") {
                return (
                  <div className="py-12 animate-in zoom-in-95 duration-500 max-w-xl mx-auto">
                    <div className="space-y-4">
                      <h3 className="text-2xl font-bold mb-2">Extracted Text</h3>
                      <p className="text-sm text-muted-foreground">Editable OCR output. Review and edit as needed.</p>
                      <textarea
                        value={ocrText}
                        onChange={(e) => setOcrText(e.target.value)}
                        className="w-full h-72 p-4 border border-border rounded-lg bg-background text-sm"
                      />
                      <div className="flex gap-3">
                        <Button onClick={async () => { await navigator.clipboard.writeText(ocrText || ""); }} className="flex-1">Copy Text</Button>
                        <Button onClick={() => {
                          const blob = new Blob([ocrText || ""], { type: 'text/plain' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = downloadFileName;
                          a.click();
                          URL.revokeObjectURL(url);
                        }}>Download TXT</Button>
                        <Button onClick={() => {
                          const blob = new Blob([ocrText || ""], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = downloadFileName.replace(/\.txt$/, '.docx');
                          a.click();
                          URL.revokeObjectURL(url);
                        }}>Download DOCX</Button>
                        <Button variant="outline" onClick={() => { setOcrText(""); setFiles([]); setStatus('idle'); setDownloadUrl(null); setDownloadShortName(null); }}>Clear</Button>
                      </div>
                    </div>
                  </div>
                );
              }

              if (tool.slug === "image-converter" && files.length > 1) {
                return (
                  <div className="py-12 animate-in zoom-in-95 duration-500 max-w-xl mx-auto">
                    <div className="rounded-3xl border border-border/70 bg-background/90 p-8 shadow-sm">
                      <div className="flex items-center justify-center mb-6">
                        <div className="rounded-2xl bg-primary/10 p-4 text-primary">
                          <Download className="w-8 h-8" />
                        </div>
                      </div>
                      <h3 className="text-2xl font-bold mb-3 text-center">Batch conversion complete</h3>
                      <p className="text-center text-muted-foreground mb-3">
                        {imageBatchEntryCount} of {files.length} files converted.
                      </p>
                      {errorMessage && (
                        <p role="status" className="mb-6 text-center text-sm text-destructive">
                          {errorMessage}
                        </p>
                      )}
                      <div className="mb-8 rounded-2xl border border-border/70 bg-card/80 p-4">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-sm font-medium text-foreground">Download everything</span>
                          <Button size="sm" className="rounded-full" asChild disabled={!downloadUrl}>
                            <a href={downloadUrl ?? "#"} download={downloadFileName}>
                              {downloadFileName.endsWith(".zip") ? "Download All (.zip)" : "Download Image"}
                            </a>
                          </Button>
                        </div>
                      </div>
                      <div className="space-y-3">
                        {imageBatchItems.filter((item) => item.status === "done" || item.status === "failed").map((item, index) => (
                          <div key={`${item.file.name}-${index}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card/80 p-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-foreground" title={item.file.name}>{item.file.name}</p>
                              <p className={`text-xs ${item.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
                                {item.status === "failed" ? item.error : item.outputName}
                              </p>
                            </div>
                            {item.status === "done" && <Button variant="outline" size="sm" className="rounded-full" onClick={() => item.blob && item.outputName && triggerFileDownload(item.blob, item.outputName)}>
                              Download
                            </Button>}
                          </div>
                        ))}
                      </div>
                      <Button variant="ghost" onClick={() => { setStatus("idle"); setFiles([]); setDownloadUrl(null); setImageBatchItems([]); setDownloadShortName(null); }} className="mt-6 text-muted-foreground">
                        Start Over
                      </Button>
                    </div>
                  </div>
                );
              }

              if (tool.slug === "image-compress" || tool.slug === "compress-pdf") {
                return (
                  <div className="py-12 animate-in zoom-in-95 duration-500 max-w-xl mx-auto">
                    <div className="rounded-3xl border border-border/70 bg-background/90 p-8 shadow-sm">
                      <div className="flex items-center justify-center mb-6">
                        <div className="rounded-2xl bg-primary/10 p-4 text-primary">
                          <Download className="w-8 h-8" />
                        </div>
                      </div>
                      <h3 className="text-2xl font-bold mb-3 text-center">Compression complete</h3>
                      <p className="text-center text-muted-foreground mb-8">Your file is ready to download with the estimated savings applied.</p>
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="rounded-2xl border border-border/70 bg-card/80 p-4">
                          <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Original size</p>
                          <p className="mt-2 text-xl font-semibold text-foreground">{formatBytes(files[0]?.size || 0)}</p>
                        </div>
                        <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4">
                          <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Compressed size</p>
                          <p className="mt-2 text-xl font-semibold text-foreground">{formatBytes(downloadSizeBytes || files[0]?.size || 0)}</p>
                        </div>
                      </div>
                      <div className="mt-6 grid gap-3 sm:grid-cols-2">
                        <div className="rounded-2xl border border-border/70 bg-card/80 p-4 text-sm text-muted-foreground">
                          <div className="flex items-center justify-between">
                            <span>Estimated savings</span>
                            <span className="font-semibold text-foreground">{compressionEstimate?.savedPercent ?? 0}%</span>
                          </div>
                        </div>
                        <div className="rounded-2xl border border-border/70 bg-card/80 p-4 text-sm text-muted-foreground">
                          <div className="flex items-center justify-between">
                            <span>Processing time</span>
                            <span className="font-semibold text-foreground">{processingTimeMs ? `${Math.max(1, Math.round(processingTimeMs / 1000))}s` : "Instant"}</span>
                          </div>
                        </div>
                      </div>
                      <Button
                        size="lg"
                        className="mt-8 w-full rounded-2xl h-14 text-lg shadow-xl shadow-primary/20 hover:-translate-y-1 transition-transform"
                        asChild
                        disabled={!downloadUrl}
                      >
                        <a href={downloadUrl ?? "#"} download={downloadFileName}>
                          Download Compressed File
                        </a>
                      </Button>
                      <Button variant="ghost" onClick={() => { setStatus("idle"); setFiles([]); setDownloadUrl(null); setDownloadSizeBytes(null); setProcessingTimeMs(null); setDownloadShortName(null); }} className="mt-4 text-muted-foreground">
                        Start Over
                      </Button>
                    </div>
                  </div>
                );
              }

              if (tool.slug === "pdf-to-markdown") {
                return (
                  <div className="py-12 animate-in zoom-in-95 duration-500 max-w-4xl mx-auto">
                    <div className="rounded-3xl border border-border/70 bg-background/90 p-8 shadow-sm">
                      <div className="flex items-center justify-center mb-6">
                        <div className="rounded-2xl bg-primary/10 p-4 text-primary">
                          <Download className="w-8 h-8" />
                        </div>
                      </div>
                      <h3 className="text-2xl font-bold mb-4 text-center">Markdown conversion complete</h3>
                      <p className="text-center text-muted-foreground mb-6">
                        {!markdownTextFound
                          ? <>No text found. This PDF may be scanned or image-only. Run it through the <Link className="underline" href={getToolPath("ocr-pdf")}>OCR PDF tool</Link> first. Only images were found. The ZIP contains {extractedImageCount} image{extractedImageCount === 1 ? "" : "s"}; no text was extracted.</>
                          : extractedImageCount > 0
                            ? `Markdown and ${extractedImageCount} image${extractedImageCount === 1 ? "" : "s"} are ready. The ZIP contains the Markdown file and an images/ folder.`
                            : "Your PDF has been converted to Markdown and is ready to download or copy."}
                      </p>
                      {skippedImageCount > 0 && (
                        <p role="status" className="mb-6 text-center text-sm text-muted-foreground">
                          {extractedImageCount} images extracted. {skippedImageCount} could not be extracted.
                        </p>
                      )}

                      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
                        <label className="flex items-center gap-2">
                          <Checkbox
                            checked={includeImageReferences}
                            onCheckedChange={(checked) => setIncludeImageReferences(checked === true)}
                            disabled={extractedImageCount === 0}
                            aria-label="Include image references"
                          />
                          <span>Include image references</span>
                        </label>
                        {extractedImageCount > 0 && (
                          <span className="text-muted-foreground">Images are only included in the ZIP download.</span>
                        )}
                        <label className="flex items-center gap-2">
                          <Checkbox
                            checked={addPageMarkers}
                            onCheckedChange={(checked) => setAddPageMarkers(checked === true)}
                            aria-label="Add page markers"
                          />
                          <span>Add page markers</span>
                        </label>
                      </div>

                      <div className="mb-6 rounded-3xl border border-border/70 bg-card/80 p-4">
                        <textarea
                          readOnly
                          value={markdownResult}
                          aria-label="Markdown conversion result"
                          className="min-h-[320px] w-full rounded-3xl border border-border bg-background p-4 text-sm leading-relaxed text-foreground"
                        />
                      </div>

                      <div className="grid gap-3 sm:grid-cols-3">
                          <Button size="lg" className="w-full rounded-2xl h-14 text-lg shadow-xl shadow-primary/20 hover:-translate-y-1 transition-transform" asChild disabled={!downloadUrl}>
                            <a href={downloadUrl ?? "#"} download={downloadFileName}>
                              {extractedImageCount > 0 ? "Download ZIP" : "Download Markdown"}
                            </a>
                          </Button>
                          <Button
                            variant="outline"
                            size="lg"
                            className="w-full rounded-2xl h-14 text-lg"
                            onClick={copyMarkdown}
                            disabled={!markdownResult}
                            aria-label="Copy Markdown"
                          >
                            {markdownCopied ? "Copied" : "Copy Markdown"}
                          </Button>
                          <span aria-live="polite" className="sr-only">{markdownCopied ? "Markdown copied to clipboard." : ""}</span>
                          <Button variant="outline" size="lg" className="w-full rounded-2xl h-14 text-lg" onClick={() => {
                            setStatus("idle");
                            setFiles([]);
                            setDownloadUrl(null);
                            setMarkdownResult("");
                            setMarkdownPages([]);
                            setMarkdownImages([]);
                            setMarkdownTextFound(false);
                            setMarkdownEmpty(false);
                            setDownloadShortName(null);
                          }}>
                          Start Over
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <div className="py-12 animate-in zoom-in-95 duration-500 max-w-xl mx-auto">
                  <div className="py-12 text-center">
                    <div className="w-24 h-24 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-8 shadow-inner">
                      <Download className="w-12 h-12" />
                    </div>
                    <h3 className="text-3xl font-bold mb-4 text-foreground">Task Complete!</h3>
                    <p className="text-lg text-muted-foreground mb-10">Your files have been processed successfully and are ready to download.</p>

                    <Button
                      size="lg"
                      className="w-full rounded-2xl h-16 text-lg mb-6 shadow-xl shadow-primary/20 hover:-translate-y-1 transition-transform"
                      asChild
                      disabled={!downloadUrl}
                    >
                      <a href={downloadUrl ?? "#"} download={downloadFileName}>
                        Download Processed File
                      </a>
                    </Button>

                    <Button variant="ghost" onClick={() => { setStatus("idle"); setFiles([]); setDownloadUrl(null); setDownloadShortName(null); }} className="text-muted-foreground">
                      Start Over
                    </Button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* SEO / instructional section: render near the page bottom so it appears above the footer.
          Prefer explicit per-tool SEO content; fall back to `toolContent` shape so the page
          still shows steps/features/faqs even if the API `tool` data isn't ready. */}

      {relatedTools.length > 0 && (
        <section className="border-t border-border/70 bg-background py-20">
          <div className="container mx-auto px-4 md:px-6 max-w-6xl">
            <div className="mb-10 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <div>
                <h2 className="text-3xl font-bold tracking-tight text-foreground md:text-4xl">Related tools</h2>
                <p className="mt-3 max-w-2xl text-muted-foreground">Try another tool in the same workflow family.</p>
              </div>
              <Button variant="ghost" asChild className="w-fit text-primary hover:bg-primary/10 hover:text-primary">
                <Link href="/tools">Browse all tools</Link>
              </Button>
            </div>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
              {relatedTools.map((relatedTool) => (
                <ToolCard key={relatedTool.slug} tool={relatedTool} />
              ))}
            </div>
          </div>
        </section>
      )}

        {/* Render SEO content just above related blog post / footer */}
        {
          (() => {
            const slugToUse = resolveToolSlug(rawSlug, catalogTools) || tool?.slug;
            if (!slugToUse) return null;

            const content = getToolSeoContent(slugToUse);
            return <ToolSeoSection content={content} />;
          })()
        }

      {/* Related Blog Post */}
      {blogPost && (
        <section className="py-20 bg-primary text-primary-foreground">
          <div className="container mx-auto px-4 md:px-6 max-w-4xl text-center">
            <Badge className="bg-primary-foreground/20 text-primary-foreground hover:bg-primary-foreground/30 mb-6 border-none">
              Featured Guide
            </Badge>
            <h2 className="text-3xl md:text-4xl font-bold mb-6">{blogPost.title}</h2>
            {hasDistinctBlogDescription(blogPost.title, blogPost.excerpt) && (
              <p className="text-primary-foreground/80 text-lg mb-10 max-w-2xl mx-auto">
                {blogPost.excerpt}
              </p>
            )}
            <Button variant="secondary" size="lg" asChild className="rounded-full px-8 text-primary">
              <Link href={`/blog/${blogPost.slug}`}>Read the Full Guide</Link>
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
