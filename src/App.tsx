import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import {
  MONTHS,
  fetchForecast,
  fetchHistory,
  forecastAlerts,
  recommend,
  topCrops,
  type City,
  type Crop,
  type ForecastDay,
  type MonthStats,
} from './lib/climate'
import { ClimateChart } from './ClimateChart'
import './App.css'

const MONTHS_LONG = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
]
const ALERT_LABEL = { helada: 'Helada', lluvia: 'Lluvia', calor: 'Calor' } as const

function normalizeText(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

function formatHarvestDate(days: number) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })
}

function forecastLabel(day: ForecastDay) {
  if (day.tMin <= 1) return { label: 'Helada', kind: 'helada' }
  if (day.rain >= 10) return { label: 'Lluvia', kind: 'lluvia' }
  if (day.tMax >= 32) return { label: 'Calor', kind: 'calor' }
  return null
}

function SkeletonPanel({ rows, variant = 'list' }: { rows: number; variant?: 'list' | 'table' }) {
  return (
    <section className="panel skeleton-panel" aria-hidden="true">
      <div className="skeleton skeleton-heading" />
      <div className={`skeleton-rows ${variant}`}>
        {Array.from({ length: rows }, (_, index) => (
          <div className="skeleton skeleton-row" key={index} />
        ))}
      </div>
    </section>
  )
}

export default function App() {
  const [cities, setCities] = useState<City[]>([])
  const [crops, setCrops] = useState<Crop[]>([])
  const [cityId, setCityId] = useState<number | null>(null)
  const [region, setRegion] = useState('')
  const [stats, setStats] = useState<MonthStats[] | null>(null)
  const [forecast, setForecast] = useState<ForecastDay[] | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [forecastLoading, setForecastLoading] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [forecastError, setForecastError] = useState<string | null>(null)
  const [dataError, setDataError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [onlyIdeal, setOnlyIdeal] = useState(false)
  const [openCropId, setOpenCropId] = useState<number | null>(null)
  const defaultSelectionInitialized = useRef(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      supabase.from('cities').select('*').order('lat', { ascending: false }),
      supabase.from('crops').select('*').order('name'),
    ]).then(([cityResult, cropResult]) => {
      if (cancelled) return
      setCities(cityResult.data ?? [])
      setCrops(cropResult.data ?? [])
      const errors = [
        cityResult.error && `No se pudieron cargar las ciudades: ${cityResult.error.message}`,
        cropResult.error && `No se pudieron cargar las verduras: ${cropResult.error.message}`,
      ].filter(Boolean)
      setDataError(errors.length ? errors.join(' · ') : null)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const city = cities.find((c) => c.id === cityId) ?? null
  const regions = useMemo(() => {
    const northernmost = new Map<string, number>()
    for (const c of cities) northernmost.set(c.region, Math.max(northernmost.get(c.region) ?? -Infinity, c.lat))
    return [...northernmost.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name)
  }, [cities])
  const visibleCities = region ? cities.filter((c) => c.region === region) : cities

  useEffect(() => {
    if (!cities.length || defaultSelectionInitialized.current) return
    defaultSelectionInitialized.current = true
    const requestedId = new URLSearchParams(window.location.search).get('ciudad')
    const selected =
      cities.find((c) => String(c.id) === requestedId) ?? cities.find((c) => c.name === 'Santiago')
    if (!selected) return
    setRegion(selected.region)
    setCityId(selected.id)
    window.history.replaceState(null, '', `?ciudad=${selected.id}`)
  }, [cities])

  useEffect(() => {
    let cancelled = false
    if (!city) {
      setStats(null)
      setForecast(null)
      setHistoryLoading(false)
      setForecastLoading(false)
      return
    }
    setHistoryLoading(true)
    setForecastLoading(true)
    setHistoryError(null)
    setForecastError(null)
    setStats(null)
    setForecast(null)
    fetchHistory(city)
      .then((history) => {
        if (!cancelled) setStats(history)
      })
      .catch((e) => {
        if (!cancelled) setHistoryError(String(e.message ?? e))
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false)
      })
    fetchForecast(city)
      .then((days) => {
        if (!cancelled) setForecast(days)
      })
      .catch((e) => {
        if (!cancelled) setForecastError(String(e.message ?? e))
      })
      .finally(() => {
        if (!cancelled) setForecastLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [city])

  const today = new Date()
  const currentMonth = today.getMonth()
  const todayIso = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-')
  const todayDate = today.toLocaleDateString('es-CL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
  const futureMonths = useMemo(
    () => Array.from({ length: 12 }, (_, offset) => (currentMonth + offset) % 12),
    [currentMonth],
  )
  const recs = useMemo(
    () => (stats && crops.length ? recommend(crops, stats, currentMonth) : []),
    [stats, crops, currentMonth],
  )
  const alerts = useMemo(() => (forecast ? forecastAlerts(forecast) : []), [forecast])
  const ranked = useMemo(() => (forecast ? topCrops(recs, forecast) : []), [recs, forecast])
  const forecastSummary = useMemo(() => {
    if (!forecast?.length) return { frostDays: 0, rainMm: 0, minTemp: null, maxTemp: null }
    return {
      frostDays: forecast.filter((day) => day.tMin <= 1).length,
      rainMm: forecast.reduce((total, day) => total + day.rain, 0),
      minTemp: Math.min(...forecast.map((day) => day.tMin)),
      maxTemp: Math.max(...forecast.map((day) => day.tMax)),
    }
  }, [forecast])
  const rainDays = alerts.filter((alert) => alert.kind === 'lluvia').length
  const heatDays = alerts.filter((alert) => alert.kind === 'calor').length
  const todayStatus =
    forecastSummary.frostDays > 0
      ? {
          kind: 'helada',
          text: `${forecastSummary.frostDays} ${
            forecastSummary.frostDays === 1 ? 'día' : 'días'
          } con helada en el pronóstico: protege los cultivos sensibles.`,
        }
      : rainDays > 0
        ? {
            kind: 'lluvia',
            text: `${rainDays} ${rainDays === 1 ? 'día' : 'días'} con lluvia fuerte en el pronóstico.`,
          }
        : heatDays > 0
          ? {
              kind: 'calor',
              text: `${heatDays} ${heatDays === 1 ? 'día' : 'días'} con calor sobre 32 °C: riega temprano.`,
            }
          : {
              kind: 'ok',
              text: `Sin heladas, lluvias fuertes ni calor extremo en los próximos ${forecast?.length ?? 0} días.`,
            }
  const upcomingWindows = futureMonths
    .slice(1, 4)
    .map((month) => ({
      month,
      crops: recs.filter((rec) => rec.nowScore < 0.75 && rec.nextMonth === month),
    }))
    .filter((window) => window.crops.length > 0)
  const normalizedSearch = normalizeText(search.trim())
  const calendarRecs = recs.filter(
    (r) => (!onlyIdeal || r.nowScore >= 0.75) && normalizeText(r.crop.name).includes(normalizedSearch),
  )

  function selectCity(id: number | null) {
    setOpenCropId(null)
    if (id !== null) window.history.replaceState(null, '', `?ciudad=${id}`)
    else window.history.replaceState(null, '', window.location.pathname)
    setCityId(id)
  }

  return (
    <main className="wrap">
      <header className="hero">
        <h1 className="brand">
          <img src="/favicon.svg" width={28} height={28} alt="" />
          SiembraChile
        </h1>
        <p className="tag">
          Planifica lo que viene con recomendaciones de siembra basadas en clima histórico y pronóstico local.
        </p>
        <div className="hero-stats" role="group" aria-label="Cobertura">
          <span className="stat-pill">
            <strong>{cities.length}</strong> ciudades
          </span>
          <span className="stat-pill">
            <strong>{crops.length}</strong> verduras
          </span>
        </div>
      </header>

      <div className="controls">
        <label className="picker">
          <span>Región</span>
          <select
            value={region}
            onChange={(event) => {
              const value = event.target.value
              setRegion(value)
              if (value && (!city || city.region !== value)) {
                const firstCity = cities.find((c) => c.region === value)
                if (firstCity) selectCity(firstCity.id)
              }
            }}
          >
            <option value="">Todas las regiones</option>
            {regions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="picker">
          <span>Elige tu ciudad</span>
          <select value={cityId ?? ''} onChange={(e) => selectCity(Number(e.target.value) || null)}>
            <option value="">— Selecciona —</option>
            {visibleCities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.region}
              </option>
            ))}
          </select>
        </label>
      </div>
      {dataError && <p className="error">{dataError}</p>}
      {historyError && <p className="error">{historyError}</p>}
      {forecastError && <p className="error">{forecastError}</p>}

      {city && forecast && (
        <section className="panel today" aria-label="Resumen de hoy">
          <p className="today-date">{todayDate}</p>
          <h2 className="today-city">
            {city.name} <span>{city.region}</span>
          </h2>
          {ranked.length ? (
            <p className="today-best">
              Mejores para sembrar hoy:{' '}
              {ranked.slice(0, 3).map((item, index, topThree) => (
                <span key={item.rec.crop.id}>
                  {index > 0 ? (index === topThree.length - 1 ? ' y ' : ', ') : null}
                  <strong>{item.rec.crop.name}</strong>
                </span>
              ))}
            </p>
          ) : (
            <div className="skeleton today-skeleton" />
          )}
          <p className={`today-status ${todayStatus.kind}`}>{todayStatus.text}</p>
        </section>
      )}

      {city && forecastLoading && (
        <section className="panel forecast-placeholder" role="status" aria-label="Cargando pronóstico">
          <div className="skeleton forecast-skeleton" />
        </section>
      )}
      {city && forecast && (
        <>
          <section className="summary-grid" aria-label="Resumen">
            <article className="summary-card">
              <strong className="summary-value">{forecastSummary.frostDays}</strong>
              <span className="summary-label">Heladas próximas {forecast.length} días</span>
            </article>
            <article className="summary-card">
              <strong className="summary-value">{forecastSummary.rainMm.toFixed(0)} mm</strong>
              <span className="summary-label">Lluvia {forecast.length} días</span>
            </article>
            <article className="summary-card">
              <strong className="summary-value">
                {forecastSummary.minTemp?.toFixed(0) ?? '—'}° / {forecastSummary.maxTemp?.toFixed(0) ?? '—'}°
              </strong>
              <span className="summary-label">Mín / Máx pronosticada</span>
            </article>
          </section>

          <section className="panel">
            <h2>Pronóstico y alertas · próximos {forecast.length} días</h2>
            <div className="forecast-strip" aria-label={`Pronóstico diario de ${forecast.length} días`}>
              {forecast.map((day) => {
                const date = new Date(`${day.date}T12:00:00`)
                const label = forecastLabel(day)
                return (
                  <article
                    className={`forecast-day ${label?.kind ?? ''} ${day.date === todayIso ? 'today' : ''}`}
                    key={day.date}
                  >
                    <div className="forecast-date">
                      <span>
                        {day.date === todayIso
                          ? 'Hoy'
                          : date.toLocaleDateString('es-CL', { weekday: 'short' }).replace(/\.$/, '')}
                      </span>
                      <strong>{date.getDate()}</strong>
                    </div>
                    {label && <span className={`forecast-badge ${label.kind}`}>{label.label}</span>}
                    <strong className="forecast-max">{day.tMax.toFixed(0)}°</strong>
                    <span className="forecast-min">{day.tMin.toFixed(0)}° mín.</span>
                    <span className={`forecast-rain ${day.rain >= 1 ? 'wet' : ''}`}>
                      {day.rain > 0 && day.rain < 0.5 ? '<1' : Math.round(day.rain)} mm
                    </span>
                  </article>
                )
              })}
            </div>
            {alerts.length ? (
              <ul className="alerts">
                {alerts.map((alert, index) => (
                  <li key={index} className={`alert ${alert.kind}`}>
                    <span className={`alert-kind ${alert.kind}`}>{ALERT_LABEL[alert.kind]}</span>
                    <span>{alert.date.slice(8, 10)}/{alert.date.slice(5, 7)} · {alert.detail}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Sin alertas meteorológicas para los próximos días.</p>
            )}
          </section>
        </>
      )}

      {city && historyLoading && (
        <div className="skeleton-stack" role="status" aria-label="Cargando historial climático">
          <SkeletonPanel rows={4} />
          <SkeletonPanel rows={8} variant="table" />
          <SkeletonPanel rows={4} variant="table" />
        </div>
      )}

      {city && stats && (
        <>
          {forecast ? (
            <section className="panel">
              <h2>Top 10 para sembrar desde hoy</h2>
              <p className="muted">
                Puntaje: 60% clima histórico del mes y su ventana de cultivo + 40% pronóstico de {forecast.length} días.
                Empates se ordenan por cosecha más rápida.
              </p>
              {ranked.length ? (
                <ol className="ranked-list">
                  {ranked.map((item, index) => {
                    const crop = item.rec.crop
                    const open = openCropId === crop.id
                    const detailId = `crop-detail-${crop.id}`
                    const sowingMonths = futureMonths
                      .filter((month) => item.rec.scores[month] >= 0.75)
                      .map((month) => MONTHS[month])
                      .join(', ')
                    return (
                      <li key={crop.id} className="ranked-row">
                        <button
                          type="button"
                          className="ranked-toggle"
                          aria-expanded={open}
                          aria-controls={detailId}
                          onClick={() => setOpenCropId(open ? null : crop.id)}
                        >
                          <span className="rank">{index + 1}</span>
                          <span className="ranked-info">
                            <strong>{crop.name}</strong>
                            <small>cosecha aprox. {formatHarvestDate(crop.days_to_harvest)}</small>
                            {(crop.days_to_harvest <= 60 ||
                              !crop.frost_sensitive ||
                              item.rec.bestMonths.length >= 6) && (
                              <span className="crop-tags">
                                {crop.days_to_harvest <= 60 && (
                                  <span className="crop-tag">Cosecha rápida</span>
                                )}
                                {!crop.frost_sensitive && <span className="crop-tag">Tolera heladas</span>}
                                {item.rec.bestMonths.length >= 6 && (
                                  <span className="crop-tag">Ventana amplia</span>
                                )}
                              </span>
                            )}
                          </span>
                          <span className="ranked-score">
                            <strong>{Math.round(item.combined * 100)}%</strong>
                            <span
                              className="score-track"
                              role="progressbar"
                              aria-label={`Puntaje de ${crop.name}`}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={Math.round(item.combined * 100)}
                            >
                              <span
                                className={`score-fill ${item.combined < 0.75 ? 'amber' : ''}`}
                                style={{ width: `${Math.round(item.combined * 100)}%` }}
                              />
                            </span>
                          </span>
                        </button>
                        {item.frostRisk && <span className="frost-badge">Riesgo de helada</span>}
                        <div id={detailId} className="ranked-detail" hidden={!open}>
                          <dl>
                            <dt>Rango de temperatura</dt>
                            <dd>{crop.t_min}–{crop.t_max} °C</dd>
                            <dt>Heladas</dt>
                            <dd>
                              {crop.frost_sensitive
                                ? 'Sensible: evita mínimas bajo 1 °C'
                                : 'Tolera heladas suaves'}
                            </dd>
                            <dt>Ciclo</dt>
                            <dd>{crop.days_to_harvest} días hasta cosecha</dd>
                            <dt>Mejores meses para sembrar</dt>
                            <dd>{sowingMonths || 'Ninguno en los próximos 12 meses'}</dd>
                            <dt>Detalle del puntaje</dt>
                            <dd>
                              Clima histórico {Math.round(item.rec.nowScore * 100)}% · Pronóstico{' '}
                              {Math.round(item.forecastScore * 100)}%
                            </dd>
                          </dl>
                        </div>
                      </li>
                    )
                  })}
                </ol>
              ) : (
                <p className="muted">No hay recomendaciones disponibles.</p>
              )}
            </section>
          ) : forecastLoading ? (
            <SkeletonPanel rows={4} />
          ) : (
            <section className="panel">
              <h2>Top 10 para sembrar desde hoy</h2>
              <p className="muted">El ranking no está disponible sin el pronóstico.</p>
            </section>
          )}

          <section className="panel">
            <h2>Próximas ventanas de siembra</h2>
            <p className="panel-subtitle">
              Verduras que aún no conviene sembrar, pero entran en temporada pronto.
            </p>
            {upcomingWindows.length ? (
              <div className="sowing-windows">
                {upcomingWindows.map(({ month, crops: windowCrops }) => (
                  <div className="sowing-window" key={month}>
                    <h3>{MONTHS_LONG[month]}</h3>
                    <div className="chips">
                      {windowCrops.map((recommendation) => (
                        <span key={recommendation.crop.id} className="chip soon">
                          {recommendation.crop.name}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">No se abren nuevas ventanas en los próximos 3 meses.</p>
            )}
          </section>

          <section className="panel">
            <h2>Calendario de siembra · próximos 12 meses</h2>
            <div className="calendar-controls">
              <label className="search-control">
                <span>Buscar verdura</span>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Ej. tomate"
                />
              </label>
              <label className="checkbox-control">
                <input type="checkbox" checked={onlyIdeal} onChange={(event) => setOnlyIdeal(event.target.checked)} />
                <span>Solo ideales este mes</span>
              </label>
            </div>
            <p className="muted calendar-count">
              Mostrando {calendarRecs.length} de {recs.length} verduras
            </p>
            {calendarRecs.length ? (
              <div className="table-wrap">
                <table className="cal">
                  <thead>
                    <tr>
                      <th>Cultivo</th>
                      {futureMonths.map((month) => (
                        <th key={month} className={month === currentMonth ? 'now' : ''}>
                          {MONTHS[month]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {calendarRecs.map((recommendation) => (
                      <tr key={recommendation.crop.id}>
                        <td className="crop">{recommendation.crop.name}</td>
                        {futureMonths.map((month) => {
                          const score = recommendation.scores[month]
                          const label = score >= 0.75 ? 'ideal' : score >= 0.4 ? 'posible' : 'no recomendado'
                          return (
                            <td
                              key={month}
                              className={`cell ${score >= 0.75 ? 'good' : score >= 0.4 ? 'mid' : 'bad'} ${month === currentMonth ? 'now' : ''}`}
                              title={`${Math.round(score * 100)}% del ciclo con clima apto`}
                            >
                              <span className="sr-only">{`${MONTHS[month]}: ${label}`}</span>
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">Sin resultados</p>
            )}
            {calendarRecs.length > 0 && (
              <p className="legend">
                <span className="cell good" /> ideal <span className="cell mid" /> posible <span className="cell bad" /> no
                recomendado
              </p>
            )}
          </section>

          <section className="panel">
            <h2>Clima esperado próximos 12 meses</h2>
            <p className="panel-subtitle">Promedio mensual de los últimos 3 años</p>
            <ClimateChart stats={stats} months={futureMonths} currentMonth={currentMonth} />
            <details className="data-details">
              <summary>Ver datos en tabla</summary>
              <div className="table-wrap">
              <table className="clim">
                <thead>
                  <tr>
                    <th />
                    {futureMonths.map((month) => (
                      <th key={month} className={month === currentMonth ? 'now' : ''}>
                        {MONTHS[month]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>T° media</td>
                    {futureMonths.map((month) => (
                      <td key={month} className={month === currentMonth ? 'now' : ''}>
                        {stats[month].tMean.toFixed(0)}°
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Mín / máx</td>
                    {futureMonths.map((month) => (
                      <td key={month} className={month === currentMonth ? 'now' : ''}>
                        {stats[month].tMinMean.toFixed(0)}° / {stats[month].tMaxMean.toFixed(0)}°
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Heladas/mes</td>
                    {futureMonths.map((month) => (
                      <td key={month} className={month === currentMonth ? 'now' : ''}>
                        {stats[month].frostDays.toFixed(0)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Lluvia mm</td>
                    {futureMonths.map((month) => (
                      <td key={month} className={month === currentMonth ? 'now' : ''}>
                        {stats[month].rainMm.toFixed(0)}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
              </div>
            </details>
          </section>
        </>
      )}

      <section className="panel">
        <h2>Cómo funciona</h2>
        <ol className="steps">
          <li className="step">
            <span className="rank">1</span>
            <div>
              <strong>Clima real</strong>
              <p>Promedios de los últimos 3 años por ciudad (Open-Meteo), guardados en Supabase.</p>
            </div>
          </li>
          <li className="step">
            <span className="rank">2</span>
            <div>
              <strong>Pronóstico</strong>
              <p>Los próximos días de temperatura y lluvia para detectar heladas, lluvias y calor.</p>
            </div>
          </li>
          <li className="step">
            <span className="rank">3</span>
            <div>
              <strong>Recomendación</strong>
              <p>
                Cada verdura se compara con su rango de temperatura y su sensibilidad a heladas durante todo su ciclo.
              </p>
            </div>
          </li>
        </ol>
        <p className="privacy">
          Privacidad: no pedimos tu ubicación, no usamos cookies ni guardamos tus consultas. Solo se guarda en tu
          navegador una copia temporal del clima para cargar más rápido.
        </p>
      </section>

      <footer className="foot">
        Datos:{' '}
        <a href="https://open-meteo.com" target="_blank" rel="noopener noreferrer">
          Open-Meteo
        </a>{' '}
        ·{' '}
        <a href="https://supabase.com" target="_blank" rel="noopener noreferrer">
          Supabase
        </a>{' '}
        ·{' '}
        <a href="https://github.com/sfaaf131/supabase" target="_blank" rel="noopener noreferrer">
          Código abierto
        </a>
      </footer>
    </main>
  )
}
