import { Download, Search } from 'lucide-react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'

import type { OptimizeResponse } from '../types/api'

const chartPalette = [
  '#4F46E5', // Indigo
  '#0EA5E9', // Sky Blue
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#EF4444', // Coral Red
  '#8B5CF6', // Violet
  '#EC4899', // Pink
  '#14B8A6', // Teal
  '#F97316', // Orange
  '#6366F1', // Periwinkle
  '#84CC16', // Lime
  '#06B6D4', // Cyan
]

type ResultsPanelProps = {
  result: OptimizeResponse | null
  isPending: boolean
  errorMessage?: string | null
  lastRequest?: unknown
  onRetry?: () => void
  onDownloadCsv?: () => void
  onDownloadPdf?: () => void
  chartMode: 'stock' | 'sector'
  onChartModeChange: (next: 'stock' | 'sector') => void
  isDownloadMenuOpen: boolean
  onToggleDownloadMenu: () => void
  sortKey: 'ticker' | 'sector' | 'weight'
  sortAsc: boolean
  onSortChange: (column: 'ticker' | 'sector' | 'weight') => void
  formatModelName: (model: 'easy' | 'hard') => string
  formatDate: (value: string) => string
  formatPercent: (value: number) => string
  formatWeight: (value: number) => string
  watchTargetReturn: number
  watchAutoSharpe: boolean
  watchBrokerageFee: number
  watchMaxStocks: number
  watchSectors: string[]
  getEstimatedTradingDays: (fromDate: string, toDate: string) => number
  fromDate: string
  toDate: string
}

export function ResultsPanel({
  result,
  isPending,
  errorMessage,
  onRetry,
  onDownloadCsv,
  onDownloadPdf,
  chartMode,
  onChartModeChange,
  isDownloadMenuOpen,
  onToggleDownloadMenu,
  sortKey,
  sortAsc,
  onSortChange,
  formatModelName,
  formatDate,
  formatPercent,
  formatWeight,
  watchTargetReturn,
  watchAutoSharpe,
  watchBrokerageFee,
  watchMaxStocks,
  watchSectors,
  getEstimatedTradingDays,
  fromDate,
  toDate,
}: ResultsPanelProps) {
  if (!result && !isPending && !errorMessage) {
    return (
      <main className="results-panel results-panel--empty">
        <div className="empty-state">
          <div className="empty-state__icon">
            <Search className="empty-state__svg" />
          </div>
          <p className="empty-state__message">Choose your settings and run the optimiser to see your portfolio.</p>
        </div>
      </main>
    )
  }

  if (isPending) {
    return (
      <main className="results-panel">
        <div className="loading-skeleton">
          <div className="loading-skeleton__bar loading-skeleton__bar--wide" />
          <div className="loading-skeleton__cards">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="loading-skeleton__card" />
            ))}
          </div>
          <div className="loading-skeleton__chart-grid">
            <div className="loading-skeleton__chart" />
            <div className="loading-skeleton__chart" />
          </div>
          <div className="loading-skeleton__table" />
        </div>
      </main>
    )
  }

  if (errorMessage && !result) {
    return (
      <main className="results-panel results-panel--error">
        <div className="error-box">
          <h3>Portfolio error</h3>
          <p>{errorMessage}</p>
          {onRetry ? (
            <button type="button" className="button button--danger" onClick={onRetry}>
              Try again
            </button>
          ) : null}
        </div>
      </main>
    )
  }

  if (!result) {
    return <main className="results-panel" />
  }

  const chartData = (() => {
    const source = chartMode === 'stock' ? result.allocations : result.sector_weights
    const threshold = 0.02
    const items = source.filter((item) => item.weight > 0)
    const main: Array<{ name: string; value: number; color: string }> = []
    let otherTotal = 0

    items.forEach((item, index) => {
      const weight = item.weight
      const label = 'ticker' in item ? String(item.ticker) : String(item.sector)

      if (weight < threshold) {
        otherTotal += weight
        return
      }

      main.push({ name: label, value: weight, color: chartPalette[main.length % chartPalette.length] })
    })

    if (otherTotal > 0) {
  main.push({ name: 'Other', value: otherTotal, color: '#64748B' })
}

    return main
  })()

  const sortedAllocations = [...result.allocations]
    .filter((item) => item.weight * 100 >= 0.01)
    .sort((a, b) => {
      if (sortKey === 'weight') {
        return sortAsc ? a.weight - b.weight : b.weight - a.weight
      }
      if (sortKey === 'ticker') {
        return sortAsc ? a.ticker.localeCompare(b.ticker) : b.ticker.localeCompare(a.ticker)
      }
      return sortAsc ? a.sector.localeCompare(b.sector) : b.sector.localeCompare(a.sector)
    })

  const periodLabel = `${formatDate(result.period.start)} – ${formatDate(result.period.end)} · ${getEstimatedTradingDays(fromDate, toDate)} trading days`

  return (
    <main className="results-panel">
      <div className="results-panel__header">
        <div>
          <div className="results-panel__title-row">
            <h2>Optimised portfolio</h2>
            <span className="pill pill--accent">{formatModelName(result.model)}</span>
          </div>
          <p className="results-panel__meta">Data: {periodLabel}</p>
        </div>

        <div className="download-menu">
          <button type="button" className="button button--secondary button--compact" onClick={onToggleDownloadMenu}>
            <Download className="button__icon" />
            Download
          </button>

          {isDownloadMenuOpen ? (
            <div className="download-menu__popup">
              <button type="button" className="download-menu__item" onClick={onDownloadCsv}>
                CSV
              </button>
              <button type="button" className="download-menu__item" onClick={onDownloadPdf}>
                PDF
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="metric-grid">
        {[
          { label: 'Expected return (annual)', value: formatPercent(result.metrics.expected_return) },
          { label: 'Volatility (annual risk)', value: formatPercent(result.metrics.volatility) },
          { label: 'Sharpe ratio', value: result.metrics.sharpe_ratio.toFixed(2) },
          { label: 'Total brokerage fees', value: result.metrics.total_fees === null ? 'n/a' : formatPercent(result.metrics.total_fees) },
          { label: 'Stocks held', value: String(result.metrics.num_stocks) },
        ].map((card) => (
          <div key={card.label} className="metric-card">
            <p className="metric-card__label">{card.label}</p>
            <p className="metric-card__value">{card.value}</p>
            <p className="metric-card__helper">
              {card.label === 'Stocks held'
                ? `of ${result.metrics.num_stocks} available`
                : card.label === 'Total brokerage fees' && result.metrics.total_fees === null
                  ? 'Easy mode'
                  : 'Portfolio summary'}
            </p>
          </div>
        ))}
      </div>

      <div className="chart-layout">
        <div className="panel-card panel-card--chart">
          <div className="panel-card__header panel-card__header--tight">
            <div className="segmented-control segmented-control--small" role="tablist" aria-label="Chart view mode">
              {(['stock', 'sector'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-pressed={chartMode === mode}
                  aria-selected={chartMode === mode}
                  className={`segmented-control__option${chartMode === mode ? ' is-active' : ''}`}
                  onClick={() => onChartModeChange(mode)}
                >
                  {mode === 'stock' ? 'By stock' : 'By sector'}
                </button>
              ))}
            </div>
          </div>

          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={chartData} dataKey="value" nameKey="name" innerRadius={64} outerRadius={94} paddingAngle={2} stroke="transparent">
                  {chartData.map((entry, index) => (
                    <Cell key={`${entry.name}-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value) => `${(Number(value ?? 0) * 100).toFixed(2)}%`}
                  contentStyle={{
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: '12px',
                    color: 'var(--text)',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel-card panel-card--breakdown">
          <div className="panel-card__header">
            <p className="field-label">Breakdown</p>
            <span className="results-panel__meta results-panel__meta--inline">
              {chartMode === 'stock' ? `${result.metrics.num_stocks} stocks` : `${result.sector_weights.length} sectors`}
            </span>
          </div>

          <div className="breakdown-list">
            {chartData.map((item) => (
              <div key={item.name} className="breakdown-row">
                <div className="breakdown-row__label">
                  <span className="breakdown-row__dot" style={{ backgroundColor: item.color }} />
                  <span>{item.name}</span>
                </div>
                <span className="breakdown-row__value">{(item.value * 100).toFixed(2)}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="panel-card panel-card--table">
        <div className="table-scroll">
          <table className="portfolio-table">
            <thead>
              <tr>
                {(['ticker', 'sector', 'weight'] as const).map((column) => (
                  <th key={column}>
                    <button type="button" className="table-sort-button" onClick={() => onSortChange(column)}>
                      {column === 'ticker' ? 'Stock (ticker)' : column === 'sector' ? 'Sector' : 'Weight (%)'}
                      {sortKey === column ? <span className="sort-indicator">{sortAsc ? '↑' : '↓'}</span> : null}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sortedAllocations.map((item, index) => (
                <tr key={`${item.ticker}-${index}`}>
                  <td className="table-cell table-cell--strong">{item.ticker}</td>
                  <td className="table-cell table-cell--muted">{item.sector}</td>
                  <td className="table-cell">
                    <div className="weight-bar-wrap">
                      <div className="weight-bar">
                        <div className="weight-bar__fill" style={{ width: `${item.weight * 100}%` }} />
                      </div>
                      <span className="weight-bar__label">{(item.weight * 100).toFixed(2)}%</span>
                    </div>
                  </td>
                </tr>
              ))}
              <tr className="portfolio-table__total">
                <td colSpan={3}>Total {formatWeight(1)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="results-inline-meta">
        <span>{watchAutoSharpe ? 'Auto-Sharpe' : `Target ${watchTargetReturn}%`}</span>
        <span>{watchMaxStocks} max stock(s)</span>
        <span>{watchSectors.length} sector(s)</span>
        <span>Fee {watchBrokerageFee}%</span>
      </div>
    </main>
  )
}
