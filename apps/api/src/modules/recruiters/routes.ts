import { createHash, randomBytes, randomUUID } from "node:crypto"

import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import {
  CompanyInput,
  CompanyRole,
  CompanyStatus,
  domainsMatch,
  emailDomainOf,
  InviteInput,
  normalizeWebsite,
  websiteDomain,
} from "../../shared/recruiter.js"
import type { Emailer } from "../emails/service.js"
import {
  CompanyError,
  type CompanyFields,
  type CompanyRow,
  type InviteRow,
  type MemberRow,
  type MembershipRow,
  type RecruiterStore,
} from "./store.js"

const ErrorResponse = z.object({ error: z.string() })

export const Company = z.object({
  id: z.string(),
  name: z.string(),
  website: z.string(),
  websiteDomain: z.string(),
  emailDomain: z.string(),
  /** The automatic check: the email domain belongs to the website's domain. */
  domainMatches: z.boolean(),
  country: z.string().nullable(),
  about: z.string().nullable(),
  logoUrl: z.string().nullable(),
  status: CompanyStatus,
  isAffiliated: z.boolean(),
  /** Why the Hyperlynx team rejected it (shown to its recruiters). */
  reviewNote: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  createdAt: z.string(),
})

const Member = z.object({
  userId: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  role: CompanyRole,
  joinedAt: z.string(),
  isYou: z.boolean(),
})

const Invite = z.object({
  id: z.string(),
  email: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
})

const Token = z.object({ token: z.string().trim().min(20).max(100) })

export const toCompany = (row: CompanyRow, logoUrl: (path: string) => string) => ({
  id: row.id,
  name: row.name,
  website: row.website,
  websiteDomain: row.website_domain,
  emailDomain: row.email_domain,
  domainMatches: row.domain_matches,
  country: row.country,
  about: row.about,
  logoUrl: row.logo_path ? logoUrl(row.logo_path) : null,
  status: row.status,
  isAffiliated: row.is_affiliated,
  reviewNote: row.review_note,
  reviewedAt: row.reviewed_at,
  createdAt: row.created_at,
})

const toMember = (row: MemberRow, me: string): z.infer<typeof Member> => ({
  userId: row.user_id,
  name: row.full_name,
  email: row.email,
  role: row.company_role,
  joinedAt: row.created_at,
  isYou: row.user_id === me,
})

const toInvite = (row: InviteRow): z.infer<typeof Invite> => ({
  id: row.id,
  email: row.email,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
})

/** SHA-256 of an invite token (the database stores only this). */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex")

/** The company fields from the form, with the automatic domain check. */
function fieldsFrom(input: CompanyInput, emailDomain: string): CompanyFields {
  const domain = websiteDomain(input.website)!
  return {
    name: input.name,
    website: normalizeWebsite(input.website)!,
    website_domain: domain,
    domain_matches: domainsMatch(emailDomain, domain),
    country: input.country,
    about: input.about || null,
  }
}

const LOGO_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as const

type RecruiterRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireRecruiter: preHandlerHookHandler
  recruiterStore: RecruiterStore | undefined
  /** Emails invite links; null until emails are set up. */
  emailer: Emailer | null
}

/** Recruiter onboarding: company, colleagues and invite links (chunk 4.1). */
export const recruiterRoutes: FastifyPluginAsyncZod<RecruiterRoutesOptions> = async (
  app,
  { requireUser, requireRecruiter, recruiterStore: store, emailer }
) => {
  const preHandler = [requireUser, requireRecruiter]
  const doc = { tags: ["recruiter"], security: [{ bearer: [] }] }
  const unavailable = { error: "database_not_configured" }

  /** The caller's membership, or a reply: 503 without a database, 404 without a company. */
  async function membershipOr(request: FastifyRequest, reply: FastifyReply, adminOnly = false) {
    if (!store) {
      void reply.code(503).send(unavailable)
      return null
    }
    const membership = await store.membership(request.user!.id)
    if (!membership) {
      void reply.code(404).send({ error: "no_company" })
      return null
    }
    if (adminOnly && membership.company_role !== "admin") {
      void reply.code(403).send({ error: "company_admin_only" })
      return null
    }
    return { store, membership }
  }

  async function companyPayload(s: RecruiterStore, membership: MembershipRow) {
    const row = await s.company(membership.company_id)
    return row ? toCompany(row, s.logoUrl) : null
  }

  app.get(
    "/recruiter/me",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "The recruiter's company and status (or why they can't create one)",
        response: {
          200: z.object({
            company: Company.nullable(),
            role: CompanyRole.nullable(),
            emailDomain: z.string(),
            /** Without a company: the company already using the recruiter's email domain. */
            domainTakenBy: z.string().nullable(),
          }),
          403: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const emailDomain = emailDomainOf(request.user!.email ?? "")
      const membership = await store.membership(request.user!.id)
      if (membership) {
        return {
          company: await companyPayload(store, membership),
          role: membership.company_role,
          emailDomain,
          domainTakenBy: null,
        }
      }
      const taken = emailDomain ? await store.companyByEmailDomain(emailDomain) : null
      return {
        company: null,
        role: null,
        emailDomain,
        domainTakenBy: taken && taken.members > 0 ? taken.name : null,
      }
    }
  )

  app.post(
    "/recruiter/company",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Create the recruiter's company (it waits for the Hyperlynx team's review)",
        body: CompanyInput,
        response: {
          201: z.object({ company: Company }),
          403: ErrorResponse,
          409: ErrorResponse,
          422: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const email = request.user!.email ?? ""
      const emailDomain = emailDomainOf(email)
      if (!emailDomain || (await store.isFreeEmail(email))) {
        return reply.code(422).send({ error: "work_email_required" })
      }
      try {
        const id = await store.createCompany(
          request.user!.id,
          emailDomain,
          fieldsFrom(request.body, emailDomain)
        )
        const row = await store.company(id)
        return reply.code(201).send({ company: toCompany(row!, store.logoUrl) })
      } catch (error) {
        if (error instanceof CompanyError) return reply.code(409).send({ error: error.reason })
        throw error
      }
    }
  )

  app.get(
    "/recruiter/company",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "The company with its recruiters (and open invites, for company admins)",
        response: {
          200: z.object({
            company: Company,
            role: CompanyRole,
            members: z.array(Member),
            invites: z.array(Invite),
          }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await membershipOr(request, reply)
      if (!ctx) return reply
      const { store: s, membership } = ctx
      const [company, members, invites] = await Promise.all([
        companyPayload(s, membership),
        s.members(membership.company_id),
        membership.company_role === "admin" ? s.openInvites(membership.company_id) : [],
      ])
      if (!company) return reply.code(404).send({ error: "no_company" })
      return {
        company,
        role: membership.company_role,
        members: members.map((m) => toMember(m, request.user!.id)),
        invites: invites.map(toInvite),
      }
    }
  )

  app.patch(
    "/recruiter/company",
    {
      preHandler,
      schema: {
        ...doc,
        summary:
          "Edit the company (company admins). The website is fixed once approved; a rejected company goes back to review.",
        body: CompanyInput,
        response: {
          200: z.object({ company: Company }),
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await membershipOr(request, reply, true)
      if (!ctx) return reply
      const { store: s, membership } = ctx
      const current = await s.company(membership.company_id)
      if (!current) return reply.code(404).send({ error: "no_company" })
      const fields = fieldsFrom(request.body, current.email_domain)
      if (current.status === "approved" && fields.website_domain !== current.website_domain) {
        return reply.code(409).send({ error: "website_locked" })
      }
      const row = await s.updateCompany(current.id, fields, current.status === "rejected")
      return { company: toCompany(row, s.logoUrl) }
    }
  )

  app.post(
    "/recruiter/company/invites",
    {
      preHandler,
      schema: {
        ...doc,
        summary:
          "Create an invite link for a colleague (company admins) and email it to them if the company is approved. The token is shown once.",
        body: InviteInput,
        response: {
          201: z.object({
            invite: Invite,
            token: z.string(),
            /** False: the admin sends the link themselves. */
            emailed: z.boolean(),
          }),
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          422: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await membershipOr(request, reply, true)
      if (!ctx) return reply
      const { store: s, membership } = ctx
      const company = await s.company(membership.company_id)
      if (!company) return reply.code(404).send({ error: "no_company" })
      const { email } = request.body
      if (emailDomainOf(email) !== company.email_domain) {
        return reply.code(422).send({ error: "other_domain" })
      }
      const members = await s.members(company.id)
      if (members.some((m) => m.email?.toLowerCase() === email)) {
        return reply.code(409).send({ error: "already_member" })
      }
      const token = randomBytes(24).toString("base64url")
      const invite = await s.createInvite(company.id, email, hashToken(token), request.user!.id)
      const emailed = emailer
        ? await emailer
            .sendInvite(
              {
                id: invite.id,
                email,
                token,
                company,
                inviterName:
                  members.find((m) => m.user_id === request.user!.id)?.full_name?.trim() || null,
              },
              request.log
            )
            // The link works either way; the admin can still send it.
            .catch((error: unknown) => {
              request.log.error({ err: error }, "invite not emailed")
              return false
            })
        : false
      return reply.code(201).send({ invite: toInvite(invite), token, emailed })
    }
  )

  app.delete(
    "/recruiter/company/invites/:inviteId",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Cancel an open invite link (company admins)",
        params: z.object({ inviteId: z.uuid() }),
        response: {
          200: z.object({ ok: z.literal(true) }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await membershipOr(request, reply, true)
      if (!ctx) return reply
      const done = await ctx.store.revokeInvite(ctx.membership.company_id, request.params.inviteId)
      if (!done) return reply.code(404).send({ error: "not_found" })
      return { ok: true as const }
    }
  )

  app.patch(
    "/recruiter/company/members/:userId",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Change a colleague's role (company admins)",
        params: z.object({ userId: z.uuid() }),
        body: z.object({ role: CompanyRole }),
        response: {
          200: z.object({ ok: z.literal(true) }),
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await membershipOr(request, reply, true)
      if (!ctx) return reply
      const { store: s, membership } = ctx
      const { userId } = request.params
      if (request.body.role === "member") {
        const admins = (await s.members(membership.company_id)).filter(
          (m) => m.company_role === "admin"
        )
        if (admins.length === 1 && admins[0]!.user_id === userId) {
          return reply.code(409).send({ error: "last_admin" })
        }
      }
      if (!(await s.setMemberRole(membership.company_id, userId, request.body.role))) {
        return reply.code(404).send({ error: "not_found" })
      }
      return { ok: true as const }
    }
  )

  app.delete(
    "/recruiter/company/members/:userId",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Remove a colleague (company admins), or leave the company yourself",
        params: z.object({ userId: z.uuid() }),
        response: {
          200: z.object({ ok: z.literal(true) }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const self = request.params.userId === request.user!.id
      const ctx = await membershipOr(request, reply, !self)
      if (!ctx) return reply
      if (!(await ctx.store.removeMember(ctx.membership.company_id, request.params.userId))) {
        return reply.code(404).send({ error: "not_found" })
      }
      return { ok: true as const }
    }
  )

  app.post(
    "/recruiter/company/logo",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Start a logo upload (company admins): the browser sends the file to Storage",
        body: z.object({ contentType: z.enum(["image/png", "image/jpeg", "image/webp"]) }),
        response: {
          200: z.object({ bucket: z.string(), path: z.string(), token: z.string() }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await membershipOr(request, reply, true)
      if (!ctx) return reply
      const path = `${ctx.membership.company_id}/${randomUUID()}.${LOGO_TYPES[request.body.contentType]}`
      const { token } = await ctx.store.logoUpload(path)
      return { bucket: "company-logos", path, token }
    }
  )

  app.put(
    "/recruiter/company/logo",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Use an uploaded logo, or remove the logo with null (company admins)",
        body: z.object({ path: z.string().max(300).nullable() }),
        response: {
          200: z.object({ company: Company }),
          403: ErrorResponse,
          404: ErrorResponse,
          422: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await membershipOr(request, reply, true)
      if (!ctx) return reply
      const { store: s, membership } = ctx
      const { path } = request.body
      const pattern = new RegExp(`^${membership.company_id}/[0-9a-f-]{36}\\.(png|jpg|webp)$`)
      if (path !== null && (!pattern.test(path) || !(await s.logoExists(path)))) {
        return reply.code(422).send({ error: "logo_not_uploaded" })
      }
      const before = await s.company(membership.company_id)
      if (!before) return reply.code(404).send({ error: "no_company" })
      await s.setLogo(before.id, path)
      if (before.logo_path && before.logo_path !== path) {
        await s.removeLogoFile(before.logo_path).catch(() => undefined)
      }
      return { company: toCompany({ ...before, logo_path: path }, s.logoUrl) }
    }
  )

  app.post(
    "/recruiter/invites/lookup",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "What an invite link is for (the token travels in the body, never the URL)",
        body: Token,
        response: {
          200: z.object({
            companyName: z.string(),
            email: z.string(),
            state: z.enum(["open", "used", "expired"]),
            forYou: z.boolean(),
          }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const invite = await store.inviteByHash(hashToken(request.body.token))
      if (!invite) return reply.code(404).send({ error: "invite_invalid" })
      const state = invite.accepted_at
        ? "used"
        : new Date(invite.expires_at).getTime() < Date.now()
          ? "expired"
          : "open"
      return {
        companyName: invite.company_name,
        email: invite.email,
        state,
        forYou: invite.email === (request.user!.email ?? "").toLowerCase(),
      } as const
    }
  )

  app.post(
    "/recruiter/invites/accept",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Join a company with an invite link",
        body: Token,
        response: {
          200: z.object({ company: Company }),
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      try {
        const id = await store.acceptInvite(
          request.user!.id,
          request.user!.email ?? "",
          hashToken(request.body.token)
        )
        const row = await store.company(id)
        return { company: toCompany(row!, store.logoUrl) }
      } catch (error) {
        if (!(error instanceof CompanyError)) throw error
        const code =
          error.reason === "invite_invalid"
            ? 404
            : error.reason === "invite_other_email"
              ? 403
              : 409
        return reply.code(code).send({ error: error.reason })
      }
    }
  )
}
