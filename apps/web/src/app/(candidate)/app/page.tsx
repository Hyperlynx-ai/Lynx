import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { COUNTRIES } from "@lynx/shared/candidate"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"

import { HomeTile } from "@/components/home-tile"
import { getSessionUser } from "@/lib/auth/session"
import { getCandidate, isOnboarded } from "@/lib/candidate/api"
import { getMemberships } from "@/lib/customers/api"
import { listCvs } from "@/lib/cv/api"
import { getIntake } from "@/lib/intake/api"
import { longDate } from "@/lib/intake/dates"
import { getOpportunities } from "@/lib/opportunities/api"

export const metadata: Metadata = { title: "Home" }

export default async function CandidateHome() {
  const user = await getSessionUser()
  if (user && !(await isOnboarded(user.id))) redirect("/app/onboarding")
  const [data, cvs, feed, [programme]] = await Promise.all([
    getCandidate(),
    listCvs(),
    getOpportunities({}),
    getMemberships(),
  ])
  const intake = programme ? await getIntake(programme.id) : null
  const top = feed.data?.items.find((item) => item.match)
  const strong = feed.data?.items.filter((item) => item.match?.label === "strong").length ?? 0
  const candidate = data?.candidate
  const firstName = user?.fullName?.split(" ")[0]
  const cv = cvs?.[0]
  const countries = (candidate?.countries ?? [])
    .map((code) => COUNTRIES[code as keyof typeof COUNTRIES] ?? code)
    .join(", ")

  return (
    <div className="flex flex-col gap-gap-lg">
      <div className="flex flex-col gap-gap-md">
        <Headline
          as="h1"
          size="title"
          title={firstName ? `Welcome, ${firstName}` : "Welcome"}
          lede="Lynx is getting to know you. Here's where things stand."
        />
        {programme ? (
          <Notice tone={intake?.stage === "working" ? "success" : "info"} title={programme.name}>
            {intake?.stage === "working"
              ? `We're preparing your results. They're ready on ${longDate(intake.deliveryAt!)}.`
              : intake?.stage === "waiting"
                ? "We have a question for you. Your delivery date waits for the answer."
                : "Your place is confirmed. Your 14 days start when you send your form."}{" "}
            <Link
              href="/app/program"
              className="text-text-primary underline underline-offset-4 transition-colors duration-200 ease-standard hover:text-text-secondary"
            >
              Open your programme
            </Link>
          </Notice>
        ) : null}
      </div>
      <ul className="grid gap-4 md:grid-cols-3">
        <HomeTile
          title="Your CV"
          status={
            cv?.status === "parsed"
              ? `Read by Lynx · ${cv.fileName}`
              : cv
                ? `Not read yet · ${cv.fileName}`
                : "Not uploaded yet"
          }
          href="/app/cv"
          action={cv ? "Open your CV" : "Upload your CV"}
        />
        <HomeTile
          title="What you're looking for"
          status={
            candidate
              ? `${candidate.targetRoles.join(", ")}${countries ? ` · ${countries}` : ""}`
              : "Not set yet"
          }
          href="/app/profile"
          action="See your profile"
        />
        <HomeTile
          title="Opportunities"
          status={
            top
              ? `${strong ? `${strong} strong matches on your first page. ` : ""}Top: ${top.title}${top.company ? ` at ${top.company}` : ""}.`
              : feed.data?.matching.status === "ready"
                ? "No ranked matches yet. Browse the newest jobs in your countries."
                : "Lynx is ranking jobs for you. Your matches arrive in a few minutes."
          }
          href="/app/opportunities"
          action="See your opportunities"
        />
      </ul>
    </div>
  )
}
