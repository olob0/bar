import { LANGUAGES } from './words'

export const CHOICES = {
  size: ['mini', 'compact', 'full'],
  place: ['above', 'below', 'corner'],
  align: ['left', 'center', 'right', 'spread'],
  colors: ['vivid', 'quiet'],
  language: ['auto', ...LANGUAGES],
} as const

export const SWITCHES = ['context', 'fiveHour', 'week', 'cache', 'alerts'] as const

export type Choice = keyof typeof CHOICES
export type Switch = (typeof SWITCHES)[number]
export type Settings = { [K in Choice]: (typeof CHOICES)[K][number] } & Record<Switch, boolean>

export const DEFAULTS: Settings = {
  size: 'compact',
  place: 'above',
  align: 'center',
  colors: 'vivid',
  language: 'auto',
  context: true,
  fiveHour: true,
  week: true,
  cache: true,
  alerts: true,
}

/** What was stored, with anything missing or unknown back at its default. */
export const settingsFrom = (stored: unknown): Settings => {
  const from = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<string, unknown>
  const out: Record<string, unknown> = { ...DEFAULTS }
  for (const [key, values] of Object.entries(CHOICES)) {
    if ((values as readonly unknown[]).includes(from[key])) out[key] = from[key]
  }
  for (const key of SWITCHES) if (typeof from[key] === 'boolean') out[key] = from[key]
  return out as Settings
}

export const nextSize = (size: Settings['size']): Settings['size'] =>
  CHOICES.size[(CHOICES.size.indexOf(size) + 1) % CHOICES.size.length] ?? 'compact'
