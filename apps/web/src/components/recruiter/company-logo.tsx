import { cn } from "@lynx/ui/lib/utils"

/** A company's logo, or its initials on a neutral tile (square, never stretched). */
export function CompanyLogo({
  name,
  logoUrl,
  size = "md",
  className,
}: {
  name: string
  logoUrl: string | null
  size?: "sm" | "md" | "lg"
  className?: string
}) {
  const box = size === "sm" ? "size-10" : size === "md" ? "size-12" : "size-16"
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("")
  return logoUrl ? (
    // Logos live in a public Supabase bucket whose host differs per environment.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={logoUrl}
      alt={`${name} logo`}
      className={cn(box, "shrink-0 border border-border bg-surface object-contain", className)}
    />
  ) : (
    <span
      aria-hidden="true"
      className={cn(
        box,
        "flex shrink-0 items-center justify-center bg-neutral-tint text-label text-text-secondary",
        className
      )}
    >
      {initials || "?"}
    </span>
  )
}
