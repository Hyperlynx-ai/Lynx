"use client"

import { writeAgain } from "@/app/admin/customers/actions"

import { Confirmed } from "./confirmed"

/** Asks Lynx for a new draft, with everything the customer has told us since. */
export const WriteAgain = ({ customer, item }: { customer: string; item: string }) => (
  <Confirmed
    variant="heroSecondary"
    label="Write a new draft"
    ask="Lynx writes it again tonight, with all the answers we have by then. This draft stays until the new one is there."
    yes="Write it again"
    act={() => writeAgain(customer, item)}
  />
)
