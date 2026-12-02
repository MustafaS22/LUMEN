'use client'

import { useEffect } from 'react'

/**
 * Shared liquid-glass plumbing: the SVG refraction filter that Chromium can
 * apply to a backdrop, and a pointer listener that moves each pane's sheen.
 */
export function GlassEffects() {
  useEffect(() => {
    const chromium = /Chrome\//.test(navigator.userAgent)
    document.documentElement.dataset.refraction = String(chromium && !matchMedia('(prefers-reduced-transparency: reduce)').matches)

    let frame = 0
    let last: PointerEvent | null = null
    const update = () => {
      frame = 0
      if (!last) return
      const target = (last.target as Element | null)?.closest?.('.glass, .liquid') as HTMLElement | null
      if (!target) return
      const rect = target.getBoundingClientRect()
      target.style.setProperty('--mx', `${last.clientX - rect.left}px`)
      target.style.setProperty('--my', `${last.clientY - rect.top}px`)
    }
    const move = (event: PointerEvent) => {
      last = event
      if (!frame) frame = requestAnimationFrame(update)
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => {
      window.removeEventListener('pointermove', move)
      cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <filter id="lumen-refract" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.006 0.009" numOctaves="2" seed="11" result="noise" />
        <feGaussianBlur in="noise" stdDeviation="2.5" result="soft" />
        <feDisplacementMap in="SourceGraphic" in2="soft" scale="60" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  )
}
