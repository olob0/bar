import type { Ramp } from './meters'

const clamp = (n: number) => Math.max(0, Math.min(100, n))

const mix = ([from, to]: Ramp, at: number): string =>
  `#${[1, 3, 5]
    .map(i => {
      const a = parseInt(from.slice(i, i + 2), 16)
      const b = parseInt(to.slice(i, i + 2), 16)
      return Math.round(a + (b - a) * at).toString(16).padStart(2, '0')
    })
    .join('')}`

/** A bar in cells, filled by half cells. A cell with no color is track. */
export const cells = (fill: number, width: number, ramp: Ramp) => {
  const used = clamp(fill)
  const halves = used > 0 ? Math.max(1, Math.round((used / 100) * width * 2)) : 0
  const whole = Math.floor(halves / 2)
  const out: { text: string; color?: string }[] = []
  for (let i = 0; i < whole; i++) out.push({ text: '━', color: mix(ramp, i / Math.max(1, width - 1)) })
  if (halves % 2 === 1) out.push({ text: '╸', color: mix(ramp, whole / width) })
  if (width > out.length) out.push({ text: '━'.repeat(width - out.length) })
  return out
}

/** The terminal's ring: one glyph, by quarters, never empty above zero. */
export const dial = (fill: number): string => {
  const used = clamp(fill)
  return used === 0 ? '○' : used < 38 ? '◔' : used < 63 ? '◑' : used < 88 ? '◕' : '●'
}

const TRACK = 'stroke="#808080" stroke-opacity="0.28"'
const svg = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">${body}</svg>`

export const barSvg = (fill: number, width: number, ramp: Ramp): string => {
  const used = clamp(fill)
  const filled = used > 0 ? Math.max(6, (used / 100) * width) : 0
  return svg(
    width,
    6,
    `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${Math.max(1, filled).toFixed(1)}" y2="0"><stop offset="0" stop-color="${ramp[0]}"/><stop offset="1" stop-color="${ramp[1]}"/></linearGradient></defs>` +
      `<rect width="${width}" height="6" rx="3" fill="#808080" fill-opacity="0.22"/>` +
      (filled > 0 ? `<rect width="${filled.toFixed(1)}" height="6" rx="3" fill="url(#g)"/>` : ''),
  )
}

export const RING = 14
export const BIG_RING = 40
export const ringSvg = (fill: number, ramp: Ramp, size = RING): string => {
  const stroke = size === RING ? 2.5 : 4.5
  const r = (size - stroke) / 2 - 0.25
  const c = size / 2
  const around = 2 * Math.PI * r
  const used = clamp(fill)
  const arc = used > 0 ? Math.max(1.5, (used / 100) * around) : 0
  return svg(
    size,
    size,
    `<circle cx="${c}" cy="${c}" r="${r}" ${TRACK} stroke-width="${stroke}"/>` +
      (arc > 0
        ? `<circle cx="${c}" cy="${c}" r="${r}" stroke="${mix(ramp, 0.45)}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${arc.toFixed(2)} ${around.toFixed(2)}" transform="rotate(-90 ${c} ${c})"/>`
        : ''),
  )
}

/** Arrows pointing out (grow), or in once the band is at its largest. */
export const sizeSvg = (isLargest: boolean): string =>
  svg(
    RING,
    RING,
    `<path d="${isLargest ? 'M6 2.5V6H2.5M8 11.5V8H11.5' : 'M8.5 2.5H11.5V5.5M5.5 11.5H2.5V8.5'}" stroke="#8c8c8c" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  )

const icon = (body: string): string =>
  svg(RING, RING, `<g stroke="#8c8c8c" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${body}</g>`)

export const closeSvg = icon('<path d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5"/>')
/** Two sliders: the settings. */
export const settingsSvg = icon(
  '<path d="M2 4.5H6M9.6 4.5H12M2 9.5H4.4M8 9.5H12"/><circle cx="7.8" cy="4.5" r="1.7"/><circle cx="6.2" cy="9.5" r="1.7"/>',
)
/** An arrow: back from the settings to the usage. */
export const backSvg = icon('<path d="M11.5 7H3M6.5 3.5L3 7L6.5 10.5"/>')

export const switchSvg = (isOn: boolean): string =>
  svg(
    24,
    14,
    `<rect width="24" height="14" rx="7" fill="${isOn ? '#2fae83' : '#808080'}" fill-opacity="${isOn ? 1 : 0.4}"/><circle cx="${isOn ? 17 : 7}" cy="7" r="5" fill="#ffffff"/>`,
  )
