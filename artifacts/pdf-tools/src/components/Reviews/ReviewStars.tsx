export function ReviewStars({
  rating,
  label,
  decorative = false,
}: {
  rating: number;
  label?: string;
  decorative?: boolean;
}) {
  return (
    <span
      className="inline-flex text-yellow-500"
      aria-label={decorative ? undefined : label || `${rating} out of 5 stars`}
      aria-hidden={decorative ? true : undefined}
    >
      {[1, 2, 3, 4, 5].map((value) => (
        <span key={value} aria-hidden="true" className={value <= rating ? "" : "text-muted-foreground/30"}>★</span>
      ))}
    </span>
  );
}
