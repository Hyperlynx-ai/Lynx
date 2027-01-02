/** Dates of the programme, the same for customers and for the team. */
const long = new Intl.DateTimeFormat("en-GB", {
  ...{ day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" },
})
const short = new Intl.DateTimeFormat("en-GB", {
  ...{ day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" },
})
export const longDate = (iso: string) => long.format(new Date(iso))
export const shortDate = (iso: string) => short.format(new Date(iso))
