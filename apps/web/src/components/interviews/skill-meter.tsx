/** A 1-5 skill score as five small blocks (mint when filled) plus "4/5" in mono. */
export function SkillMeter({ score, label }: { score: number; label: string }) {
  return (
    <span className="flex shrink-0 items-center gap-gap-sm">
      <span
        role="img"
        aria-label={`${label}: ${score} out of 5`}
        className="flex items-center gap-1"
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <span
            key={n}
            className={n <= score ? "block h-2 w-5 bg-accent" : "block h-2 w-5 bg-neutral-tint"}
          />
        ))}
      </span>
      <span aria-hidden="true" className="font-mono text-mono text-text-secondary tabular">
        {score}/5
      </span>
    </span>
  )
}
