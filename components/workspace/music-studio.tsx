'use client'

import { Music2, Pause, Play, Sparkles, Square, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { isAbort, useAI } from '@/lib/ai/engine'
import { composeMusic } from '@/lib/ai/tasks'
import type { MusicBlock } from '@/lib/layout-schema'
import { arrange, musicPlanSchema, play, type MusicPlan, type Player, type Track } from '@/lib/music'

const colors: Record<Track['kind'], string> = { lead: '#8fd3ff', chords: '#b8a2ff', bass: '#ffb995', drums: '#8ef0c4' }
const keys = musicPlanSchema.shape.key.options
const scales = musicPlanSchema.shape.scale.options

function Roll({ track, beats }: { track: Track; beats: number }) {
  const pitches = track.notes.map((note) => note.p)
  const low = Math.min(...pitches, 60)
  const high = Math.max(...pitches, low + 6)
  const range = high - low + 1
  return (
    <svg viewBox={`0 0 ${beats * 16} 84`} preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: beats / 4 + 1 }, (_, bar) => (
        <line key={bar} x1={bar * 64} x2={bar * 64} y1={0} y2={84} stroke="rgb(255 255 255 / 7%)" />
      ))}
      {track.notes.map((note, index) => (
        <rect key={index} x={note.t * 16 + 0.5} width={Math.max(2, note.d * 16 - 1)} rx={2}
          y={6 + ((high - note.p) / range) * 72} height={Math.max(3, 72 / range)}
          fill={colors[track.kind]} opacity={0.35 + (note.v ?? 1) * 0.6} />
      ))}
    </svg>
  )
}

export function MusicStudio({ block, plan: saved, onPlan }: { block: MusicBlock; plan?: MusicPlan; onPlan: (plan: MusicPlan) => void }) {
  const ai = useAI()
  const [plan, setPlan] = useState<MusicPlan | null>(saved ?? null)
  const [spec, setSpec] = useState(block.spec)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [muted, setMuted] = useState<Set<string>>(new Set())
  const [playing, setPlaying] = useState(false)
  const [beat, setBeat] = useState(0)
  const player = useRef<Player | null>(null)
  const controller = useRef<AbortController | null>(null)
  const started = useRef(false)

  const composition = useMemo(() => (plan ? arrange(plan) : null), [plan])
  const beats = composition ? composition.bars * 4 : 32

  function stop() {
    player.current?.stop()
    player.current = null
    setPlaying(false)
    setBeat(0)
  }

  function start(mutedTracks = muted) {
    if (!composition) return
    player.current?.stop()
    player.current = play(composition, mutedTracks)
    setPlaying(true)
  }

  useEffect(() => {
    if (!playing) return
    let frame = requestAnimationFrame(function tick() {
      setBeat(player.current?.position() ?? 0)
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing])

  // Restart playback when the arrangement changes so edits are heard at once.
  useEffect(() => {
    if (player.current && composition) start()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composition])

  function update(next: MusicPlan) {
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
      update(await composeMusic(spec, { signal: active.signal }))
    } catch (failure) {
      if (!isAbort(failure)) setError(failure instanceof Error ? failure.message : 'The model could not compose the piece.')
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
    player.current?.stop()
  }, [])

  return (
    <section className="glass studio" aria-label={`${block.title} music studio`}>
      <div className="studio-bar">
        <Music2 size={17} color="var(--accent)" aria-hidden="true" />
        <h2>{composition?.title || block.title}</h2>
        <span className="spacer" />
        {busy
          ? <button type="button" className="btn btn-glass btn-sm" onClick={() => controller.current?.abort()}><Square size={13} /> Stop</button>
          : <button type="button" className="btn btn-glass btn-sm" onClick={() => void generate()} disabled={ai.status === 'unsupported' || !spec.trim()}><Sparkles size={14} /> {plan ? 'Compose again' : 'Compose'}</button>}
      </div>

      <div className="transport">
        <button type="button" className="btn btn-primary btn-icon play" onClick={() => (playing ? stop() : start())} disabled={!composition} aria-label={playing ? 'Stop' : 'Play'}>
          {playing ? <Pause size={20} /> : <Play size={20} style={{ marginLeft: 2 }} />}
        </button>
        <div className="lcd" aria-live="off">
          <div><span>Bar</span><b>{composition ? `${Math.floor(beat / 4) + 1}.${Math.floor(beat % 4) + 1}` : '–'}</b></div>
          <div><span>Tempo</span><b>{plan?.bpm ?? '–'}</b></div>
          <div><span>Key</span><b>{plan ? `${plan.key} ${plan.scale}` : '–'}</b></div>
        </div>
        {plan && (
          <>
            <label className="sr-only" htmlFor="tempo">Tempo</label>
            <input id="tempo" type="range" min={60} max={180} value={plan.bpm} onChange={(event) => update({ ...plan, bpm: Number(event.target.value) })} style={{ accentColor: 'var(--accent)', width: 120 }} />
            <label className="sr-only" htmlFor="key">Key</label>
            <select id="key" className="field" style={{ width: 'auto', padding: '7px 10px' }} value={plan.key} onChange={(event) => update({ ...plan, key: event.target.value as MusicPlan['key'] })}>
              {keys.map((key) => <option key={key}>{key}</option>)}
            </select>
            <label className="sr-only" htmlFor="scale">Scale</label>
            <select id="scale" className="field" style={{ width: 'auto', padding: '7px 10px' }} value={plan.scale} onChange={(event) => update({ ...plan, scale: event.target.value as MusicPlan['scale'] })}>
              {scales.map((scale) => <option key={scale}>{scale}</option>)}
            </select>
          </>
        )}
      </div>

      {composition ? (
        <div className="lanes">
          {composition.tracks.map((track) => {
            const off = muted.has(track.name)
            return (
              <div key={track.name} className="lane" data-muted={off}>
                <div className="lane-head">
                  <strong style={{ color: colors[track.kind] }}>{track.name}</strong>
                  <small>{track.kind === 'drums' ? 'Kit' : track.wave} · {track.notes.length} notes</small>
                  <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'start', padding: '0 8px', marginLeft: -8 }}
                    aria-pressed={off} onClick={() => {
                      const next = new Set(muted)
                      if (off) next.delete(track.name)
                      else next.add(track.name)
                      setMuted(next)
                      if (player.current) start(next)
                    }}>
                    {off ? <VolumeX size={14} /> : <Volume2 size={14} />} {off ? 'Muted' : 'On'}
                  </button>
                </div>
                <Roll track={track} beats={beats} />
              </div>
            )
          })}
          {playing && <div className="playhead" style={{ left: `calc(150px + (100% - 150px) * ${beat / beats})` }} />}
        </div>
      ) : (
        <div className="empty" style={{ minHeight: 360 }}>
          <Music2 size={26} color="var(--accent)" aria-hidden="true" />
          <p className={busy ? 'shimmer' : ''}>{busy ? 'Composing on your GPU…' : ai.status === 'unsupported' ? ai.error : error || 'Compose a piece from the brief.'}</p>
        </div>
      )}

      <form className="revise" onSubmit={(event) => { event.preventDefault(); void generate() }}>
        <label htmlFor="music-brief" className="sr-only">Music brief</label>
        <input id="music-brief" className="field" value={spec} onChange={(event) => setSpec(event.target.value)} maxLength={600} placeholder="Genre, mood, tempo, instruments…" disabled={busy} />
        <button type="submit" className="btn btn-glass" disabled={busy || !spec.trim() || ai.status === 'unsupported'}><Sparkles size={15} /> Compose</button>
      </form>
      {error && plan && <p className="notice" style={{ margin: '0 10px 10px', maxWidth: 'none' }}>{error}</p>}
    </section>
  )
}
