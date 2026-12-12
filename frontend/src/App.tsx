import { useEffect, useMemo, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Info, RefreshCcw } from 'lucide-react'
import { useForm } from 'react-hook-form'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'

import { Header } from './components/Header'
import { NumberStepper } from './components/NumberStepper'
import { ResultsPanel } from './components/ResultsPanel'
import { SectorChips } from './components/SectorChips'
import { SegmentedControl } from './components/SegmentedControl'
import { Sidebar } from './components/Sidebar'
import { useTheme } from './hooks/useTheme'
import { useMeta, useOptimize } from './api/queries'
import { DEFAULT_BROKERAGE_FEE, DEFAULT_MAX_STOCKS, DEFAULT_TARGET_RETURN, MIN_WINDOW_DAYS } from './lib/constants'
import { formatDate, formatPercent, formatWeight, getEstimatedTradingDays, getWindowDays } from './lib/format'
import { toApiRequest } from './lib/toApiRequest'
import { optimizeFormSchema, type OptimizeFormValues } from './schemas/optimizeForm'
import type { ApiErrorCode, MetaResponse, OptimizeResponse } from './types/api'
import { ApiError } from './types/api'
import type { OptimizeRequest } from './types/api'

const getDefaultDateRange = (meta: MetaResponse) => {
  const to = new Date(`${meta.max_date}T00:00:00`)
  const from = new Date(to)
  from.setFullYear(to.getFullYear() - 5)
  return {
    fromDate: from.toISOString().slice(0, 10),
    toDate: meta.max_date,
  }
}

const getPresetRanges = (meta: MetaResponse) => {
  const end = new Date(`${meta.max_date}T00:00:00`)
  const ranges = [
    { label: '1Y', from: new Date(end), to: new Date(end) },
    { label: '3Y', from: new Date(end), to: new Date(end) },
    { label: '5Y', from: new Date(end), to: new Date(end) },
    { label: '10Y', from: new Date(end), to: new Date(end) },
    { label: 'All', from: new Date(`${meta.min_date}T00:00:00`), to: new Date(`${meta.max_date}T00:00:00`) },
  ]

  ranges[0].from.setFullYear(end.getFullYear() - 1)
  ranges[1].from.setFullYear(end.getFullYear() - 3)
  ranges[2].from.setFullYear(end.getFullYear() - 5)
  ranges[3].from.setFullYear(end.getFullYear() - 10)

  return ranges.map(({ label, from, to }) => ({
    label,
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  }))
}

const defaultFormState = (meta: MetaResponse): OptimizeFormValues => {
  const dates = getDefaultDateRange(meta)
  return {
    model: 'hard',
    fromDate: dates.fromDate,
    toDate: dates.toDate,
    autoSharpe: true,
    targetReturn: DEFAULT_TARGET_RETURN,
    maxStocks: DEFAULT_MAX_STOCKS,
    sectors: meta.sectors.map((sector) => sector.name),
    brokerageFee: DEFAULT_BROKERAGE_FEE,
  }
}

const friendlyError = (code?: ApiErrorCode | null, message?: string) => {
  switch (code) {
    case 'INFEASIBLE':
      return 'Infeasible portfolio: no portfolio satisfies these constraints. Try lowering the target return, raising K, selecting more sectors, or lowering brokerage fees.'
    case 'INSUFFICIENT_DATA':
      return 'Not enough data in this date range. Try a longer period.'
    case 'NETWORK':
      return "Can't reach the server. Is the backend running?"
    default:
      return message || 'Something went wrong while optimising the portfolio.'
  }
}

const getTotalSelectedSectorStocks = (sectors: MetaResponse['sectors'], selected: string[]) =>
  sectors.filter((sector) => selected.includes(sector.name)).reduce((total, sector) => total + sector.stock_count, 0)

const formatModelName = (model: 'easy' | 'hard') => (model === 'easy' ? 'Easy (QP)' : 'Hard (MIQP)')

function App() {
  const { data: meta, isLoading: isMetaLoading } = useMeta()
  const optimizeMutation = useOptimize()
  const { theme, setTheme } = useTheme()

  const [result, setResult] = useState<OptimizeResponse | null>(null)
  const [errorCode, setErrorCode] = useState<ApiErrorCode | null>(null)
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false)
  const [chartMode, setChartMode] = useState<'stock' | 'sector'>('stock')
  const [sortKey, setSortKey] = useState<'ticker' | 'sector' | 'weight'>('weight')
  const [sortAsc, setSortAsc] = useState(false)
  const [lastRequest, setLastRequest] = useState<OptimizeRequest | null>(null)

  const form = useForm<OptimizeFormValues>({
    resolver: zodResolver(optimizeFormSchema(meta || { min_date: '1999-01-04', max_date: '2026-01-30' })),
    defaultValues: defaultFormState({ min_date: '1999-01-04', max_date: '2026-01-30', total_stocks: 49, sectors: [] }),
    mode: 'onChange',
  })

  const { watch, setValue, reset, trigger, formState } = form
  const selectedModel = watch('model')
  const autoSharpe = watch('autoSharpe')
  const selectedSectors = watch('sectors')
  const fromDate = watch('fromDate')
  const toDate = watch('toDate')

  useEffect(() => {
    if (!meta) return
    reset(defaultFormState(meta))
  }, [meta, reset])

  useEffect(() => {
    if (!meta) return
    const maxAllowed = getTotalSelectedSectorStocks(meta.sectors, selectedSectors)
    if (watch('maxStocks') > maxAllowed && maxAllowed > 0) {
      setValue('maxStocks', maxAllowed, { shouldValidate: true })
    }
    if (selectedSectors.length === 0) {
      setValue('maxStocks', 1, { shouldValidate: true })
    }
  }, [meta, selectedSectors, setValue, watch])

  useEffect(() => {
    if (meta) trigger()
  }, [fromDate, toDate, selectedSectors, selectedModel, trigger, meta])

  const presetRanges = useMemo(() => (meta ? getPresetRanges(meta) : []), [meta])
  const maxSectorCount = useMemo(() => (meta ? getTotalSelectedSectorStocks(meta.sectors, selectedSectors) : 0), [meta, selectedSectors])
  const activeRange = useMemo(
    () => presetRanges.find((range) => range.from === fromDate && range.to === toDate),
    [presetRanges, fromDate, toDate],
  )

  const validDateWindow = !!fromDate && !!toDate && fromDate < toDate && getWindowDays(fromDate, toDate) >= MIN_WINDOW_DAYS

  const onSubmit = (values: OptimizeFormValues) => {
    const payload = toApiRequest(values)
    setLastRequest(payload)
    setResult(null)
    setErrorCode(null)
    optimizeMutation.mutate(payload, {
      onSuccess: (data) => {
        setResult(data)
        setErrorCode(null)
      },
      onError: (error) => {
        const apiError = error instanceof ApiError ? error : new ApiError('NETWORK', 'Unable to contact the optimizer.')
        setResult(null)
        setErrorCode(apiError.code)
      },
    })
  }

  const handleReset = () => {
    if (!meta) return
    reset(defaultFormState(meta))
    setResult(null)
    setErrorCode(null)
  }

  const isFormDisabled = !meta || optimizeMutation.isPending || !formState.isValid || !selectedSectors.length

  const handleSortChange = (column: 'ticker' | 'sector' | 'weight') => {
    if (sortKey === column) {
      setSortAsc((current) => !current)
    } else {
      setSortKey(column)
      setSortAsc(column === 'weight')
    }
  }

  const handleDownloadCsv = () => {
    if (!result) return
    const rows = result.allocations.map((item) => [item.ticker, item.sector, (item.weight * 100).toFixed(2)])
    const csvRows = [
      ['Ticker', 'Sector', 'Weight_%'],
      ...rows,
      [],
      ['Metric', 'Value'],
      ['Model', formatModelName(result.model)],
      ['Period', `${result.period.start} - ${result.period.end}`],
      ['Expected return', formatPercent(result.metrics.expected_return)],
      ['Volatility', formatPercent(result.metrics.volatility)],
      ['Sharpe ratio', String(result.metrics.sharpe_ratio)],
      ['Total fees', result.metrics.total_fees === null ? 'n/a' : formatPercent(result.metrics.total_fees)],
      ['Stocks held', String(result.metrics.num_stocks)],
      ['Target return', watch('autoSharpe') ? 'Auto-Sharpe' : `${watch('targetReturn')}%`],
      ['K', String(watch('maxStocks'))],
      ['Sectors', watch('sectors').join('; ') || '—'],
      ['Brokerage fee', `${watch('brokerageFee')}%`],
    ]
    const csv = csvRows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `portfolio_${result.model}_${result.period.start}_${result.period.end}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleDownloadPdf = () => {
    if (!result) return
    const doc = new jsPDF({ unit: 'mm', format: 'a4' })
    doc.setFillColor(255, 255, 255)
    doc.rect(0, 0, 210, 297, 'F')
    doc.setFontSize(18)
    doc.text('Optimised portfolio', 14, 18)
    doc.setFontSize(10)
    doc.text(`Model: ${formatModelName(result.model)}`, 14, 28)
    doc.text(`Period: ${formatDate(result.period.start)} – ${formatDate(result.period.end)}`, 14, 34)
    doc.text(`Trading days: ${result.period.trading_days}`, 14, 40)
    doc.text(`Target return: ${watch('autoSharpe') ? 'Auto-Sharpe' : `${watch('targetReturn')}%`}`, 110, 28)
    doc.text(`K: ${watch('maxStocks')}`, 110, 34)
    doc.text(`Fee: ${watch('brokerageFee')}%`, 110, 40)

    autoTable(doc, {
      startY: 48,
      head: [['Metric', 'Value']],
      body: [
        ['Expected return', formatPercent(result.metrics.expected_return)],
        ['Volatility', formatPercent(result.metrics.volatility)],
        ['Sharpe ratio', result.metrics.sharpe_ratio.toFixed(2)],
        ['Total fees', result.metrics.total_fees === null ? 'n/a' : formatPercent(result.metrics.total_fees)],
        ['Stocks held', String(result.metrics.num_stocks)],
      ],
      theme: 'grid',
      styles: { fontSize: 9, cellPadding: 3 },
      headStyles: { fillColor: [79, 70, 229], textColor: 255 },
    })

    autoTable(doc, {
      startY: (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ? (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable!.finalY + 8 : 110,
      head: [['Stock', 'Sector', 'Weight (%)']],
      body: result.allocations.map((item) => [item.ticker, item.sector, (item.weight * 100).toFixed(2)]),
      theme: 'grid',
      styles: { fontSize: 9, cellPadding: 3 },
      headStyles: { fillColor: [79, 70, 229], textColor: 255 },
    })

    doc.setFontSize(8)
    doc.text(`Generated on: ${new Date().toLocaleString()}`, 14, 285)
    doc.save(`portfolio_${result.model}_${result.period.start}_${result.period.end}.pdf`)
  }

  const retryOptimization = () => {
    if (!lastRequest) return
    setResult(null)
    setErrorCode(null)
    optimizeMutation.mutate(lastRequest, {
      onSuccess: (data) => {
        setResult(data)
        setErrorCode(null)
      },
      onError: (error) => {
        const apiError = error instanceof ApiError ? error : new ApiError('NETWORK', 'Unable to contact the optimizer.')
        setResult(null)
        setErrorCode(apiError.code)
      },
    })
  }

  return (
    <div className="app-shell">
      <Header theme={theme} onToggleTheme={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))} />

      <div className="portfolio-layout">
        <Sidebar
          footer={
            <div className="sidebar__actions">
              <button type="submit" form="optimizer-form" className="button button--primary" disabled={isFormDisabled}>
                {optimizeMutation.isPending ? 'Optimising…' : 'Optimise portfolio'}
              </button>
              <button type="button" className="button button--secondary" onClick={handleReset}>
                <RefreshCcw className="button__icon" />
                Reset
              </button>
            </div>
          }
        >
          <form id="optimizer-form" onSubmit={form.handleSubmit(onSubmit)} className="settings-form">
            <div className="settings-group">
              <SegmentedControl
                ariaLabel="Portfolio model"
                options={[
                  { label: 'Easy (QP)', value: 'easy' },
                  { label: 'Hard (MIQP)', value: 'hard' },
                ]}
                value={selectedModel}
                onChange={(value) => setValue('model', value, { shouldValidate: true })}
              />
              <p className="helper-text">
                {selectedModel === 'easy'
                  ? 'Idealised model. No fees, no stock limit, any sector.'
                  : 'Realistic model. Limits stock count, restricts sectors, accounts for brokerage fees.'}
              </p>
            </div>

            <div className="settings-group">
              <div className="field-label-row">
                <label htmlFor="fromDate" className="field-label">
                  Date range
                </label>
              </div>

              {isMetaLoading ? (
                <div className="date-grid date-grid--loading">
                  <div className="skeleton-block" />
                  <div className="skeleton-block" />
                </div>
              ) : (
                <>
                  <div className="date-grid">
                    <div>
                      <input
                        id="fromDate"
                        type="date"
                        min={meta?.min_date}
                        max={meta?.max_date}
                        {...form.register('fromDate')}
                        className="field-input"
                      />
                      {formState.errors.fromDate ? (
                        <p className="error-text">{String(formState.errors.fromDate.message)}</p>
                      ) : null}
                    </div>
                    <div>
                      <input
                        id="toDate"
                        type="date"
                        min={meta?.min_date}
                        max={meta?.max_date}
                        {...form.register('toDate')}
                        className="field-input"
                      />
                      {formState.errors.toDate ? <p className="error-text">{String(formState.errors.toDate.message)}</p> : null}
                    </div>
                  </div>

                  <div className="preset-range-row">
                    {presetRanges.map(({ label, from, to }) => (
                      <button
                        key={label}
                        type="button"
                        className={`preset-range${activeRange?.label === label ? ' is-active' : ''}`}
                        onClick={() => {
                          setValue('fromDate', from, { shouldValidate: true })
                          setValue('toDate', to, { shouldValidate: true })
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <p className="helper-text">
                    {validDateWindow ? `≈ ${getEstimatedTradingDays(fromDate, toDate)} trading days` : 'Choose a valid date range.'}
                  </p>
                </>
              )}
            </div>

            <div className="settings-group">
              <div className="field-label-row">
                <label className="field-label">Return optimization mode</label>
              </div>
              <SegmentedControl
                ariaLabel="Return optimization mode"
                options={[
                  { label: 'Optimal (Max Sharpe)', value: 'auto' },
                  { label: 'Manual target', value: 'manual' },
                ]}
                value={autoSharpe ? 'auto' : 'manual'}
                onChange={(value) => setValue('autoSharpe', value === 'auto', { shouldValidate: true })}
              />

              {autoSharpe ? (
                <p className="helper-text">
                  Automatically sweeps candidate target returns across the efficient frontier to maximize the portfolio Sharpe ratio.
                </p>
              ) : (
                <>
                  <div className="return-target-header">
                    <label htmlFor="targetReturn" className="field-label">
                      Target annual return
                    </label>
                    <span className="pill pill--subtle">{watch('targetReturn')}%</span>
                  </div>

                  <input
                    id="targetReturn"
                    type="range"
                    min={0}
                    max={50}
                    step={0.5}
                    value={watch('targetReturn')}
                    onChange={(event) => setValue('targetReturn', Number(event.target.value), { shouldValidate: true })}
                    className="field-range"
                  />

                  <div className="inline-number-field">
                    <input
                      type="number"
                      min={0}
                      max={50}
                      step={0.5}
                      value={watch('targetReturn')}
                      onChange={(event) => setValue('targetReturn', Number(event.target.value), { shouldValidate: true })}
                      className="field-input field-input--compact"
                    />
                    <span className="helper-text helper-text--inline">% per year</span>
                  </div>

                  <p className="helper-text">Minimum-risk portfolio that achieves at least this return.</p>
                </>
              )}
            </div>

            <div className={`settings-group ${selectedModel === 'easy' ? 'is-disabled' : ''}`}>
              <label htmlFor="maxStocks" className="field-label">
                Max stocks in portfolio (K)
              </label>
              <NumberStepper
                id="maxStocks"
                value={watch('maxStocks')}
                min={1}
                max={Math.max(1, maxSectorCount)}
                disabled={selectedModel === 'easy'}
                onChange={(next) => setValue('maxStocks', next, { shouldValidate: true })}
              />
              {selectedModel === 'easy' ? <p className="helper-text">Only used in Hard mode</p> : null}
            </div>

            <div className={`settings-group ${selectedModel === 'easy' ? 'is-disabled' : ''}`}>
              <SectorChips
                sectors={meta?.sectors ?? []}
                selected={selectedSectors}
                disabled={selectedModel === 'easy'}
                onChange={(next) => setValue('sectors', next, { shouldValidate: true })}
              />
              {formState.errors.sectors ? <p className="error-text">{String(formState.errors.sectors.message)}</p> : null}
            </div>

            <div className={`settings-group ${selectedModel === 'easy' ? 'is-disabled' : ''}`}>
              <div className="field-label-row field-label-row--with-icon">
                <label htmlFor="brokerageFee" className="field-label">
                  Brokerage fee (% per stock held)
                </label>
                <div className="info-tooltip" title="Cost charged for each stock you hold. More stocks means more fees.">
                  <button type="button" className="info-icon" aria-label="Brokerage fee information">
                    <Info className="info-icon__svg" />
                  </button>
                </div>
              </div>

              <div className="suffix-input">
                <input
                  id="brokerageFee"
                  type="number"
                  min={0}
                  max={5}
                  step={0.01}
                  disabled={selectedModel === 'easy'}
                  value={watch('brokerageFee')}
                  onChange={(event) => setValue('brokerageFee', Number(event.target.value), { shouldValidate: true })}
                  className="field-input field-input--suffix"
                />
                <span className="suffix-input__unit">%</span>
              </div>
              <p className="helper-text">Cost charged for each stock you hold. More stocks means more fees.</p>
            </div>
          </form>
        </Sidebar>

        <ResultsPanel
          result={result}
          isPending={optimizeMutation.isPending}
          errorMessage={errorCode ? friendlyError(errorCode, optimizeMutation.error instanceof Error ? optimizeMutation.error.message : undefined) : null}
          onRetry={retryOptimization}
          onDownloadCsv={handleDownloadCsv}
          onDownloadPdf={handleDownloadPdf}
          chartMode={chartMode}
          onChartModeChange={setChartMode}
          isDownloadMenuOpen={downloadMenuOpen}
          onToggleDownloadMenu={() => setDownloadMenuOpen((current) => !current)}
          sortKey={sortKey}
          sortAsc={sortAsc}
          onSortChange={handleSortChange}
          formatModelName={formatModelName}
          formatDate={formatDate}
          formatPercent={formatPercent}
          formatWeight={formatWeight}
          watchTargetReturn={watch('targetReturn')}
          watchAutoSharpe={watch('autoSharpe')}
          watchBrokerageFee={watch('brokerageFee')}
          watchMaxStocks={watch('maxStocks')}
          watchSectors={watch('sectors')}
          getEstimatedTradingDays={getEstimatedTradingDays}
          fromDate={fromDate}
          toDate={toDate}
        />
      </div>
    </div>
  )
}

export default App
