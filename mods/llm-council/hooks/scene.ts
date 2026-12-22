// llm-council: the round table, one SVG string. Members sit on the far arc facing the viewer,
// the table is drawn over their laps, the speaker glows and their words float over the table.
// Emblems are simple shapes drawn here (no logo files): spark = Anthropic, petals = OpenAI, chip = local.
import type { CouncilState, Provider, Seat } from '../types'
import { excerpt } from './councilLib'

export const W = 560
export const H = 312
const CX = W / 2
const CY = 214
const TABLE_RX = 178
const TABLE_RY = 62
const TABLE_DEPTH = 18
const RING_RX = 192
const RING_RY = 94
const ARC_FROM = 200
const ARC_TO = 340
const BUBBLE_W = 330
const BUBBLE_LINE_CHARS = 46
const BUBBLE_LINES = 3

export const COLOR: Record<Provider, string> = { anthropic: '#D97757', openai: '#10A37F', local: '#7C6CF2' }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Seat anchors (where the body meets the table) spread over the far arc. */
export function seatPoints(n: number): { x: number; y: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const deg = n === 1 ? 270 : ARC_FROM + ((ARC_TO - ARC_FROM) * i) / (n - 1)
    const rad = (deg * Math.PI) / 180
    return { x: Math.round(CX + RING_RX * Math.cos(rad)), y: Math.round(CY + RING_RY * Math.sin(rad)) }
  })
}

export function wrap(text: string, width: number, maxLines: number): string[] {
  const words = text.split(' ')
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > width) {
      if (cur) lines.push(cur)
      cur = w
      if (lines.length === maxLines) break
    } else cur = (cur + ' ' + w).trim()
  }
  if (lines.length < maxLines && cur) lines.push(cur)
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) lines[maxLines - 1] = lines[maxLines - 1]!.replace(/.?$/, '…')
  return lines.slice(0, maxLines)
}

function emblem(p: Provider, x: number, y: number): string {
  const c = COLOR[p]
  const disc = `<circle cx="${x}" cy="${y}" r="13" fill="#FFFDF8" stroke="${c}" stroke-width="2"/>`
  if (p === 'anthropic') {
    const rays = Array.from({ length: 8 }, (_, i) => `<line x1="${x}" y1="${y}" x2="${x}" y2="${y - (i % 2 ? 6 : 8.5)}" transform="rotate(${i * 45} ${x} ${y})"/>`).join('')
    return `${disc}<g stroke="${c}" stroke-width="2.6" stroke-linecap="round">${rays}</g>`
  }
  if (p === 'openai') {
    const petals = Array.from({ length: 6 }, (_, i) => `<ellipse cx="${x}" cy="${y - 3.6}" rx="2.6" ry="5" transform="rotate(${i * 60} ${x} ${y})"/>`).join('')
    return `${disc}<g fill="none" stroke="#0B6E55" stroke-width="1.5">${petals}</g>`
  }
  const pins = [-4, 0, 4].map(d => `<line x1="${x + d}" y1="${y - 9}" x2="${x + d}" y2="${y + 9}"/><line x1="${x - 9}" y1="${y + d}" x2="${x + 9}" y2="${y + d}"/>`).join('')
  return `${disc}<g stroke="${c}" stroke-width="1.4">${pins}</g><rect x="${x - 6}" y="${y - 6}" width="12" height="12" rx="2.5" fill="${c}"/><circle cx="${x}" cy="${y}" r="2" fill="#FFFDF8"/>`
}

function crown(x: number, y: number): string {
  return `<path d="M${x - 8} ${y + 4} L${x - 8} ${y - 3} L${x - 4} ${y + 1} L${x} ${y - 5} L${x + 4} ${y + 1} L${x + 8} ${y - 3} L${x + 8} ${y + 4} Z" fill="#F2C14E" stroke="#B8862B" stroke-width="1"/>`
}

function thinkingDots(x: number, y: number, c: string): string {
  return [0, 1, 2]
    .map(i => `<circle cx="${x + i * 7}" cy="${y}" r="2.6" fill="${c}"><animate attributeName="opacity" values="0.2;1;0.2" dur="1.2s" begin="${i * 0.2}s" repeatCount="indefinite"/></circle>`)
    .join('')
}

function member(seat: Seat, at: { x: number; y: number }, i: number, isSpeaker: boolean): string {
  const { x, y } = at
  const c = COLOR[seat.provider]
  if (seat.status === 'absent') {
    return `<g opacity="0.55"><ellipse cx="${x}" cy="${y - 18}" rx="25" ry="29" fill="none" stroke="#9A9A9A" stroke-dasharray="4 4"/><circle cx="${x}" cy="${y - 62}" r="21" fill="none" stroke="#9A9A9A" stroke-dasharray="4 4"/><text x="${x}" y="${y - 57}" text-anchor="middle" font-size="16" fill="#9A9A9A">?</text></g>`
  }
  const dropped = seat.status === 'dropped'
  const halo = isSpeaker
    ? `<circle cx="${x}" cy="${y - 44}" r="52" fill="${c}"><animate attributeName="opacity" values="0.12;0.38;0.12" dur="1.6s" repeatCount="indefinite"/></circle>`
    : ''
  const bob = isSpeaker ? `<animateTransform attributeName="transform" type="translate" values="0 0;0 -2.5;0 0" dur="0.9s" repeatCount="indefinite"/>` : ''
  const blink = `<animate attributeName="ry" values="3.2;3.2;0.4;3.2" keyTimes="0;0.92;0.96;1" dur="${4 + (i % 3)}s" begin="${i * 0.7}s" repeatCount="indefinite"/>`
  const eyes = dropped
    ? `<g stroke="#5A4A42" stroke-width="2" stroke-linecap="round"><line x1="${x - 10}" y1="${y - 67}" x2="${x - 4}" y2="${y - 61}"/><line x1="${x - 4}" y1="${y - 67}" x2="${x - 10}" y2="${y - 61}"/><line x1="${x + 4}" y1="${y - 67}" x2="${x + 10}" y2="${y - 61}"/><line x1="${x + 10}" y1="${y - 67}" x2="${x + 4}" y2="${y - 61}"/></g>`
    : `<ellipse cx="${x - 7}" cy="${y - 64}" rx="2.6" ry="3.2" fill="#3B2A22">${blink}</ellipse><ellipse cx="${x + 7}" cy="${y - 64}" rx="2.6" ry="3.2" fill="#3B2A22">${blink}</ellipse>`
  const mouth = isSpeaker
    ? `<ellipse cx="${x}" cy="${y - 53}" rx="4" ry="2.6" fill="#7A3B2E"><animate attributeName="ry" values="1;3.4;1" dur="0.35s" repeatCount="indefinite"/></ellipse>`
    : `<path d="M${x - 5} ${y - 54} Q${x} ${y - 50} ${x + 5} ${y - 54}" fill="none" stroke="#7A3B2E" stroke-width="1.6" stroke-linecap="round"/>`
  const cheeks = `<circle cx="${x - 13}" cy="${y - 57}" r="3" fill="${c}" opacity="0.35"/><circle cx="${x + 13}" cy="${y - 57}" r="3" fill="${c}" opacity="0.35"/>`
  const chair = `<rect x="${x - 30}" y="${y - 62}" width="60" height="70" rx="16" fill="#5B3A26"/><rect x="${x - 26}" y="${y - 58}" width="52" height="62" rx="13" fill="#6E4630"/>`
  const status = seat.status === 'thinking' ? thinkingDots(x + 20, y - 88, c) : seat.status === 'done' && !isSpeaker ? `<circle cx="${x + 22}" cy="${y - 82}" r="6" fill="#3FA66B"/><path d="M${x + 19} ${y - 82} l2 2 l4 -4" stroke="#fff" stroke-width="1.6" fill="none"/>` : ''
  return [
    `<g opacity="${dropped ? 0.4 : 1}">`,
    chair,
    halo,
    `<g>${bob}`,
    `<ellipse cx="${x}" cy="${y - 16}" rx="25" ry="29" fill="${c}"/>`,
    `<ellipse cx="${x - 7}" cy="${y - 28}" rx="8" ry="11" fill="#FFFFFF" opacity="0.18"/>`,
    `<circle cx="${x}" cy="${y - 62}" r="21" fill="#FFF3E8" stroke="${c}" stroke-width="2"/>`,
    eyes,
    mouth,
    cheeks,
    `<line x1="${x}" y1="${y - 83}" x2="${x}" y2="${y - 89}" stroke="${c}" stroke-width="2"/>`,
    emblem(seat.provider, x, y - 100),
    seat.isChair ? crown(x, y - 119) : '',
    '</g>',
    status,
    dropped ? `<text x="${x}" y="${y - 2}" text-anchor="middle" font-size="18" fill="#C0392B" font-weight="700">✕</text>` : '',
    '</g>',
  ].join('')
}

function nameTag(seat: Seat, at: { x: number; y: number }, isSpeaker: boolean): string {
  const label = seat.status === 'absent' ? `${seat.name} · ${seat.note ?? 'absent'}` : seat.name
  const w = Math.max(54, label.length * 6.6 + 16)
  const y = at.y + 16
  const fill = isSpeaker ? COLOR[seat.provider] : '#2B211C'
  return `<rect x="${at.x - w / 2}" y="${y - 11}" width="${w}" height="18" rx="9" fill="${fill}" opacity="0.92"/><text x="${at.x}" y="${y + 2}" text-anchor="middle" font-size="11" font-weight="600" fill="#FFF7EE">${esc(label)}</text>`
}

function table(): string {
  return [
    '<defs>',
    '<radialGradient id="wood" cx="50%" cy="40%" r="65%"><stop offset="0%" stop-color="#C98D5A"/><stop offset="70%" stop-color="#A86B3D"/><stop offset="100%" stop-color="#8A532C"/></radialGradient>',
    '<radialGradient id="orb" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#FFE9B8" stop-opacity="0.9"/><stop offset="100%" stop-color="#FFE9B8" stop-opacity="0"/></radialGradient>',
    '</defs>',
    `<ellipse cx="${CX}" cy="${CY + TABLE_DEPTH + 22}" rx="${TABLE_RX + 14}" ry="${TABLE_RY * 0.45}" fill="#000" opacity="0.22"/>`,
    `<ellipse cx="${CX}" cy="${CY + TABLE_DEPTH}" rx="${TABLE_RX}" ry="${TABLE_RY}" fill="#5E3A22"/>`,
    `<rect x="${CX - TABLE_RX}" y="${CY}" width="${TABLE_RX * 2}" height="${TABLE_DEPTH}" fill="#5E3A22"/>`,
    `<ellipse cx="${CX}" cy="${CY}" rx="${TABLE_RX}" ry="${TABLE_RY}" fill="url(#wood)"/>`,
    `<ellipse cx="${CX}" cy="${CY}" rx="${TABLE_RX - 14}" ry="${TABLE_RY - 9}" fill="none" stroke="#E2B07E" stroke-opacity="0.35" stroke-width="1.5"/>`,
    `<ellipse cx="${CX}" cy="${CY + 4}" rx="60" ry="22" fill="url(#orb)"><animate attributeName="opacity" values="0.5;1;0.5" dur="3s" repeatCount="indefinite"/></ellipse>`,
  ].join('')
}

function bubble(seat: Seat, text: string, at: { x: number; y: number }): string {
  const lines = wrap(excerpt(text, BUBBLE_LINE_CHARS * BUBBLE_LINES + 20), BUBBLE_LINE_CHARS, BUBBLE_LINES)
  const h = 26 + lines.length * 15
  const bx = CX - BUBBLE_W / 2
  const by = CY - h / 2 + 6
  const tailX = Math.min(bx + BUBBLE_W - 24, Math.max(bx + 24, at.x))
  const c = COLOR[seat.provider]
  const tspans = lines.map((l, i) => `<tspan x="${bx + 14}" dy="${i === 0 ? 0 : 15}">${esc(l)}</tspan>`).join('')
  return [
    '<g>',
    '<animate attributeName="opacity" from="0" to="1" dur="0.35s" fill="freeze"/>',
    `<path d="M${tailX - 9} ${by + 1} L${tailX} ${by - 12} L${tailX + 9} ${by + 1} Z" fill="#FFFDF8" stroke="${c}" stroke-width="1.5"/>`,
    `<rect x="${bx}" y="${by}" width="${BUBBLE_W}" height="${h}" rx="14" fill="#FFFDF8" stroke="${c}" stroke-width="1.5"/>`,
    `<rect x="${tailX - 8}" y="${by + 1}" width="16" height="3" fill="#FFFDF8"/>`,
    `<text x="${bx + 14}" y="${by + 17}" font-size="11.5" font-weight="700" fill="${c}">${esc(seat.name)}</text>`,
    `<text x="${bx + 14}" y="${by + 33}" font-size="12" fill="#3B2A22">${tspans}</text>`,
    '</g>',
  ].join('')
}

export function sceneSvg(st: CouncilState): string {
  const pts = seatPoints(st.seats.length)
  const members = st.seats.map((s, i) => member(s, pts[i]!, i, s.id === st.speaker)).join('')
  const tags = st.seats.map((s, i) => nameTag(s, pts[i]!, s.id === st.speaker)).join('')
  const speakerIdx = st.seats.findIndex(s => s.id === st.speaker)
  const lastLine = [...st.lines].reverse().find(l => l.member === st.speaker)
  const talk = speakerIdx >= 0 && lastLine ? bubble(st.seats[speakerIdx]!, lastLine.text, pts[speakerIdx]!) : ''
  const idle = st.seats.length === 0 ? `<text x="${CX}" y="${CY + 5}" text-anchor="middle" font-size="13" fill="#FFF3E8">Seat the table with /council &lt;topic&gt;</text>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Segoe UI, system-ui, sans-serif">${members}${table()}${talk}${tags}${idle}</svg>`
}
