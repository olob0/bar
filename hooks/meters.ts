import type { SessionRateLimit, SessionUsage } from 'claude-code'
import type { Settings } from './settings'
import { fill as put } from './words'
import type { Words } from './words'

export type MeterId = 'context' | 'fiveHour' | 'week' | 'cache'
export type Level = 'ok' | 'high' | 'full'
export type Ramp = readonly [string, string]

/** The last main-loop request's input, by how the cache served it. */
export type LastRequest = { read: number; write: number; fresh: number }

export type Meter = {
  id: MeterId
  label: string
  short: string
  /** How much of the ring or bar is filled, 0 to 100. The cache's drains. */
  fill: number
  figure: string
  detail?: string
  /** The longer line shown under the pointer and in the panel. */
  tip?: string
  level: Level
  ramp: Ramp
  /** How close it is to needing attention, 0 to 100. */
  urgency: number
}

const VIVID: Record<MeterId, Ramp> = {
  context: ['#c15f3c', '#f0a07c'],
  fiveHour: ['#2f7fd6', '#5cc8f2'],
  week: ['#7a5af0', '#c084f5'],
  cache: ['#1f9d7a', '#5fd9a8'],
}
const QUIET: Ramp = ['#7d7d7d', '#a8a8a8']
const HIGH: Ramp = ['#d98a1f', '#f7c948']
const FULL: Ramp = ['#d03a3a', '#ff7a6b']

const MINUTE = 60_000

export const tokens = (n: number): string => {
  if (n >= 999_500) return `${Number((n / 1_000_000).toFixed(1))}M`
  return n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)
}

/** "3d 4h", "2h 10min", "12min", or seconds in the last minute. */
export const duration = (ms: number): string => {
  if (ms < MINUTE) return `${Math.max(0, Math.ceil(ms / 1000))}s`
  const total = Math.ceil(ms / MINUTE)
  const days = Math.floor(total / 1440)
  const hours = Math.floor((total % 1440) / 60)
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`
  if (hours === 0) return `${total}min`
  return total % 60 > 0 ? `${hours}h ${total % 60}min` : `${hours}h`
}

const levelOf = (used: number): Level => (used >= 90 ? 'full' : used >= 70 ? 'high' : 'ok')

const rampOf = (id: MeterId, level: Level, settings: Settings): Ramp =>
  level === 'full' ? FULL : level === 'high' ? HIGH : settings.colors === 'quiet' ? QUIET : VIVID[id]

export const isLimit = (v: unknown): v is SessionRateLimit =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as SessionRateLimit).kind === 'string' &&
  typeof (v as SessionRateLimit).percentUsed === 'number'

/** A reading whose window has reset says nothing about the new window. */
export const isCurrent = (limit: SessionRateLimit, now: number): boolean =>
  limit.resetsAt === undefined || Date.parse(limit.resetsAt) > now

export const metersOf = (
  usage: Pick<SessionUsage, 'context' | 'promptCache'>,
  limits: readonly SessionRateLimit[],
  now: number,
  settings: Settings,
  words: Words,
  last?: LastRequest,
): Meter[] => {
  const make = (id: MeterId, level: Level, rest: Pick<Meter, 'fill' | 'figure' | 'urgency' | 'detail' | 'tip'>): Meter => ({
    id,
    label: words[id],
    short: words[`${id}Short`],
    level,
    ramp: rampOf(id, level, settings),
    ...rest,
  })
  const out: Meter[] = []

  if (settings.context) {
    const { percent, tokens: used, window } = usage.context
    out.push(
      make('context', levelOf(percent ?? 0), {
        fill: percent ?? 0,
        figure: percent === undefined ? '—' : `${percent}%`,
        detail: used === undefined ? tokens(window) : put(words.of, { a: tokens(used), b: tokens(window) }),
        tip:
          used === undefined
            ? undefined
            : put(words.tipContext, { a: tokens(used), b: tokens(window), c: tokens(Math.max(0, window - used)) }),
        urgency: percent ?? 0,
      }),
    )
  }

  for (const [id, kind] of [['fiveHour', 'five_hour'], ['week', 'seven_day']] as const) {
    // No reading at all: an API key has no such limit, so nothing is drawn.
    const limit = limits.find(l => l.kind === kind)
    if (!settings[id] || !limit) continue
    if (!isCurrent(limit, now)) {
      out.push(make(id, 'ok', { fill: 0, figure: '—', urgency: 0 }))
      continue
    }
    const used = limit.percentUsed
    const left = limit.resetsAt === undefined ? undefined : duration(Date.parse(limit.resetsAt) - now)
    const free = `${Math.max(0, 100 - Math.round(used))}%`
    out.push(
      make(id, levelOf(used), {
        fill: used,
        figure: `${Math.round(used)}%`,
        detail: left && `↻ ${left}`,
        tip: left ? put(words.tipLimit, { a: free, b: left }) : put(words.tipLimitNoReset, { a: free }),
        urgency: used,
      }),
    )
  }

  if (settings.cache) {
    const cache = usage.promptCache
    const left = (cache?.expiresAt ?? 0) - now
    const asked = last ? last.read + last.write + last.fresh : 0
    const hit =
      last && asked > 0
        ? put(words.tipHit, {
            a: `${Math.round((last.read / asked) * 100)}%`,
            b: tokens(last.read),
            c: tokens(last.write),
          })
        : undefined
    const tip = (text: string) => [text, hit].filter(Boolean).join(' · ')
    if (cache?.expiresAt === undefined) {
      out.push(make('cache', 'ok', { fill: 0, figure: '—', urgency: 0 }))
    } else if (left <= 0) {
      const level = (cache.recacheTokens ?? 0) >= 100_000 ? 'high' : 'ok'
      out.push(make('cache', level, { fill: 0, figure: words.expired, urgency: 0, tip: tip(put(words.tipCacheExpired, { a: duration(-left) })) }))
    } else {
      const share = Math.min(100, (left / (cache.ttl === '1h' ? 60 * MINUTE : 5 * MINUTE)) * 100)
      const level: Level = share <= 10 ? 'full' : share <= 25 ? 'high' : 'ok'
      out.push(
        make('cache', level, {
          fill: share,
          figure: duration(left),
          urgency: share <= 25 ? 100 - share : 0,
          tip: tip(put(words.tipCache, { a: duration(left) })),
        }),
      )
    }
  }
  return out
}

export const mostUrgent = (meters: readonly Meter[]): Meter | undefined =>
  meters.reduce<Meter | undefined>((top, m) => (top === undefined || m.urgency > top.urgency ? m : top), undefined)
