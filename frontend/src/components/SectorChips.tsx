type SectorOption = {
  name: string
  stock_count: number
}

type SectorChipsProps = {
  sectors: SectorOption[]
  selected: string[]
  disabled: boolean
  onChange: (next: string[]) => void
}

export function SectorChips({ sectors, selected, disabled, onChange }: SectorChipsProps) {
  const handleSelectAll = () => {
    if (disabled) return
    onChange(sectors.map((sector) => sector.name))
  }

  const handleClear = () => {
    if (disabled) return
    onChange([])
  }

  return (
    <div className="sector-control">
      <div className="sector-control__header">
        <span className="field-label">Sectors</span>
        <div className="sector-control__actions">
          <button type="button" className="text-action" onClick={handleSelectAll} disabled={disabled}>
            Select all
          </button>
          <button type="button" className="text-action text-action--muted" onClick={handleClear} disabled={disabled}>
            Clear
          </button>
        </div>
      </div>

      {sectors.length === 0 ? (
        <div className="empty-inline">No sectors available</div>
      ) : (
        <div className="sector-grid">
          {sectors.map((sector) => {
            const isSelected = selected.includes(sector.name)

            return (
              <button
                key={sector.name}
                type="button"
                className={`sector-chip${isSelected ? ' is-selected' : ''}`}
                disabled={disabled}
                onClick={() => {
                  if (disabled) return
                  const next = isSelected ? selected.filter((name) => name !== sector.name) : [...selected, sector.name]
                  onChange(next)
                }}
              >
                {sector.name} · {sector.stock_count}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
