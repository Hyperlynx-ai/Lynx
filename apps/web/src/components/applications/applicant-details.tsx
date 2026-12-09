import { APPLICATION_STAGES, STAGE_TONES } from "@lynx/shared/applications"
import {
  COUNTRIES,
  EDUCATION_LEVELS,
  EXPERIENCE_LEVELS,
  PATHWAYS,
  VISA_STATUSES,
} from "@lynx/shared/candidate"
import { CvData } from "@lynx/shared/cv"
import { INTERVIEW_TRACKS, RECORDING_KEEP_DAYS, RECRUITER_INTEGRITY } from "@lynx/shared/interviews"
import { Badge } from "@lynx/ui/components/badge"
import { Notice } from "@lynx/ui/components/notice"

import { CvView } from "@/components/cv/cv-view"
import { SkillMeter } from "@/components/interviews/skill-meter"
import type { ApplicantDetails as Details } from "@/lib/applications/api"

import { CvDownload } from "./cv-download"
import { StageControls } from "./stage-controls"

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

const label = <T extends Record<string, string>>(map: T, key: string | null) =>
  key ? (map[key as keyof T] ?? key) : null

const HISTORY: Record<string, string> = {
  applied: "Applied",
  withdrawn: "Withdrew the application",
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-gap-sm border-t border-border pt-gap-md">
      <h3 className="text-label text-text-primary">{title}</h3>
      {children}
    </section>
  )
}

export function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  const shown = rows.filter(([, value]) => value !== null && value !== "" && value !== undefined)
  return (
    <dl className="grid gap-x-gap-md gap-y-2 text-body sm:grid-cols-[9rem_minmax(0,1fr)]">
      {shown.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-text-secondary">{term}</dt>
          <dd className="min-w-0 [overflow-wrap:anywhere] text-text-primary">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * Everything the company sees about one applicant (applying is consent,
 * ADR 0012): stage and moves, contact details, profile, the Lynx interview
 * the job asked for (5.7: scores and integrity summary only), Lynx's
 * verification interview when the candidate shares it (5.4) with its
 * recording (5.5) and integrity summary (5.6), answers, the note, the CV
 * sent and the history.
 */
export function ApplicantDetails({ a }: { a: Details }) {
  const name = a.candidate.name ?? "This candidate"
  const cv = a.cv ? CvData.safeParse(a.cv.data) : null

  return (
    <div className="flex flex-col gap-gap-md">
      <div className="flex flex-col gap-gap-sm">
        <p className="flex flex-wrap items-center gap-2 text-small text-text-secondary">
          {a.withdrawnAt ? (
            <Badge>Withdrawn</Badge>
          ) : (
            <Badge tone={STAGE_TONES[a.stage]} dot>
              {APPLICATION_STAGES[a.stage]}
            </Badge>
          )}
          <span>
            Applied for {a.jobTitle} on{" "}
            <span className="font-mono text-mono tabular">
              {dateFormat.format(new Date(a.createdAt))}
            </span>
          </span>
        </p>
        {a.withdrawnAt ? (
          <Notice title={`${name} withdrew this application`}>
            Withdrawn applications can&apos;t be moved. Their details stay here for your records.
          </Notice>
        ) : (
          <StageControls id={a.id} stage={a.stage} name={name} />
        )}
      </div>

      <Section title="Contact">
        <ContactFacts contact={a.contact} />
      </Section>

      <Section title="Profile">
        <Facts
          rows={[
            ["Lives in", a.candidate.location],
            ["Looking for", a.candidate.targetRoles.join(", ")],
            ["Experience", label(EXPERIENCE_LEVELS, a.candidate.experienceLevel)],
            ["Education", label(EDUCATION_LEVELS, a.profile.educationLevel)],
            ["Wants to work in", a.profile.countries.map((c) => label(COUNTRIES, c)).join(", ")],
            ["Work authorization", label(VISA_STATUSES, a.profile.visaStatus)],
            ["Next step", a.profile.pathways.map((p) => label(PATHWAYS, p)).join(", ")],
          ]}
        />
      </Section>

      {a.jobInterview ? <JobInterviewSection i={a.jobInterview} /> : null}

      {a.interview ? <VerificationInterview i={a.interview} /> : null}

      {a.answers.length ? (
        <Section title="Answers">
          <dl className="flex flex-col gap-gap-sm">
            {a.answers.map((qa) => (
              <div key={qa.question} className="flex flex-col gap-1">
                <dt className="text-body text-text-secondary">{qa.question}</dt>
                <dd className="text-body [overflow-wrap:anywhere] whitespace-pre-line text-text-primary">
                  {qa.answer}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      ) : null}

      {a.note ? (
        <Section title={`Note from ${name}`}>
          <p className="text-body [overflow-wrap:anywhere] whitespace-pre-line text-text-primary">
            {a.note}
          </p>
        </Section>
      ) : null}

      <Section title="CV">
        {!a.cv ? (
          <p className="text-body text-text-secondary">
            {name} deleted the CV they applied with. Ask them for a current one.
          </p>
        ) : !cv?.success ? (
          <p className="text-body text-text-secondary">This CV can&apos;t be shown.</p>
        ) : (
          <div className="flex flex-col gap-gap-sm">
            <p className="text-body text-text-secondary">
              {a.cv.label ?? a.cv.fileName ?? "CV"}, version{" "}
              <span className="font-mono text-mono tabular">{a.cv.version}</span>
            </p>
            <CvDownload cv={cv.data} />
            <details className="group">
              <summary className="cursor-pointer text-label text-text-primary">
                Read the CV here
              </summary>
              <div className="mt-gap-sm">
                <CvView cv={cv.data} />
              </div>
            </details>
          </div>
        )}
      </Section>

      <Section title="History">
        <ol className="flex flex-col">
          {a.history.map((h, i) => (
            <li
              key={i}
              className="flex flex-wrap justify-between gap-x-gap-sm border-b border-border-subtle py-2 text-body last:border-b-0"
            >
              <span className="text-text-primary">
                {h.kind === "stage" && h.stage
                  ? `Moved to ${APPLICATION_STAGES[h.stage as keyof typeof APPLICATION_STAGES] ?? h.stage}`
                  : (HISTORY[h.kind] ?? h.kind)}
              </span>
              <span className="font-mono text-mono text-text-secondary tabular">
                {dateFormat.format(new Date(h.at))}
              </span>
            </li>
          ))}
        </ol>
      </Section>
    </div>
  )
}

/** Email, phone (mono) and a WhatsApp link, as far as the candidate shares them. */
export function ContactFacts({
  contact,
}: {
  contact: { email: string | null; phone: string | null; phoneIsWhatsapp: boolean }
}) {
  const digits = contact.phone?.replace(/[^\d]/g, "") ?? ""
  return (
    <Facts
      rows={[
        [
          "Email",
          contact.email ? (
            <a href={`mailto:${contact.email}`} className="underline-offset-4 hover:underline">
              {contact.email}
            </a>
          ) : null,
        ],
        [
          "Phone",
          contact.phone ? (
            <span className="flex flex-wrap items-center gap-x-gap-sm">
              <a
                href={`tel:${contact.phone.replace(/\s/g, "")}`}
                className="font-mono text-mono underline-offset-4 hover:underline"
              >
                {contact.phone}
              </a>
              {contact.phoneIsWhatsapp && digits ? (
                <a
                  href={`https://wa.me/${digits}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-small text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
                >
                  WhatsApp
                </a>
              ) : null}
            </span>
          ) : null,
        ],
      ]}
    />
  )
}

/**
 * Lynx's verification interview the candidate shares (5.4): the badge, the
 * integrity summary (5.6), the scores and the recording when shared (5.5).
 */
export function VerificationInterview({ i }: { i: NonNullable<Details["interview"]> }) {
  return (
    <Section title="Lynx verification interview">
      <p className="flex flex-wrap items-center gap-x-gap-sm gap-y-2">
        {i.verifiedUntil ? (
          <Badge tone="accent" dot>
            Lynx Verified
          </Badge>
        ) : null}
        {i.integrity ? (
          <Badge tone={i.integrity === "under_review" ? "warning" : "neutral"} dot>
            {RECRUITER_INTEGRITY[i.integrity]}
          </Badge>
        ) : null}
        <span className="text-body text-text-secondary">
          <span className="font-mono text-mono text-text-primary tabular">{i.score}</span> / 100 ·{" "}
          {INTERVIEW_TRACKS[i.track]} verification interview,{" "}
          {dateFormat.format(new Date(i.endedAt))}
        </span>
      </p>
      <ul className="flex flex-col">
        {i.skills.map((s) => (
          <li
            key={s.skill}
            className="flex flex-wrap items-center justify-between gap-gap-sm border-b border-border-subtle py-2"
          >
            <span className="text-body text-text-primary">{s.label}</span>
            <SkillMeter score={s.score} label={s.label} />
          </li>
        ))}
      </ul>
      <p className="text-small text-text-secondary">
        Scored by Lynx from a spoken interview, each skill from 1 to 5. Lynx Verified means a score
        of 70 or more in the last 12 months. Integrity comes from proctoring in the candidate&apos;s
        browser; anything serious is reviewed by a person at Hyperlynx before the badge is given.
        Use it as one input: you decide.
      </p>
      {i.recordingUrl ? (
        <div className="flex flex-col gap-2">
          <video
            controls
            playsInline
            preload="metadata"
            src={i.recordingUrl}
            aria-label="Recording of the candidate's interview"
            className="aspect-video w-full border border-border bg-surface"
          />
          <p className="text-small text-text-secondary">
            The candidate chose to share this recording. It&apos;s kept for {RECORDING_KEEP_DAYS}{" "}
            days after the interview; reload the page if it stops playing.
          </p>
        </div>
      ) : null}
    </Section>
  )
}

const SCORE_WAITING: Record<string, string> = {
  skipped: "Too short to score: the candidate said too little.",
  failed: "Lynx couldn't score it yet. It tries again when the candidate opens it.",
}

/** The Lynx interview the job asked for (5.7, owner 2026-12-09): scores and the summary. */
function JobInterviewSection({ i }: { i: NonNullable<Details["jobInterview"]> }) {
  const minutes = i.durationS !== null ? Math.max(1, Math.round(i.durationS / 60)) : null
  const facts = [
    i.status === "abandoned" ? "Ended early" : "Completed",
    minutes ? `${minutes} min` : null,
    i.endedAt ? dateFormat.format(new Date(i.endedAt)) : null,
  ].filter(Boolean)
  return (
    <Section title="Lynx interview for this job">
      <p className="flex flex-wrap items-center gap-x-gap-sm gap-y-2">
        {i.integrity ? (
          <Badge tone={i.integrity === "under_review" ? "warning" : "neutral"} dot>
            {RECRUITER_INTEGRITY[i.integrity]}
          </Badge>
        ) : null}
        <span className="text-body text-text-secondary">
          {i.score !== null ? (
            <>
              <span className="font-mono text-mono text-text-primary tabular">{i.score}</span> / 100
              ·{" "}
            </>
          ) : null}
          {facts.join(" · ")}
        </span>
      </p>
      {i.skills.length ? (
        <ul className="flex flex-col">
          {i.skills.map((s) => (
            <li
              key={s.skill}
              className="flex flex-wrap items-center justify-between gap-gap-sm border-b border-border-subtle py-2"
            >
              <span className="text-body text-text-primary">{s.label}</span>
              <SkillMeter score={s.score} label={s.label} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body text-text-secondary">
          {SCORE_WAITING[i.scoreStatus ?? ""] ??
            "Lynx scores it when the candidate opens their interview. Check back later."}
        </p>
      )}
      <p className="text-small text-text-secondary">
        Lynx asked about this job&apos;s description and the candidate&apos;s CV, and scored five
        skills from 1 to 5. Integrity comes from proctoring in the candidate&apos;s browser;
        anything serious is reviewed by a person at Hyperlynx. You don&apos;t see the transcript or
        the recording. Use it as one input: you decide.
      </p>
    </Section>
  )
}
