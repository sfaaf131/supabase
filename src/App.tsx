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

const ALERT_ICON = { helada: '❄️', lluvia: '🌧️', calor: '🔥' } as const

function normalizeText(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

function formatHarvestDate(days: number) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })
}

function forecastIcon(day: ForecastDay) {
  if (day.tMin <= 1) return '❄️'
  if (day.rain >= 10) return '🌧️'
  if (day.tMax >= 32) return '🔥'
  return day.rain < 1 ? '☀️' : '🌦️'
}

export default function App() {
  const [cities, setCities] = useState<City[]>([])
  const [crops, setCrops] = useState<Crop[]>([])
  const [cityId, setCityId] = useState<number | null>(null)
  const [region, setRegion] = useState('')
  const [stats, setStats] = useState<MonthStats[] | null>(null)
  const [forecast, setForecast] = useState<ForecastDay[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dataError, setDataError] = useState<string | null>(null)
  const [locationMessage, setLocationMessage] = useState<string | null>(null)
  const [locating, setLocating] = useState(false)
  const [search, setSearch] = useState('')
  const [onlyIdeal, setOnlyIdeal] = useState(false)
  const [consultas, setConsultas] = useState(0)
  const [copyMessage, setCopyMessage] = useState<string | null>(null)
  const userInitiatedSelection = useRef(false)
  const defaultSelectionInitialized = useRef(false)
  const copyTimeout = useRef<number | null>(null)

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
    supabase
      .from('consultas')
      .select('*', { count: 'exact', head: true })
      .then(({ count }) => setConsultas(count ?? 0))
    const ch = supabase
      .channel('consultas-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'consultas' }, () =>
        setConsultas((n) => n + 1),
      )
      .subscribe()
    return () => {
      cancelled = true
      supabase.removeChannel(ch)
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

  useEffect(() => () => window.clearTimeout(copyTimeout.current ?? undefined), [])

  useEffect(() => {
    let cancelled = false
    if (!city) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    setStats(null)
    setForecast(null)
    if (userInitiatedSelection.current) {
      supabase.from('consultas').insert({ city_id: city.id }).then(() => {})
      userInitiatedSelection.current = false
    }
    Promise.all([fetchHistory(city), fetchForecast(city)])
      .then(([h, f]) => {
        if (cancelled) return
        setStats(h)
        setForecast(f)
      })
      .catch((e) => {
        if (!cancelled) setError(String(e.message ?? e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [city])

  const currentMonth = new Date().getMonth()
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
    userInitiatedSelection.current = id !== null && id !== cityId
    if (id === cityId && id !== null) {
      supabase.from('consultas').insert({ city_id: id }).then(() => {})
    }
    if (id !== null) window.history.replaceState(null, '', `?ciudad=${id}`)
    else window.history.replaceState(null, '', window.location.pathname)
    setCityId(id)
  }

  function locateCity() {
    setLocationMessage(null)
    if (!navigator.geolocation) {
      setLocationMessage('Tu navegador no permite acceder a la ubicación.')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!cities.length) {
          setLocationMessage('Aún no hay ciudades disponibles para comparar tu ubicación.')
          setLocating(false)
          return
        }
        const latitude = (coords.latitude * Math.PI) / 180
        const nearest = cities.reduce((best, candidate) => {
          const candidateLat = (candidate.lat * Math.PI) / 180
          const deltaLat = candidateLat - latitude
          const deltaLon = ((candidate.lon - coords.longitude) * Math.PI) / 180
          const distance =
            2 *
            Math.asin(
              Math.sqrt(
                Math.sin(deltaLat / 2) ** 2 +
                  Math.cos(latitude) * Math.cos(candidateLat) * Math.sin(deltaLon / 2) ** 2,
              ),
            )
          const bestLat = (best.lat * Math.PI) / 180
          const bestDeltaLat = bestLat - latitude
          const bestDeltaLon = ((best.lon - coords.longitude) * Math.PI) / 180
          const bestDistance =
            2 *
            Math.asin(
              Math.sqrt(
                Math.sin(bestDeltaLat / 2) ** 2 +
                  Math.cos(latitude) * Math.cos(bestLat) * Math.sin(bestDeltaLon / 2) ** 2,
              ),
            )
          return distance < bestDistance ? candidate : best
        })
        setRegion(nearest.region)
        selectCity(nearest.id)
        setLocationMessage(`Ciudad más cercana: ${nearest.name}, ${nearest.region}.`)
        setLocating(false)
      },
      (positionError) => {
        setLocationMessage(
          positionError.code === 1
            ? 'Permiso de ubicación denegado. Puedes elegir una ciudad manualmente.'
            : 'No se pudo determinar tu ubicación. Puedes elegir una ciudad manualmente.',
        )
        setLocating(false)
      },
    )
  }

  async function copyLink() {
    if (copyTimeout.current !== null) window.clearTimeout(copyTimeout.current)
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopyMessage('¡Enlace copiado!')
      copyTimeout.current = window.setTimeout(() => setCopyMessage(null), 2000)
    } catch {
      setCopyMessage('No se pudo copiar')
    }
  }

  return (
    <main className="wrap">
      <header className="hero">
        <h1>🌱 SiembraChile</h1>
        <p className="tag">
          ¿Qué y cuándo sembrar en tu ciudad? Cruzamos 36 meses de clima real con el pronóstico de 16 días para
          recomendar la siembra de las verduras disponibles.
        </p>
        <div className="hero-stats" aria-label="Datos en vivo">
          <span className="stat-pill">
            <strong>{cities.length}</strong> ciudades
          </span>
          <span className="stat-pill">
            <strong>{crops.length}</strong> verduras
          </span>
          <span className="stat-pill">
            <strong>{consultas}</strong> consultas{' '}
            <span className="live-label">
              <span className="live-dot" />
              en vivo
            </span>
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
        <button className="location-button" type="button" onClick={locateCity} disabled={locating}>
          {locating ? 'Buscando…' : '📍 Usar mi ubicación'}
        </button>
        <button className="copy-button" type="button" onClick={copyLink} disabled={!city}>
          🔗 Copiar enlace
        </button>
      </div>
      <p className="privacy-note">Tu ubicación se usa solo en este dispositivo para elegir la ciudad más cercana; no se envía ni se guarda.</p>
      {locationMessage && (
        <p className="location-message" role="status">
          {locationMessage}
        </p>
      )}
      {copyMessage && (
        <p className="copy-message" role="status">
          {copyMessage}
        </p>
      )}

      {loading && <p className="muted">Analizando 36 meses de clima en {city?.name}…</p>}
      {(dataError || error) && <p className="error">{dataError || error}</p>}

      {city && stats && forecast && (
        <>
          <section className="summary-grid" aria-label="Resumen">
            <article className="summary-card">
              <span className="summary-icon" aria-hidden="true">
                🗓️
              </span>
              <strong className="summary-value">{MONTHS[currentMonth]}</strong>
              <span className="summary-label">Mes actual</span>
            </article>
            <article className="summary-card">
              <span className="summary-icon" aria-hidden="true">
                ❄️
              </span>
              <strong className="summary-value">{forecastSummary.frostDays}</strong>
              <span className="summary-label">Heladas próximas 16 días</span>
            </article>
            <article className="summary-card">
              <span className="summary-icon" aria-hidden="true">
                🌧️
              </span>
              <strong className="summary-value">{forecastSummary.rainMm.toFixed(0)} mm</strong>
              <span className="summary-label">Lluvia 16 días</span>
            </article>
            <article className="summary-card">
              <span className="summary-icon" aria-hidden="true">
                🌡️
              </span>
              <strong className="summary-value">
                {forecastSummary.minTemp?.toFixed(0) ?? '—'}° / {forecastSummary.maxTemp?.toFixed(0) ?? '—'}°
              </strong>
              <span className="summary-label">Mín / Máx pronosticada</span>
            </article>
          </section>

          <section className="panel">
            <h2>🏆 Top 10 para sembrar ahora en {city.name}</h2>
            {ranked.length ? (
              <ol className="ranked-list">
                {ranked.map((item, index) => (
                  <li key={item.rec.crop.id} className="ranked-card">
                    <div className="ranked-header">
                      <span className="rank">{index + 1}</span>
                      <strong className="ranked-name">
                        {item.rec.crop.emoji} {item.rec.crop.name}
                      </strong>
                      <span className="combined-score">{Math.round(item.combined * 100)}%</span>
                    </div>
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
                    <small className="ranked-details">
                      histórico {Math.round(item.rec.nowScore * 100)}% · pronóstico{' '}
                      {Math.round(item.forecastScore * 100)}% · cosecha aprox.{' '}
                      {formatHarvestDate(item.rec.crop.days_to_harvest)}
                      {item.rec.nowScore < 0.75 && item.rec.nextMonth !== null && (
                        <> · mejor desde {MONTHS[item.rec.nextMonth]}</>
                      )}
                    </small>
                    {item.frostRisk && <span className="frost-badge">⚠️ riesgo de helada próximos días</span>}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">No hay verduras disponibles para recomendar.</p>
            )}
          </section>

          <section className="panel">
            <h2>🌱 Siembra ahora en {city.name} ({MONTHS[currentMonth]})</h2>
            {sowNow.length ? (
              <div className="chips">
                {sowNow.map((r) => (
                  <span key={r.crop.id} className="chip good">
                    {r.crop.emoji} {r.crop.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="muted">Este mes no es ideal para ningún cultivo de la lista. Mira el calendario abajo.</p>
            )}
          </section>

          <section className="panel">
            <h2>🌦️ Pronóstico y alertas próximos 16 días</h2>
            <div className="forecast-strip" aria-label="Pronóstico diario de 16 días">
              {forecast.map((day) => {
                const date = new Date(`${day.date}T12:00:00`)
                return (
                  <article className="forecast-day" key={day.date}>
                    <div className="forecast-date">
                      <span>{date.toLocaleDateString('es-CL', { weekday: 'short' }).replace(/\.$/, '')}</span>
                      <strong>{date.getDate()}</strong>
                    </div>
                    <span className="forecast-icon" aria-hidden="true">
                      {forecastIcon(day)}
                    </span>
                    <strong className="forecast-max">{day.tMax.toFixed(0)}°</strong>
                    <span className="forecast-min">{day.tMin.toFixed(0)}°</span>
                  </article>
                )
              })}
            </div>
            {alerts.length ? (
              <ul className="alerts">
                {alerts.map((a, i) => (
                  <li key={i} className={`alert ${a.kind}`}>
                    {ALERT_ICON[a.kind]} <b>{a.kind}</b> · {a.date.slice(8, 10)}/{a.date.slice(5, 7)} · {a.detail}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Sin heladas, lluvias fuertes ni calor extremo en el pronóstico. ✅</p>
            )}
          </section>

          <section className="panel">
            <h2>🗓️ Calendario de siembra</h2>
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
                      {MONTHS.map((m, i) => (
                        <th key={m} className={i === currentMonth ? 'now' : ''}>
                          {m}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {calendarRecs.map((r) => (
                      <tr key={r.crop.id}>
                        <td className="crop">
                          {r.crop.emoji} {r.crop.name}
                        </td>
                        {r.scores.map((s, m) => (
                          <td
                            key={m}
                            className={`cell ${s >= 0.75 ? 'good' : s >= 0.4 ? 'mid' : 'bad'} ${m === currentMonth ? 'now' : ''}`}
                            title={`${Math.round(s * 100)}% del ciclo con clima apto`}
                          />
                        ))}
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
            <h2>📊 Clima promedio (últimos 36 meses)</h2>
            <div className="table-wrap">
              <table className="clim">
                <thead>
                  <tr>
                    <th />
                    {MONTHS.map((m) => (
                      <th key={m}>{m}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>T° media</td>
                    {stats.map((s) => (
                      <td key={s.month}>{s.tMean.toFixed(0)}°</td>
                    ))}
                  </tr>
                  <tr>
                    <td>Heladas/mes</td>
                    {stats.map((s) => (
                      <td key={s.month}>{s.frostDays.toFixed(0)}</td>
                    ))}
                  </tr>
                  <tr>
                    <td>Lluvia mm</td>
                    {stats.map((s) => (
                      <td key={s.month}>{s.rainMm.toFixed(0)}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <footer className="foot">Datos: Open-Meteo (histórico + pronóstico) · Supabase Database + Realtime · Builder Day Santiago</footer>
    </main>
  )
}
