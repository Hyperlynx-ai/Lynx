# 0016: Emails: events, job alerts and the newsletter (Phase 8)

- Status: accepted
- Date: 2026-12-12
- Decided by: owner (the Phase 8 questions, all answered on 2026-12-12);
  details by the building agent.

## Context

Hyperlynx sends no email. Supabase's built-in sender only reaches the team
and allows a few an hour (KL-04), so addresses aren't confirmed at sign-up
(KL-29), invite links are copied by hand (KL-30), and people learn about an
application, an invitation or a review only when they next sign in (KL-33,
KL-54, KL-68). Candidates have been choosing "job alerts" and "newsletter"
since Phase 1 without getting either.

`hyperlynx.ai` serves the old site and the team's Google mailboxes (KL-14).
Its DNS is at Cloudflare, and its DMARC policy is strict (`p=quarantine`,
`adkim=s`, `aspf=s`): an email is only trusted if it is signed by exactly the
domain in its From address.

## Decision

### The owner's answers (2026-12-12)

**Domain:** `mail.hyperlynx.ai`, a subdomain used only for sending.
*Replaced on 2026-12-27:* emails come from `hyperlynx.ai` itself, from two
addresses (see "Two senders" below).

**Events that send an email**, besides job alerts and the newsletter:

| Who | What | When |
|---|---|---|
| Candidates | a new stage on an application, an invitation to apply, the result of an interview review | right away |
| Recruiters | the company is approved or not; the invite link for a colleague | right away |
| Recruiters | new applicants, per job | once a day |
| Admins | companies and interviews waiting for a review | once a day, only if something waits |

**Event emails are on from the start, and easy to turn off.** They are about
something the person did on Hyperlynx. Each has a turn-off link, Settings has
a switch for each kind, and every change is logged in `consents`. PRIV-03
gets a sentence saying so. Job alerts and the newsletter stay off until the
person turns them on.

**Confirming an address at sign-up:** built now, switched on once the domain
works and the owner has tested it.

**Replies:** none. Every email says that nobody reads replies, and links to the
site.

**Two senders (2026-12-27).** `support@hyperlynx.ai` sends the login emails and
everything about something the person did (applications, interviews, their
company, reviews). `updates@hyperlynx.ai` sends what they signed up for: job
alerts and the newsletter. Whoever blocks the newsletter still gets a password
reset. Both are real mailboxes of the team, so a reply doesn't bounce, but it
isn't answered.

Resend verifies the root domain for this. Its records sit on
`resend._domainkey` and `send`, next to Google's, and the strict DMARC policy
accepts the emails because they are signed by `hyperlynx.ai` itself. The price:
the team's own mail now shares its reputation with these emails, so the opt-in
rules, the turn-off links and the daily limit matter more (KL-89).

**Links in emails (2026-12-27)** open `lynx-web-pi.vercel.app` until the owner
connects `hyperlynx.ai` to the new site; then only `WEB_URL` changes.

**Job alerts (8.2):** every second day at 09:00 India time, at most 5 jobs,
skipped when there is nothing new.

**Newsletter (8.3):** Tuesdays at 09:00 India time. The candidate's best new
jobs, one CV or interview tip from their own gaps, and a short platform note
the owner writes. **No visa news:** Lynx has no checked source for it (AI-08),
so the sign-up wording no longer promises it. **Sent automatically from the
first issue**; automated checks drop an issue that mentions a job or a link we
don't have. Written by the models of `lynx_chat` (GLM first) as a new task in
`models.yaml`, overnight in small batches. Synthetic data only until a paid
key (AI-02).

### Decided while building 8.1

**Resend, called over HTTP.** One endpoint and two headers don't justify its
SDK. The free plan allows 100 emails a day and 3,000 a month; our own limit is
90 a day, which leaves room for the login emails Supabase sends through the
same account. What doesn't fit waits for the next day.

**Templates are React components in `packages/emails`,** rendered with
`@react-email/render`. The component packages of React Email were retired in
favour of `react-email`, which takes 1.3 s to import (Tailwind, syntax
highlighting): too slow for the API's cold start. A handful of table
components of our own replace it. The package is compiled to JavaScript when
dependencies are installed, because the deployed API can't load workspace
TypeScript (KL-19), and the API loads it only when it sends something.

**One queue, filled by the database.** A trigger on `notifications` adds a row
to `emails` for the kinds that are also emailed, so the bell and the inbox
can't disagree, and an event is never lost because a request was cut off. The
API sends what is queued right after the request that caused it, and an hourly
job sends whatever is left. `emails` is also the send log: it keeps the kind,
the state and the time, never the address, and empties the content once sent.
Rows are deleted after 180 days.

**GitHub Actions runs the hourly job,** like the jobs engine (ADR 0011):
Vercel's Hobby plan runs a Cron job once a day. It calls `/cron/emails`
with `CRON_SECRET`. The daily summaries are due from 09:00 India time and are
created by the first run after that, so a late run only delays them.

**Who never gets an email:** addresses on reserved test domains (`.test`,
`.example`, `example.com`), where every synthetic account is; unconfirmed
addresses; and anyone not listed in `EMAIL_ONLY_TO`. While confirmation is off,
Supabase marks every address as confirmed at sign-up, so anyone could type a
stranger's address and have us email them. So the list is empty by default, in
production too. `*` opens it to everyone with a confirmed address, after
confirmation is switched on.

**An email holds as little as possible.** Recruiters get the number of new
applicants per job, never names: an inbox is outside "delete my data" and
outside the rule that hiding a profile hides it everywhere (ADR 0014).

**Turn-off links work without signing in.** The link carries the person's id
and the kind of email, signed with `EMAIL_LINK_SECRET`. Opening it changes
nothing, because mail scanners open links; the button does. Mail apps that
offer "Unsubscribe" use the one-click standard (RFC 8058).

**Colleague invites are emailed only for approved companies,** at most 20 a
day per company. With addresses unconfirmed, anyone could otherwise use
Hyperlynx to email strangers at a company they don't belong to. The link is
still shown for copying, and it is sent at once and never queued: the database
keeps only its hash.

**Login emails** (confirm an address, reset a password) use the same design
and are written to `supabase/templates/` by a script. Their links open a page with
one button instead of signing in at once, so scanners of company mailboxes
don't use up the link, and they work on another device. They are switched on
with the domain, in a small PR of their own.

### Decided while building 8.2 (2026-12-27)

**The morning run comes from Vercel's daily cron.** In its first two weeks,
GitHub's "hourly" job ran every 3 to 7 hours, and the first run after 09:00 came
anywhere between 09:09 and 20:20. Vercel starts a daily job within the hour it
is set for, so one at 04:00 UTC reaches people between 09:30 and 10:30 India
time. GitHub's job stays for retries. Alerts are queued only between 09:00 and
13:00: a late job doesn't send them at night.

**What counts as a new match.** Strong and good matches among the candidate's
20 best that we never emailed them about, and that they haven't saved, hidden or
applied for; the best 5 of those. "Never emailed" and not "found since the last
alert", because `job_matches` is rebuilt at every match and keeps no history. So
the first alerts work through the 20 best, and later ones bring what enters
them.

**A job counts as shown only once its email is sent.** `emailed_jobs` is filled
by a trigger at that moment. While `EMAIL_ONLY_TO` holds emails back, nobody
loses their best matches to alerts they never got.

**Half of the candidates on even days, half on odd ones,** so the daily limit
reaches twice as many people. Everyone still gets at most one alert every two
days.

**No AI call.** The alert shows the reason Lynx already wrote when it ranked the
job (3.7).

### Decided while building 8.3 (2026-12-27)

**Written in GitHub Actions, sent by the queue.** `newsletter.yml` runs five
times between Monday evening and Tuesday morning in India, because GitHub skips
or delays scheduled jobs (KL-91). Each run writes the issues that are still
missing, three at a time, and adds them to `emails` with a send time of Tuesday
09:00. Sending, the daily limit, the turn-off link and the log are those of 8.1.

**Lynx writes two things only:** the opening and the tip. The jobs, their links
and the reason for each come from the database, as in a job alert, so Lynx can't
invent a job or a link there. The tip comes from what the last interview said to
improve, from what this week's jobs ask for and the CV doesn't show, or from a
weak spot in the CV. `newsletter_tips` remembers the tips given, so they don't
repeat.

**The automated checks** refuse a draft that has a link or an address, mentions
visas, permits or pay, uses a name or a number that isn't in the person's
details or this week's jobs, or puts a result in a suggested wording that the CV
doesn't give ("errors dropped"): someone could copy it into an application. Lynx gets one more try and is told what was wrong;
after that the next run tries again. Whoever has no issue by Tuesday gets none.

**With no new jobs, the issue is the tip and the note.** Unlike an alert, the
newsletter has something to say without jobs.

**On a Tuesday the newsletter replaces the job alert** for whoever gets both, and
a job in either is never emailed again.

**The team's note** belongs to one Tuesday and is read when the issue is sent, so
it can be edited until then on the admin page, and last week's note is never sent
twice. The admin page previews a made-up issue with it, never a candidate's own.

## Consequences

- The owner sets up a free Resend account, its DNS records in Cloudflare, and
  four secrets. Until then nothing is sent, and nothing breaks.
- A postal address is needed before the first job alert or newsletter; it is
  an environment variable, not in this public repository.
- About 90 emails a day is enough for a demo. Above that, Resend Pro ($20 a
  month) or a second day for the rest.
- ADR 0006's Inngest is still not used.
