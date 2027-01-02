# Component specs - Void terminal glass (v2)

Read this when building or changing a component. Tokens live in
`packages/ui/src/styles/theme.css`; shared components in
`packages/ui/src/components`. Build from those before writing new markup.

## Contents

- Buttons
- App shell and navbar
- Page header
- Cards (job card, candidate card, candidate profile, shortlists, application card, tiles)
- Badges and chips
- The Lynx reason box
- Forms, notices and errors
- Empty, loading and error states
- Tabs, filters and pagination
- Tables
- Popovers, toasts, dialogs and drawers
- Lynx chat (Phase 7: the Ask Lynx panel, Lynx's page)
- Interview room (Phase 5)
- Marketing blocks (five-up strip, logo strip, paired panel, feature grid, CTA band, footer)
- Email
- Radius reference

---

## Buttons

`Button` in `packages/ui`. Pick the variant by role, not looks.

| Variant | Background | Text | Radius | Height | Padding | Border | Use |
|---|---|---|---|---|---|---|---|
| `heroPrimary` | `#FFFFFF` | `#000000` | pill | 44px | 0 24px | - | the one primary action of a view |
| `heroSecondary` | transparent | white | pill | 44px | 0 24px | 1px `border` | the secondary action; per-item actions (Apply on a card) |
| `navbarCta` | `#FFFFFF` | black | pill | 36px | 0 16px | - | Sign up in the public navbar |
| `navUtility` | transparent | white | 4px | 23px | 0 14px | - | navbar dropdown triggers only |
| `terminal` | `#34D59A` | black mono | pill | 44px | 0 28px | - | marketing CTA band only; hover `#47D18C` |
| `mintFill` | `#E4F1EB` | `#131415` | 0 | 44px | 0 16px | - | inside the pale-mint band |
| `outlineSquare` | white | `#18191B` | 0 | 44px | 12px 16px | 1px `#18191B` | ruled layouts on the mint band |
| `link` | transparent | white | - | auto | 0 | - | text actions (Log in, Remove, Keep) |
| `ghostIcon` | transparent; `neutral-tint` on hover | `text-secondary`, white on hover | 0 | 36px square | - | - | icon-only actions (save, hide, close, more); always an `aria-label` and a `title` |

- Colours ease over 300ms (`ease-standard`); the press is `scale(0.97)` in
  150ms `ease-out` (built in). Disabled: 50% opacity, no pointer events.
- A toggled icon button (Save) uses `aria-pressed` and shows its state in
  mint (filled icon + `text-accent`).
- Icons: `lucide-react`, 16-18px, stroke as drawn, never emoji or unicode
  glyphs. A trailing `ArrowUpRight` marks a link that leaves the site.
- Destructive actions never get a red fill: a `link` or `heroSecondary`
  button, a second confirming click that names the thing ("Remove Acme"),
  and the consequence in text.

## App shell and navbar

- Public navbar: edge-to-edge, 64px, sticky, black, 0 radius, bottom hairline
  `border-subtle`; brand left; "For recruiters", "Log in" and the `navbarCta`
  pill right. No utility banner above it (removed in v2).
- App shell (candidate, recruiter, admin): the same bar with the brand, the
  area tag (`candidate`, `admin` in a hairline box, mono), the section nav
  (label style, active item white with a 1px white underline) and the
  account. Below `xl` the nav moves to its own row and scrolls sideways (no
  visible scrollbar); it never wraps or clips.

## Page header

`Headline` with `as="h1"` and `size="title"` on app screens (`display` or
`headline` on marketing), a `title` and a one- or two-sentence `lede`. No
eyebrow on app screens. A breadcrumb, when a page is nested ("Your CV /
Edit"), sits above the title in `text-small` grey with the parent as a link.

## Cards

`Card` in `packages/ui`: `<article>` on `bg-surface`, 1px `border`, 0
radius, `p-5 md:p-6`, children stacked with `gap-4`. `interactive` adds the
hover lift (2px, `border-strong`, 200ms `ease-out`) and is only for cards
whose whole surface is one link. Cards in a grid stretch to equal height;
their footer sits at the bottom (`mt-auto`).

### Job card (opportunities feed, built)

Top to bottom:

1. **Status row:** match `Badge` (Strong = `accent` with dot; Good and
   Partial = `neutral` with dot) and `Affiliated` (`accent`), left; Save
   (bookmark, toggles) and Hide (eye-off) `ghostIcon` buttons, right.
2. **Title:** `h3`, `text-heading`, white, clamped to two lines.
3. **Company and place:** `text-body`; company in white, " · ", place in
   grey ("Remote · Germany" for remote).
4. **Chips:** neutral badges for job type, "Posted 4 days ago", "Apply by
   5 Jan 2027". Missing facts are left out, never shown as a dash.
5. **Lynx reason box** (below), when there is a match reason.
6. **Footer:** "via <source>" in `text-small` grey (company boards read "via
   the company's careers page"; the source's terms decide the credit),
   right: `heroSecondary` "Apply on source" with `ArrowUpRight`, opening the
   source in a new tab.

Grid: one column on phones, two from `md`. The page's results count sits
above the grid in `text-small` grey with `tabular` digits.

### Candidate card (recruiter search and shortlists, 6.2-6.3 built)

Top to bottom:

1. **Status row** (only when there is something to show): Lynx's fit
   (`Strong fit` = `accent` with dot; `Good fit`, `Partial fit` = `neutral`
   with dot; nothing below 40), `Lynx Verified` (`accent` with dot) and
   "Interview score" with the number in mono (`neutral`).
2. **Who:** a 40px square with the initials on `neutral-tint` (an image
   later, `shrink-0`, `object-cover`), then the first name and initial
   ("Nia C.", `text-heading`) and the headline (white) · location (grey) in
   `text-body`, two lines at most. Search never shows the full name.
3. **Chips:** years of experience from the CV ("4.5 years of experience";
   the chosen level when the CV has no dates), then up to five skills.
4. **Lynx reason box** with Lynx's one sentence, once re-ranked.
5. **Footer:** "Wants to work in ..." in `text-small` grey, then a row with
   "View profile" (`heroSecondary` link, never prefetched: opening a
   profile is logged and counted) and the card's action on the right: in
   search the shortlist menu (`ghostIcon` `ListPlus`), on a shortlist
   "Remove" (`link`, confirmed by "Remove Nia C.").

The **shortlist menu** is a popover under its icon (`bg-surface`, 1px
`border`, `shadow-popover`, `w-72`, `animate-slide-up-fade` from the top
right): "Add Nia C. to" in label style, the company's lists as 44px rows
(name, and a mint `Check` "Added" / "Already in" after picking), then a
ruled "New shortlist" input with "Create and add" (`heroSecondary`).
Escape and a click outside close it; errors show in `error` under it.

### Candidate profile (recruiter, 6.3)

`/recruiter/candidates/[id]`: breadcrumb "Candidates / Profile", `Headline`
(the full name; lede "headline · place"), a badge row (Lynx Verified,
"Interview score 76" with the number in mono, "Applied to your jobs"), and
one `text-small` grey line with the views used ("12 of 50 profile views
used in the last 24 hours", numbers in mono; it says when this opening used
no view). Then two columns from `lg` (`minmax(0,1fr) 22rem`): the reading
column as ruled sections (Profile facts, Skills chips, Lynx verification
interview with the recording, CV with "Download CV" and "Read the CV here",
"With your company": applications with their stage badge and invitations,
dates in mono), and a sticky side column of three cards: **Contact** (email,
phone in mono, WhatsApp; or one grey sentence that they keep them private),
**Invite to apply** (one grey sentence, a "Job" select of open jobs not yet
invited or applied to, and the white pill: the one primary action of the
page; a success `Notice` per invitation sent), **Shortlists** (a native
checkbox row per list, "See all" link, and a ruled "New shortlist" form).
Past the day's views the page shows only an info `Notice` with the time the
next view frees up.

### Shortlists (recruiter, 6.3)

`/recruiter/shortlists`: page header, a "Shortlist name" input with
"Create shortlist" (`heroSecondary`, one row from `md`) that opens the new
list, then a table (Shortlist as a label-style link, Candidates in mono
right-aligned, Last change in mono). Empty: an `EmptyState` with a link to
search. `/recruiter/shortlists/[id]`: breadcrumb, `Headline` (the list's
name; lede with the count and who shares it), the candidate cards in the
search grid, and under a hairline "Delete shortlist" (`link`), confirmed by
a sentence on the consequence and "Delete <name>" (`heroSecondary`).

### Candidate search page (6.2, built)

`/recruiter/search`: page header, then a GET form (works without
JavaScript): the words in a full-width input ("Who are you looking for?"),
then country, level, years, skills, a "Lynx Verified" checkbox and the
`heroSecondary` "Search" button (one row from `lg`, two columns from `md`).
Before a search, an `EmptyState` names what to type, with three example
searches as links. After it: an info `Notice` when Lynx left protected words
out (quoting them) or matched by keywords; the count in `text-small` with
"Lynx read: ..." under it when the words became filters; "Clear search" as a
text link; Lynx's re-ranking status (`LoadingState` "lynx is reading the top
profiles" with one grey sentence, replaced by Lynx's order when it lands,
or one grey sentence when it is unavailable); then the cards, one column on
phones, two from `md`. Companies awaiting approval see an info `Notice`
instead of the form.

### Application card (4.3, built)

Candidate tracker (`/app/applications`): the stage badge on its own top row
(candidate words: Applied, Shortlisted, Hired, Not selected; "Withdrawn";
Shortlisted and Hired in mint, the rest neutral), then the company logo with
the job title (`text-heading`, two lines) and company, one grey sentence on
what the stage means, and a footer with "Applied 3 days ago" and the
actions ("Withdraw" as a `link` with a confirming "Withdraw from <job>",
"View job" as an outline pill).

Recruiter pipeline (`/recruiter/jobs/[id]/applicants`): compact cards (name,
roles · experience · place, "Applied today") in four stage columns from
`xl` (two from `md`, stacked on phones), each column headed by its name and
a mono count; or a table (tabs "Stages" / "Table"). The name is a link
stretched over the card (`after:absolute after:inset-0`), never an article
inside a link. Opening one shows the applicant drawer.

### Applicant drawer (4.3)

`Drawer` in `apps/web` (skill: Drawer): right side on desktop (max 42rem),
bottom sheet on phones, `ease-drawer` 350ms, backdrop `bg-background/70`,
Escape and the backdrop close it, focus stays inside. Content: stage badge
and "Applied for <job> on <date>", the stage moves (the first as the white
pill, the others outline, "Reject" a `link` with a confirming "Reject
<name>"), then ruled sections Contact (email, phone in mono, WhatsApp),
Profile, Answers, Note, CV ("Download CV" and "Read the CV here" in a
`details`), History (mono dates). A withdrawn application shows an info
`Notice` instead of the moves.

### Notifications (4.3)

The bell: a 36px `lucide` `Bell` link in the app bar before the account,
grey, white on hover with a `neutral-tint` ground; unread shows a 6px mint
dot and a mono count; its `aria-label` says "Notifications, 3 unread". The
page: a ruled list, newest first; each row a mint dot while unread (with
"New:" for screen readers), the title in label style, an optional grey
body, the time in small grey; the whole row links to the thing it is about.
Opening the page marks them read.

### Company logo (4.1)

`CompanyLogo` in `apps/web`: a square, 40 / 48 / 64px (`sm` / `md` / `lg`).
The uploaded image sits on `bg-surface` with a hairline and `object-contain`
(never stretched or cropped); without one, the company's initials in label
style on `neutral-tint`. Always `shrink-0` next to text. Logos are PNG, JPG
or WebP up to 2 MB in the public `company-logos` bucket.

### Review card (admin queues, 4.1)

A `Card` per item to decide on: logo and name (`text-heading`), the check
results as badges (accent when a check passed, warning with a dot when
someone must look), then the facts as a definition list (`dt` grey, `dd`
white, two columns from `md` with a 10rem label column, stacked on
phones), then the decision row under a hairline: the outline pill
"Approve <name>" and a `link` "Reject" that opens a note field and a
confirming "Reject <name>" with "Keep". Long names in button labels are
shortened (pills don't wrap).

### Interview review (admin, 5.6)

`/admin/interviews`: `Headline` + lede, the "To review" / "Reviewed" tabs
with counts in mono, then a two-column grid (one on phones) of `Card`s,
each one link to the review: the candidate's name (`text-heading`), a
`warning` dot "Needs review" or the decision badge (`accent` "Cleared",
neutral "Upheld"), the track, date, length and score (mono) in
`text-small`, and the flags counted ("2 × Phone in view · 1 × Left the
interview tab"). The review page: breadcrumb, the name as title with the
facts as lede, the summary and score badges, then "Flagged moments": a
line saying what the browser could and couldn't watch, an info `Notice`
when there is no recording, the 16:9 `<video controls>`, and the
`FlaggedMoments` list with a `link` "Watch from 01:07" per moment (seeks
3 s before it). A `Panel` "Decision" says what each choice does, shows an
upheld note in the reason box, and holds `heroSecondary` "Clear the flags"
with a `link` "Uphold" that opens a required note for the candidate,
"Uphold the flags" and "Keep". The transcript sits in a `details` at the
end.

### Customers (admin, 9.2)

`/admin/customers` with the tabs "Customers", "Partner lists" and "Sources"
(links). A customer row: name in `text-body`, each contact detail on its own
`text-small` line, the stage as a badge (`warning` dot "No link yet", neutral
"Link copied", `accent` "Joined") with its date in mono, then `CopyButton`
("Copy link", turns into "Copied") and "More", which opens the rarer actions in
place; each says in one line what it does before it is done. Adding a list is one
`Panel` that grows step by step under hairlines: where it is, which column holds
what (with the first value under each select), what adding it does, and a
checkbox to confirm before the one white pill.

### One customer (admin, 9.3)

`/admin/customers/<id>`: the name as the title with the contact details as its
lede, then four facts in a row (stage badge, form sent, results due, other
services), the questions we asked with "Take back" while one is open, and the
form as ruled lists (label on the left, answer on the right), long job postings
in a `details`.

### Job page (4.2)

`JobView` in `apps/web`: breadcrumb, `Headline` (title; lede "Company ·
place"), the badges (match, Affiliated) and facts as neutral chips (type,
salary, posted, apply by), then two columns from `lg`: the reading column
(the Lynx reason box, "About the job" with the description at 70ch, white
body text, `text-heading` section headings, bulleted lists) and a 22rem
side column with an "Apply" card (the one primary action) and a company
card (logo, name, about, "Visit the website" with `ArrowUpRight`). The side
column is sticky on desktop and follows the description on phones.
Descriptions are plain text: "- " lines become bullets and a short line
ending in ":" a heading; nothing is rendered as HTML.

### Job form and the Lynx draft box (4.2)

Panels per group (The role, Where, Pay, Description, Applying), each with a
`text-heading` title. "Draft with Lynx" sits in a `neutral-tint` box above
the description: a notes field, an outline pill with the `Sparkles` icon,
`LoadingState` while it writes, then an info `Notice` that says what Lynx
left out and offers "Undo" when it replaced the recruiter's own text. The
actions row ends the form: the white pill for the screen's main action
("Publish job", or "Save changes" once live), an outline pill for the
other, and `link` buttons with a naming confirmation for Close and Delete.

### Tiles (home dashboards)

Home tiles are cards in a uniform grid: `text-heading` title, one status
line in grey, one link action at the bottom (label style with a hairline
underline that turns mint on hover).

## Badges and chips

`Badge` in `packages/ui`: inline, 24px tall, `px-2`, 0 radius, `text-small`
500, never wraps (`whitespace-nowrap`, `shrink-0`). Tones `accent`,
`neutral`, `warning`, `error` use the matching tint background and text
colour; `dot` adds a 6px status dot in the text colour. Chips (facts like job
type and dates) are neutral badges without a dot. A badge is not a button;
filter chips that toggle are buttons with `aria-pressed`.

## The Lynx reason box

Lynx's explanation for a match, a score or a suggestion: a `neutral-tint`
box, 12px padding, `text-body` grey, starting with "Lynx: " in white 500.
No border, never a coloured bar down one side (impeccable bans side
stripes). One per card at most.

## Forms, notices and errors

| Element | Spec |
|---|---|
| Text input, select, textarea | transparent (`bg-background` for selects), 1px `border`, 0 radius, 44px tall, white text, grey placeholder |
| Focus | border `accent` plus the global 2px mint ring |
| Invalid | border `error` (`aria-invalid="true"`), message under the field in `error` with a mono `!` prefix |
| Label | above the control, label style; a hint under it in grey (`text-small` or body) |
| Checkbox, radio | native controls, 16px, mint accent colour (global) |
| Switch | 44 x 24 pill track, 1px border; on = mint border and mint knob. Saves at once, so no Save button beside it; a ruled row holds the label and one line of explanation on the left, the switch on the right, "Saved." under the list (Your emails, admin controls) |
| Error notice | `Notice tone="error"`: square, 1px `error` border, mono `!`, white title, grey body |
| Info notice | `Notice`: square, hairline border, white title, grey body |
| Success notice | `Notice tone="success"`: hairline border, mint mono marker |

Labels say what goes in ("Board name"), never a question; errors name the
field and the fix ("Use the board name from the careers-page URL").

### File drop (`components/file-drop.tsx`, 9.3)

One box for every upload: a dashed 1px `border`, 0 radius, 24px padding
(`compact`) or 32-40px, `accent` border while a file is dragged over it. Inside:
what to drop in `text-label`, then an outline "Choose a file" with the formats
and size beside it in `text-small` grey. The button is the white pill only when
the upload is what the page exists for. While a file is on its way, a
`LoadingState` and one line on how long it takes replace the content. A file that
is in place shows above the box as a success `Notice` titled with its name.

### Form in steps (the Core Program's form, 9.3)

For a form that takes more than one sitting. The steps are a six-column ruled
row: a 2px top line (`accent` for the open step, `border` for the others), the
number in mono with a mint tick when the step is complete, the name in
`text-label` from `lg` (numbers only below it). Every step can be opened at any
time. Under it, the step's heading and one line of help, then the fields in one
column of at most `max-w-3xl`. The last row holds "Continue" (the white pill),
"Back" and the state of saving ("Saving", "Saved") in grey; it sticks to the
bottom from `md`, and on phones it ends the page, so that it never meets the
"Ask Lynx" button. Fields save themselves; a field is only marked wrong after
somebody leaves it. The last step lists what is missing as links to the field.

### One-time link (invite links, 4.1)

A secret shown once (an invite link): a success `Notice` titled with what it
is for, one sentence on how it works ("works once, for that address, for 14
days; we show it only now"), the link in a mono block on `neutral-tint` that
wraps anywhere, and a `heroSecondary` "Copy link" with the `Copy` icon that
turns into `Check` "Copied". Stacked on phones, side by side from `md`.

## Empty, loading and error states

- **Empty:** `EmptyState`: a white first sentence saying what is missing and
  a grey second one with the next step; an action button when one exists.
- **Loading:** a skeleton in the content's shape (blocks of `neutral-tint`,
  no shimmer), or `LoadingState` for small areas. Show it only after about
  300ms, so fast loads don't flash.
- **Error:** an error `Notice` in place of the content, saying what failed
  and what to try.

## Tabs, filters and pagination

- **Tabs:** links or buttons in a row over a hairline; active tab white with
  a 1px white underline, others grey turning white on hover. Tabs that
  change the URL are links with `aria-current="page"`.
- **Filters:** a plain GET form (works without JavaScript): search input,
  selects, checkboxes, one `heroSecondary` "Show" button; one row from `lg`,
  two columns from `md`, stacked on phones. "Clear filters" is a text link,
  shown only when a filter is set.
- **Pagination:** "← Previous" and "Next →" text links with the "page 2 of 81"
  count in `text-small` grey.

## Tables

Hairline rows (`border-border-subtle` between rows, `border` around), header
cells `text-small` grey, body cells `text-body`; numbers right-aligned and
`tabular`; row hover `neutral-tint`; a selected row `accent-tint`. On phones a
wide table scrolls sideways inside its own box (`overflow-x-auto`) with its
first column readable; never the whole page.

## Popovers, toasts, dialogs and drawers

All on `bg-surface`, 1px `border`, 0 radius, `shadow-popover`.

- **Popover / menu:** opens from its trigger (origin-aware), 150-200ms
  `ease-out` from `scale(0.96)` + opacity.
- **Toast:** bottom right (bottom centre on phones), `text-body`, an
  optional tone dot, auto-dismiss after 5s (paused on hover and when the tab
  is hidden), and "Undo" when the action can be undone. Use a toast for
  confirmations, never for errors that need fixing.
- **Dialog:** only for a decision that needs protected focus (confirming a
  destructive action, a short form). Title `text-heading`, body, actions
  right with the primary last. 200ms in, 150ms out.
- **Drawer:** detail views over a list (an applicant in the pipeline), from
  the right on desktop, from the bottom on phones, 300-400ms
  `cubic-bezier(0.32, 0.72, 0, 1)`.

## Lynx chat (Phase 7)

- A single column, max 720px. Candidate messages right-aligned on
  `neutral-tint`; Lynx's messages left-aligned with no box, in `text-body`
  white, so long answers read like text. 0 radius.
- Streaming text appears as it arrives with no typewriter effect; a small
  three-dot status (grey, mono) while Lynx thinks.
- Anything Lynx creates or changes (a fact, a CV edit, a job shortlist) is
  shown as a card in the stream with accept / undo (see Lynx's cards).
- The composer is an input bar fixed to the bottom of the column: textarea
  (auto-grows to 6 lines), send `ghostIcon`; Enter sends, Shift+Enter new
  line.

### Ask Lynx and the chat panel (7.1, built)

- **Launcher:** "Ask Lynx" on every candidate and (7.4) recruiter page, fixed bottom-right
  (`right-6 bottom-6`, `md:right-10 md:bottom-8`): a `heroSecondary` pill
  on `bg-surface` with `shadow-popover` and a message icon. Hidden on
  `/app/lynx` (the page is the chat), in the interview room
  (`/app/interviews/new`) and in the CV editor (its own Ask Lynx per
  section, and a sticky save bar); for recruiters on `/recruiter/lynx`,
  onboarding and the join page. An `h-16` spacer ends the page so the button
  never covers its last lines.
- **Panel:** a non-modal dialog, so the page stays usable beside it. On
  desktop a right panel, `max-w-md`, `bg-surface`, `border-l`,
  `shadow-popover`; on phones full screen, sliding up, and following a
  link closes it. 350 ms `ease-drawer` (it is a drawer). It becomes visible
  at once on opening, so the message box can take focus, and hides only
  once it has slid away. Escape closes it and focus returns to the button.
  It stays mounted, so a reply keeps streaming while it is closed.
- **Panel header:** the chat's title (`text-label`, truncated), then
  `ghostIcon` buttons: Your chats (history icon, `aria-pressed`), New chat,
  Open Lynx's page (to `/app/lynx?chat=<id>`), Close. Chat switching waits
  while a reply streams.
- **Messages:** a `role="log"` region, `aria-busy` while Lynx writes. Each
  message has a hidden "You:" / "Lynx:" prefix for screen readers. Lynx's
  markdown allows paragraphs, lists, `strong` (as `font-medium`), `em`,
  `code` and links to the reader's own area only (`/app` for candidates,
  `/recruiter` for recruiters; any other link shows as text). The
  view follows the reply while the reader is at the bottom and stops if
  they scroll up.
- **Empty chat:** a short `text-body` secondary line, then up to three
  suggested questions as bordered (`border-border`, hover
  `border-border-strong`) `text-small` buttons that send at once.
- **Problems:** a `Notice` in the stream: the daily limit (neutral), a full
  chat (neutral, with "Start a new chat"), Lynx couldn't answer (error; the
  text goes back in the box).
- **Composer note:** under the box, `text-small` secondary: "Lynx can be
  wrong. Check visa rules and offers at the source."; for recruiters, "Lynx
  can be wrong. Read the CV and answers yourself before you decide." Right-aligned beside
  it, the messages left today when 5 or fewer remain, or a mono
  `1,850 / 2,000` count in the last 200 characters.

### Lynx's cards (7.2, built)

- What Lynx did in a reply sits under its text as cards: a hairline
  `border-border` box, 16px padding, `gap-sm`, 0 radius, each a labelled
  `section`. A small `Badge` names what happened (accent while it stands,
  neutral once undone or dismissed), with the category or CV section beside
  it in `text-small` secondary. While a reply streams, its cards appear as
  they come, without buttons; the buttons arrive with the saved reply.
- **Tool status:** while a tool runs, the three dots carry its label in mono
  secondary ("Reading your CV ..."), replaced by text or the card.
- **Jobs:** "Lynx found", then a ruled list: the title as a `text-label`
  link to the job's page, company · place, and Lynx's reason in
  `text-small` secondary.
- **Fact saved / updated:** the fact in `text-body` (an update shows the old
  words struck through above the new), then Undo as a `link` button and
  "What Lynx knows" to `/app/profile`. Undone: the badge says "Undone", the
  words are struck through, and one grey line says what that means.
- **CV edit:** like the editor's proposal: Lynx's explanation, the word diff
  (removed words struck through grey, added words underlined in mint),
  warnings as a `Notice`, then "Apply to my CV" (`heroSecondary`), Dismiss
  (`link`) and "Open the CV editor". Applied: "Saved as version n."
- **Practice interview:** the track and length in `text-body`, "Start
  practising" (`heroSecondary`) to the interview page, and the practices
  left today.
- A card whose action fails says why under it in `text-small` error
  (`role="alert"`): the CV changed since, the fact is gone.

### The recruiters' cards (7.4, built)

- **Candidates:** "Lynx found", the search in quotes (`text-small`
  secondary), then a ruled list of up to five people: the short name as a
  `text-label` link to the full profile (never prefetched: opening it is
  logged), the "Lynx Verified" badge, headline · years · place, and skills in
  `text-small` secondary. Under it "See all n in Candidates" and "Opening a
  profile uses one of your 50 a day." Results no longer kept: one
  `text-body` secondary line and "Search again".
- **Job draft:** "Lynx drafted", the title (`text-label`), type · level ·
  place, the description as plain text, what Lynx left out as unfair, then
  "Save as a draft" (`heroSecondary`) and Dismiss (`link`). Saved: the
  description folds away for "Add the pay, an apply-by date and questions
  before you publish it." and "Open the job".
- **Rewritten description:** "Lynx suggests", the job's title, the word diff
  as in a CV edit, "This job is live: candidates see the new description at
  once." when it is, then "Apply to the job", Dismiss and "Open the job".
  Applied: "Saved and live." or "Saved."
- Pressing a card's button never moves the reader: the card folds in place
  and stays in view.

### Lynx's page (7.1, built)

- `/app/lynx`, and `/recruiter/lynx` (7.4): `Headline` (title "Lynx" + lede), then two columns from
  `md` (`16rem` / `18rem` at `lg`, then the chat, max 720 px wide). The
  left column, sticky under the header: a "New chat" `heroSecondary`
  pill and the chat list. On phones the list folds behind a "Your chats
  (n)" link.
- **Chat list:** a ruled list (`border-t` + `border-b` rows). A row is the
  title (`text-label`, truncated) and the last message's date (mono,
  "11 Dec"). The open chat is on `accent-tint` with `aria-current`;
  others are secondary text that turns primary on `neutral-tint` hover.
- **Chat header:** the chat's title (`text-heading`) with Rename and Delete
  as `link` buttons. Rename swaps in a labelled input with "Save name" and
  Cancel. Delete asks in place: "Its messages are deleted too." then
  `Delete “<title>”` and Keep.
- The composer is sticky at the bottom of the window on `bg-background`
  with a `border-t`; the page scrolls, not an inner box.

## Interview room (Phase 5)

Setup runs on one page (`/app/interviews/new`, built in 5.2) in four steps:
consent, device check, room, end screen.

- **Choosing an interview** (`/app/interviews`): kind and track are radio
  groups drawn as `ChoiceCard`s (a ruled box per option, native radio,
  `has-checked` mint border and dot, a `text-small` note under the
  description such as "2 of 3 left today"; a disabled option says when it
  comes back). One `heroPrimary` "Set up interview" under them.
- **Consent:** `Headline` + lede, then one `Panel` with a ruled list of
  plain facts (who hears and sees the candidate, what is kept, who sees the
  results), the share choice for verification (on by default), the required
  consent `Checkbox`, and `heroPrimary` "Check camera and microphone",
  disabled until consent. Describe only what happens today. Verification
  adds the recording fact (kept 30 days, who can watch it), an "Also share
  the recording" `Checkbox` (off, disabled while results aren't shared) and
  names the recording in the agree label (5.5); practice says it isn't
  recorded. Verification also says it is proctored (5.6): what the browser
  checks, that unusual moments are noted with a small picture kept 30 days,
  that a person reviews anything serious and a flag never fails anyone; the
  agree label ends "recorded and proctored".
- **Device check:** mirrored 16:9 camera preview (hairline, `bg-surface`)
  beside a ruled list of checks (Camera, Microphone with a 4px mint level
  meter, Light, Sharpness, Framing), each a label and a `Badge`: `accent`
  when fine, `warning` with a one-line tip when it could be better, `neutral`
  while waiting. Light, sharpness and framing are advice and never block the
  start; a blocked or missing device is an error `Notice` with "Try again".
  A browser that can't record a verification interview gets an error
  `Notice` and "Start interview" stays disabled.
  Device `Select`s appear only when there is more than one. A verification
  interview opens in full screen when the candidate starts it (5.6), said in
  the note under the start button.
- **Room:** full-screen black over the app shell; the candidate's camera in
  a 16:9 frame with a hairline border; Lynx as a calm visual (seven mint bars
  reacting to its voice, the marketing bar-band motif), not a fake face.
- Status row: "Lynx" with a state `Badge` (listening, thinking, speaking),
  the main question in `text-small` grey ("Question 2 of 6", "2 of 6" on
  phones; from Lynx's participant attributes, hidden until the first
  question), elapsed time in mono against the planned length ("03:12 /
  12:00"). While recording (5.5): a red status dot (`size-2 rounded-pill
  bg-error`, `motion-safe:animate-pulse`) and "Recording" in `text-small`.
- Captions under the tiles (`aria-live="polite"`): Lynx's latest line in
  `text-lede`, the candidate's in `text-body` grey; a toggle turns them off.
- Controls in one row at the bottom: mute, camera, captions, end
  (`heroSecondary`, not red fill), all with labels for screen readers. End
  asks once inline ("End the interview now? It still counts...").
- Proctoring notices (5.6) are info `Notice`s, never alarms: one at a
  time, the most important first, titled with the flag's calm line ("We
  can see a phone. Put it away until the interview ends.") and a body
  saying the moment is noted and doesn't end or fail the interview. Leaving
  full screen adds a `heroSecondary` "Return to full screen"; tab and
  window notices stay 10 s after the candidate comes back.
- **End screen:** `Headline` saying how it ended (finished, ended early,
  didn't work, connection dropped), a `LoadingState` while Lynx saves the
  transcript, the length in mono, then "See your scorecard" (`heroPrimary`)
  and "Back to interviews". A verification interview's recording uploads
  there (5.5): "Saving your recording (30 MB). Keep this page open." with
  the percent in mono and a 4px progress bar (`bg-neutral-tint`, filled
  `bg-accent`, `role="progressbar"`); saved is a mint dot and "Recording
  saved"; a failure is an error `Notice` with "Upload again". The page warns
  before it's closed until the file is saved.
- **Scorecard** (5.4, on the interview page above the transcript): the
  overall score in mono at `text-title` with "/ 100" in mono grey, beside
  `Badge`s: `accent` with dot "Lynx Verified until 7 Dec 2027", or neutral
  "Lynx Verified needs 70 or more", and for verification whether the scores
  are shared. While proctoring flags wait for review (5.6) the badge is a
  `warning` dot "Lynx Verified after review"; upheld flags show a neutral
  "No Lynx Verified: flags upheld" and "Not shared". A `text-small` note says how it's scored and that recruiters
  see only the scores. Then a ruled list, one row per skill: the label, the
  `SkillMeter` (five 8x20px blocks, mint when filled, `bg-neutral-tint`
  otherwise, plus "4/5" in mono; `role="img"` with an `aria-label`), a
  one-line note, and "You said: “...”" in `text-small`. Then two `Panel`s
  side by side from `md` ("What went well", "What to work on") and a ruled
  "Question by question" list (number and topic, then what a stronger
  answer would add). No verdict word anywhere. While it's being scored: a
  `LoadingState` and one line saying it takes a minute or two; a failure is
  an error `Notice` with "Score it again"; too little said is an
  `EmptyState` ("Too short to score").
- **Recording** (5.5, verification, on the interview page between the
  scorecard and the transcript): the browser's own `<video controls>` in a
  16:9 frame (hairline `border`, `bg-surface`), then a `text-small` grey
  line: "Kept until 7 Jan 2027, then deleted. You and the Hyperlynx team can
  watch it" plus ", and so can recruiters you apply to" when shared.
  Uploading, didn't upload, deleted and never saved are `EmptyState`s that
  point to the transcript. **Sharing** follows: two `Checkbox`es (results;
  "Also share the recording", disabled unless results are shared), each
  saved on change; a failed save is an error `Notice`.
- **Integrity** (5.6, verification, on the interview page between the
  recording and sharing; not shown for interviews from before proctoring):
  a summary `Badge` with one grey line under it: `accent` dot "Clear",
  neutral "Minor flags", `warning` dot "Under review" (the badge waits, a
  flag never fails anyone), `accent` dot "Cleared after review", neutral
  "Flags upheld" followed by an info `Notice` with the reviewer's note, no
  badge, not shared, and the retake date. Then "Flagged moments" as a ruled
  list (`FlaggedMoments`): the time into the recording in mono, the flag's
  label, "For 8 s" in `text-small` grey (or "Picture deleted"), and the
  160x90 snapshot (hairline, `object-cover`) on the right when there is
  one; a `text-small` line says how long pictures are kept.
- **Interviews list:** a "Lynx Verified" line above the table when the
  badge is current (accent `Badge`, the score in mono, a link to the
  interview, "valid until"); the table has a Score column in mono.
- **Recruiter view** (applicant panel, "Lynx interview" section, only when
  the candidate shares a scored verification interview): the accent
  "Lynx Verified" `Badge` when current, the score in mono "/ 100" with the
  track and date in grey, a ruled list of skills with `SkillMeter`, and a
  `text-small` note that the scores are one input and the recruiter
  decides. Never the transcript, quotes or coaching. When the candidate
  shares the recording (5.5), the same 16:9 `<video controls>` follows, with
  a `text-small` line saying the candidate chose to share it. Next to the
  verified badge, the integrity summary (5.6) as a `Badge` with a dot:
  `warning` "Integrity under review", otherwise neutral ("Integrity checks
  clear", "Minor integrity flags", "Integrity cleared after review"). Never
  the flagged moments or pictures. The section is titled "Lynx verification
  interview" (5.7).
- **Job interviews** (5.7): the track picker on `/app/interviews` offers
  only the four general tracks (`CHOOSABLE_TRACKS`); job interviews start
  from a job's page. On the job page's side column, below the applying
  `Card`, a second `Card` "Practise for this job" (heading, one grey
  sentence, an outline `heroSecondary` "Start a practice interview"). When
  an affiliated job asks for an interview, the applying card's one white
  pill is "Take the Lynx interview" (a grey line before it when the last
  try failed on our side; an info `Notice` with a link while one is open),
  and becomes "Apply now" with a "See your interview" text link once taken.
  The apply page shows the same step in a `Panel` ("Take the Lynx interview
  first") instead of the form until then, and afterwards an info `Notice`
  above the form saying what the company sees. Consent and device check
  name the job in the lede ("The Lynx interview for Data Analyst at Acme";
  `[overflow-wrap:anywhere]`); the job's facts replace the sharing choices:
  what the company sees when you apply, and one try. The interview page's
  title is "Interview for <title>" with the company in the lede, a neutral
  "Goes with your application" `Badge`, and a `Panel` "Continue your
  application" with one white pill once it ended. The recruiter's applicant
  panel adds a "Lynx interview for this job" section above the verification
  one: the integrity `Badge`, the score in mono "/ 100" with "Completed" or
  "Ended early", the length and the date in grey, the ruled `SkillMeter`
  list (or a grey line while it isn't scored), and the `text-small` note
  that they never see the transcript or recording.

## Marketing blocks

- **Hero:** eyebrow (dot-grid glyph + label), `Headline` display + lede, pill
  pair, one fact line in `text-small` grey. No mono prompt line.
- **Five-up strip:** five equal columns (two on tablets, one on phones); each
  a label-style title on its own line, a grey sentence, then an illustrative
  data tile (scores, a diff, a bar band, sources) in mono or mint strokes.
- **Logo strip:** ~8 flat-grey marks, no dividers or boxes; may scroll with
  `infinityScroll` (paused under reduced motion).
- **Paired panel:** two columns, 128px gap; left a dot-grid glyph, `Headline`
  (headline size) + lede and short body; right one large visual. 240px
  section padding.
- **Feature grid (3x2):** uniform grid with hairline dividers; each cell a
  small mint glyph, a label-style title, grey body. Informational, no CTA.
  Use it once per page at most.
- **CTA band:** dark, a fine branching-line graphic behind, `Headline` +
  lede, white pill primary, outline secondary, optionally the `terminal`
  CTA.
- **Footer:** black; brand and link columns; copyright. No status claims
  unless they come from a real status page.

## Email

- Table-based layout, 600px max width, system font stack
  (`-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif`); Inter
  is not guaranteed in mail clients.
- Dark-safe light design: white ground, `#131415` text, `#5F636B` secondary,
  hairlines `#E3E5E8`, one mint (`#34D59A`) accent line or button border;
  buttons are bulletproof (table cell links), black fill with white text,
  0 radius.
- Built in `packages/emails`: `Layout` (a 3px mint line, the wordmark, a 26px
  title, the footer), `Paragraph`, `SectionTitle` (18px, between the parts of
  a longer email), `ButtonLink`, `ItemList`, `SmallPrint`.
  Use these; add a template, not a new style. `/admin/emails` previews all.
- The subject and the title say what happened ("Harbour Data invites you to
  apply for Data Analyst"), never "Update" or "Notification". One button, or
  one link per row; never both.
- Only what the reader needs to decide to open Hyperlynx: no other person's
  name in a recruiter's summary, no notes, no scores.
- Each job in an alert is a block: title, company and place, the Lynx reason,
  one "See the job" link; at most 5 jobs per email.
- The newsletter: an opening sentence or two, the jobs as in an alert, one tip
  as a row with one link, then the team's note. Its footer says that Lynx, our
  AI, wrote it.
- Footer in `SmallPrint`: why they got it, "Turn off these emails" (not for
  emails an account can't do without), the postal address the law requires.

## Radius reference

| Element | Radius |
|---|---|
| Navbar, cards, panels, badges, chips, inputs, selects, tables, dialogs, toasts, media | 0px |
| Nav-utility dropdown triggers | 4px |
| Hero, navbar, terminal and outline pill buttons; status dots; switches | 9999px |
