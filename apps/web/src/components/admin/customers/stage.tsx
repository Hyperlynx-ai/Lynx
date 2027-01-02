import { INTAKE_STAGES, type IntakeStage } from "@lynx/shared/intake"
import { Badge } from "@lynx/ui/components/badge"

/** Where a customer stands in the programme; null: they haven't opened the form. */
export function IntakeBadge(props: { stage: IntakeStage | null; late?: boolean }) {
  if (!props.stage) return <Badge>Form not started</Badge>
  if (props.late) {
    return (
      <Badge tone="warning" dot>
        Overdue
      </Badge>
    )
  }
  return (
    <Badge tone={props.stage === "working" ? "accent" : "neutral"}>
      {INTAKE_STAGES[props.stage]}
    </Badge>
  )
}

/** Past the delivery date while we aren't waiting for the customer. */
export const isLate = (intake: { stage: IntakeStage; deliveryAt: string | null } | null) =>
  intake?.stage === "working" &&
  intake.deliveryAt !== null &&
  Date.parse(intake.deliveryAt) < Date.now()
