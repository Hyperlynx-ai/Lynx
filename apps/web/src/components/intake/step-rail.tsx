import { INTAKE_STEPS, type IntakeStep } from "@lynx/shared/intake"
import { cn } from "@lynx/ui/lib/utils"

const STEPS = Object.entries(INTAKE_STEPS) as [IntakeStep, string][]

/** The form's steps: any of them can be opened, a tick marks the complete ones. */
export function StepRail(props: {
  current: IntakeStep
  incomplete: Set<IntakeStep>
  onOpen: (step: IntakeStep) => void
}) {
  return (
    <nav aria-label="Steps of the form">
      <ol className="grid grid-cols-6">
        {STEPS.map(([step, label], i) => {
          const current = step === props.current
          const done = !props.incomplete.has(step)
          return (
            <li key={step}>
              <button
                type="button"
                aria-current={current ? "step" : undefined}
                aria-label={`${label}${done ? " (complete)" : ""}`}
                onClick={() => props.onOpen(step)}
                className={cn(
                  "flex h-full min-h-11 w-full cursor-pointer flex-col gap-1 border-t-2 pt-3 pr-3 text-left transition-colors duration-200 ease-standard hover:text-text-primary",
                  current ? "border-accent" : "border-border",
                  current ? "text-text-primary" : "text-text-secondary"
                )}
              >
                <span className="font-mono text-mono whitespace-nowrap">
                  {i + 1}
                  {done ? <span className="text-accent"> ✓</span> : null}
                </span>
                <span className="hidden text-label lg:block">{label}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
