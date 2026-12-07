import { cn } from "@lynx/ui/lib/utils"

type ChoiceCardProps = {
  name: string
  value: string
  label: string
  description: string
  /** A short fact under the description ("2 of 3 left today"). */
  note?: string
  defaultChecked?: boolean
  disabled?: boolean
}

/**
 * One option of a radio group drawn as a ruled box (like the CV templates):
 * a native radio, so it works without JavaScript and with the keyboard. The
 * chosen box gets the mint border and dot (components.md, selected state).
 */
export function ChoiceCard({
  name,
  value,
  label,
  description,
  note,
  defaultChecked,
  disabled,
}: ChoiceCardProps) {
  return (
    <label
      className={cn(
        "group flex cursor-pointer flex-col gap-1 border border-border p-4 transition-colors duration-200 ease-standard",
        "hover:border-text-secondary has-checked:border-accent",
        "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
        "has-disabled:cursor-not-allowed has-disabled:opacity-50 has-disabled:hover:border-border"
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        defaultChecked={defaultChecked}
        disabled={disabled}
        className="peer sr-only"
      />
      <span className="flex items-center gap-2 text-label text-text-primary">
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-pill border border-border group-has-checked:border-accent group-has-checked:bg-accent"
        />
        {label}
      </span>
      <span className="text-body text-text-secondary">{description}</span>
      {note ? <span className="text-small text-text-secondary">{note}</span> : null}
    </label>
  )
}
