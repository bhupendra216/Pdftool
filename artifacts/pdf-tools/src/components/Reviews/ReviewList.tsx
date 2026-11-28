import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useReviewSummary } from "@/hooks/useReviewsData";
import { ReviewStars } from "./ReviewStars";

export function ReviewList() {
  const { data, loading, error, retry } = useReviewSummary(60_000);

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
          <Button type="button" variant="outline" className="mt-4" onClick={retry}>Retry</Button>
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
        <ReviewStars rating={Math.round(data.average)} />
        <span className="text-sm text-muted-foreground">Based on {data.count} review{data.count === 1 ? "" : "s"}</span>
      </div>
      <div className="space-y-4">
        {data.reviews.map((review) => (
          <Card key={review.id}>
            <CardContent className="pt-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{review.name}</p>
                  <ReviewStars rating={review.rating} />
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
