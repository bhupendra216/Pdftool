import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { resolvedApiBase } from "@/lib/api-base";

type Status = "idle" | "submitting" | "success" | "error";

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: { sitekey: string; callback: (token: string) => void; "error-callback"?: () => void }) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

function loadTurnstileScript() {
  return new Promise<void>((resolve, reject) => {
    if (window.turnstile) {
      resolve();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>('script[src="https://challenges.cloudflare.com/turnstile/v0/api.js"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Could not load Turnstile.")), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Could not load Turnstile."));
    document.head.appendChild(script);
  });
}

export function ReviewForm() {
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim();
  const [name, setName] = useState("");
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [website, setWebsite] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");
  const [cooldown, setCooldown] = useState(false);
  const turnstileContainer = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!siteKey || !turnstileContainer.current) return;
    let cancelled = false;

    void loadTurnstileScript()
      .then(() => {
        if (cancelled || !turnstileContainer.current || !window.turnstile) return;
        widgetId.current = window.turnstile.render(turnstileContainer.current, {
          sitekey: siteKey,
          callback(token) {
            setTurnstileToken(token);
          },
          "error-callback"() {
            setTurnstileToken("");
          },
        });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setStatus("error");
          setMessage(error instanceof Error ? error.message : "Could not load Turnstile.");
        }
      });

    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) {
        window.turnstile.remove(widgetId.current);
      }
    };
  }, [siteKey]);

  function resetTurnstile() {
    setTurnstileToken("");
    if (widgetId.current && window.turnstile) {
      window.turnstile.reset(widgetId.current);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("submitting");
    setMessage("Submitting... this can take a few seconds");

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 60_000);

    try {
      const response = await fetch(`${resolvedApiBase}/api/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          rating,
          comment,
          website,
          turnstileToken,
        }),
        signal: controller.signal,
      });

      const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
      if (!response.ok) {
        setStatus("error");
        setMessage(payload.error || "Could not save review.");
        return;
      }

      setStatus("success");
      setMessage(payload.message || "Thank you for your review!");
      setCooldown(true);
      window.setTimeout(() => setCooldown(false), 3_000);
      setName("");
      setRating(0);
      setComment("");
      setWebsite("");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setStatus("error");
        setMessage("The request timed out. The server may be waking up; please try again.");
      } else {
        setStatus("error");
        setMessage("Could not save review. Please try again.");
      }
    } finally {
      window.clearTimeout(timeout);
      resetTurnstile();
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="review-name">Name</Label>
        <Input
          id="review-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          minLength={1}
          maxLength={60}
          required
          autoComplete="name"
        />
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Rating</legend>
        <div className="flex gap-1" role="radiogroup" aria-label="Rating out of 5 stars">
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className="cursor-pointer">
              <input
                className="sr-only"
                type="radio"
                name="rating"
                value={value}
                checked={rating === value}
                onChange={() => setRating(value)}
                aria-label={`${value} star${value === 1 ? "" : "s"}`}
                required
              />
              <span
                aria-hidden="true"
                className={`block text-2xl transition ${value <= rating ? "text-yellow-500" : "text-muted-foreground/40"}`}
              >
                ★
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="review-comment">Comment</Label>
          <span className="text-xs text-muted-foreground">{comment.length}/1000</span>
        </div>
        <Textarea
          id="review-comment"
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          minLength={10}
          maxLength={1000}
          rows={5}
          required
        />
      </div>

      <input
        type="text"
        name="website"
        value={website}
        onChange={(event) => setWebsite(event.target.value)}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="sr-only"
      />

      {siteKey ? (
        <div ref={turnstileContainer} />
      ) : (
        <p className="rounded-md border border-border bg-secondary/40 p-3 text-sm text-muted-foreground">
          {import.meta.env.DEV
            ? "Turnstile is not configured. Set VITE_TURNSTILE_SITE_KEY to enable review submissions."
            : "Review submissions are temporarily unavailable."}
        </p>
      )}

      {message ? (
        <p className={status === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"} role="status">
          {message}
        </p>
      ) : null}

      <Button
        type="submit"
        className="w-full"
        disabled={status === "submitting" || cooldown || !siteKey || !turnstileToken}
      >
        {status === "submitting" ? "Submitting..." : "Submit review"}
      </Button>
    </form>
  );
}
