import { z } from 'zod'

/**
 * The model chooses a palette, a composition style, and a few focal elements.
 * This renderer turns that plan into a layered, deterministic SVG.
 */

export const artPlanSchema = z.object({
  title: z.string(),
  colors: z.string().optional(),
  palette: z.array(z.string()).min(5).max(5),
  style: z.enum(['landscape', 'orbits', 'bloom', 'waves', 'mosaic', 'emblem']),
  seed: z.number().int(),
  elements: z.array(z.object({
    shape: z.enum(['circle', 'ring', 'square', 'triangle', 'star', 'line']),
    x: z.number(),
    y: z.number(),
    size: z.number(),
    color: z.number().int(),
    opacity: z.number(),
  })).max(6),
})

export type ArtPlan = z.infer<typeof artPlanSchema>

export const artStyles = artPlanSchema.shape.style.options

const fallback = ['#0f1630', '#3b2a6b', '#e0607e', '#f6b26b', '#9fe3f4']

function rng(seed: number) {
  let value = (Math.abs(Math.floor(seed)) % 2147483646) + 1
  return () => (value = (value * 16807) % 2147483647) / 2147483647
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))
const n = (value: number) => Math.round(value * 10) / 10

export function sanitizePalette(palette: string[]) {
  return fallback.map((color, index) => (/^#[0-9a-f]{6}$/i.test(palette[index] ?? '') ? palette[index] : color))
}

export function renderArt(plan: ArtPlan) {
  const p = sanitizePalette(plan.palette)
  const random = rng(plan.seed || 7)
  const S = 1024
  const parts: string[] = []
  const add = (svg: string) => parts.push(svg)

  const defs = `<defs>
<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p[0]}"/><stop offset="1" stop-color="${p[1]}"/></linearGradient>
<radialGradient id="glow"><stop offset="0" stop-color="${p[4]}" stop-opacity=".9"/><stop offset="1" stop-color="${p[4]}" stop-opacity="0"/></radialGradient>
<radialGradient id="sun" cx=".5" cy=".4"><stop offset="0" stop-color="${p[4]}"/><stop offset="1" stop-color="${p[3]}"/></radialGradient>
<filter id="blur"><feGaussianBlur stdDeviation="40"/></filter>
<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .07 0"/></filter>
</defs>`
  add(`<rect width="${S}" height="${S}" fill="url(#bg)"/>`)
  add(`<circle cx="${n(S * (0.2 + random() * 0.6))}" cy="${n(S * (0.2 + random() * 0.4))}" r="360" fill="${p[2]}" opacity=".35" filter="url(#blur)"/>`)

  switch (plan.style) {
    case 'landscape': {
      for (let i = 0; i < 90; i++) add(`<circle cx="${n(random() * S)}" cy="${n(random() * S * 0.45)}" r="${n(random() * 1.8 + 0.4)}" fill="#fff" opacity="${n(random() * 0.7)}"/>`)
      const sx = S * (0.3 + random() * 0.4)
      add(`<circle cx="${n(sx)}" cy="${S * 0.46}" r="260" fill="url(#glow)" opacity=".55"/>`)
      add(`<circle cx="${n(sx)}" cy="${S * 0.46}" r="${n(120 + random() * 60)}" fill="url(#sun)"/>`)
      const layers = [p[2], p[1], p[0]]
      layers.forEach((color, layer) => {
        let y = S * (0.55 + layer * 0.12)
        let d = `M0 ${n(y)}`
        for (let x = 0; x <= S; x += 32) {
          y += (random() - 0.5) * (90 - layer * 20)
          y = clamp(y, S * (0.42 + layer * 0.1), S * (0.72 + layer * 0.1))
          d += ` L${x} ${n(y)}`
        }
        add(`<path d="${d} L${S} ${S} L0 ${S}Z" fill="${color}" opacity="${n(0.75 + layer * 0.12)}"/>`)
      })
      break
    }
    case 'orbits': {
      const cx = S / 2
      const cy = S / 2
      for (let i = 0; i < 7; i++) {
        const rx = 90 + i * 58
        const tilt = n(-25 + random() * 50)
        add(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${n(rx * 0.42)}" fill="none" stroke="${p[2 + (i % 3)]}" stroke-width="${n(1 + random() * 2.5)}" opacity=".6" transform="rotate(${tilt} ${cx} ${cy})"/>`)
        const angle = random() * Math.PI * 2
        add(`<circle cx="${n(cx + Math.cos(angle) * rx)}" cy="${n(cy + Math.sin(angle) * rx * 0.42)}" r="${n(6 + random() * 16)}" fill="${p[2 + (i % 3)]}" transform="rotate(${tilt} ${cx} ${cy})"/>`)
      }
      add(`<circle cx="${cx}" cy="${cy}" r="210" fill="url(#glow)" opacity=".7"/><circle cx="${cx}" cy="${cy}" r="72" fill="url(#sun)"/>`)
      break
    }
    case 'bloom': {
      const cx = S / 2
      const cy = S / 2
      for (let ring = 4; ring >= 1; ring--) {
        const count = 6 + ring * 3
        const offset = random() * 360
        for (let i = 0; i < count; i++) {
          const angle = offset + (i * 360) / count
          add(`<ellipse cx="${cx}" cy="${n(cy - ring * 52)}" rx="${n(30 + ring * 10)}" ry="${n(ring * 58)}" fill="${p[1 + ((ring + i) % 4)]}" opacity=".55" transform="rotate(${n(angle)} ${cx} ${cy})"/>`)
        }
      }
      add(`<circle cx="${cx}" cy="${cy}" r="70" fill="url(#sun)"/>`)
      break
    }
    case 'waves': {
      for (let band = 0; band < 9; band++) {
        const base = S * 0.28 + band * 82
        const amp = 30 + random() * 50
        const freq = 1 + random() * 2
        const phase = random() * Math.PI * 2
        let d = `M0 ${n(base)}`
        for (let x = 0; x <= S; x += 16) d += ` L${x} ${n(base + Math.sin((x / S) * Math.PI * 2 * freq + phase) * amp)}`
        add(`<path d="${d} L${S} ${S} L0 ${S}Z" fill="${p[1 + (band % 4)]}" opacity="${n(0.35 + band * 0.07)}"/>`)
      }
      break
    }
    case 'mosaic': {
      const cells = 6
      const size = S / cells
      for (let row = 0; row < cells; row++) {
        for (let col = 0; col < cells; col++) {
          const x = col * size
          const y = row * size
          const a = p[1 + Math.floor(random() * 4)]
          const b = p[1 + Math.floor(random() * 4)]
          add(`<rect x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" fill="${a}"/>`)
          const kind = Math.floor(random() * 4)
          if (kind === 0) add(`<circle cx="${n(x + size / 2)}" cy="${n(y + size / 2)}" r="${n(size * 0.38)}" fill="${b}"/>`)
          if (kind === 1) add(`<path d="M${n(x)} ${n(y)} L${n(x + size)} ${n(y)} L${n(x)} ${n(y + size)}Z" fill="${b}"/>`)
          if (kind === 2) add(`<path d="M${n(x)} ${n(y + size)} A${n(size)} ${n(size)} 0 0 1 ${n(x + size)} ${n(y)} L${n(x + size)} ${n(y + size)}Z" fill="${b}"/>`)
          if (kind === 3) add(`<rect x="${n(x + size * 0.25)}" y="${n(y + size * 0.25)}" width="${n(size / 2)}" height="${n(size / 2)}" fill="${b}" transform="rotate(45 ${n(x + size / 2)} ${n(y + size / 2)})"/>`)
        }
      }
      break
    }
    case 'emblem': {
      const c = S / 2
      add(`<circle cx="${c}" cy="${c}" r="360" fill="${p[1]}" stroke="${p[3]}" stroke-width="10"/>`)
      add(`<circle cx="${c}" cy="${c}" r="320" fill="none" stroke="${p[4]}" stroke-width="3" stroke-dasharray="6 14"/>`)
      const sides = 3 + Math.floor(random() * 5)
      const poly = Array.from({ length: sides }, (_, i) => {
        const angle = -Math.PI / 2 + (i * Math.PI * 2) / sides
        return `${n(c + Math.cos(angle) * 240)},${n(c + Math.sin(angle) * 240)}`
      }).join(' ')
      add(`<polygon points="${poly}" fill="${p[2]}" opacity=".9"/>`)
      add(`<circle cx="${c}" cy="${c}" r="110" fill="url(#sun)"/>`)
      break
    }
  }

  for (const element of plan.elements.slice(0, 10)) {
    const x = clamp(element.x, 0, 100) * S / 100
    const y = clamp(element.y, 0, 100) * S / 100
    const r = clamp(element.size, 2, 40) * S / 200
    const fill = p[clamp(Math.round(element.color), 0, 4)]
    const opacity = n(clamp(element.opacity, 0.15, 1))
    if (element.shape === 'circle') add(`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}" opacity="${opacity}"/>`)
    if (element.shape === 'ring') add(`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="none" stroke="${fill}" stroke-width="${n(Math.max(3, r / 8))}" opacity="${opacity}"/>`)
    if (element.shape === 'square') add(`<rect x="${n(x - r)}" y="${n(y - r)}" width="${n(r * 2)}" height="${n(r * 2)}" rx="${n(r / 5)}" fill="${fill}" opacity="${opacity}"/>`)
    if (element.shape === 'triangle') add(`<polygon points="${n(x)},${n(y - r)} ${n(x + r * 0.87)},${n(y + r / 2)} ${n(x - r * 0.87)},${n(y + r / 2)}" fill="${fill}" opacity="${opacity}"/>`)
    if (element.shape === 'line') add(`<line x1="${n(x - r)}" y1="${n(y)}" x2="${n(x + r)}" y2="${n(y)}" stroke="${fill}" stroke-width="${n(Math.max(3, r / 10))}" stroke-linecap="round" opacity="${opacity}"/>`)
    if (element.shape === 'star') {
      const points = Array.from({ length: 10 }, (_, i) => {
        const angle = -Math.PI / 2 + (i * Math.PI) / 5
        const radius = i % 2 ? r * 0.45 : r
        return `${n(x + Math.cos(angle) * radius)},${n(y + Math.sin(angle) * radius)}`
      }).join(' ')
      add(`<polygon points="${points}" fill="${fill}" opacity="${opacity}"/>`)
    }
  }

  add(`<rect width="${S}" height="${S}" filter="url(#grain)"/>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}">${defs}${parts.join('')}</svg>`
}
