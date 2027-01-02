"use client"

import Link from "next/link"

import { Notice } from "@lynx/ui/components/notice"
import { LoadingState } from "@lynx/ui/components/states"

import { cvErrorMessage } from "@/components/cv/messages"
import { FileDrop } from "@/components/file-drop"
import type { Intake } from "@/lib/intake/api"
import { intakeError } from "@/lib/intake/errors"

import type { Upload } from "./use-upload"

/** The two files everything starts from: the CV of the account, and LinkedIn's PDF. */
export function DocumentsStep(props: {
  intake: Intake
  cv: Upload
  linkedin: Upload
  /** The newest CV file couldn't be read: its page says why. */
  cvTrouble: boolean
}) {
  const { cv, linkedin } = props.intake
  return (
    <div className="flex flex-col gap-gap-lg">
      <section
        id="cv"
        tabIndex={-1}
        aria-labelledby="cv-heading"
        className="flex flex-col gap-gap-sm outline-none"
      >
        <h3 id="cv-heading" className="text-heading text-text-primary">
          Your CV
        </h3>
        {cv ? (
          <Notice tone="success" title={cv.fileName}>
            Lynx has read it. To use another one, or to correct it, open{" "}
            <PageLink href="/app/cv">your CV page</PageLink>.
          </Notice>
        ) : (
          <>
            {props.cvTrouble && !props.cv.phase && !props.cv.error ? (
              <Notice tone="error" title="Your last CV couldn't be read">
                <PageLink href="/app/cv">Your CV page</PageLink> says why. You can also upload
                another file here.
              </Notice>
            ) : null}
            <FileDrop
              label="CV file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              formats="PDF or DOCX, up to 10 MB"
              compact
              onFile={props.cv.start}
              busy={busy(props.cv, "your cv")}
            >
              <p className="text-label text-text-primary">Drop your CV here</p>
            </FileDrop>
            {props.cv.error ? <Notice tone="error">{cvErrorMessage(props.cv.error)}</Notice> : null}
          </>
        )}
      </section>
      <section
        id="linkedin"
        tabIndex={-1}
        aria-labelledby="linkedin-heading"
        className="flex flex-col gap-gap-sm outline-none"
      >
        <h3 id="linkedin-heading" className="text-heading text-text-primary">
          Your LinkedIn profile as a PDF
        </h3>
        <p className="max-w-[62ch] text-body text-text-secondary">
          On a computer, open your profile on LinkedIn, choose Resources (or More) under your name,
          then Save to PDF.
        </p>
        {linkedin ? (
          <Notice tone="success" title={linkedin.fileName}>
            Lynx has read it.
            {linkedin.looksRight
              ? ""
              : " It has no LinkedIn address in it, so check that it's the PDF LinkedIn made and not your CV."}
          </Notice>
        ) : null}
        <FileDrop
          label="LinkedIn profile as a PDF"
          accept=".pdf,application/pdf"
          formats="PDF, up to 10 MB"
          compact
          onFile={props.linkedin.start}
          busy={busy(props.linkedin, "your profile")}
        >
          <p className="text-label text-text-primary">
            {linkedin ? "Use another PDF" : "Drop the PDF here"}
          </p>
        </FileDrop>
        {props.linkedin.error ? (
          <Notice tone="error">{intakeError(props.linkedin.error)}</Notice>
        ) : null}
      </section>
    </div>
  )
}

/** What shows instead of the button while a file is on its way. */
function busy(upload: Upload, what: string) {
  if (!upload.phase) return undefined
  return (
    <div className="flex flex-col gap-2">
      <LoadingState
        label={upload.phase === "uploading" ? `uploading ${what}` : `lynx is reading ${what}`}
      />
      <p className="text-body text-text-secondary">
        This takes about 20 seconds. You can go on with the next step.
      </p>
    </div>
  )
}

const PageLink = (props: { href: string; children: React.ReactNode }) => (
  <Link
    href={props.href}
    className="text-text-primary underline underline-offset-4 transition-colors duration-200 ease-standard hover:text-text-secondary"
  >
    {props.children}
  </Link>
)
