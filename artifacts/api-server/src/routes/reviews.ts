import { createHash } from "node:crypto";
import { Router, type IRouter, type Request } from "express";
import express from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { and, desc, eq, gte } from "drizzle-orm";
import { logger } from "../lib/logger";

const router: IRouter = Router();
router.use(express.json({ limit: "4kb" }));

const postLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({ error: "Too many review submissions. Please try again later." });
  },
});

const getLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({ error: "Too many review requests. Please try again later." });
  },
});

const SubmitReviewBody = z.object({
  name: z.string().trim().min(1).max(60),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(10).max(1000),
  turnstileToken: z.string().trim().min(1),
  website: z.string().optional(),
});

function getClientIp(req: Request) {
  return req.ip || req.socket.remoteAddress || "unknown";
}

function containsUrl(value: string) {
  return /https?:\/\/|www\./i.test(value);
}

async function verifyTurnstile(token: string, remoteIp: string) {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();

  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      logger.error("TURNSTILE_SECRET_KEY is missing in production");
      return { ok: false, configError: true };
    }

    logger.warn("TURNSTILE_SECRET_KEY is missing; allowing review in development");
    return { ok: true };
  }

  const form = new URLSearchParams({
    secret,
    response: token,
    remoteip: remoteIp,
  });

  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Turnstile verification returned ${response.status}`);
  }

  const data = await response.json() as { success?: boolean };
  return { ok: data.success === true };
}

router.post("/", postLimiter, async (req, res): Promise<void> => {
  try {
    const parsed = SubmitReviewBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid review." });
      return;
    }

    const { name, rating, comment, turnstileToken, website } = parsed.data;

    if (typeof website === "string" && website.trim().length > 0) {
      res.status(201).json({ ok: true });
      return;
    }

    if (containsUrl(name) || containsUrl(comment)) {
      res.status(400).json({ error: "Links are not allowed in reviews." });
      return;
    }

    const verification = await verifyTurnstile(turnstileToken, getClientIp(req));
    if (verification.configError) {
      res.status(500).json({ error: "Could not save review." });
      return;
    }
    if (!verification.ok) {
      res.status(400).json({ error: "Turnstile verification failed." });
      return;
    }

    const salt = process.env.REVIEW_SALT?.trim();
    if (!salt && process.env.NODE_ENV === "production") {
      logger.error("REVIEW_SALT is missing in production");
      res.status(500).json({ error: "Could not save review." });
      return;
    }

    const ipHash = createHash("sha256")
      .update(`${getClientIp(req)}${salt || "development-review-salt"}`)
      .digest("hex");

    const { db } = await import("@workspace/db");
    const { reviews } = await import("@workspace/db/schema");
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const duplicate = await db
      .select({ id: reviews.id })
      .from(reviews)
      .where(and(eq(reviews.ipHash, ipHash), eq(reviews.comment, comment), gte(reviews.createdAt, cutoff)))
      .limit(1);

    if (duplicate.length === 0) {
      await db.insert(reviews).values({
        name,
        rating,
        comment,
        approved: false,
        ipHash,
      });
    }

    res.status(201).json({
      ok: true,
      message: "Thanks! Your review will appear after moderation.",
    });
  } catch (error) {
    logger.error({ err: error }, "Could not save review");
    res.status(500).json({ error: "Could not save review." });
  }
});

router.get("/", getLimiter, async (_req, res): Promise<void> => {
  try {
    const { db } = await import("@workspace/db");
    const { reviews } = await import("@workspace/db/schema");
    const rows = await db
      .select({
        id: reviews.id,
        name: reviews.name,
        rating: reviews.rating,
        comment: reviews.comment,
        createdAt: reviews.createdAt,
      })
      .from(reviews)
      .where(eq(reviews.approved, true))
      .orderBy(desc(reviews.createdAt))
      .limit(100);

    const average = rows.length === 0
      ? 0
      : Number((rows.reduce((sum, row) => sum + row.rating, 0) / rows.length).toFixed(1));

    res.set("Cache-Control", "public, max-age=60");
    res.json({ count: rows.length, average, reviews: rows });
  } catch (error) {
    logger.error({ err: error }, "Could not load reviews");
    res.status(500).json({ error: "Could not load reviews." });
  }
});

export default router;
