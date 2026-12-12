import { timingSafeEqual } from "node:crypto"

import type { FastifyRequest } from "fastify"

/** Whether a scheduled job sent our secret (`Authorization: Bearer <CRON_SECRET>`). */
export function cronAllowed(request: FastifyRequest, secret: string): boolean {
  const given = Buffer.from(request.headers.authorization ?? "")
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
