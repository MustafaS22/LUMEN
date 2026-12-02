'use client'

import { Check, Cpu, Database, Download, Info, Monitor, Trash2, X } from 'lucide-react'
import { forwardRef, useState } from 'react'
import { loadModel, models, removeModel, selectModel, useAI } from '@/lib/ai/engine'

export type GraphicsSetting = 'fancy' | 'optimized' | 'off'
export type SettingsTab = 'general' | 'model' | 'data' | 'about'

export function statusLabel(ai: ReturnType<typeof useAI>) {
  const name = models.find((model) => model.id === ai.model)?.family ?? 'Model'
  if (ai.status === 'checking') return 'Checking GPU'
  if (ai.status === 'unsupported') return 'WebGPU unavailable'
  if (ai.status === 'loading') return `Loading ${name} · ${Math.round(ai.progress * 100)}%`
  if (ai.status === 'error') return 'Model error'
  if (ai.status === 'ready') return ai.busy ? `${name} · working` : `${name} · ready`
  return `${name} · loads on first message`
}

const tabs: [SettingsTab, string, typeof Cpu][] = [
  ['general', 'General', Monitor],
  ['model', 'AI model', Cpu],
  ['data', 'Data', Database],
  ['about', 'About', Info],
]

const graphicsOptions: [GraphicsSetting, string, string][] = [
  ['fancy', 'Fancy', 'Full-rate 3D scene with detailed glass and lighting.'],
  ['optimized', 'Optimized', 'Lighter rendering at 30 fps. Same scene, less GPU.'],
  ['off', 'Off', 'A still background. Best for battery and older devices.'],
]

const shortcuts: [string, string][] = [
  ['New chat', '⌘ ⇧ O'],
  ['Toggle sidebar', '⌘ B'],
  ['Settings', '⌘ ,'],
  ['Stop generating', 'Esc'],
  ['New line in a message', '⇧ Enter'],
]

type Props = {
  tab: SettingsTab
  onTab: (tab: SettingsTab) => void
  graphics: GraphicsSetting
  onGraphics: (value: GraphicsSetting) => void
  counts: { chats: number; workspaces: number }
  onExport: () => void
  onClearChats: () => void
  onClearWorkspaces: () => void
}

export const Settings = forwardRef<HTMLDialogElement, Props>(function Settings(props, ref) {
  const close = () => (ref as React.RefObject<HTMLDialogElement | null>).current?.close()
  return (
    <dialog ref={ref} className="sheet settings" aria-labelledby="settings-title">
      <div className="sheet-head">
        <h2 id="settings-title">Settings</h2>
        <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={close} aria-label="Close settings"><X size={16} /></button>
      </div>
      <div className="settings-body">
        <nav className="settings-tabs" role="tablist" aria-label="Settings sections">
          {tabs.map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={props.tab === id} onClick={() => props.onTab(id)}>
              <Icon size={15} aria-hidden="true" /> {label}
            </button>
          ))}
        </nav>
        <div className="settings-panel" role="tabpanel">
          {props.tab === 'general' && <General {...props} />}
          {props.tab === 'model' && <ModelSettings />}
          {props.tab === 'data' && <Data {...props} />}
          {props.tab === 'about' && <About />}
        </div>
      </div>
    </dialog>
  )
})

function General({ graphics, onGraphics }: Props) {
  return (
    <>
      <h3>Graphics</h3>
      <p className="hint">The background scene shares your GPU with the AI model. Lower it if the app feels slow.</p>
      <div className="options" role="radiogroup" aria-label="Graphics">
        {graphicsOptions.map(([value, label, note]) => (
          <button key={value} type="button" role="radio" aria-checked={graphics === value} className="option" onClick={() => onGraphics(value)}>
            <span className="radio" aria-hidden="true" />
            <span><strong>{label}</strong><small>{note}</small></span>
          </button>
        ))}
      </div>
      <h3>Keyboard shortcuts</h3>
      <dl className="shortcuts">
        {shortcuts.map(([label, keys]) => (
          <div key={label}><dt>{label}</dt><dd>{keys.split(' ').map((key) => <kbd key={key}>{key}</kbd>)}</dd></div>
        ))}
      </dl>
    </>
  )
}

function ModelSettings() {
  const ai = useAI()
  const [removing, setRemoving] = useState('')
  return (
    <>
      <h3>AI model</h3>
      <p className="hint">
        LUMEN runs an open-weight Qwen model on your GPU with WebGPU. There is no account, key, or server, so your messages stay in this browser.
        The first load downloads the model once. After that it starts from the browser cache.
      </p>
      {ai.status === 'unsupported' && <p className="notice">{ai.error}</p>}
      <div className="options" role="radiogroup" aria-label="Model">
        {models.map((model) => {
          const selected = ai.model === model.id
          const cached = ai.cached.includes(model.id)
          return (
            <div key={model.id} className="option-row">
              <button type="button" role="radio" aria-checked={selected} className="option"
                disabled={ai.status === 'unsupported' || ai.status === 'loading'}
                onClick={() => selectModel(model.id)?.catch(() => {})}>
                <span className="radio" aria-hidden="true" />
                <span><strong>{model.name} <em>{model.family}</em></strong><small>{model.note}</small></span>
                <span className="tag">{cached ? <><Check size={12} /> Downloaded</> : model.size}</span>
              </button>
              {cached && (
                <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={`Remove the ${model.name} download`} title="Remove download"
                  disabled={removing === model.id || (selected && ai.status === 'loading')}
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
      <div className="model-state">
        {ai.status === 'loading' && (
          <>
            <div className="progress" role="progressbar" aria-label="Model loading" aria-valuenow={Math.round(ai.progress * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${ai.progress * 100}%` }} /></div>
            <p className="hint">{ai.message}</p>
          </>
        )}
        {ai.status === 'error' && <p className="notice">{ai.error}</p>}
        {(ai.status === 'idle' || ai.status === 'error') && (
          <button type="button" className="btn btn-primary" onClick={() => loadModel().catch(() => {})}>
            <Download size={15} /> {ai.cached.includes(ai.model) ? 'Load model' : 'Download and load'}
          </button>
        )}
        {ai.status === 'ready' && <p className="hint"><span className="dot" data-state="ready" /> Loaded. Replies run at your GPU’s speed.</p>}
      </div>
    </>
  )
}

function Data({ counts, onExport, onClearChats, onClearWorkspaces }: Props) {
  const [confirm, setConfirm] = useState<'' | 'chats' | 'workspaces'>('')
  return (
    <>
      <h3>Your data</h3>
      <p className="hint">Chats and workspaces are saved only in this browser. Clearing site data removes them.</p>
      <div className="data-row">
        <span><strong>Export</strong><small>{counts.chats} chats and {counts.workspaces} workspaces as a JSON file.</small></span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onExport}><Download size={14} /> Export</button>
      </div>
      <div className="data-row">
        <span><strong>Delete all chats</strong><small>Removes every conversation. This cannot be undone.</small></span>
        {confirm === 'chats'
          ? <button type="button" className="btn btn-danger btn-sm" onClick={() => { onClearChats(); setConfirm('') }}>Confirm delete</button>
          : <button type="button" className="btn btn-secondary btn-sm" disabled={!counts.chats} onClick={() => setConfirm('chats')}>Delete</button>}
      </div>
      <div className="data-row">
        <span><strong>Delete all workspaces</strong><small>Removes everything LUMEN built for you. Templates stay.</small></span>
        {confirm === 'workspaces'
          ? <button type="button" className="btn btn-danger btn-sm" onClick={() => { onClearWorkspaces(); setConfirm('') }}>Confirm delete</button>
          : <button type="button" className="btn btn-secondary btn-sm" disabled={!counts.workspaces} onClick={() => setConfirm('workspaces')}>Delete</button>}
      </div>
    </>
  )
}

function About() {
  return (
    <>
      <h3>About LUMEN</h3>
      <p className="hint">
        LUMEN is an AI app that adapts to what you need. Ask a question and it answers in conversation. Ask for something
        bigger and it turns into the right tool for the job: a game you can play, a lesson with a tutor, a planner, a
        music studio, or an artwork you can edit. You can keep changing that tool in plain language.
      </p>
      <p className="hint">
        Everything runs on your device. Models are open-weight Qwen models served by WebLLM on WebGPU.
      </p>
      <p className="hint"><a href="https://github.com/MustafaS22/LUMEN" target="_blank" rel="noreferrer">Source code on GitHub</a></p>
    </>
  )
}
