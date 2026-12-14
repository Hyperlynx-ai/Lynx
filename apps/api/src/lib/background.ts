/**
 * Lets work go on after the response is sent. Vercel stops a function once
 * it has answered, unless the work is handed to the request's `waitUntil`
 * (what `waitUntil` of @vercel/functions does; importing that package costs
 * half a second at every cold start). Call it before the response is sent.
 * Anywhere else the work simply runs.
 */
const REQUEST_CONTEXT = Symbol.for("@vercel/request-context")

type RequestContext = { waitUntil?: (work: Promise<unknown>) => void }

export function inBackground(work: Promise<unknown>): void {
  const holder = (globalThis as Record<symbol, { get?: () => RequestContext } | undefined>)[
    REQUEST_CONTEXT
  ]
  holder?.get?.()?.waitUntil?.(work)
}
