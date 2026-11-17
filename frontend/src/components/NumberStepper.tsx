import { Minus, Plus } from 'lucide-react'

type NumberStepperProps = {
  value: number
  min: number
  max: number
  disabled?: boolean
  id?: string
  onChange: (value: number) => void
}

export function NumberStepper({ value, min, max, disabled, id, onChange }: NumberStepperProps) {
  const safeMin = Number.isFinite(min) ? min : 1
  const safeMax = Number.isFinite(max) ? max : 1

  const handleDecrement = () => {
    if (disabled) return
    onChange(Math.max(safeMin, value - 1))
  }

  const handleIncrement = () => {
    if (disabled) return
    onChange(Math.min(safeMax, value + 1))
  }

  return (
    <div className="stepper">
      <button
        type="button"
        className="stepper__button"
        disabled={disabled || value <= safeMin}
        onClick={handleDecrement}
        aria-label="Decrease value"
      >
        <Minus className="stepper__icon" />
      </button>

      <input
        id={id}
        type="number"
        min={safeMin}
        max={safeMax}
        disabled={disabled}
        value={value}
        className="stepper__input"
        onChange={(event) => {
          const nextValue = Number(event.target.value)
          if (!Number.isFinite(nextValue)) return
          onChange(Math.max(safeMin, Math.min(safeMax, nextValue)))
        }}
      />

      <button
        type="button"
        className="stepper__button"
        disabled={disabled || value >= safeMax}
        onClick={handleIncrement}
        aria-label="Increase value"
      >
        <Plus className="stepper__icon" />
      </button>
    </div>
  )
}
