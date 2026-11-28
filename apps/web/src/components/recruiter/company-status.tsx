import { COMPANY_STATUSES, type CompanyStatus } from "@lynx/shared/recruiter"
import { Badge } from "@lynx/ui/components/badge"

/** A company's review status, and the Affiliated tag once approved (skill: Status). */
export function CompanyStatusBadges({
  status,
  isAffiliated,
}: {
  status: CompanyStatus
  isAffiliated: boolean
}) {
  return (
    <p className="flex flex-wrap gap-2">
      <Badge
        tone={status === "approved" ? "accent" : status === "pending" ? "warning" : "neutral"}
        dot
      >
        {COMPANY_STATUSES[status]}
      </Badge>
      {isAffiliated ? <Badge tone="accent">Affiliated</Badge> : null}
    </p>
  )
}
