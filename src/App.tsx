import { useEffect, useMemo, useState } from 'react'
import { supabase } from './lib/supabase'
import {
  MONTHS,
  fetchForecast,
  fetchHistory,
  forecastAlerts,
  recommend,
  type City,
  type Crop,
  type ForecastDay,
  type MonthStats,
} from './lib/climate'
import './App.css'

const ALERT_ICON = { helada: '❄️', lluvia: '🌧️', calor: '🔥' } as const

export default function App() {
  const [cities, setCities] = useState<City[]>([])
  const [crops, setCrops] = useState<Crop[]>([])
  const [cityId, setCityId] = useState<number | null>(null)
  const [stats, setStats] = useState<MonthStats[] | null>(null)
  const [forecast, setForecast] = useState<ForecastDay[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [consultas, setConsultas] = useState(0)

  useEffect(() => {
    supabase.from('cities').select('*').order('lat', { ascending: false }).then(({ data }) => setCities(data ?? []))
    supabase.from('crops').select('*').order('name').then(({ data }) => setCrops(data ?? []))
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
      supabase.removeChannel(ch)
    }
  }, [])

  const city = cities.find((c) => c.id === cityId) ?? null

  useEffect(() => {
    if (!city) return
    setLoading(true)
    setError(null)
    setStats(null)
    setForecast(null)
    supabase.from('consultas').insert({ city_id: city.id }).then(() => {})
    Promise.all([fetchHistory(city), fetchForecast(city)])
      .then(([h, f]) => {
        setStats(h)
        setForecast(f)
      })
      .catch((e) => setError(String(e.message ?? e)))
      .finally(() => setLoading(false))
  }, [city])

  const currentMonth = new Date().getMonth()
  const recs = useMemo(
    () => (stats && crops.length ? recommend(crops, stats, currentMonth) : []),
    [stats, crops, currentMonth],
  )
  const alerts = useMemo(() => (forecast ? forecastAlerts(forecast) : []), [forecast])
  const sowNow = recs.filter((r) => r.nowScore >= 0.75)

  return (
    <main className="wrap">
      <header className="hero">
        <h1>🌱 SiembraChile</h1>
        <p className="tag">
          ¿Qué y cuándo sembrar en tu ciudad? Cruzamos 36 meses de clima real con el pronóstico de 16 días para
          recomendar la siembra de verduras de la canasta básica.
        </p>
        <p className="stats">{consultas} consultas de agricultores · en vivo</p>
      </header>

      <label className="picker">
        <span>Elige tu ciudad</span>
        <select value={cityId ?? ''} onChange={(e) => setCityId(Number(e.target.value) || null)}>
          <option value="">— Selecciona —</option>
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.region}
            </option>
          ))}
        </select>
      </label>

      {loading && <p className="muted">Analizando 36 meses de clima en {city?.name}…</p>}
      {error && <p className="error">{error}</p>}

      {city && stats && forecast && (
        <>
          <section className="panel">
            <h2>Siembra ahora en {city.name} ({MONTHS[currentMonth]})</h2>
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
            <h2>Alertas próximos 16 días</h2>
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
            <h2>Calendario de siembra</h2>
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
                  {recs.map((r) => (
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
            <p className="legend">
              <span className="cell good" /> ideal <span className="cell mid" /> posible <span className="cell bad" /> no
              recomendado
            </p>
          </section>

          <section className="panel">
            <h2>Clima promedio (últimos 36 meses)</h2>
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
