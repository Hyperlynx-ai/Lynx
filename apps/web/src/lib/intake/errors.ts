/** What the API's answers mean for a customer, and the way out. */
const ERRORS: Record<string, string> = {
  wrong_type: "Upload the PDF that LinkedIn makes of your profile.",
  too_large: "This file is over 10 MB. LinkedIn's own PDF is much smaller.",
  upload_failed: "The upload failed. Check your connection and try again.",
  invalid_file: "That file can't be used. Upload the PDF that LinkedIn makes of your profile.",
  file_not_found: "The upload didn't finish. Try again.",
  not_a_profile: "This doesn't look like a LinkedIn profile. Save your profile as a PDF again.",
  daily_limit: "Lynx has read as many documents as it can for you today. Try again tomorrow.",
  read_failed: "Lynx couldn't read your documents just now. Try again in a minute.",
  ai_not_configured: "Lynx can't read documents right now. Try again later.",
  already_sent: "This form was sent already. Reload the page to see where it stands.",
  changed_meanwhile: "Your form changed in another window. Check it and send it again.",
  incomplete: "Something is still missing. The list shows what.",
  question_closed: "This question was answered or taken back. Reload the page.",
}

export const intakeError = (code: string) =>
  ERRORS[code] ?? "That didn't work. Check your connection and try again."
