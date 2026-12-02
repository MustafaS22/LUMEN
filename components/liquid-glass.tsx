'use client'

import { useEffect, useRef } from 'react'

/**
 * One fullscreen WebGL2 pass draws the whole backdrop: an aurora, a liquid orb, and
 * a refracting glass slab under every `.glass` / `.liquid` element. Each frame the
 * elements' rectangles are read from the DOM and passed in as uniforms, so the
 * glass bends, disperses, and lights what is behind it like Apple's Liquid Glass,
 * without any CSS backdrop blur.
 */

export type SceneMode = 'home' | 'chat' | 'workspace'

const MAX = 24

const vertex = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

const fragment = `#version 300 es
precision highp float;
out vec4 color;

uniform vec2 uRes;       // viewport in CSS px
uniform float uScale;    // canvas px per CSS px
uniform float uTime;
uniform vec2 uPointer;   // CSS px
uniform vec3 uOrb;       // center x, center y, radius (CSS px)
uniform float uBusy;
uniform float uDim;
uniform int uCount;
uniform vec4 uRect[${MAX}];  // center x, center y, half width, half height
uniform vec4 uStyle[${MAX}]; // radius, tint, shadow, unused

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float blob(vec2 p, vec2 c, float s) {
  vec2 d = p - c;
  return exp(-dot(d, d) / s);
}

vec3 aurora(vec2 p) {
  float ar = uRes.x / uRes.y;
  vec2 uv = p / uRes.y;
  float t = uTime * 0.06;
  vec2 w = uv + 0.07 * vec2(sin(uv.y * 3.1 + t * 2.0), cos(uv.x * 2.6 - t * 1.6));
  vec3 c = vec3(0.016, 0.02, 0.045);
  c += vec3(0.10, 0.34, 0.86) * 0.62 * blob(w, vec2(ar * (0.2 + 0.05 * sin(t * 1.3)), 0.16 + 0.05 * cos(t)), 0.16);
  c += vec3(0.50, 0.28, 0.92) * 0.55 * blob(w, vec2(ar * (0.84 + 0.04 * cos(t * 1.1)), 0.3 + 0.06 * sin(t * 0.9)), 0.14);
  c += vec3(1.00, 0.50, 0.38) * 0.30 * blob(w, vec2(ar * (0.6 + 0.08 * sin(t * 0.7)), 0.98), 0.12);
  c += vec3(0.20, 0.78, 0.86) * 0.22 * blob(w, vec2(ar * (0.45 + 0.25 * sin(t * 0.8)), 0.55 + 0.1 * cos(t * 1.4)), 0.05);
  float band = exp(-pow((w.y - 0.34 - 0.07 * sin(w.x * 2.3 + t * 3.0)) * 7.0, 2.0));
  c += mix(vec3(0.15, 0.75, 0.9), vec3(0.6, 0.4, 1.0), 0.5 + 0.5 * sin(w.x * 1.7 - t * 2.0)) * band * (0.5 + 0.5 * sin(w.x * 4.0 - t * 2.6)) * 0.16;
  c *= mix(1.0, 0.6, uDim);
  c *= 1.0 - 0.5 * smoothstep(0.35, 1.05, p.y / uRes.y);
  return c;
}

float orbField(vec2 p) {
  vec2 d = p - uOrb.xy;
  float r = uOrb.z;
  float a = atan(d.y, d.x);
  float t = uTime;
  float wobble = (0.05 + 0.05 * uBusy) * (0.5 * sin(a * 3.0 + t * 0.9) + 0.3 * sin(a * 5.0 - t * 1.4) + 0.4 * sin(a * 2.0 + t * 0.6));
  float s = length(d) - r * (1.0 + wobble);
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    float angle = t * (0.16 + 0.07 * f) + f * 2.1;
    vec2 c = uOrb.xy + vec2(cos(angle), sin(angle)) * r * (1.3 + 0.3 * sin(t * 0.45 + f * 2.3));
    s = smin(s, length(p - c) - r * (0.14 + 0.07 * f), r * 0.4);
  }
  return s;
}

// The backdrop the glass panes see: aurora plus the liquid orb.
vec3 scene(vec2 p) {
  vec3 base = aurora(p);
  float r = uOrb.z;
  if (length(p - uOrb.xy) > r * 2.4) return base;
  float s = orbField(p);
  vec3 glow = vec3(0.35, 0.6, 1.0) * (1.0 - 0.5 * uDim) * (0.14 + 0.1 * uBusy * (0.6 + 0.4 * sin(uTime * 4.0))) * exp(-max(s, 0.0) / (r * 0.35));
  if (s > 1.0) return base + glow;
  vec2 e = vec2(1.0, 0.0);
  vec2 n = normalize(vec2(orbField(p + e.xy) - orbField(p - e.xy), orbField(p + e.yx) - orbField(p - e.yx)) + 1e-5);
  float t = 1.0 - clamp(-s / (r * 0.75), 0.0, 1.0);
  vec2 off = n * r * 0.55 * t * t - (p - uOrb.xy) * 0.35;
  vec3 c = vec3(aurora(p + off).r, aurora(p + off * 1.08).g, aurora(p + off * 1.16).b);
  c = c * 1.25 + vec3(0.03, 0.05, 0.1);
  vec3 n3 = normalize(vec3(n * t, 1.0 - 0.85 * t));
  c += pow(max(dot(n3, normalize(vec3(-0.45, -0.7, 0.55))), 0.0), 30.0) * 0.9;
  c += pow(max(dot(n3, normalize(vec3(0.5, 0.6, 0.6))), 0.0), 12.0) * vec3(0.5, 0.4, 1.0) * 0.25;
  c += pow(t, 4.0) * vec3(0.55, 0.75, 1.0) * 0.45;
  return mix(c * mix(1.0, 0.55, uDim), base + glow, clamp(s + 0.5, 0.0, 1.0));
}

float box(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, float(uRes.y * uScale) - gl_FragCoord.y) / uScale;
  vec3 c = scene(p);

  int top = -1;
  float shade = 0.0;
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uCount) break;
    vec4 rect = uRect[i];
    float radius = min(uStyle[i].x, min(rect.z, rect.w));
    float d = box(p - rect.xy, rect.zw, radius);
    if (d < 0.5) top = i;
    float ds = box(p - rect.xy - vec2(0.0, 12.0), rect.zw, radius);
    shade = max(shade, (1.0 - smoothstep(-10.0, 38.0, ds)) * uStyle[i].z);
  }
  c *= 1.0 - shade;

  if (top >= 0) {
    vec4 rect = uRect[top];
    float radius = min(uStyle[top].x, min(rect.z, rect.w));
    vec2 q = p - rect.xy;
    float d = box(q, rect.zw, radius);
    vec2 e = vec2(1.0, 0.0);
    vec2 n = normalize(vec2(box(q + e.xy, rect.zw, radius) - box(q - e.xy, rect.zw, radius), box(q + e.yx, rect.zw, radius) - box(q - e.yx, rect.zw, radius)) + 1e-5);
    float bezel = clamp(min(rect.z, rect.w) * 0.7, 6.0, 30.0);
    float t = 1.0 - clamp(-d / bezel, 0.0, 1.0);
    float k = t * t * t;
    vec3 g;
    if (k > 0.002) {
      // Edge lensing: the rim pulls in what lies beyond it, split slightly by wavelength.
      vec2 off = n * k * bezel * 1.3;
      g = vec3(scene(p + off).r, scene(p + off * 1.12).g, scene(p + off * 1.25).b);
    } else {
      g = scene(p);
    }
    float l = dot(g, vec3(0.299, 0.587, 0.114));
    g = mix(vec3(l), g, 1.25) * 1.1 + 0.012;
    g = mix(g, vec3(0.02, 0.025, 0.06), uStyle[top].y);
    float light = abs(dot(n, normalize(vec2(-0.55, -0.83))));
    g += pow(t, 5.0) * (0.04 + 0.42 * pow(light, 3.0));
    g += pow(t, 1.5) * 0.025;
    g += 0.05 * exp(-length(p - uPointer) / 240.0);
    g += 0.035 * (1.0 - smoothstep(0.0, 70.0, p.y - (rect.y - rect.w)));
    c = mix(g, c, clamp(d * uScale + 0.5, 0.0, 1.0));
  }

  float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  color = vec4(c + (noise - 0.5) / 255.0, 1.0);
}`

function compile(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()!
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Glass shader failed to compile.')
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Glass shader failed to link.')
  gl.useProgram(program)
  gl.bindVertexArray(gl.createVertexArray())
  const names = ['uRes', 'uScale', 'uTime', 'uPointer', 'uOrb', 'uBusy', 'uDim', 'uCount', 'uRect', 'uStyle'] as const
  return Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)])) as Record<(typeof names)[number], WebGLUniformLocation | null>
}

function orbTarget(mode: SceneMode, w: number, h: number): [number, number, number] {
  const m = Math.min(w, h)
  if (mode === 'workspace') return [w * 0.86, h * 0.74, m * 0.14]
  if (mode === 'chat') return [w * 0.86, h * 0.24, m * 0.085]
  return [w / 2, Math.max(h * 0.2, 150), Math.min(m * 0.1, 90)]
}

type Style = { radius: number; tint: number; shadow: number }

export function LiquidGlass({ mode, thinking }: { mode: SceneMode; thinking: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const props = useRef({ mode, thinking })
  useEffect(() => { props.current = { mode, thinking } }, [mode, thinking])

  useEffect(() => {
    const element = canvas.current!
    const root = document.documentElement
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const gl = element.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' })
    if (!gl) return

    let u: ReturnType<typeof compile>
    try { u = compile(gl) } catch (error) {
      console.error(error)
      return
    }

    const rects = new Float32Array(MAX * 4)
    const styles = new Float32Array(MAX * 4)
    const previous = new Float32Array(MAX * 4)
    const cache = new WeakMap<Element, Style>()
    const pointer = [-9999, -9999]
    let frame = 0
    let lastDraw = 0
    let lastInput = performance.now()
    let time = 0
    let busy = 0
    let dim = 0
    let orb: [number, number, number] | null = null
    let count = 0
    let quality = 1
    let slow = 0

    const styleOf = (el: Element): Style => {
      let style = cache.get(el)
      if (!style) {
        const liquid = el.classList.contains('liquid')
        style = {
          radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0,
          tint: liquid ? 0.12 : el.classList.contains('glass-deep') ? 0.55 : 0.3,
          shadow: liquid ? 0.3 : 0.38,
        }
        cache.set(el, style)
      }
      return style
    }

    // Reads every glass element's box; returns true when any moved or resized.
    const collect = (w: number, h: number) => {
      const found: { rect: DOMRect; style: Style; area: number; index: number }[] = []
      let index = 0
      for (const selector of ['.glass:not(dialog):not(.liquid)', '.liquid:not(.topbar, .dock)', '.topbar, .dock']) {
        for (const el of document.querySelectorAll(selector)) {
          const rect = el.getBoundingClientRect()
          index++
          if (rect.width < 4 || rect.height < 4 || rect.bottom < -60 || rect.top > h + 60 || rect.right < 0 || rect.left > w) continue
          found.push({ rect, style: styleOf(el), area: rect.width * rect.height, index })
        }
      }
      // Keep the largest panes if there are more than the shader takes, in paint order.
      const kept = found.length > MAX ? found.sort((a, b) => b.area - a.area).slice(0, MAX).sort((a, b) => a.index - b.index) : found
      count = kept.length
      kept.forEach(({ rect, style }, i) => {
        rects.set([rect.left + rect.width / 2, rect.top + rect.height / 2, rect.width / 2, rect.height / 2], i * 4)
        styles.set([style.radius, style.tint, style.shadow, 0], i * 4)
      })
      let changed = false
      for (let i = 0; i < count * 4; i++) if (Math.abs(rects[i] - previous[i]) > 0.25) { changed = true; break }
      previous.set(rects)
      return changed
    }

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      const w = innerWidth
      const h = innerHeight
      const moved = collect(w, h)
      const { mode, thinking } = props.current
      const active = moved || now - lastInput < 700
      // Full rate while things move; slower when idle, slower still while the model computes.
      const fps = active ? 60 : reduced ? 0 : thinking ? 15 : 30
      if (!fps && lastDraw) return
      if (fps && now - lastDraw < 1000 / fps - 3) return
      const step = Math.min((now - (lastDraw || now)) / 1000, 0.1)

      if (active && lastDraw) {
        slow = step > 0.026 ? slow + 1 : Math.max(0, slow - 1)
        if (slow > 20 && quality > 0.5) { quality = Math.max(0.5, quality - 0.15); slow = 0 }
      }
      lastDraw = now

      const scale = Math.min(devicePixelRatio || 1, 1) * quality
      const width = Math.round(w * scale)
      const height = Math.round(h * scale)
      if (element.width !== width || element.height !== height) {
        element.width = width
        element.height = height
        gl.viewport(0, 0, width, height)
      }

      busy += ((thinking ? 1 : 0) - busy) * Math.min(1, step * 2)
      dim += ((mode === 'workspace' ? 1 : mode === 'chat' ? 0.45 : 0) - dim) * Math.min(1, step * 2)
      if (!reduced) time += step * (1 + busy * 1.6)
      const target = orbTarget(mode, w, h)
      orb = orb ? (orb.map((value, i) => value + (target[i] - value) * Math.min(1, step * 2.5)) as typeof orb) : target

      gl.uniform2f(u.uRes, w, h)
      gl.uniform1f(u.uScale, width / w)
      gl.uniform1f(u.uTime, time)
      gl.uniform2f(u.uPointer, pointer[0], pointer[1])
      // On the home screen the orb sits above the hero, so it scrolls with the page.
      gl.uniform3f(u.uOrb, orb[0], orb[1] - (mode === 'home' ? scrollY : 0), orb[2])
      gl.uniform1f(u.uBusy, busy)
      gl.uniform1f(u.uDim, dim)
      gl.uniform1i(u.uCount, count)
      gl.uniform4fv(u.uRect, rects)
      gl.uniform4fv(u.uStyle, styles)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (!root.dataset.gl) root.dataset.gl = 'on'
    }

    const input = () => { lastInput = performance.now() }
    const move = (event: PointerEvent) => {
      pointer[0] = event.clientX
      pointer[1] = event.clientY
      input()
    }
    const lost = (event: Event) => {
      event.preventDefault()
      cancelAnimationFrame(frame)
      delete root.dataset.gl
    }
    const restored = () => {
      try { u = compile(gl) } catch { return }
      lastDraw = 0
      frame = requestAnimationFrame(tick)
    }

    addEventListener('pointermove', move, { passive: true })
    addEventListener('scroll', input, { passive: true, capture: true })
    addEventListener('resize', input)
    addEventListener('keydown', input)
    element.addEventListener('webglcontextlost', lost)
    element.addEventListener('webglcontextrestored', restored)
    frame = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('pointermove', move)
      removeEventListener('scroll', input, { capture: true })
      removeEventListener('resize', input)
      removeEventListener('keydown', input)
      element.removeEventListener('webglcontextlost', lost)
      element.removeEventListener('webglcontextrestored', restored)
      delete root.dataset.gl
    }
  }, [])

  return <canvas ref={canvas} className="liquid-canvas" aria-hidden="true" />
}
