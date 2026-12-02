'use client'

import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'

/**
 * Liquid glass for the page's panes. The 3D scene is rendered into a texture, then
 * one fullscreen pass draws it to the screen with a glass slab under every
 * `.glass` / `.liquid` element: the slab bends and splits the real scene at its
 * edges, frosts it slightly, and adds rim light, tint, and a soft shadow. Pane
 * rectangles are read from the DOM each frame and passed in as uniforms.
 */

const MAX = 24

const vertexShader = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

const fragmentShader = /* glsl */ `
precision highp float;
uniform sampler2D uScene;
uniform vec2 uRes;       // viewport in CSS px
uniform float uScale;    // drawing-buffer px per CSS px
uniform vec2 uPointer;   // CSS px
uniform float uVeil;     // 0 home, 1 workspace
uniform int uCount;
uniform vec4 uRect[${MAX}];  // center x, center y, half width, half height
uniform vec4 uStyle[${MAX}]; // radius, tint, shadow, unused

vec3 sceneAt(vec2 p, float lod) {
  vec2 uv = clamp(vec2(p.x / uRes.x, 1.0 - p.y / uRes.y), vec2(0.001), vec2(0.999));
  vec3 c = textureLod(uScene, uv, lod).rgb;
  // The veil that used to sit over the canvas: darker toward the bottom, and darker in a workspace.
  float fade = mix(0.55 * clamp((uv.y < 0.6 ? (0.6 - uv.y) / 0.6 : 0.0), 0.0, 1.0), 0.38, uVeil);
  return mix(c, vec3(0.016, 0.02, 0.043), fade);
}

float box(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uScale - gl_FragCoord.y) / uScale;
  vec3 c = sceneAt(p, 0.0);

  int top = -1;
  float shade = 0.0;
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uCount) break;
    vec4 rect = uRect[i];
    float radius = min(uStyle[i].x, min(rect.z, rect.w));
    if (box(p - rect.xy, rect.zw, radius) < 0.5) top = i;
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
    // Edge lensing: the rim pulls in what lies beyond it, split slightly by wavelength.
    vec2 off = n * k * bezel * 1.3;
    float frost = 2.2;
    vec3 g = vec3(sceneAt(p + off, frost).r, sceneAt(p + off * 1.12, frost).g, sceneAt(p + off * 1.25, frost).b);
    float l = dot(g, vec3(0.299, 0.587, 0.114));
    g = mix(vec3(l), g, 1.3) * 1.12 + 0.012;
    g = mix(g, vec3(0.02, 0.025, 0.06), uStyle[top].y);
    float light = abs(dot(n, normalize(vec2(-0.55, -0.83))));
    g += pow(t, 5.0) * (0.04 + 0.42 * pow(light, 3.0));
    g += pow(t, 1.5) * 0.025;
    g += 0.05 * exp(-length(p - uPointer) / 240.0);
    g += 0.035 * (1.0 - smoothstep(0.0, 70.0, p.y - (rect.y - rect.w)));
    c = mix(g, c, clamp(d * uScale + 0.5, 0.0, 1.0));
  }

  gl_FragColor = vec4(c, 1.0);
}`

type Style = { radius: number; tint: number; shadow: number }

export function GlassPass({ veil, lite }: { veil: number; lite: boolean }) {
  const gl = useThree((state) => state.gl)

  const { target, material, quad, camera } = useMemo(() => {
    // Rendering into an "XR" target makes three apply tone mapping and sRGB output, so the
    // texture holds exactly what the scene used to draw straight to the screen.
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      colorSpace: THREE.SRGBColorSpace,
      // Optimized mode skips multisampling; the blob's edges are slightly less smooth.
      samples: lite ? 0 : 4,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    })
    ;(target as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uScene: { value: target.texture },
        uRes: { value: new THREE.Vector2() },
        uScale: { value: 1 },
        uPointer: { value: new THREE.Vector2(-9999, -9999) },
        uVeil: { value: 0 },
        uCount: { value: 0 },
        uRect: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) },
        uStyle: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
    quad.frustumCulled = false
    return { target, material, quad, camera: new THREE.Camera() }
  }, [])

  useEffect(() => {
    const root = document.documentElement
    const move = (event: PointerEvent) => material.uniforms.uPointer.value.set(event.clientX, event.clientY)
    addEventListener('pointermove', move, { passive: true })
    return () => {
      removeEventListener('pointermove', move)
      delete root.dataset.gl
      target.dispose()
      material.dispose()
      quad.geometry.dispose()
    }
  }, [target, material, quad])

  const cache = useMemo(() => new WeakMap<Element, Style>(), [])
  const size = useMemo(() => new THREE.Vector2(), [])

  // Priority 1 takes over rendering from react-three-fiber.
  useFrame((state, delta) => {
    gl.getDrawingBufferSize(size)
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y)
    gl.setRenderTarget(target)
    gl.render(state.scene, state.camera)
    gl.setRenderTarget(null)

    const w = innerWidth
    const h = innerHeight
    const u = material.uniforms
    u.uRes.value.set(w, h)
    u.uScale.value = size.x / w
    u.uVeil.value = THREE.MathUtils.damp(u.uVeil.value, veil, 2.5, delta)

    const found: { rect: DOMRect; style: Style; area: number; index: number }[] = []
    let index = 0
    // Paint order: panes, then floating controls, then the bars that sit over everything.
    for (const selector of ['.glass:not(dialog):not(.liquid)', '.liquid:not(.topbar, .dock)', '.topbar, .dock']) {
      for (const el of document.querySelectorAll(selector)) {
        index++
        const rect = el.getBoundingClientRect()
        if (rect.width < 4 || rect.height < 4 || rect.bottom < -60 || rect.top > h + 60 || rect.right < 0 || rect.left > w) continue
        let style = cache.get(el)
        if (!style) {
          const liquid = el.classList.contains('liquid')
          style = {
            radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0,
            tint: liquid ? 0.12 : el.classList.contains('glass-deep') ? 0.55 : 0.28,
            shadow: liquid ? 0.3 : 0.38,
          }
          cache.set(el, style)
        }
        found.push({ rect, style, area: rect.width * rect.height, index })
      }
    }
    const kept = found.length > MAX ? found.sort((a, b) => b.area - a.area).slice(0, MAX).sort((a, b) => a.index - b.index) : found
    u.uCount.value = kept.length
    kept.forEach(({ rect, style }, i) => {
      u.uRect.value[i].set(rect.left + rect.width / 2, rect.top + rect.height / 2, rect.width / 2, rect.height / 2)
      u.uStyle.value[i].set(style.radius, style.tint, style.shadow, 0)
    })

    gl.render(quad, camera)
    document.documentElement.dataset.gl = 'on'
  }, 1)

  return null
}
