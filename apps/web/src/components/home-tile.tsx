import Link from "next/link"

import { Card } from "@lynx/ui/components/card"

/** A home-dashboard tile: title, one status line, one link (skill: Tiles). */
export function HomeTile(props: { title: string; status: string; href?: string; action?: string }) {
  return (
    <li className="flex">
      <Card className="w-full gap-gap-sm">
        <h2 className="text-heading text-text-primary">{props.title}</h2>
        <p className="flex-1 text-body text-text-secondary">{props.status}</p>
        {props.href && props.action ? (
          <Link
            href={props.href}
            className="self-start border-b border-border py-1 text-label text-text-primary transition-colors duration-200 ease-standard hover:border-accent"
          >
            {props.action}
          </Link>
        ) : null}
      </Card>
    </li>
  )
}
