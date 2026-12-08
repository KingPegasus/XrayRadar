import { useState } from 'react'

const PLOT_HEIGHT = 140

/** Round a step up to 1, 2 or 5 × 10^n so axis ticks land on clean numbers. */
function niceStep(raw) {
  if (raw <= 1) return 1
  const pow = 10 ** Math.floor(Math.log10(raw))
  const unit = raw / pow
  const nice = unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10
  return nice * pow
}

/** Y-axis ticks from 0 to a clean ceiling at or above maxCount (at most ~4 intervals). */
export function computeYTicks(maxCount) {
  const max = Math.max(0, Number(maxCount) || 0)
  if (max === 0) return [0, 1]
  const step = niceStep(max / 4)
  const top = Math.ceil(max / step) * step
  const ticks = []
  for (let v = 0; v <= top; v += step) ticks.push(v)
  return ticks
}

/**
 * Which bar indexes get an x-axis date label. Labels are anchored on the most
 * recent day and repeat every `step` days back from it, so spacing is even and
 * "today" is always labelled.
 */
export function computeLabelIndexes(length) {
  if (length <= 0) return new Set()
  const step = length <= 8 ? 1 : length <= 16 ? 2 : length <= 45 ? 7 : Math.ceil(length / 6)
  const out = new Set()
  for (let i = length - 1; i >= 0; i -= step) out.add(i)
  return out
}

function parseDay(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1))
}

function formatShort(dateStr) {
  return parseDay(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

function formatLong(dateStr) {
  return parseDay(dateStr).toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  })
}

const fmtNum = (n) => Number(n || 0).toLocaleString('en-US')
const plural = (n, word) => `${fmtNum(n)} ${word}${n === 1 ? '' : 's'}`

export function EventFrequencyChart({ eventFrequency, showTitle = true }) {
  const [active, setActive] = useState(null)

  if (!eventFrequency || !eventFrequency.data || eventFrequency.data.length === 0) {
    return null
  }

  const { data, total } = eventFrequency
  const peak = data.reduce((m, [, c]) => Math.max(m, c || 0), 0)
  const maxCount = Math.max(eventFrequency.maxCount || 0, peak)
  const ticks = computeYTicks(maxCount)
  const yTop = ticks[ticks.length - 1]
  const labelIdx = computeLabelIndexes(data.length)
  const rangeLabel = data.length > 1
    ? `${formatShort(data[0][0])} – ${formatShort(data[data.length - 1][0])}`
    : formatShort(data[0][0])
  const activeRow = active != null ? data[active] : null

  const onKeyDown = (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      const last = data.length - 1
      // The first arrow press selects the most recent day; later presses move from there.
      const next = e.key === 'Home' ? 0
        : e.key === 'End' ? last
          : active == null ? last
            : Math.min(last, Math.max(0, active + (e.key === 'ArrowLeft' ? -1 : 1)))
      setActive(next)
    } else if (e.key === 'Escape') {
      setActive(null)
    }
  }

  return (
    <div className="freqChart">
      {showTitle && (
        <h3 className="freqChartTitle">Event Frequency</h3>
      )}
      <div className="freqChartWrap">
        <div className="freqChartBody">
          <div className="freqChartPlotRow">
            <div className="freqChartYAxis" style={{ height: PLOT_HEIGHT }} aria-hidden="true">
              {ticks.map((t) => (
                <span key={t} className="freqChartYTick" style={{ bottom: `${(t / yTop) * 100}%` }}>
                  {fmtNum(t)}
                </span>
              ))}
            </div>
            <div className="freqChartPlotCol">
              <div
                className="freqChartPlot"
                style={{ height: PLOT_HEIGHT }}
                role="group"
                tabIndex={0}
                aria-label={`Daily event counts, ${rangeLabel}. Use left and right arrow keys to read each day.`}
                onKeyDown={onKeyDown}
                onBlur={() => setActive(null)}
                onMouseLeave={() => setActive(null)}
              >
                {ticks.map((t) => (
                  <div
                    key={t}
                    className={`freqChartGridline${t === 0 ? ' freqChartBaseline' : ''}`}
                    style={{ bottom: `${(t / yTop) * 100}%` }}
                    aria-hidden="true"
                  />
                ))}
                {total === 0 && (
                  <div className="freqChartEmpty">No events in this period</div>
                )}
                <div className="freqChartBarsWrap">
                  {data.map(([date, count], idx) => {
                    const c = count || 0
                    const h = c > 0 ? Math.max(3, Math.round((c / yTop) * PLOT_HEIGHT)) : 0
                    return (
                      <div
                        key={`${date}-${idx}`}
                        className={`freqChartBarCol${active === idx ? ' isActive' : ''}`}
                        onMouseEnter={() => setActive(idx)}
                        title={`${formatLong(date)}: ${plural(c, 'event')}`}
                      >
                        {h > 0 && (
                          <div
                            className="freqChartBar"
                            style={{ height: `${h}px`, animationDelay: `${idx * 0.006}s` }}
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
                {activeRow && (
                  <div
                    className="freqChartTooltip"
                    role="status"
                    style={{
                      left: `${((active + 0.5) / data.length) * 100}%`,
                      transform: `translateX(${active < data.length * 0.15 ? '-15%' : active > data.length * 0.85 ? '-85%' : '-50%'})`,
                    }}
                  >
                    <strong>{plural(activeRow[1] || 0, 'event')}</strong>
                    <span>{formatLong(activeRow[0])}</span>
                  </div>
                )}
              </div>
              <div className="freqChartXAxis" aria-hidden="true">
                {data.map(([date], idx) => (
                  <div key={`${date}-${idx}`} className="freqChartXCell">
                    {labelIdx.has(idx) && <span className="freqChartBarLabel">{formatShort(date)}</span>}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="freqChartSummary">
            <span>Total: {total} event{total !== 1 ? 's' : ''} across {data.length} day{data.length !== 1 ? 's' : ''}</span>
            {peak > 0 && (
              <span className="freqChartSummaryMuted">· Peak {fmtNum(peak)}/day</span>
            )}
          </div>
          <table className="visuallyHidden">
            <caption>Daily event counts, {rangeLabel}</caption>
            <thead><tr><th scope="col">Date</th><th scope="col">Events</th></tr></thead>
            <tbody>
              {data.map(([date, count], idx) => (
                <tr key={`${date}-${idx}`}><td>{formatLong(date)}</td><td>{count || 0}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
