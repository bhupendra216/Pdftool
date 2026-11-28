import { useSEOAdvanced } from "@/hooks/use-seo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ReviewForm } from "@/components/Reviews/ReviewForm";
import { ReviewList } from "@/components/Reviews/ReviewList";

export function Reviews() {
  useSEOAdvanced({
    title: "Reviews | PDFKira",
    description: "Read community reviews of PDFKira and share your experience with our free PDF tools.",
    canonical: "https://pdfkira.com/reviews",
  });

  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="border-b border-border bg-card pt-16 pb-12 md:pt-20 md:pb-16">
        <div className="container mx-auto max-w-5xl px-4 text-center md:px-6">
          <h1 className="text-4xl font-bold tracking-tight md:text-6xl">PDFKira Reviews</h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg leading-7 text-muted-foreground">
            See what people say and share feedback after using PDFKira.
          </p>
        </div>
      </div>

      <div className="container mx-auto mt-10 grid max-w-6xl gap-8 px-4 md:mt-16 md:px-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,.6fr)]">
        <section aria-labelledby="customer-reviews-heading">
          <h2 id="customer-reviews-heading" className="mb-6 text-2xl font-bold">What users say</h2>
          <ReviewList />
        </section>

        <aside>
          <Card>
            <CardHeader>
              <CardTitle>Write a review</CardTitle>
            </CardHeader>
            <CardContent>
              <ReviewForm />
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
