import { describe, expect, it } from "vitest"

import type { ListCell } from "../../shared/customers.js"
import { readDate, readPhone, readRows } from "./rows.js"

/** A made-up list with the headers a payment page exports. */
const HEADERS = ["Timestamp", "Payment ID", "Email", "Contact", "Customer Name", "Domain"]
const COLUMNS = {
  ...{ email: "Email", name: "Customer Name", phone: "Contact" },
  ...{ paymentRef: "Payment ID", paidAt: "Timestamp" },
}
const row = (over: Partial<Record<string, ListCell>> = {}): ListCell[] => {
  const cells: Record<string, ListCell> = {
    ...{ Timestamp: "2026-12-31T23:30:00", "Payment ID": "pay_1", Email: "asha@example.test" },
    ...{ Contact: 919876543210, "Customer Name": "Asha Rao", Domain: "example.test" },
    ...over,
  }
  return HEADERS.map((h) => cells[h] ?? null)
}

describe("readRows", () => {
  it("cleans a row and keeps the line it is on", () => {
    expect(readRows([HEADERS, [], row({ Email: " Asha@Example.test " })], COLUMNS)).toEqual([
      {
        key: "pay:pay_1",
        line: 3,
        name: "Asha Rao",
        email: "asha@example.test",
        phone: "+919876543210",
        payment_ref: "pay_1",
        // 23:30 in India.
        paid_at: "2026-12-31T18:00:00.000Z",
        problems: [],
        blocked: false,
      },
    ])
  })

  it("names what is wrong instead of guessing", () => {
    const rows = readRows(
      [
        HEADERS,
        row({ Email: null, "Payment ID": null }),
        row({ Email: "asha at example", "Payment ID": "pay_2" }),
        row({ "Payment ID": "pay_3", Contact: "9.19877E+11", Timestamp: "last week" }),
        row({ "Payment ID": "pay_3", Email: "ben@example.test" }),
      ],
      COLUMNS
    )!
    expect(rows.map((r) => [r.key, r.problems, r.blocked])).toEqual([
      ["line:2", ["email_missing"], true],
      ["pay:pay_2", ["email_invalid"], true],
      ["pay:pay_3", ["phone_unreadable", "date_unreadable"], false],
      ["pay:pay_3#5", ["repeated"], true],
    ])
    expect(rows[1]!.email).toBe("asha at example")
  })

  it("recognises a person without a payment number by the address, which isn't in the key", () => {
    const rows = readRows([["E-mail"], ["asha@example.test"], ["ASHA@example.test"]], {
      email: "E-mail",
    })!
    expect(rows[0]!.key).toMatch(/^email:[0-9a-f]{64}$/)
    expect(rows.map((r) => r.problems)).toEqual([[], ["repeated"]])
  })

  it("stops when a column it relies on is gone", () => {
    expect(
      readRows(
        [
          ["Timestamp", "Mail"],
          ["", "asha@example.test"],
        ],
        COLUMNS
      )
    ).toBeNull()
    expect(readRows([], COLUMNS)).toBeNull()
  })
})

describe("readPhone", () => {
  it.each([
    [919876543210, "+919876543210"],
    ["98765 43210", "+919876543210"],
    ["09876543210", "+919876543210"],
    ["+91-98765-43210", "+919876543210"],
    ["00971 50 123 4567", "+971501234567"],
    [971501234567, "+971501234567"],
    // Ten digits that no Indian mobile number starts with: which country?
    ["5012345678", null],
    ["9.19877E+11", null],
    ["12345", null],
    ["", null],
    [null, null],
  ])("%s -> %s", (given, expected) => {
    expect(readPhone(given)).toBe(expected)
  })
})

describe("readDate", () => {
  it.each([
    // A spreadsheet's date number: 2 January 2027, 12:00 in India.
    [46389.5, null, "2027-01-02T06:30:00.000Z"],
    ["2027-01-02 12:00:00", null, "2027-01-02T06:30:00.000Z"],
    ["2027-01-02T12:00:00+04:00", null, "2027-01-02T08:00:00.000Z"],
    ["02/01/2027 12:00:00", true, "2027-01-02T06:30:00.000Z"],
    ["01/02/2027 12:00", false, "2027-01-02T06:30:00.000Z"],
    // Nothing says which number is the day.
    ["02/01/2027", null, null],
    ["31/02/2027", true, null],
    [12, null, null],
    ["yesterday", true, null],
  ])("%s (day first: %s) -> %s", (given, dayFirst, expected) => {
    expect(readDate(given, dayFirst)).toBe(expected)
  })

  it("lets one clear date settle the whole column", () => {
    const rows = readRows(
      [
        ["Email", "Date"],
        ["a@example.test", "02/01/2027"],
        ["b@example.test", "31/12/2026"],
      ],
      { email: "Email", paidAt: "Date" }
    )!
    expect(rows[0]!.paid_at).toBe("2027-01-01T18:30:00.000Z")
  })
})
