# 0017: Hyperlynx Academy and the Core Program (Phase 9)

- Status: accepted
- Date: 2027-01-02
- Decided by: the owner (answers to sixteen questions), for the Hyperlynx team

## Context

Phase 9 was planned as a move of the old Academy site: four programmes with a
payment button. The Academy really sells one thing today, the **Core Program**:
a paid service that prepares a person for the job market of one country. Until
now the team ran it by email: an intake form, then CVs, a LinkedIn document and
a 90-day roadmap after 14 days. It has to run on the website, with AI doing the
drafting. Customers come from partner companies, who already took the payment,
and later from our own social media, where people pay us directly.

The repository is public: customer data, partner contracts, the starter-pack
documents and business figures never go into it (SEC-10).

## Decision

**The offer.** Core for **Dubai** only. Other countries and the Accelerator
don't appear on the site until they exist, but a programme has a country from
the start, so adding one is data, not code.

**What a Core customer gets on the website:**

| Part | Detail |
|---|---|
| 3 CVs | One per job posting the customer gives us, written for the role, not for that company. All three may aim at the same role |
| LinkedIn document | What to change, section by section, with ideas for posts. Follows the title marked as main |
| 90-day roadmap | For the main title |
| Starter pack | The guides, to download, from the first day |
| Group session and community | The next date, the meeting link and the invitation; the team runs them |
| Practice interviews | A paid add-on, only for Core customers |

No LinkedIn banner, no call, no weekly tracker and no message templates.

**Access** lasts 3 months; files stay available after that.

**14 days.** The clock starts when the form, the CV and the LinkedIn PDF are all
in. It pauses while we wait for an answer. The customer always sees the delivery
date, and results are released on that date.

**Three checks for every result:** the AI compares each fact with the
customer's CV and answers; a team member reads, edits and approves; then the
final approver does. Nothing is released without both people.

**Honesty.** The consent form and the privacy policy say that AI drafts the
documents and that people check them. Nothing on the site says or suggests that
they were written by hand, and asked directly, Lynx and the team say how it
works. Texts should sound natural and personal; we don't add mistakes on
purpose.

**Free and paid.** Free accounts upload a CV and edit it by hand: no AI editing
or tailoring, also not through Lynx's chat. Practice interviews are for Core
customers who buy them. An interview that a recruiter requires stays **free**:
nobody pays to apply for a job.

**Where customers come from:**

- A **source** is a partner company or a channel (Instagram, Facebook,
  WhatsApp, LinkedIn, other). Every customer has exactly one, kept for good.
- **Partners:** the website reads a shared Google Sheet every hour with a
  read-only service account, so that the sheet never has to be public. Until
  that account exists, the website reads a sheet that opens for anyone with its
  link, and warns the admin about it (KL-99). Any partner can also
  send an Excel or CSV file: an admin uploads it and matches its columns once.
  A list is linked to one product, so a list of webinar buyers can never open
  Core.
- **Direct:** each channel has its own short link. The first source a visitor
  came from is stored with the payment.
- Each partner customer gets a personal link that opens the account, whichever
  email address they use to sign up. All existing customers get one too.

**Payments:** Razorpay, for Core and for the interview add-on. Admins set prices
and discount codes. It is built and tested in test mode now; the seller's
details and live keys follow when direct sales start.

**AI provider:** the owner's paid Google key. No customer data goes to a free
tier (AI-02), so the free NVIDIA models stop being used for it. Every model,
embeddings included, is chosen in `models.yaml`, so that changing the provider
is a change in one file. Chunk 9.1 chose Gemini 3.8 Flash for writing, reading
and the chat, Gemini 3.5 Flash-Lite for sorting jobs and candidates, and
`gemini-embedding-2`.

**Emails** wait for the domain (ADR 0016). Until then the admin page shows each
customer's personal link, to copy and send by hand.

## How it is built

- **Tables:** `programmes`, `programme_prices`, `customer_sources` (with
  `customer_source_visits` and `account_sources`), `customer_lists`,
  `customer_list_rows`, `enrolments`, `intakes`, `intake_questions`,
  `deliverables` (with versions), `deliverable_reviews`, `resources`,
  `payments`, `discount_codes`, `contact_messages`.
- **Entitlements:** one function answers "may this person do this?" (AI editing,
  practice interviews, results, guides) from the enrolment. The API asks it
  everywhere; the website only hides what the API would refuse.
- **Staff:** `reviewer` and `final approver` are permissions given to people, not
  new account roles.
- **Results** use what exists: a Core CV is a `cv_versions` row with our
  templates and its PDF and Word export. LinkedIn document and roadmap are
  structured data with their own templates.
- **Writing** runs as a background job, never in a web request. Each result has
  an eval (AI-04) with made-up people, among them the cases that went wrong
  before (a wrong profession, an invented number).
- **Sensitive answers:** nationality, the passport name and salary are stored
  for the team. The name and nationality aren't sent to a model (AI-06). Visa
  questions are answered only from the guides (AI-08).
- **Consent** has three separate boxes: processing (needed), sharing with
  recruiters (optional) and contact about other services (optional).

**The intake form** keeps the team's questions, with these repairs: several jobs
instead of one; each question asked once; upload instead of a Drive link; the
CV is read first, so that people confirm instead of typing; "N/A" is never
required; drafts are saved.

## Assumptions, until the owner says otherwise

- The 3 months start on the delivery day, because the roadmap covers the 90 days
  after it. For customers from before the launch they start when the account
  opens.
- One round of corrections is included after delivery.
- Matching, job search and Lynx's chat stay free, with their daily limits.

## Consequences

- Features that free accounts have today are taken away (AI editing, practice
  interviews). Nobody outside the team uses them yet.
- Two people approve every result, so their time limits how many customers we can
  serve. The queue shows what is due first and warns two days ahead.
- The team's handbook, form and sales texts must match the table above.
- Before real customers use it: paid hosting and database plans, legal pages
  checked by a professional, and a small pilot (chunk 9.9).
