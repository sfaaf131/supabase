// Fetches 36 months of Open-Meteo archive data per city and prints an upsert for public.climate_monthly.
// Aggregation mirrors fetchHistory() in src/lib/climate.ts. Usage: node scripts/build-climate-sql.mjs cities.json > out.sql
import { readFileSync } from 'node:fs'

const cities = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const iso = (d) => d.toISOString().slice(0, 10)
const end = new Date(Date.now() - 6 * 86400000)
const start = new Date(end)
start.setMonth(start.getMonth() - 36)

const rows = []
for (const city of cities) {
  const url =
    `https://archive-api.open-meteo.com/v1/archive?latitude=${city.lat}&longitude=${city.lon}` +
    `&start_date=${iso(start)}&end_date=${iso(end)}` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`
  let json
  for (let attempt = 0; attempt < 6 && !json; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch(() => null)
    if (res?.ok) json = await res.json()
    else await new Promise((r) => setTimeout(r, 15000))
  }
  if (!json) throw new Error(`archive failed for city ${city.id}`)
  const d = json.daily
  const acc = Array.from({ length: 12 }, () => ({ n: 0, tmin: 0, tmax: 0, frost: 0, rain: 0 }))
  d.time.forEach((t, i) => {
    const tmax = d.temperature_2m_max[i]
    const tmin = d.temperature_2m_min[i]
    if (tmax == null || tmin == null) return
    const a = acc[Number(t.slice(5, 7)) - 1]
    a.n++
    a.tmin += tmin
    a.tmax += tmax
    if (tmin <= 0) a.frost++
    a.rain += d.precipitation_sum[i] ?? 0
  })
  acc.forEach((a, month) => {
    if (!a.n) throw new Error(`no data for city ${city.id} month ${month}`)
    const tMinMean = a.tmin / a.n
    const tMaxMean = a.tmax / a.n
    const f = (x) => x.toFixed(3)
    rows.push(
      `(${city.id},${month},${f(tMinMean)},${f(tMaxMean)},${f((tMinMean + tMaxMean) / 2)},${f((a.frost / a.n) * 30.4)},${f((a.rain / a.n) * 30.4)})`,
    )
  })
  process.stderr.write(`${city.id} `)
}
console.log(
  'insert into public.climate_monthly (city_id, month, t_min_mean, t_max_mean, t_mean, frost_days, rain_mm) values\n' +
    rows.join(',\n') +
    '\non conflict (city_id, month) do update set t_min_mean = excluded.t_min_mean, t_max_mean = excluded.t_max_mean,' +
    ' t_mean = excluded.t_mean, frost_days = excluded.frost_days, rain_mm = excluded.rain_mm, updated_at = now();',
)
