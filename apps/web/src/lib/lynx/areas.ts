/**
 * What differs between Lynx's chat for candidates and for recruiters (7.4):
 * where it lives, and what it says about itself. The panel, the page and the
 * conversation are the same.
 */
export type LynxArea = "candidate" | "recruiter"

export const LYNX_AREAS: Record<
  LynxArea,
  {
    /** The chat's routes in apps/api. */
    api: string
    /** Lynx's links may only point inside it. */
    home: string
    /** Lynx's own page. */
    page: string
    /** Pages without the Ask Lynx button. */
    hidden: RegExp[]
    /** An empty chat: what to ask, and first questions that send at once. */
    intro: string
    suggestions: string[]
    /** Under the message box. */
    note: string
    /** What a new chat still knows, when one is full. */
    newChat: string
  }
> = {
  candidate: {
    api: "/lynx",
    home: "/app",
    page: "/app/lynx",
    // Lynx's own page, the interview room (no help mid-interview) and the CV
    // editor, which has its own Ask Lynx per section and a save bar where the
    // button would sit.
    hidden: [
      /^\/app\/lynx(\/|$)/,
      /^\/app\/interviews\/new(\/|$)/,
      /^\/app\/cv\/[^/]+\/edit(\/|$)/,
    ],
    intro:
      "Ask about moving abroad, your CV or how Hyperlynx works. Lynx knows your profile and what you've told it.",
    suggestions: [
      "Which countries suit my profile?",
      "How can I make my CV stronger?",
      "How does the Lynx Verified badge work?",
    ],
    note: "Lynx can be wrong. Check visa rules and offers at the source.",
    newChat: "Lynx still knows your profile there.",
  },
  recruiter: {
    api: "/recruiter/lynx",
    home: "/recruiter",
    page: "/recruiter/lynx",
    // Lynx's own page, and setting up or joining a company: until then there
    // are no jobs or applicants to ask about.
    hidden: [
      /^\/recruiter\/lynx(\/|$)/,
      /^\/recruiter\/onboarding(\/|$)/,
      /^\/recruiter\/join(\/|$)/,
    ],
    intro:
      "Ask about your jobs and applicants, search for candidates, or have a job description written. Lynx informs; you decide.",
    suggestions: [
      "How are my jobs doing?",
      "Find React developers in Dubai",
      "Help me write a new job",
    ],
    note: "Lynx can be wrong. Read the CV and answers yourself before you decide.",
    newChat: "Lynx still knows your company and its jobs there.",
  },
}
