import type { Elements, EngineInterface, Register, SessionRateLimit } from 'claude-code'

import { chipWidth } from './chip'
import type { ChipItem, ChipProps } from './chip'
import {
  barSvg,
  BIG_RING,
  cells,
  closeSvg,
  dial,
  RING,
  ringSvg,
  settingsSvg,
  sizeSvg,
  backSvg,
  switchSvg,
} from './draw'
import { duration, isCurrent, isLimit, metersOf, mostUrgent, tokens } from './meters'
import type { LastRequest, Meter } from './meters'
import { CHOICES, nextSize, settingsFrom } from './settings'
import type { Choice, Settings, Switch } from './settings'
import { fill, languageOf, NAMES, WORDS } from './words'
import type { Language, Words } from './words'

const METERS = ['context', 'fiveHour', 'week', 'cache'] as const
const USAGE_PAGE = 'https://claude.ai/settings/usage'
/** A lapsed cache smaller than this is too cheap to interrupt anyone about. */
const ALERT_MIN_TOKENS = 20_000


let lastRequest: LastRequest | undefined
let expiresAt: number | undefined
let shownClock = ''
let didAlertContext = false
let alertedCache = 0
/** The card above the prompt: closed, or the view it shows. */
let card: 'usage' | 'settings' | undefined

const loadSettings = async ($: EngineInterface): Promise<Settings> => settingsFrom(await $.store.get('settings'))

/** The person's pick, else Claude Code's `language` setting, else the system's. */
const wordsFor = async ($: EngineInterface, { language }: Settings): Promise<Words> => {
  if (language !== 'auto') return WORDS[language]
  const found: Language | undefined =
    languageOf(await $.settings.read({ key: 'language' })) ??
    languageOf(await $.env.get('LC_ALL')) ??
    languageOf(await $.env.get('LC_MESSAGES')) ??
    languageOf(await $.env.get('LANG')) ??
    languageOf(Intl.DateTimeFormat().resolvedOptions().locale)
  return WORDS[found ?? 'en']
}

/** The newest reading any session saved: the limits belong to the account. */
const loadLimits = async ($: EngineInterface, own: readonly SessionRateLimit[]) => {
  const saved = await $.store.get('limits')
  const limits = Array.isArray(saved) ? saved.filter(isLimit) : []
  return limits.length > 0 ? limits : own
}

/** Saves a reading this session's own response just brought. */
const saveLimits = async ($: EngineInterface, limits: readonly SessionRateLimit[]) => {
  if (limits.length > 0) await $.store.set('limits', limits)
}

const load = async ($: EngineInterface) => {
  const settings = await loadSettings($)
  const usage = await $.session.usage()
  const now = await $.clock.now()
  const limits = await loadLimits($, usage.rateLimits)
  const words = await wordsFor($, settings)
  expiresAt = usage.promptCache?.expiresAt
  return { settings, usage, now, limits, words, meters: metersOf(usage, limits, now, settings, words, lastRequest) }
}

const alert = async ($: EngineInterface, { settings, usage, limits, now, words }: Awaited<ReturnType<typeof load>>) => {
  if (!settings.alerts) return

  const percent = usage.context.percent ?? 0
  if (percent >= 80 && !didAlertContext) {
    didAlertContext = true
    $.ui.toast(fill(words.alertContext, { n: `${percent}%` }))
  } else if (percent < 70) didAlertContext = false

  for (const limit of limits) {
    if (limit.percentUsed < 90 || !isCurrent(limit, now)) continue
    // Once per window, whichever session sees it first.
    const key = `alerted:${limit.kind}`
    const window = limit.resetsAt ?? 'none'
    if ((await $.store.get(key)) === window) continue
    await $.store.set(key, window)
    const name = limit.kind === 'five_hour' ? words.fiveHour : limit.kind === 'seven_day' ? words.week : limit.kind
    $.ui.toast(fill(words.alertLimit, { name, n: `${Math.round(limit.percentUsed)}%` }))
  }

  const cache = usage.promptCache
  if (cache?.expiresAt === undefined || (cache.recacheTokens ?? 0) < ALERT_MIN_TOKENS) return
  const left = cache.expiresAt - now
  if (left > 0 && left <= (cache.ttl === '1h' ? 120_000 : 60_000) && alertedCache !== cache.expiresAt) {
    alertedCache = cache.expiresAt
    $.ui.toast(fill(words.alertCache, { n: duration(left) }))
  }
}

/** Draws everything again: the band, its card and the line under the prompt. */
const refresh = async ($: EngineInterface) => {
  const now = await load($)
  // The terminal and the desktop draw the meters themselves down there.
  const drawn = (await $.session.surfaces()).some(s => s === 'terminal' || s === 'desktop')
  const isText = now.settings.place === 'below' && !drawn
  $.ui.status(isText ? now.meters.map(m => `${m.short} ${m.figure}`).join(' · ') || undefined : undefined)
  $.ui.invalidate('ui.render')
  await alert($, now)
}

const change = async ($: EngineInterface, patch: Partial<Settings>) => {
  await $.store.set('settings', { ...(await loadSettings($)), ...patch })
  await refresh($)
}

const show = ($: EngineInterface, view: typeof card) => {
  card = view
  $.ui.invalidate('ui.render')
}

const tone = (meter: Meter) => (meter.level === 'full' ? 'error' : meter.level === 'high' ? 'warning' : undefined)

/** Gray at low alpha reads a shade off the page in a light or a dark theme. */
const CARD_GROUND = '#8080801f'
/** What a meter under the pointer is lit with. */
const LIT = '#80808033'

/** Cells between the desktop's prompt and its beside-the-prompt cell. */
const GAP_CELLS = 2.8

const JUSTIFY = { left: 'flex-start', center: 'center', right: 'flex-end', spread: 'space-between' } as const

const shownOf = (settings: Settings, meters: Meter[]): Meter[] => {
  const top = mostUrgent(meters)
  return settings.size === 'mini' && top ? [top] : meters
}

/** The desktop's meters, each a button for the card: rings, or bars in full. */
const desktopMeters = (
  $: EngineInterface,
  { Box, Button, Svg, Text }: Elements['desktop'],
  { settings, meters, words, columns }: { settings: Settings; meters: Meter[]; words: Words; columns: number },
) => {
  const isFull = settings.size === 'full'
  const isWide = columns >= 100
  const width = isWide ? 64 : 36
  return shownOf(settings, meters).map(m => (
    <Box key={m.id} flexShrink={0} hover={{ scope: `tip-${m.id}` }}>
      <Button
        key={`open-${m.id}`}
        plain
        label={`${m.label} ${m.figure}. ${words.details}`}
        onPress={() => show($, card ? undefined : 'usage')}
      >
        <Box alignItems="center" columnGap="xs">
          {isFull ? null : (
            <Svg source={ringSvg(m.fill, m.ramp)} alt={`${m.label}: ${m.figure}`} width={RING} height={RING} />
          )}
          <Text size="caption" color="inactive">{isFull && isWide ? m.label : m.short}</Text>
          {isFull ? (
            <Svg source={barSvg(m.fill, width, m.ramp)} alt={`${m.label}: ${m.figure}`} width={width} height={6} />
          ) : null}
          <Text size="caption" weight="medium" tabular color={tone(m)}>{m.figure}</Text>
          {isFull && columns >= 130 && m.detail ? (
            <Text size="caption" tabular color="inactive">{m.detail}</Text>
          ) : null}
        </Box>
      </Button>
    </Box>
  ))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const words = await wordsFor($, await loadSettings($))
    await $.command.register({ name: 'bar', description: words.command })
    // Asks for a redraw only when a countdown on screen reads differently, or
    // another session saved newer limits, looked for every five seconds.
    let ticks = 0
    let saved = ''
    $.clock.every(1000, async () => {
      const now = await $.clock.now()
      const left = expiresAt === undefined ? undefined : expiresAt - now
      if (ticks++ % 5 === 0) saved = JSON.stringify(await $.store.get('limits')) ?? ''
      const clock = `${saved} ${Math.floor(now / 60_000)} ${left !== undefined && left > 0 ? duration(left) : ''}`
      if (clock === shownClock) return
      shownClock = clock
      await refresh($)
    })
    await refresh($)
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits')) await saveLimits($, e.rateLimits)
    await refresh($)
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    if (!e.agentId && result.usage) {
      lastRequest = {
        read: result.usage.cache_read_input_tokens,
        write: result.usage.cache_creation_input_tokens,
        fresh: result.usage.input_tokens,
      }
      // `session.measure` waits for the turn's end; a long turn has many steps.
      await saveLimits($, (await $.session.usage()).rateLimits)
      await refresh($)
    }
    return result
  })

  on('command.run', { command: 'bar' }, async $ => {
    show($, card ? undefined : 'usage')
    return {}
  })

  // In a corner: a small frame over the conversation's last rows, as wide as
  // what it holds, with none of the band's own background.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    if (e.surface !== 'terminal' && e.surface !== 'desktop') return next(e)
    const { settings, meters } = await load($)
    if (settings.place !== 'corner' || meters.length === 0) return next(e)
    const isFull = settings.size === 'full'
    const isPanel = e.surface === 'desktop'
    const items: ChipItem[] = shownOf(settings, meters).map(m => {
      const figure = { text: m.figure, color: tone(m) ?? 'text' }
      const tip = `${m.label}: ${m.tip ?? m.figure}`
      if (isPanel) {
        return {
          id: m.id,
          tip,
          before: [{ text: `${isFull ? m.label : m.short} ` }],
          pill: { width: isFull ? 7 : 4, fill: m.fill, color: m.ramp[0] },
          after: [{ text: ' ' }, figure],
        }
      }
      return {
        id: m.id,
        tip,
        before: isFull
          ? [
              { text: `${m.short} ` },
              ...cells(m.fill, 6, m.ramp).map(c => ({ text: c.text, color: c.color ?? 'subtle' })),
              { text: ' ' },
            ]
          : [{ text: `${dial(m.fill)} `, color: m.fill > 0 ? m.ramp[0] : 'subtle' }, { text: `${m.short} ` }],
        after: [figure],
      }
    })
    // The terminal lets a float reach only so far from the right, so there the
    // corner is always the right one.
    const align = e.surface === 'terminal' ? 'right' : settings.align
    const side = align === 'left' ? 'flex-start' : align === 'center' ? 'center' : 'flex-end'
    const props: ChipProps = { items, side, reach: Math.max(12, e.props.floatColumns), isPanel }
    // It is placed from where the cell stands. On the desktop that is a little
    // right of the prompt: `GAP_CELLS`, measured on screen, each side of the
    // reach the gutters leave. The terminal's cell is at the prompt's edge.
    const gap = e.surface === 'desktop' ? GAP_CELLS : 0
    const promptWidth = Math.max(0, e.props.floatColumns - 2 * e.props.maxColumns - 2 * gap)
    const at =
      align === 'left'
        ? { left: -(gap + promptWidth) }
        : align === 'center'
          ? { right: gap + Math.max(0, (promptWidth - chipWidth(items)) / 2) }
          : // Flush with the prompt's right edge, as measured on screen.
            { right: Math.max(0, gap - 1.5) }
    const { Box, Client } = $.ui.resolve(e)
    return (
      <Box width={0}>
        <Box position="absolute" anchor="above" bottom={isPanel ? 0.4 : 0} {...at}>
          <Client key="chip" module="./chip.tsx" props={props} />
        </Box>
      </Box>
    )
  })

  on('ui.message', { element: 'chip' }, ($, e, next) => {
    show($, card ? undefined : 'usage')
    return next(e)
  })

  // Below the prompt, on the desktop: the meters on a row of their own, over the hint line.
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    if (e.surface !== 'desktop') return next(e)
    const { settings, meters, words } = await load($)
    if (settings.place !== 'below' || meters.length === 0) return next(e)
    const hint = await next(e)
    const ui = $.ui.resolve(e)
    const { Box } = ui
    return (
      // No size on this one: the engine's own line may not sit in a sized Box.
      <Box flexDirection="column" rowGap="xs">
        <Box
          flexDirection="row"
          flexWrap="wrap"
          alignItems="center"
          justifyContent={JUSTIFY[settings.align]}
          width="100%"
          columnGap="md"
        >
          {desktopMeters($, ui, { settings, meters, words, columns: e.viewport?.columns ?? 100 })}
        </Box>
        {hint}
      </Box>
    )
  })

  // The terminal has a row of its own there. It takes no clicks: `/bar` does.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const { settings, meters } = await load($)
    if (settings.place !== 'below' || meters.length === 0 || e.props.maxRows < 1) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent={JUSTIFY[settings.align]} columnGap={2} width="100%">
          {shownOf(settings, meters).map(m => (
            <Text wrap="truncate-end">
              <Text color={m.fill > 0 ? m.ramp[0] : 'subtle'}>
                {settings.size === 'full' ? '' : dial(m.fill)}
              </Text>
              <Text dimColor>{settings.size === 'full' ? '' : ' '}{m.short} </Text>
              {settings.size === 'full'
                ? cells(m.fill, 6, m.ramp).map(cell => <Text color={cell.color ?? 'subtle'}>{cell.text}</Text>)
                : null}
              <Text color={tone(m)}>{settings.size === 'full' ? ' ' : ''}{m.figure}</Text>
            </Text>
          ))}
        </Box>
        {await next(e)}
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { settings, usage, now, limits, meters, words } = await load($)
    // Only the terminal and the desktop have a corner to float in.
    const hasCorner = e.surface === 'terminal' || e.surface === 'desktop'
    const isHere = settings.place === 'above' || (settings.place === 'corner' && !hasCorner)
    const hasBand = isHere && meters.length > 0
    if (!hasBand && !card) return next(e)

    const columns = e.props.bodyColumns
    const resize = () => change($, { size: nextSize(settings.size) })

    // ---- the card ----
    const drawCard = () => {
      const { Box, Button, Link, Select, Text } = $.ui.resolve(e)
      const isDesktop = e.surface === 'desktop'
      const isTerminal = e.surface === 'terminal'

      const iconButton = (key: string, label: string, glyph: string, source: string, onPress: () => void) => {
        if (e.surface !== 'desktop') {
          return <Button key={key} plain dimColor label={isTerminal ? glyph : label} onPress={onPress} />
        }
        const { Svg } = $.ui.resolve(e)
        return (
          <Button key={key} plain label={label} onPress={onPress}>
            <Box paddingX="xs"><Svg source={source} alt={label} width={RING} height={RING} /></Box>
          </Button>
        )
      }

      const header = (
        <Box flexDirection="row" alignItems="center" justifyContent="space-between">
          <Text weight="semibold">{card === 'settings' ? words.settings : words.usage}</Text>
          <Box flexDirection="row" alignItems="center" columnGap={isTerminal ? 2 : 'xs'}>
            {card === 'settings'
              ? iconButton('view', words.usage, '←', backSvg, () => show($, 'usage'))
              : iconButton('view', words.settings, '⚙', settingsSvg, () => show($, 'settings'))}
            {iconButton('close', words.close, '✕', closeSvg, () => show($, undefined))}
          </Box>
        </Box>
      )

      const usageView = () => {
        // The card shows every meter, the ones hidden from the band included.
        const every = { ...settings, context: true, fiveHour: true, week: true, cache: true }
        const all = metersOf(usage, limits, now, every, words, lastRequest)
        const cache = usage.promptCache
        const isExpired = cache?.expiresAt !== undefined && cache.expiresAt <= now
        // A tip reads as short clauses: one a line here.
        const lines = (m: Meter) => (m.tip ?? m.detail ?? '').split(/\s*[,،，·]\s*/).filter(Boolean).slice(0, 2)
        const perRow = columns >= 84 ? all.length : 2
        const ring = (m: Meter) => {
          if (e.surface === 'terminal') return null
          const { Svg } = $.ui.resolve(e)
          return (
            <Svg
              source={ringSvg(m.fill, m.ramp, BIG_RING)}
              alt={`${m.label}: ${m.figure}`}
              width={BIG_RING}
              height={BIG_RING}
            />
          )
        }
        const barWidth = Math.max(6, Math.min(16, Math.floor((columns - 8) / perRow) - 4))
        return (
          <Box flexDirection="column" rowGap={isTerminal ? 1 : 'md'}>
            <Box flexDirection="row" flexWrap="wrap" rowGap={isTerminal ? 1 : 'md'}>
              {all.map(m => (
                <Box
                  key={m.id}
                  // A point short of an even share: rounding to cells must not wrap one.
                  width={`${Math.floor(100 / perRow) - 1}%`}
                  flexDirection="row"
                  alignItems={isTerminal ? 'flex-start' : 'center'}
                  columnGap="sm"
                >
                  {ring(m)}
                  <Box flexDirection="column" flexShrink={1}>
                    <Text size="caption" color="inactive" wrap="truncate-end">{m.label}</Text>
                    <Text size="heading" weight="semibold" tabular color={tone(m)} wrap="truncate-end">{m.figure}</Text>
                    {isTerminal ? (
                      <Text>
                        {cells(m.fill, barWidth, m.ramp).map(cell => (
                          <Text color={cell.color ?? 'subtle'}>{cell.text}</Text>
                        ))}
                      </Text>
                    ) : null}
                    {lines(m).map(line => (
                      <Text size="caption" tabular color="inactive" wrap="truncate-end">{line}</Text>
                    ))}
                  </Box>
                </Box>
              ))}
            </Box>
            <Box flexDirection="row" flexWrap="wrap" justifyContent="space-between" columnGap="lg">
              <Text size="caption" color="inactive">
                {cache?.recacheTokens
                  ? fill(isExpired ? words.rewritesNow : words.rewrites, { n: tokens(cache.recacheTokens) })
                  : ''}
              </Text>
              <Text size="caption"><Link href={USAGE_PAGE} label={words.usagePage} /></Text>
            </Box>
          </Box>
        )
      }

      const settingsView = () => {
        const labels: Record<string, string> = {
          mini: words.mini, compact: words.compactSize, full: words.full,
          above: words.above, below: words.below, corner: words.corner,
          left: words.left, center: words.center, right: words.right, spread: words.spread,
          vivid: words.vivid, quiet: words.quiet, auto: words.auto, ...NAMES,
        }
        const half = columns >= 70 ? '49%' : '100%'
        const pick = (key: Choice) => (
          <Box key={`row:${key}`} width={half} paddingRight={2} justifyContent="space-between" alignItems="center">
            <Text size="caption" color="inactive">{words[key]}</Text>
            <Select
              key={`set:${key}`}
              value={settings[key]}
              options={CHOICES[key].map(value => ({ value, label: labels[value] ?? value }))}
              onSelect={value => change($, { [key]: value })}
            />
          </Box>
        )
        const toggle = (key: Switch) => {
          const onPress = () => change($, { [key]: !settings[key] })
          if (e.surface !== 'desktop') {
            return (
              <Button key={`show:${key}`} plain label={`${settings[key] ? '●' : '○'} ${words[key]}`} onPress={onPress} />
            )
          }
          const { Svg } = $.ui.resolve(e)
          return (
            <Button key={`show:${key}`} plain label={words[key]} onPress={onPress}>
              <Box alignItems="center" columnGap="xs">
                <Svg source={switchSvg(settings[key])} alt={settings[key] ? '✓' : '○'} width={24} height={14} />
                <Text size="caption">{words[key]}</Text>
              </Box>
            </Button>
          )
        }
        return (
          <Box flexDirection="column" rowGap={isTerminal ? 1 : 'md'}>
            <Box flexDirection="row" flexWrap="wrap" rowGap={isTerminal ? 0 : 'xs'}>
              {(['size', 'place', 'align', 'colors', 'language'] as const).map(pick)}
            </Box>
            <Box flexDirection="row" flexWrap="wrap" alignItems="center" columnGap={isTerminal ? 3 : 'lg'} rowGap="xs">
              {METERS.map(toggle)}
              {toggle('alerts')}
            </Box>
          </Box>
        )
      }

      return (
        <Box
          flexDirection="column"
          // On the desktop a soft ground and no line around, as the app's band.
          borderStyle="round"
          borderColor={isDesktop ? CARD_GROUND : 'subtle'}
          backgroundColor={isDesktop ? CARD_GROUND : undefined}
          paddingX={isDesktop ? 'lg' : 2}
          paddingY={isDesktop ? 'md' : 0}
          rowGap={isTerminal ? 0 : 'sm'}
        >
          {header}
          {card === 'settings' ? settingsView() : usageView()}
        </Box>
      )
    }

    const stack = (band: ReturnType<typeof drawCard> | null) => {
      const { Box } = $.ui.resolve(e)
      return (
        <Box flexDirection="column" width="100%" rowGap={e.surface === 'terminal' ? 0 : 'sm'}>
          {card ? drawCard() : null}
          {band}
        </Box>
      )
    }
    if (!hasBand) return stack(null)

    // ---- the meters ----
    const shown = shownOf(settings, meters)
    // Where a tip goes: beside the meters, floating, where the longest fits;
    // else on a row of its own above them. Neither moves the meters sideways.
    const taken = shown.reduce((sum, m) => sum + m.short.length + m.figure.length + 5, 0)
    const free = columns - taken
    const room = settings.size === 'full' || settings.align === 'spread' ? 0 : settings.align === 'center' ? free / 2 - 4 : free - 5
    const isBeside = shown.every(m => (m.tip ?? m.label).length <= room)
    const { Box, Text } = $.ui.resolve(e)
    const tips = card
      ? null
      : shown.map(m => (
          <Box
            key={`tip-${m.id}`}
            display="none"
            hover={{ scope: `tip-${m.id}`, display: 'flex' }}
            {...(isBeside
              ? settings.align === 'right'
                ? { position: 'absolute', top: 0, left: 0 } as const
                : { position: 'absolute', top: 0, right: 3 } as const
              : { justifyContent: JUSTIFY[settings.align] })}
          >
            <Text size="caption" tabular dimColor wrap="truncate-end">{m.tip ?? m.label}</Text>
          </Box>
        ))

    const row = () => {
      if (e.surface === 'terminal') {
        const { Button } = $.ui.resolve(e)
        const width = columns >= 100 ? 8 : 5
        return shown.map(m => (
          <Box key={m.id} flexShrink={0} hover={{ scope: `tip-${m.id}`, backgroundColor: LIT }}>
            <Button key={`open-${m.id}`} plain label={m.label} onPress={() => show($, card ? undefined : 'usage')}>
              {settings.size === 'full' ? (
                <Text>
                  <Text dimColor>{columns >= 100 ? m.label : m.short} </Text>
                  {cells(m.fill, width, m.ramp).map(cell => (
                    <Text color={cell.color ?? 'subtle'}>{cell.text}</Text>
                  ))}
                  <Text bold color={tone(m)}> {m.figure}</Text>
                  <Text dimColor>{columns >= 130 && m.detail ? ` ${m.detail}` : ''}</Text>
                </Text>
              ) : (
                <Text>
                  <Text color={m.fill > 0 ? m.ramp[0] : 'subtle'}>{dial(m.fill)}</Text>
                  <Text dimColor> {m.short} </Text>
                  <Text color={tone(m)}>{m.figure}</Text>
                </Text>
              )}
            </Button>
          </Box>
        ))
      }
      if (e.surface === 'desktop') return desktopMeters($, $.ui.resolve(e), { settings, meters, words, columns })
      // Here a Button draws its label alone.
      const { Button } = $.ui.resolve(e)
      return shown.map(m => (
        <Button
          key={`open-${m.id}`}
          plain
          label={`${m.short} ${m.figure}`}
          onPress={() => show($, card ? undefined : 'usage')}
        />
      ))
    }

    const sizeButton = () => {
      if (e.surface !== 'desktop') {
        const { Button } = $.ui.resolve(e)
        return <Button key="size" plain dimColor label="⤢" onPress={resize} />
      }
      const { Button, Svg } = $.ui.resolve(e)
      return (
        <Button key="size" plain label={words.resize} onPress={resize}>
          <Box><Svg source={sizeSvg(settings.size === 'full')} alt={words.resize} width={RING} height={RING} /></Box>
        </Button>
      )
    }

    return stack(
      <Box flexDirection="column" width="100%">
        {isBeside ? null : tips}
        {/* The button floats in the corner, so the meters center on the whole row. */}
        <Box
          flexDirection="row"
          flexWrap="wrap"
          alignItems="center"
          justifyContent={JUSTIFY[settings.align]}
          width="100%"
          columnGap={e.surface === 'terminal' ? (settings.size === 'full' ? 3 : 2) : 'md'}
          paddingLeft={settings.align === 'center' || settings.align === 'spread' ? 3 : 0}
          paddingRight={3}
        >
          {row()}
          {isBeside ? tips : null}
          <Box position="absolute" top={0} right={0}>{sizeButton()}</Box>
        </Box>
      </Box>,
    )
  })
}
