'use client'

import { Check } from 'lucide-react'
import { models, useAI } from '@/lib/ai/engine'

export const shellNames: Record<string, string> = {
  dashboard: 'Dashboard',
  publisher: 'Document',
  answer: 'Guide',
  ide: 'App',
  gallery: 'Artwork',
  music: 'Music',
}

const blockNames: Record<string, string> = {
  stat: 'Stats',
  chart: 'Chart',
  list: 'List',
  text: 'Section',
  grid: 'Tiles',
  table: 'Table',
  timeline: 'Timeline',
  chat: 'Assistant',
  code: 'App',
  image: 'Artwork',
  music: 'Track',
}

/**
 * Shows a build as steps instead of raw model output. The steps are read from the JSON the
 * model is streaming: its format (shell), then each part (block) as it appears.
 */
export function BuildProgress({ text, refining = false }: { text: string; refining?: boolean }) {
  const ai = useAI()
  if (ai.status === 'loading') {
    const model = models.find((entry) => entry.id === ai.model)
    const cached = ai.cached.includes(ai.model)
    return (
      <div className="build" role="status" aria-live="polite">
        <div className="build-title">
          <strong>{cached ? `Starting ${model?.name ?? 'the model'}` : `Downloading ${model?.name ?? 'the model'}`}</strong>
          <span>{Math.round(ai.progress * 100)}%</span>
        </div>
        <div className="progress"><i style={{ width: `${ai.progress * 100}%` }} /></div>
        <p className="hint">{cached ? 'Loading from your browser cache.' : `This happens once (${model?.size ?? 'about 2 GB'}). After that the model starts from your browser cache.`}</p>
      </div>
    )
  }

  const shell = text.match(/"shell"\s*:\s*"(\w+)"/)?.[1]
  const title = text.match(/"title"\s*:\s*"([^"]{2,80})"/)?.[1]
  const parts = [...text.matchAll(/"type"\s*:\s*"(\w+)"/g)].map((match) => blockNames[match[1]] ?? match[1])
  const steps: [string, boolean, boolean][] = [
    [refining ? 'Reading your change' : 'Understanding the request', text.length > 0, text.length === 0],
    [shell ? `Format: ${shellNames[shell] ?? shell}` : 'Choosing a format', !!shell, text.length > 0 && !shell],
    [parts.length ? `Adding ${parts.length} ${parts.length === 1 ? 'part' : 'parts'}` : 'Adding parts', false, !!shell],
  ]

  return (
    <div className="build" role="status" aria-live="polite">
      <div className="build-title">
        <strong>{title ? title : refining ? 'Updating the workspace' : 'Building a workspace'}</strong>
      </div>
      <ol className="steps">
        {steps.map(([label, done, active]) => (
          <li key={label} data-state={done ? 'done' : active ? 'active' : 'waiting'}>
            <span className="step-mark" aria-hidden="true">{done ? <Check size={11} strokeWidth={3} /> : null}</span>
            {label}
          </li>
        ))}
      </ol>
      {parts.length > 0 && (
        <div className="parts">{parts.map((part, index) => <span key={index} className="tag">{part}</span>)}</div>
      )}
    </div>
  )
}
