/**
 * The channel a visitor first came through (a short link, /go/instagram), kept
 * in a cookie of our own until they have an account (ADR 0017). It holds the
 * link's name and nothing about the person.
 */
export const CAME_FROM_COOKIE = "hl_from"
export const CAME_FROM_DAYS = 90

/** Programs that open links by themselves, above all to show a preview of them. */
const ROBOT =
  /bot|crawl|spider|preview|facebookexternalhit|facebookcatalog|whatsapp\/|slurp|headless|curl|wget/i

export const isRobot = (userAgent: string | null) => !userAgent || ROBOT.test(userAgent)
