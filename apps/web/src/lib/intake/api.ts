import { cache } from "react"

import type { paths } from "@lynx/types/api"

import { load } from "@/lib/customers/api"

type Own = paths["/me/programmes/{programme}/intake"]["get"]["responses"]["200"]
export type Intake = NonNullable<Own["content"]["application/json"]["intake"]>
export type TeamQuestion = Intake["questions"][number]
export type CustomerIntake =
  paths["/admin/customers/{id}/intake"]["get"]["responses"]["200"]["content"]["application/json"]

/** The signed-in customer's form: null until they start it, undefined when it can't be read. */
export const getIntake = cache(async (programme: string): Promise<Intake | null | undefined> => {
  const { data } = await load<{ intake: Intake | null }>(
    `/me/programmes/${encodeURIComponent(programme)}/intake`
  )
  return data?.intake
})
