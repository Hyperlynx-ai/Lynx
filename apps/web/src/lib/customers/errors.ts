/** What the API's answers mean for an admin, and the way out. */
const ERRORS: Record<string, string> = {
  not_a_sheet_link:
    "That isn't a link to a Google Sheet. Copy it from the address bar while the sheet is open.",
  not_shared:
    "We aren't allowed to read this sheet. Ask its owner to share it as described above the link.",
  not_found: "We couldn't find it. Reload the page and check the link.",
  tab_missing: "That tab is no longer in the sheet. Ask the partner whether it was renamed.",
  columns_changed:
    "A column we need is gone or was renamed. Put the old header back, or add the list again.",
  too_many_rows: "The list has more than 5,000 rows. Split it into smaller ones.",
  sheets_unavailable: "Google didn't answer. Try again in a few minutes.",
  sheets_not_configured: "Google Sheets isn't set up yet. Upload the list as a file instead.",
  read_failed: "The list couldn't be read. Try again, and tell the developers if it stays.",
  sheet_already_added: "This tab is already one of the lists.",
  already_a_customer: "Someone with this email address already has a place in this programme.",
  payment_already_used: "Another customer has this payment number.",
  phone_unreadable: "Write the phone number with its country code, like +971 50 123 4567.",
  name_taken: "There is already a source with this name.",
  slug_taken: "Another channel uses this short link.",
  form_not_sent: "The customer hasn't sent the form, so they can still change it themselves.",
  question_closed: "This question was answered or taken back already. Reload the page.",
  draft_not_ready:
    "A new draft is already on its way, or we are still waiting for the customer. Reload the page.",
  links_not_configured: "Personal links aren't set up yet (EMAIL_LINK_SECRET is missing).",
}

export const customerError = (code: string) =>
  ERRORS[code] ?? "That didn't work. Try again in a moment."
