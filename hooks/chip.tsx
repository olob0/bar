import type { ClientModule } from 'claude-code'

/** One run of characters in one color; none is dim. */
export type Run = { text: string; color?: string }
/** A bar drawn as a pill, `width` cells wide: the desktop paints real boxes. */
export type Pill = { width: number; fill: number; color: string }
export type ChipItem = { id: string; before: Run[]; pill?: Pill; after: Run[]; tip: string }
export type ChipProps = {
  items: ChipItem[]
  side: 'flex-start' | 'center' | 'flex-end'
  reach: number
  /** The app's own panel look: a filled, rounded ground with no line around. */
  isPanel: boolean
}

const GAP = 1
/** Each meter's own padding, either side, that its highlight fills. */
const PAD = 0.6
/** Cells a text takes: wide scripts take two. */
export const widthOf = (text: string): number =>
  [...text].reduce((n, c) => n + (/[ᄀ-ᅟ⺀-꓏가-힣豈-﫿＀-｠]/.test(c) ? 2 : 1), 0)
const runsWidth = (runs: readonly Run[]) => runs.reduce((n, run) => n + widthOf(run.text), 0)
const itemWidth = (item: ChipItem) =>
  runsWidth(item.before) + (item.pill?.width ?? 0) + runsWidth(item.after) + 2 * PAD
/** The meters' width, their frame's border and padding included. */
export const chipWidth = (items: readonly ChipItem[]): number =>
  items.reduce((n, item) => n + itemWidth(item), 0) + GAP * Math.max(0, items.length - 1) + 4

// One opaque layer in one of the app's own surface colors, a step off the page
// in either theme: the conversation never shows through, and with no second
// layer there is no darker ring around it.
const GROUND = 'userMessageBackgroundHover'
const LIT = '#80808033'
const NONE = '#00000000'

/**
 * The meters floating in a corner, as wide as what they say. A press opens the
 * card; the pointer over a meter adds its tip above, growing away from the prompt.
 */
const Chip: ClientModule<ChipProps, { over: string | null }> = ({ items, side, reach, isPanel }, surface) => {
  const { Box, Text } = surface.elements
  const over = surface.state?.over ?? null
  const tip = items.find(item => item.id === over)?.tip

  surface.onPointer(e => {
    if (e.type === 'down') {
      if (e.button === 'left') surface.post('toggle')
      return
    }
    let next: string | null = null
    if (e.type !== 'leave') {
      // The frame hugs its side of the region, which a long tip may widen.
      const spare = Math.max(0, surface.columns - chipWidth(items))
      let x = (isPanel ? 1 : 2) + (side === 'flex-end' ? spare : side === 'center' ? Math.floor(spare / 2) : 0)
      for (const item of items) {
        const end = x + itemWidth(item)
        if (e.x >= x && e.x < end) next = item.id
        x = end + GAP
      }
      next ??= over
    }
    if (next !== over) surface.setState({ over: next })
  })

  const frame = isPanel
    ? ({ borderStyle: 'round', borderColor: GROUND, backgroundColor: GROUND, paddingX: 1, paddingY: 0.3 } as const)
    : ({ borderStyle: 'round', borderColor: 'subtle', paddingX: 1 } as const)
  const solid = (inner: ReturnType<typeof Box>) => inner
  const runs = (list: readonly Run[]) => (
    <Text wrap="truncate-end">
      {list.map(run =>
        run.color ? <Text color={run.color}>{run.text}</Text> : <Text dimColor>{run.text}</Text>,
      )}
    </Text>
  )
  const pill = ({ width, fill, color }: Pill) => {
    const part = (cells: number, ground: string) => (
      <Box
        position="absolute"
        top={0}
        left={0}
        width={cells}
        height={0.36}
        padding={0}
        borderStyle="round"
        borderColor={ground}
        backgroundColor={ground}
      />
    )
    return (
      <Box width={width} height={0.36} flexShrink={0}>
        {part(width, '#8080804d')}
        {fill > 0 ? part(Math.max(0.8, (Math.min(100, fill) / 100) * width), color) : null}
      </Box>
    )
  }

  return (
    <Box flexDirection="column" alignItems={side} rowGap={isPanel ? 0.3 : 0}>
      {tip
        ? solid(
            <Box {...frame} {...(isPanel ? {} : { width: Math.min(widthOf(tip) + 4, reach) })}>
              <Text dimColor>{tip}</Text>
            </Box>,
          )
        : null}
      {solid(
      <Box {...frame} columnGap={GAP} alignItems="center">
        {items.map(item => {
          const isLit = item.id === over
          // The same border and padding lit or not, so nothing moves.
          const lit = isPanel
            ? ({ borderStyle: 'round', borderColor: isLit ? LIT : NONE, backgroundColor: isLit ? LIT : NONE, paddingY: 0.15 } as const)
            : ({ backgroundColor: isLit ? LIT : NONE } as const)
          return (
          <Box alignItems="center" paddingX={PAD} {...lit}>
            {runs(item.before)}
            {item.pill ? pill(item.pill) : null}
            {runs(item.after)}
          </Box>
          )
        })}
      </Box>,
      )}
    </Box>
  )
}

export default Chip
