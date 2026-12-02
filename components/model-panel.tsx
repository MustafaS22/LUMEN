'use client'

import { Check, Cpu, Download, Trash2, X } from 'lucide-react'
import { forwardRef, useState } from 'react'
import { loadModel, models, removeModel, selectModel, useAI } from '@/lib/ai/engine'

export function statusLabel(ai: ReturnType<typeof useAI>) {
  const name = models.find((model) => model.id === ai.model)?.family ?? 'Model'
  if (ai.status === 'checking') return 'Checking GPU'
  if (ai.status === 'unsupported') return 'WebGPU unavailable'
  if (ai.status === 'loading') return `${name} · ${Math.round(ai.progress * 100)}%`
  if (ai.status === 'error') return 'Model error'
  if (ai.status === 'ready') return ai.busy ? `${name} · working` : `${name} · ready`
  return `${name} · not loaded`
}

export const ModelPanel = forwardRef<HTMLDialogElement>(function ModelPanel(_, ref) {
  const ai = useAI()
  const [removing, setRemoving] = useState('')
  const close = () => (ref as React.RefObject<HTMLDialogElement | null>).current?.close()

  return (
    <dialog ref={ref} className="sheet glass" aria-labelledby="model-title">
      <div className="sheet-head">
        <Cpu size={18} aria-hidden="true" color="var(--accent)" />
        <h2 id="model-title">On-device AI</h2>
        <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={close} aria-label="Close"><X size={16} /></button>
      </div>
      <p>
        LUMEN runs an open-weight Qwen model on your GPU with WebGPU. There is no account, key, or server: prompts stay in this browser.
        The first load downloads the weights once; after that the model starts from the browser cache.
      </p>

      {ai.status === 'unsupported' && <p className="notice">{ai.error}</p>}

      <div role="radiogroup" aria-label="Model">
        {models.map((model) => {
          const selected = ai.model === model.id
          const cached = ai.cached.includes(model.id)
          return (
            <div key={model.id} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 8 }}>
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                aria-pressed={selected}
                className="model-option"
                style={{ marginTop: 0 }}
                disabled={ai.status === 'unsupported' || ai.status === 'loading'}
                onClick={() => selectModel(model.id)?.catch(() => {})}
              >
                <span>
                  <strong>{model.name} <span style={{ color: 'var(--ink-3)', fontWeight: 500 }}>· {model.family}</span></strong>
                  <small>{model.note}</small>
                </span>
                <span className="meta">
                  <span className="badge">{cached ? <><Check size={12} /> Downloaded</> : <><Download size={12} /> {model.size}</>}</span>
                </span>
              </button>
              {cached && (
                <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={`Remove ${model.name} download`} disabled={removing === model.id || (selected && ai.status === 'loading')}
                  onClick={async () => {
                    setRemoving(model.id)
                    await removeModel(model.id).catch(() => {})
                    setRemoving('')
                  }}>
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          )
        })}
      </div>

      <div style={{ marginTop: 20 }}>
        {ai.status === 'loading' && (
          <>
            <div className="progress" role="progressbar" aria-valuenow={Math.round(ai.progress * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${ai.progress * 100}%` }} /></div>
            <p style={{ margin: '10px 0 0', color: 'var(--ink-3)', fontSize: 12, lineHeight: 1.5 }}>{ai.message}</p>
          </>
        )}
        {ai.status === 'error' && <p className="notice">{ai.error}</p>}
        {(ai.status === 'idle' || ai.status === 'error') && (
          <button type="button" className="btn btn-primary" onClick={() => loadModel().catch(() => {})}>
            <Download size={15} /> {ai.cached.includes(ai.model) ? 'Load model' : 'Download and load'}
          </button>
        )}
        {ai.status === 'ready' && <p className="notice info" style={{ margin: 0 }}>The model is loaded and ready. Generation runs locally at your GPU’s speed.</p>}
      </div>
    </dialog>
  )
})
