# 0012: Recruiters, affiliated jobs and applications (Phase 4)

- Status: accepted
- Date: 2026-11-29
- Decided by: owner (the eight Phase 4 questions, all answered on
  2026-11-29); details by the building agent.

## Context

Phase 4 lets recruiters join Hyperlynx, post jobs and manage applicants
(roadmap 4.1-4.3). The roadmap fixed the outline: self-serve sign-up with a
work email, an automatic email-domain check, manual approval by the
Hyperlynx team, every approved recruiter affiliated, one-click apply and a
simple pipeline. Constraints: no email sending until a domain and Resend are
set up (Phase 8), email confirmation is off for the same reason (KL-29), and
the Phase 3 jobs engine expires any job its source stops listing (7 days)
and deletes it 30 days later.

## Decision

**Companies (4.1).** One company per work-email domain; one company per
person. The recruiter enters the company's name, website, headquarters and
an optional logo and "about". The automatic check compares the email domain
with the website's domain (equal, or one a subdomain of the other). A
mismatch does not block anything: the admin queue flags it, because groups
and agencies often email from another domain (acme.ae vs acme.com).

**Approval.** Status lives on the company (pending, approved, rejected), so
every recruiter of an approved company is approved. Approval sets
`is_affiliated` (a flag, so it can become a paid tier later). A rejection
carries an optional note shown to the company's recruiters; editing a
rejected company sends it back to review. The website is fixed once
approved. Admins review in `/admin/recruiters`, which also shows how the
creator signed up (Google verifies the address; email and password don't
yet, KL-29).

**Colleagues.** Invite links only. A company admin creates a link for a
colleague's address on the company's email domain and sends it themselves
(no email until Phase 8, KL-30). The link carries a random token; only its
SHA-256 is stored, the API receives it in request bodies (never in a logged
URL), it works once, for that address, for 14 days. A same-domain sign-up
without a link is told to ask a colleague. A company always keeps an admin
(the longest-standing colleague is promoted when the last one leaves). A
company whose recruiters have all left can be claimed by the next
recruiter from its domain, and goes back to review.

**Who writes.** apps/api writes companies, members and invites with the
service role after checking membership and company role; the multi-step
writes (create a company with its admin, accept an invite) are database
functions so they are atomic. Row-level security still lets recruiters read
only their own company (defence in depth).

**Jobs (4.2).** Postings live in their own table (draft, published,
closed), outside the engine's expiry and deletion. Publishing copies the
job into `jobs` as source "Hyperlynx" with `is_affiliated`; closing expires
the copy. Feed ranking is unchanged: affiliated jobs are embedded and
matched like the rest, and among unranked jobs they come first (the feed's
existing order). The feed gains an "Affiliated only" filter and an in-app job
page with Apply. The form: title, type, field of work, seniority, country and
city, remote, an optional salary range (min, max, currency, per month or
year), description with "Draft with Lynx", an optional apply-by date, up to
three screening questions, and "Require Lynx interview". Only approved
companies publish; pending ones can draft.

**Interviews before Phase 5.** "Require Lynx interview" is saved and shown
now; until job interviews launch (5.7) candidates can still apply (KL entry
in 4.2).

**Applications (4.3).** The candidate chooses a CV version (default: the one
used for matching), answers the screening questions and may add a note (up
to 1,000 characters). Applying shares their profile, with contact details,
and that CV with the company, even if they hid their profile from search:
applying is consent for that company. One application per job; candidates
can withdraw. Stages: new, shortlisted, rejected, hired; candidates see
Applied, Shortlisted, Hired, Not selected (shown neutral). The pipeline is
stage columns on desktop and a list on phones, a table toggle, and a side
drawer per applicant with stage buttons (no drag-and-drop).

**Notifications** are in-app only until Phase 8: a bell with an unread count
and a list. Candidates hear about status changes; recruiters about new
applicants, approval and colleagues joining.

## Consequences

- Recruiters can be onboarded, approved and invited without any email
  infrastructure; the cost is manual link sharing (KL-30) and an approval
  step that carries the identity check until email confirmation is on
  (KL-29).
- The jobs engine needs one exception: affiliated jobs are never expired for
  being "unseen"; they leave the feed when closed or past their deadline.
- Applications point at postings, which are never deleted by the engine, so
  a candidate's history survives a job closing.
