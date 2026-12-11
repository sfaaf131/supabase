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
import './App.css'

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

  const currentMonth = new Date().getMonth()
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
  const sowNow = recs.filter((r) => r.nowScore >= 0.75)
  const normalizedSearch = normalizeText(search.trim())
  const calendarRecs = recs.filter(
    (r) => (!onlyIdeal || r.nowScore >= 0.75) && normalizeText(r.crop.name).includes(normalizedSearch),
  )

  function selectCity(id: number | null) {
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

      {city && forecastLoading && (
        <section className="panel forecast-placeholder" role="status" aria-label="Cargando pronóstico">
          <div className="skeleton forecast-skeleton" />
        </section>
      )}
      {city && forecast && (
        <>
          <section className="summary-grid" aria-label="Resumen">
            <article className="summary-card">
              <strong className="summary-value">{MONTHS[currentMonth]}</strong>
              <span className="summary-label">Mes actual</span>
            </article>
            <article className="summary-card">
              <strong className="summary-value">{forecastSummary.frostDays}</strong>
              <span className="summary-label">Heladas próximas 16 días</span>
            </article>
            <article className="summary-card">
              <strong className="summary-value">{forecastSummary.rainMm.toFixed(0)} mm</strong>
              <span className="summary-label">Lluvia 16 días</span>
            </article>
            <article className="summary-card">
              <strong className="summary-value">
                {forecastSummary.minTemp?.toFixed(0) ?? '—'}° / {forecastSummary.maxTemp?.toFixed(0) ?? '—'}°
              </strong>
              <span className="summary-label">Mín / Máx pronosticada</span>
            </article>
          </section>

          <section className="panel">
            <h2>Pronóstico y alertas · próximos 16 días</h2>
            <div className="forecast-strip" aria-label="Pronóstico diario de 16 días">
              {forecast.map((day) => {
                const date = new Date(`${day.date}T12:00:00`)
                const label = forecastLabel(day)
                return (
                  <article className="forecast-day" key={day.date}>
                    <div className="forecast-date">
                      <span>{date.toLocaleDateString('es-CL', { weekday: 'short' }).replace(/\.$/, '')}</span>
                      <strong>{date.getDate()}</strong>
                    </div>
                    {label && <span className={`forecast-badge ${label.kind}`}>{label.label}</span>}
                    <strong className="forecast-max">{day.tMax.toFixed(0)}°</strong>
                    <span className="forecast-min">{day.tMin.toFixed(0)}° mín.</span>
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
              <p className="muted">Puntaje: 60% clima histórico del mes y su ventana de cultivo + 40% pronóstico de 16 días. Empates se ordenan por cosecha más rápida.</p>
              {ranked.length ? (
                <ol className="ranked-list">
                  {ranked.map((item, index) => (
                    <li key={item.rec.crop.id} className="ranked-row">
                      <span className="rank">{index + 1}</span>
                      <div className="ranked-info">
                        <strong>{item.rec.crop.name}</strong>
                        <small>cosecha aprox. {formatHarvestDate(item.rec.crop.days_to_harvest)}</small>
                      </div>
                      <div className="ranked-score">
                        <strong>{Math.round(item.combined * 100)}%</strong>
                        <div
                          className="score-track"
                          role="progressbar"
                          aria-label={`Puntaje de ${item.rec.crop.name}`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(item.combined * 100)}
                        >
                          <span
                            className={`score-fill ${item.combined < 0.75 ? 'amber' : ''}`}
                            style={{ width: `${Math.round(item.combined * 100)}%` }}
                          />
                        </div>
                      </div>
                      {item.frostRisk && <span className="frost-badge">Riesgo de helada</span>}
                    </li>
                  ))}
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
            <h2>Siembra recomendada este mes</h2>
            {sowNow.length ? (
              <div className="chips">
                {sowNow.map((recommendation) => (
                  <span key={recommendation.crop.id} className="chip good">
                    {recommendation.crop.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="muted">No hay cultivos ideales este mes. Revisa el calendario de los próximos 12 meses.</p>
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
                          return (
                            <td
                              key={month}
                              className={`cell ${score >= 0.75 ? 'good' : score >= 0.4 ? 'mid' : 'bad'} ${month === currentMonth ? 'now' : ''}`}
                              title={`${Math.round(score * 100)}% del ciclo con clima apto`}
                            />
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
          </section>
        </>
      )}

      <footer className="foot">Datos: Open-Meteo · Supabase</footer>
    </main>
  )
}
