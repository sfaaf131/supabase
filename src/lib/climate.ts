import { supabase } from './supabase'

export type City = { id: number; name: string; region: string; lat: number; lon: number }
export type Crop = {
  id: number
  name: string
  emoji: string
  t_min: number
  t_max: number
  frost_sensitive: boolean
  days_to_harvest: number
}

export type MonthStats = {
  month: number
  tMean: number
  tMinMean: number
  tMaxMean: number
  frostDays: number
  rainMm: number
}

export type ForecastDay = { date: string; tMin: number; tMax: number; rain: number }

export const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

function iso(d: Date) {
  return d.toISOString().slice(0, 10)
}

const HISTORY_CACHE_TTL = 7 * 24 * 60 * 60 * 1000
const FORECAST_CACHE_TTL = 60 * 60 * 1000

function readCache<T>(key: string, ttl: number): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const cached = JSON.parse(raw) as { t?: number; data?: T }
    const age = Date.now() - (cached.t ?? 0)
    if (typeof cached.t !== 'number' || age < 0 || age > ttl || cached.data === undefined) return null
    return cached.data
  } catch {
    return null
  }
}

function writeCache<T>(key: string, data: T) {
  try {
    localStorage.setItem(key, JSON.stringify({ t: Date.now(), data }))
  } catch {
    return
  }
}

export async function fetchHistory(city: City): Promise<MonthStats[]> {
  const cacheKey = `sc:h:v2:${city.id}`
  const cached = readCache<MonthStats[]>(cacheKey, HISTORY_CACHE_TTL)
  if (cached) return cached

  try {
    const { data, error } = await supabase
      .from('climate_monthly')
      .select('month,t_min_mean,t_max_mean,t_mean,frost_days,rain_mm')
      .eq('city_id', city.id)
      .order('month')
    if (!error && data?.length === 12) {
      const stats = data.map((row) => ({
        month: row.month,
        tMinMean: row.t_min_mean,
        tMaxMean: row.t_max_mean,
        tMean: row.t_mean,
        frostDays: row.frost_days,
        rainMm: row.rain_mm,
      }))
      writeCache(cacheKey, stats)
      return stats
    }
  } catch {}

  const end = new Date(Date.now() - 6 * 86400000)
  const start = new Date(end)
  start.setMonth(start.getMonth() - 36)
  const url =
    `https://archive-api.open-meteo.com/v1/archive?latitude=${city.lat}&longitude=${city.lon}` +
    `&start_date=${iso(start)}&end_date=${iso(end)}` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`
  const res = await fetch(url)
  if (!res.ok) throw new Error('No se pudo obtener el historial climático')
  const json = await res.json()
  const d = json.daily as {
    time: string[]
    temperature_2m_max: (number | null)[]
    temperature_2m_min: (number | null)[]
    precipitation_sum: (number | null)[]
  }
  const acc = Array.from({ length: 12 }, () => ({ n: 0, tmin: 0, tmax: 0, frost: 0, rain: 0 }))
  d.time.forEach((t, i) => {
    const tmax = d.temperature_2m_max[i]
    const tmin = d.temperature_2m_min[i]
    if (tmax == null || tmin == null) return
    const m = Number(t.slice(5, 7)) - 1
    const a = acc[m]
    a.n++
    a.tmin += tmin
    a.tmax += tmax
    if (tmin <= 0) a.frost++
    a.rain += d.precipitation_sum[i] ?? 0
  })
  const stats = acc.map((a, month) => {
    const tMinMean = a.tmin / Math.max(1, a.n)
    const tMaxMean = a.tmax / Math.max(1, a.n)
    return {
      month,
      tMinMean,
      tMaxMean,
      tMean: (tMinMean + tMaxMean) / 2,
      frostDays: (a.frost / Math.max(1, a.n)) * 30.4,
      rainMm: (a.rain / Math.max(1, a.n)) * 30.4,
    }
  })
  writeCache(cacheKey, stats)
  return stats
}

export async function fetchForecast(city: City): Promise<ForecastDay[]> {
  const cacheKey = `sc:f:v2:${city.id}`
  const cached = readCache<ForecastDay[]>(cacheKey, FORECAST_CACHE_TTL)
  if (cached) return cached

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&forecast_days=16&timezone=auto`
  const res = await fetch(url)
  if (!res.ok) throw new Error('No se pudo obtener el pronóstico')
  const d = (await res.json()).daily
  // Open-Meteo returns null for days beyond some models' horizon; drop them instead of crashing.
  const forecast: ForecastDay[] = d.time
    .map((date: string, i: number) => ({
      date,
      tMin: d.temperature_2m_min[i],
      tMax: d.temperature_2m_max[i],
      rain: d.precipitation_sum[i] ?? 0,
    }))
    .filter((day: ForecastDay) => Number.isFinite(day.tMin) && Number.isFinite(day.tMax))
  writeCache(cacheKey, forecast)
  return forecast
}

function monthOk(crop: Crop, s: MonthStats) {
  if (s.tMean < crop.t_min || s.tMaxMean > crop.t_max + 3) return false
  if (crop.frost_sensitive && s.frostDays >= 2) return false
  if (!crop.frost_sensitive && s.frostDays >= 12) return false
  return true
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

export function monthFit(crop: Crop, s: MonthStats): number {
  if (!monthOk(crop, s)) return 0
  const comfort = clamp01((s.tMean - crop.t_min) / 4) * clamp01((crop.t_max + 3 - s.tMaxMean) / 4)
  const frost = crop.frost_sensitive ? clamp01(1 - s.frostDays / 2) : clamp01(1 - s.frostDays / 12)
  return comfort * frost * optimumCloseness(crop, s.tMean)
}

// 1 at the midpoint of the crop's range, 0.7 at its edges: separates "viable" from "ideal".
function optimumCloseness(crop: Crop, t: number) {
  const half = Math.max(1, (crop.t_max - crop.t_min) / 2)
  const mid = (crop.t_max + crop.t_min) / 2
  return 0.7 + 0.3 * clamp01(1 - Math.abs(t - mid) / half)
}

/** Score 0..1 for sowing `crop` in `month`: average climate fit over the growing window. */
export function sowingScore(crop: Crop, stats: MonthStats[], month: number) {
  const span = Math.max(1, Math.ceil(crop.days_to_harvest / 30))
  if (monthFit(crop, stats[month]) === 0) return 0
  let fit = 0
  for (let k = 0; k < span; k++) fit += monthFit(crop, stats[(month + k) % 12])
  return fit / span
}

export type Recommendation = { crop: Crop; scores: number[]; bestMonths: number[]; nowScore: number; nextMonth: number | null }

export function recommend(crops: Crop[], stats: MonthStats[], currentMonth: number): Recommendation[] {
  return crops
    .map((crop) => {
      const scores = MONTHS.map((_, m) => sowingScore(crop, stats, m))
      const bestMonths = scores.map((s, m) => (s >= 0.75 ? m : -1)).filter((m) => m >= 0)
      let nextMonth: number | null = null
      for (let k = 0; k < 12; k++) {
        const m = (currentMonth + k) % 12
        if (scores[m] >= 0.75) {
          nextMonth = m
          break
        }
      }
      return { crop, scores, bestMonths, nowScore: scores[currentMonth], nextMonth }
    })
    .sort((a, b) => b.nowScore - a.nowScore || b.bestMonths.length - a.bestMonths.length)
}

export function forecastFit(crop: Crop, days: ForecastDay[]): number {
  if (!days.length) return 0
  return (
    days.reduce((fit, d) => {
      const frost = !crop.frost_sensitive || d.tMin > 1 ? 1 : 0
      const mean = (d.tMin + d.tMax) / 2
      return (
        fit +
        frost *
          clamp01((mean - (crop.t_min - 2)) / 4) *
          clamp01((crop.t_max + 5 - d.tMax) / 4)
      )
    }, 0) / days.length
  )
}

export type Ranked = { rec: Recommendation; forecastScore: number; combined: number; frostRisk: boolean }

export function topCrops(recs: Recommendation[], days: ForecastDay[], n = 10): Ranked[] {
  return recs
    .map((rec) => {
      const forecastScore = forecastFit(rec.crop, days)
      return {
        rec,
        forecastScore,
        combined: 0.6 * rec.nowScore + 0.4 * forecastScore,
        frostRisk: rec.crop.frost_sensitive && days.some((d) => d.tMin <= 1),
      }
    })
    .sort((a, b) => b.combined - a.combined || a.rec.crop.days_to_harvest - b.rec.crop.days_to_harvest)
    .slice(0, n)
}

export type Alert = { date: string; kind: 'helada' | 'lluvia' | 'calor'; detail: string }

export function forecastAlerts(days: ForecastDay[]): Alert[] {
  const out: Alert[] = []
  for (const d of days) {
    if (d.tMin <= 1) out.push({ date: d.date, kind: 'helada', detail: `mín ${d.tMin.toFixed(1)}°C` })
    if (d.rain >= 10) out.push({ date: d.date, kind: 'lluvia', detail: `${d.rain.toFixed(0)} mm` })
    if (d.tMax >= 32) out.push({ date: d.date, kind: 'calor', detail: `máx ${d.tMax.toFixed(1)}°C` })
  }
  return out
}
