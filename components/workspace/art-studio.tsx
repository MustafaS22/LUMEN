'use client'

import { Dices, Download, ImageIcon, Palette, PenLine, Square } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { artStyles, renderArt, sanitizePalette, type ArtPlan } from '@/lib/art'
import { isAbort, useAI } from '@/lib/ai/engine'
import { designArt } from '@/lib/ai/tasks'
import { downloadFile, safeFilename } from '@/lib/download'
import type { ImageBlock } from '@/lib/layout-schema'

export function ArtStudio({ block, plan: saved, onPlan, side }: {
  block: ImageBlock
  plan?: ArtPlan
  onPlan: (plan: ArtPlan) => void
  side?: React.ReactNode
}) {
  const ai = useAI()
  const [plan, setPlan] = useState<ArtPlan | null>(saved ?? null)
  const [spec, setSpec] = useState(block.spec)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const started = useRef(false)

  const svg = useMemo(() => (plan ? renderArt(plan) : ''), [plan])
  const src = svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : ''

  function update(next: ArtPlan) {
    setPlan(next)
    onPlan(next)
  }

  async function generate() {
    if (controller.current) return
    const active = new AbortController()
    controller.current = active
    setBusy(true)
    setError('')
    try {
      const next = await designArt(spec, { signal: active.signal })
      update({ ...next, palette: sanitizePalette(next.palette) })
    } catch (failure) {
      if (!isAbort(failure)) setError(failure instanceof Error ? failure.message : 'The model could not design the artwork.')
    } finally {
      if (controller.current === active) {
        controller.current = null
        setBusy(false)
      }
    }
  }

  useEffect(() => {
    if (!started.current && !saved && ai.status !== 'unsupported' && ai.status !== 'checking') {
      started.current = true
      void generate()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ai.status])
  useEffect(() => () => {
    // Allow a remount (React Strict Mode, fast refresh) to start the stopped generation again.
    if (controller.current) started.current = false
    controller.current?.abort()
    controller.current = null
  }, [])

  async function downloadPNG() {
    const image = new Image()
    image.src = src
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 2048
    canvas.height = 2048
    canvas.getContext('2d')!.drawImage(image, 0, 0, 2048, 2048)
    const link = document.createElement('a')
    link.href = canvas.toDataURL('image/png')
    link.download = `${safeFilename(block.title)}.png`
    link.click()
  }

  const palette = plan ? sanitizePalette(plan.palette) : []
  return (
    <div className="with-side">
      <section className="glass studio" aria-label={`${block.title} canvas`}>
        <div className="studio-bar">
          <ImageIcon size={17} color="var(--accent)" aria-hidden="true" />
          <h2>{plan?.title || block.title}</h2>
          <span className="spacer" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => downloadFile(`${safeFilename(block.title)}.svg`, svg, 'image/svg+xml')} disabled={!svg}><Download size={14} /> SVG</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void downloadPNG()} disabled={!svg}><Download size={14} /> PNG</button>
        </div>
        <div className="art-stage">
          {src && !busy ? <img src={src} alt={spec} /> : busy ? <div className="art-skeleton" role="status" aria-label="Designing artwork" /> : (
            <div className="empty" style={{ minHeight: 420 }}>
              <Palette size={26} color="var(--accent)" aria-hidden="true" />
              <p>{ai.status === 'unsupported' ? ai.error : error || 'Generate artwork from the prompt.'}</p>
            </div>
          )}
        </div>
      </section>

      <div className="side-stack">
        <section className="glass panel">
          <h3 className="panel-title"><PenLine size={16} aria-hidden="true" /> Brief</h3>
          <label htmlFor="art-prompt" className="sr-only">Artwork prompt</label>
          <textarea id="art-prompt" className="field" rows={4} value={spec} onChange={(event) => setSpec(event.target.value)} maxLength={800} style={{ resize: 'vertical', lineHeight: 1.5 }} />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            {busy
              ? <button type="button" className="btn btn-secondary" onClick={() => controller.current?.abort()}><Square size={13} /> Stop</button>
              : <button type="button" className="btn btn-primary" onClick={() => void generate()} disabled={!spec.trim() || ai.status === 'unsupported'}><ImageIcon size={15} /> Generate</button>}
            <button type="button" className="btn btn-secondary" disabled={!plan} onClick={() => plan && update({ ...plan, seed: Math.floor(Math.random() * 1e6) })}><Dices size={15} /> Remix</button>
          </div>
          {error && plan && <p className="notice" style={{ marginTop: 10 }}>{error}</p>}
        </section>

        {plan && (
          <section className="glass panel">
            <h3 className="panel-title"><Palette size={16} aria-hidden="true" /> Style</h3>
            <div className="styles" role="group" aria-label="Composition style">
              {artStyles.map((style) => (
                <button key={style} type="button" aria-pressed={plan.style === style} onClick={() => update({ ...plan, style })}>{style}</button>
              ))}
            </div>
            <div className="label" style={{ margin: '16px 0 8px' }}>Palette</div>
            <div className="swatches">
              {palette.map((color, index) => (
                <label key={index} className="swatch" style={{ background: color }}>
                  <span className="sr-only">Color {index + 1}</span>
                  <input type="color" value={color} style={{ opacity: 0 }}
                    onChange={(event) => update({ ...plan, palette: palette.map((entry, i) => (i === index ? event.target.value : entry)) })} />
                </label>
              ))}
            </div>
          </section>
        )}
        {side}
      </div>
    </div>
  )
}
