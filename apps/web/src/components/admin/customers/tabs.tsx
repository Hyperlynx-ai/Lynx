import Link from "next/link"

import { cn } from "@lynx/ui/lib/utils"

const TABS = [
  { href: "/admin/customers", label: "Customers" },
  { href: "/admin/customers/lists", label: "Partner lists" },
  { href: "/admin/customers/sources", label: "Sources" },
]

/** The three pages about customers. */
export function CustomerTabs({ current }: { current: string }) {
  return (
    <nav aria-label="Customers" className="flex gap-6 overflow-x-auto border-b border-border">
      {TABS.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={href === current ? "page" : undefined}
          className={cn(
            "-mb-px shrink-0 border-b py-3 text-label transition-colors duration-200 ease-standard",
            href === current
              ? "border-text-primary text-text-primary"
              : "border-transparent text-text-secondary hover:text-text-primary"
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  )
}
