import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { CHOICES, settingsFrom } from '../hooks/settings'
import { LANGUAGES, languageOf, WORDS } from '../hooks/words'

const NOW = Date.parse('2026-01-01T00:00:00Z')
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
const LIMITS = [
  { kind: 'five_hour', percentUsed: 23.5, resetsAt: '2026-01-01T02:10:00Z' },
  { kind: 'seven_day', percentUsed: 91, resetsAt: '2026-01-04T04:00:00Z' },
]
const scroll = { offset: 0, bodyRows: 30 }
const band = (bodyColumns = 120) =>
  ({
    plugin: 'bar',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns, scroll, view: {} },
  }) as const
/** The engine beneath the plugin: figures, storage and what it was asked for. */
const engine = (
  on: On,
  { stored = {}, env = { LANG: 'pt_BR.UTF-8' }, language, percent = 42, limits = LIMITS, surfaces = [] }: {
    surfaces?: ('terminal' | 'desktop' | 'mobile')[]
    stored?: Record<string, unknown>
    env?: Record<string, string>
    language?: string
    percent?: number
    limits?: typeof LIMITS
  } = {},
) => {
  const seen = { status: undefined as string | undefined, toasts: [] as string[] }
  const clock = mock.clock(on, { now: NOW })
  // A plain object, so a test can write to it as another session would.
  on('store.get', (_, e) => ({ value: stored[e.key] }))
  on('store.set', (_, e) => {
    stored[e.key] = e.value
    return { value: undefined }
  })
  mock.env(on, env)
  on('settings.read', () => ({ value: language === undefined ? {} : { language } }))
  on('session.usage', () => ({
    value: {
      startedAt: NOW,
      context: { tokens: percent * 2000, window: 200_000, percent },
      rateLimits: limits,
      promptCache: { isWarm: true, expiresAt: NOW + 47 * 60_000, ttl: '1h', recacheTokens: 84_000 },
    },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'bar' } }))
  on('ui.status', (_, e) => {
    seen.status = e.text
    return { value: undefined }
  })
  on('ui.toast', (_, e) => {
    if (e.text !== undefined) seen.toasts.push(e.text)
    return { value: undefined }
  })
  on('session.surfaces', () => ({ value: surfaces }))
  return { seen, clock }
}

const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const

describe('band', () => {
  for (const size of ['mini', 'compact', 'full'] as const) {
    test(`${size} draws on every surface`, async ($, on) => {
      engine(on, { stored: { settings: { size } } })
      for (const surface of SURFACES) {
        const ui = await $.ui.mount({ ...band(), surface })
        // Mini keeps the one that needs attention most: the week, at 91%.
        expect(await ui.find({ text: /91%/ })).toBeDefined()
        const context = (await ui.find({ text: /42%/ }))
        if (size === 'mini') expect(context).toBeUndefined()
        else expect(context).toBeDefined()
        await ui.unmount()
      }
    })
  }

  test('the tip says what is left', async ($, on) => {
    engine(on)
    for (const surface of ['terminal', 'desktop'] as const) {
      const ui = await $.ui.mount({ ...band(), surface })
      expect(await ui.find({ type: 'Text', text: /84k de 200k usados, 116k livres/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /resta 76%, renova em 2h 10min/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /expira em 47min/ })).toBeDefined()
      await ui.unmount()
    }
  })

  test('the size button goes round', async ($, on) => {
    engine(on)
    const ui = await $.ui.mount({ ...band(140), surface: 'desktop' })
    await ui.press({ key: 'size' })
    expect(await ui.find({ type: 'Text', text: /^84k de 200k$/ })).toBeDefined()
    await ui.press({ key: 'size' })
    expect(await ui.find({ type: 'Text', text: /^42%$/ })).toBeUndefined()
    await ui.unmount()
  })

  test('every alignment and width draws', async ($, on) => {
    const stored: Record<string, unknown> = {}
    engine(on, { stored })
    for (const align of CHOICES.align) {
      stored.settings = { align }
      for (const columns of [40, 80, 160]) {
        for (const surface of ['terminal', 'desktop'] as const) {
          const ui = await $.ui.mount({ ...band(columns), surface })
          expect(await ui.find({ text: /42%/ })).toBeDefined()
          await ui.unmount()
        }
      }
    }
  })

  test('an account with no limits draws none', async ($, on) => {
    engine(on, { limits: [] })
    const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /42%/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /5h|Sem/ })).toBeUndefined()
    await ui.unmount()
  })
})

describe('card', () => {
  test('opens from a meter, changes settings and closes, on every surface', async ($, on) => {
    engine(on)
    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...band(), surface })
      await ui.press({ key: 'open-context' })
      expect(await ui.find({ type: 'Text', text: /84k tokens serão regravados/ })).toBeDefined()
      await ui.press({ key: 'view' })
      await ui.select({ key: 'set:language', value: 'es' })
      expect(await ui.find({ type: 'Text', text: /Ajustes/ })).toBeDefined()
      await ui.select({ key: 'set:language', value: 'auto' })
      await ui.press({ key: 'show:week' })
      await ui.press({ key: 'show:week' })
      await ui.press({ key: 'close' })
      expect(await ui.find({ type: 'Text', text: /Configurações/ })).toBeUndefined()
      await ui.unmount()
    }
  })
})

describe('in the corner', () => {
  const beside = (align: string) => ({
    stored: { settings: { place: 'corner', align, week: false, context: false } },
    site: {
      plugin: 'bar', component: 'BesidePrompt',
      props: { maxColumns: 10, floatRows: 20, floatColumns: 120, isWorking: false, view: {} },
    } as const,
  })
  for (const align of CHOICES.align) {
    test(`${align} floats only the chosen meters, and the band is gone`, async ($, on) => {
      const { stored, site } = beside(align)
      engine(on, { stored })
      for (const surface of ['terminal', 'desktop'] as const) {
        const ui = await $.ui.mount({ ...site, surface })
        expect(await ui.find({ type: 'Client' })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /24%/, in: 'chip' })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /Sem|Ctx/, in: 'chip' })).toBeUndefined()
        await ui.unmount()
      }
    })
  }
  test('a press opens the card and a hover shows the tip', async ($, on) => {
    const { stored, site } = beside('right')
    engine(on, { stored })
    const ui = await $.ui.mount({ ...site, surface: 'desktop' })
    await ui.pointer({ in: 'chip', type: 'move', x: 4, y: 1 })
    expect(await ui.find({ type: 'Text', text: /resta 76%/, in: 'chip' })).toBeDefined()
    await ui.pointer({ in: 'chip', type: 'down', button: 'left', x: 4, y: 1 })
    const above = await $.ui.mount({ ...band(), surface: 'desktop' })
    expect(await above.find({ type: 'Text', text: /84k tokens serão regravados/ })).toBeDefined()
    await above.press({ key: 'close' })
    await above.unmount()
    await ui.unmount()
  })
})

describe('below the prompt', () => {
  const BELOW = { settings: { place: 'below', week: false } }
  test('the desktop gets a clickable row over the hint', async ($, on) => {
    engine(on, { stored: { ...BELOW }, surfaces: ['desktop'] })
    const ui = await $.ui.mount({
      plugin: 'bar', component: 'PromptHint', surface: 'desktop',
      props: { isDraft: false, isWorking: false, hint: '? for shortcuts' },
    })
    await ui.press({ key: 'open-context' })
    const above = await $.ui.mount({ ...band(), surface: 'desktop' })
    expect(await above.find({ type: 'Text', text: /84k tokens serão regravados/ })).toBeDefined()
    await above.press({ key: 'close' })
    await above.unmount()
    await ui.unmount()
  })
  test('the terminal gets its status row', async ($, on) => {
    engine(on, { stored: { ...BELOW }, surfaces: ['terminal'] })
    const ui = await $.ui.mount({
      plugin: 'bar', component: 'StatusLine', surface: 'terminal',
      props: { text: null, isManaged: false, isWorking: false, maxRows: 3, columns: 100 },
    })
    expect(await ui.find({ type: 'Text', text: /Ctx 42%/ })).toBeDefined()
    await ui.unmount()
  })
  test('elsewhere it is a line of text', async ($, on) => {
    const { seen } = engine(on, { stored: { ...BELOW } })
    await $.session.start(START)
    expect(seen.status).toBe('Ctx 42% · 5h 24% · Cache 47min')
  })
})

test("another session's newer limits show without a turn here", async ($, on) => {
  const stored: Record<string, unknown> = { settings: { place: 'below' }, limits: LIMITS }
  const { seen, clock } = engine(on, { stored, limits: [] })
  await $.session.start(START)
  expect(seen.status).toContain('5h 24%')
  stored.limits = [{ ...LIMITS[0]!, percentUsed: 31 }, LIMITS[1]!]
  await clock.advance(10_000)
  expect(seen.status).toContain('5h 31%')
})

test('alerts once per limit window, and near the cache expiry', async ($, on) => {
  const { seen, clock } = engine(on)
  await $.session.start(START)
  await clock.advance(46 * 60_000)
  expect(seen.toasts.filter(t => t.includes('91%')).length).toBe(1)
  expect(seen.toasts.filter(t => t.includes('cache')).length).toBe(1)
})

describe('language', () => {
  test('a setting or a locale names one', () => {
    expect(languageOf('Português do Brasil')).toBe('pt')
    expect(languageOf('pt_BR.UTF-8')).toBe('pt')
    expect(languageOf('zh-CN')).toBe('zh')
    expect(languageOf('Simplified Chinese')).toBe('zh')
    expect(languageOf('C.UTF-8')).toBeUndefined()
    expect(languageOf(undefined)).toBeUndefined()
  })
  test("Claude Code's setting beats the system's locale", async ($, on) => {
    engine(on, { language: 'french' })
    const ui = await $.ui.mount({ ...band(), surface: 'desktop' })
    expect(await ui.find({ type: 'Text', text: /utilisés/ })).toBeDefined()
    await ui.unmount()
  })
  test('no language lacks a word', () => {
    const keys = Object.keys(WORDS.en).join()
    for (const l of LANGUAGES) {
      expect(Object.keys(WORDS[l]).join()).toBe(keys)
      expect(Object.values(WORDS[l]).every(w => w.length > 0)).toBe(true)
    }
  })
})

test('unknown stored settings fall back', () => {
  expect(settingsFrom({ size: 'huge', week: 'no', colors: 'quiet' })).toEqual({ ...settingsFrom(null), colors: 'quiet' })
})
