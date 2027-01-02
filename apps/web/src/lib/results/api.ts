import type { paths } from "@lynx/types/api"

/** One of a customer's results with everything about its newest draft (9.4). */
export type ResultPage =
  paths["/admin/customers/{id}/results/{item}"]["get"]["responses"]["200"]["content"]["application/json"]
export type Result = ResultPage["result"]
export type Check = ResultPage["checks"][number]
