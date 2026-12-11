import { MONTHS, type MonthStats } from './lib/climate'

const WIDTH = 720
const HEIGHT = 240
const PAD = { top: 20, right: 12, bottom: 28, left: 44 }
const PLOT_H = HEIGHT - PAD.top - PAD.bottom

type Props = { stats: MonthStats[]; months: number[]; currentMonth: number }

export function ClimateChart({ stats, months, currentMonth }: Props) {
  const rows = months.map((month) => stats[month])
  const tLow = Math.floor(Math.min(0, ...rows.map((s) => s.tMinMean)) / 5) * 5
  const tHigh = Math.ceil(Math.max(...rows.map((s) => s.tMaxMean)) / 5) * 5
  const rainHigh = Math.max(20, ...rows.map((s) => s.rainMm))
  const step = (WIDTH - PAD.left - PAD.right) / months.length
  const x = (i: number) => PAD.left + step * (i + 0.5)
  const yTemp = (t: number) => PAD.top + PLOT_H * (1 - (t - tLow) / (tHigh - tLow || 1))
  const yRain = (mm: number) => PAD.top + PLOT_H * (1 - mm / rainHigh)
  const line = (pick: (s: MonthStats) => number) => rows.map((s, i) => `${x(i)},${yTemp(pick(s))}`).join(' ')
  const band = `${line((s) => s.tMaxMean)} ${rows
    .map((s, i) => `${x(i)},${yTemp(s.tMinMean)}`)
    .reverse()
    .join(' ')}`
  const ticks = Array.from({ length: (tHigh - tLow) / 5 + 1 }, (_, i) => tLow + i * 5)

  return (
    <figure className="climate-chart">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Temperatura mínima, media y máxima y lluvia esperada por mes">
        {ticks.map((t) => (
          <g key={t}>
            <line className={t === 0 ? 'axis zero' : 'axis'} x1={PAD.left} x2={WIDTH - PAD.right} y1={yTemp(t)} y2={yTemp(t)} />
            <text className="tick" x={PAD.left - 6} y={yTemp(t) + 4} textAnchor="end">
              {t}°
            </text>
          </g>
        ))}
        {rows.map((s, i) => (
          <rect
            key={months[i]}
            className="rain-bar"
            x={x(i) - step * 0.3}
            y={yRain(s.rainMm)}
            width={step * 0.6}
            height={PAD.top + PLOT_H - yRain(s.rainMm)}
            rx={3}
          >
            <title>{`${MONTHS[months[i]]}: ${s.rainMm.toFixed(0)} mm de lluvia`}</title>
          </rect>
        ))}
        <polygon className="temp-band" points={band} />
        <polyline className="temp-line" points={line((s) => s.tMean)} />
        {rows.map((s, i) => (
          <g key={months[i]}>
            <circle className="temp-dot" cx={x(i)} cy={yTemp(s.tMean)} r={months[i] === currentMonth ? 5 : 3.5}>
              <title>{`${MONTHS[months[i]]}: ${s.tMinMean.toFixed(0)}° a ${s.tMaxMean.toFixed(0)}°, media ${s.tMean.toFixed(0)}°`}</title>
            </circle>
            <text className={months[i] === currentMonth ? 'month now' : 'month'} x={x(i)} y={HEIGHT - 8} textAnchor="middle">
              {MONTHS[months[i]]}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="legend">
        <span className="legend-item">
          <span className="key temp" /> T° media
        </span>
        <span className="legend-item">
          <span className="key band" /> mínima a máxima
        </span>
        <span className="legend-item">
          <span className="key rain" /> lluvia (máx. {rainHigh.toFixed(0)} mm)
        </span>
      </figcaption>
    </figure>
  )
}
