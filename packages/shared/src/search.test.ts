import { describe, expect, it } from "vitest"

import { fitLabel, keywordQuery, SearchInput, searchKey } from "./search"

describe("SearchInput", () => {
  it("fills defaults and trims the words", () => {
    expect(SearchInput.parse({ query: "  React developer " })).toEqual({
      query: "React developer",
      countries: [],
      levels: [],
      minYears: null,
      skills: [],
      verifiedOnly: false,
      minScore: null,
      postingId: null,
    })
  })

  it("refuses unknown countries and levels, and long queries", () => {
    expect(SearchInput.safeParse({ countries: ["XX"] }).success).toBe(false)
    expect(SearchInput.safeParse({ levels: ["guru"] }).success).toBe(false)
    expect(SearchInput.safeParse({ query: "x".repeat(301) }).success).toBe(false)
  })
})

describe("keywordQuery", () => {
  it("lets any word match and drops search operators and symbols", () => {
    expect(keywordQuery('React developer -"senior" OR c++')).toBe(
      "react or developer or senior or c++"
    )
    expect(keywordQuery("and or not")).toBe("")
    expect(keywordQuery("Node.js, node.js; NODE.JS.")).toBe("node.js")
  })
})

describe("searchKey", () => {
  it("is the same for the same search written differently", () => {
    const a = SearchInput.parse({ query: "React  Developer", countries: ["DE", "AE"] })
    const b = SearchInput.parse({ query: "react developer", countries: ["AE", "DE", "AE"] })
    expect(searchKey(a)).toBe(searchKey(b))
    expect(searchKey(a)).not.toBe(searchKey({ ...a, verifiedOnly: true }))
  })
})

describe("fitLabel", () => {
  it("labels Lynx's fit", () => {
    expect([fitLabel(92), fitLabel(60), fitLabel(40), fitLabel(39), fitLabel(null)]).toEqual([
      "strong",
      "good",
      "partial",
      null,
      null,
    ])
  })
})
