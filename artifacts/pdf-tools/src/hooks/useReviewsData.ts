import { useCallback, useEffect, useState } from "react";
import { resolvedApiBase } from "@/lib/api-base";

export interface Review {
  id: number;
  name: string;
  rating: number;
  comment: string;
  createdAt: string;
}

interface ReviewsResponse {
  count: number;
  average: number;
  reviews: Review[];
}

export function useReviewSummary(timeoutMs: number) {
  const [data, setData] = useState<ReviewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [requestVersion, setRequestVersion] = useState(0);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    setError("");
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${resolvedApiBase}/api/reviews`, { signal: controller.signal });
      const payload = await response.json().catch(() => ({})) as Partial<ReviewsResponse> & { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || "Could not load reviews.");
      }

      setData({
        count: typeof payload.count === "number" ? payload.count : 0,
        average: typeof payload.average === "number" ? payload.average : 0,
        reviews: Array.isArray(payload.reviews) ? payload.reviews : [],
      });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load reviews.");
    } finally {
      window.clearTimeout(timeout);
      setLoading(false);
    }
  }, [timeoutMs, requestVersion]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  return {
    data,
    loading,
    error,
    retry: () => setRequestVersion((value) => value + 1),
  };
}
