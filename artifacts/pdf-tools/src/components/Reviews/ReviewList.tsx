import { useCallback, useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { resolvedApiBase } from "@/lib/api-base";

interface Review {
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

function StarRating({ rating, label }: { rating: number; label?: string }) {
  return (
    <span className="inline-flex text-yellow-500" aria-label={label || `${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((value) => (
        <span key={value} aria-hidden="true" className={value <= rating ? "" : "text-muted-foreground/30"}>★</span>
      ))}
    </span>
  );
}

export function ReviewList() {
  const [data, setData] = useState<ReviewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [requestVersion, setRequestVersion] = useState(0);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    setError("");
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 60_000);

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
  }, [requestVersion]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  if (loading) {
    return (
      <div className="space-y-4" aria-label="Loading reviews">
        {[1, 2, 3].map((item) => (
          <Card key={item}><CardContent className="pt-6"><Skeleton className="h-5 w-32" /><Skeleton className="mt-3 h-16 w-full" /></CardContent></Card>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent className="pt-6">
          <p className="text-sm text-destructive">{error}</p>
          <Button type="button" variant="outline" className="mt-4" onClick={() => setRequestVersion((value) => value + 1)}>Retry</Button>
        </CardContent>
      </Card>
    );
  }

  if (!data || data.count === 0) {
    return (
      <Card>
        <CardContent className="pt-6 text-center text-muted-foreground">
          No reviews yet. Be the first to review PDFKira.
        </CardContent>
      </Card>
    );
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <span className="text-3xl font-bold">{data.average.toFixed(1)}</span>
        <StarRating rating={Math.round(data.average)} />
        <span className="text-sm text-muted-foreground">Based on {data.count} review{data.count === 1 ? "" : "s"}</span>
      </div>
      <div className="space-y-4">
        {data.reviews.map((review) => (
          <Card key={review.id}>
            <CardContent className="pt-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{review.name}</p>
                  <StarRating rating={review.rating} />
                </div>
                <time className="text-xs text-muted-foreground" dateTime={review.createdAt}>{new Date(review.createdAt).toLocaleDateString()}</time>
              </div>
              <p className="mt-3 whitespace-pre-wrap leading-relaxed text-muted-foreground">{review.comment}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
