import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import {
  Captions,
  Check,
  Clock,
  Copy,
  FileVideo,
  LayoutTemplate,
  Mic,
  Pause,
  Play,
  Plus,
  Save,
  Trash2,
  Tv,
  X
} from 'lucide-react'
import { api, bridge, frameUrl, voiceSample, type Layout, type Region, type Template, type Voice } from '../lib/api'
import { useStore } from '../lib/store'
import { Badge, Button, Card, Field, Input, PageHeader, Slider, Toggle, cx } from '../components/ui'
import { LAYOUTS, LayoutIcon, ShortPreview, layoutName } from '../components/TemplatePreview'

// ------------------------------------------------------------------ peças
const PALETTE = ['#FFFFFF', '#FACC15', '#22D3EE', '#4ADE80', '#F472B6', '#FB923C', '#EF4444', '#8B5CF6', '#000000']
const FONTS = ['Arial Black', 'Impact', 'Segoe UI Black', 'Verdana', 'Arial']
const TONES = [
  ['empolgado', 'Empolgado'],
  ['informativo', 'Informativo'],
  ['engraçado', 'Engraçado'],
  ['dramático', 'Dramático']
] as const

function ColorField({ label, value, onChange }: { label: string; value: string; onChange(v: string): void }) {
  return (
    <div className="space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {PALETTE.map((c) => (
          <button
            key={c}
            title={c}
            onClick={() => onChange(c)}
            className={cx(
              'size-7 rounded-full ring-1 ring-white/20 transition hover:scale-110',
              value.toUpperCase() === c && 'ring-2 ring-accent ring-offset-2 ring-offset-panel'
            )}
            style={{ background: c }}
          />
        ))}
        <label className="relative size-7 cursor-pointer overflow-hidden rounded-full ring-1 ring-white/20" title="Outra cor">
          <span className="absolute inset-0 bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]" />
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 opacity-0" />
        </label>
      </div>
    </div>
  )
}

function Choice<T extends string | boolean>({
  value,
  options,
  onChange
}: {
  value: T
  options: readonly (readonly [T, ReactNode, string?])[]
  onChange(v: T): void
}) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([v, label, hint]) => (
        <button
          key={String(v)}
          onClick={() => onChange(v)}
          className={cx(
            'rounded-xl border px-3 py-2.5 text-left text-sm transition',
            value === v ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'
          )}
        >
          <span className="block font-medium">{label}</span>
          {hint && <span className="block text-xs text-muted">{hint}</span>}
        </button>
      ))}
    </div>
  )
}

/** Imagem do vídeo de exemplo com um retângulo arrastável para marcar a câmera. */
function RegionPicker({ image, region, onChange }: { image: string | null; region: Region; onChange(r: Region): void }) {
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ mode: 'move' | 'resize'; sx: number; sy: number; r: Region } | null>(null)

  const down = (mode: 'move' | 'resize') => (e: RPointerEvent) => {
    e.stopPropagation()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { mode, sx: e.clientX, sy: e.clientY, r: region }
  }
  const move = (e: RPointerEvent) => {
    const d = drag.current
    const b = box.current?.getBoundingClientRect()
    if (!d || !b) return
    const dx = (e.clientX - d.sx) / b.width
    const dy = (e.clientY - d.sy) / b.height
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
    if (d.mode === 'move') {
      onChange({ ...d.r, x: clamp(d.r.x + dx, 0, 1 - d.r.w), y: clamp(d.r.y + dy, 0, 1 - d.r.h) })
    } else {
      onChange({ ...d.r, w: clamp(d.r.w + dx, 0.06, 1 - d.r.x), h: clamp(d.r.h + dy, 0.06, 1 - d.r.y) })
    }
  }
  const up = () => (drag.current = null)
  const pct = (v: number) => `${v * 100}%`
  const corners: [string, Partial<Region>][] = [
    ['↖', { x: 0, y: 0 }],
    ['↗', { x: 1 - region.w, y: 0 }],
    ['↙', { x: 0, y: 1 - region.h }],
    ['↘', { x: 1 - region.w, y: 1 - region.h }]
  ]

  return (
    <div className="space-y-2">
      <div
        ref={box}
        onPointerMove={move}
        onPointerUp={up}
        className="relative aspect-video w-full touch-none select-none overflow-hidden rounded-xl bg-gradient-to-br from-slate-700 to-slate-900 ring-1 ring-line"
      >
        {image ? (
          <img src={image} className="absolute inset-0 h-full w-full object-fill" alt="" draggable={false} />
        ) : (
          <span className="absolute inset-0 grid place-items-center px-6 text-center text-xs text-white/60">
            Escolha um vídeo de exemplo (ao lado) para ver a imagem real aqui
          </span>
        )}
        <div className="absolute inset-0 bg-black/45" style={{ clipPath: `polygon(0 0,100% 0,100% 100%,0 100%,0 0,${pct(region.x)} ${pct(region.y)},${pct(region.x)} ${pct(region.y + region.h)},${pct(region.x + region.w)} ${pct(region.y + region.h)},${pct(region.x + region.w)} ${pct(region.y)},${pct(region.x)} ${pct(region.y)})` }} />
        <div
          onPointerDown={down('move')}
          className="absolute cursor-move rounded-md border-2 border-rose-400 shadow-[0_0_0_1px_#000]"
          style={{ left: pct(region.x), top: pct(region.y), width: pct(region.w), height: pct(region.h) }}
        >
          <span className="absolute -top-6 left-0 rounded bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">CÂMERA</span>
          <span onPointerDown={down('resize')} className="absolute -bottom-2 -right-2 size-4 cursor-se-resize rounded-full border-2 border-white bg-rose-500" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        Arraste o quadrado até a câmera e puxe a bolinha para ajustar o tamanho. Atalhos:
        {corners.map(([l, p]) => (
          <button key={l} onClick={() => onChange({ ...region, ...p })} className="rounded-md border border-line px-2 py-0.5 text-sm text-white hover:border-accent">
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ novo template
function blank(layout: Layout, name: string): Template {
  return {
    name,
    description: '',
    layout,
    fit: 'fill',
    split: layout === 'stream_gameplay' ? 0.4 : 0.5,
    camera_region: { x: 0, y: 0, w: 0.28, h: 0.32 },
    game_region: { x: 0, y: 0, w: 1, h: 1 },
    divider: true,
    divider_color: '#FFFFFF',
    labels: { enabled: true, top_text: 'VÍDEO 1', bottom_text: 'VÍDEO 2', font_size: 56, color: '#FFFFFF', bg_color: '#8B5CF6' },
    audio_source: 'top',
    channel: { enabled: true, text: '@seu_canal', position: 'top', font_size: 44, color: '#FFFFFF', bg_color: '#000000', bg_opacity: 0.55 },
    captions: {
      enabled: layout !== 'comparison',
      mode: 'word',
      font_name: 'Arial Black',
      font_file: null,
      font_size: 76,
      font_color: '#FFFFFF',
      outline_color: '#000000',
      outline_width: 5,
      highlight_color: '#FACC15',
      position: layout === 'stream_gameplay' ? 'center' : 'bottom',
      max_chars_per_line: 18,
      max_lines: 2,
      uppercase: true,
      active_scale: 1.15
    },
    narration: { enabled: layout === 'fullscreen', voice: 'pt_BR-faber-medium', speed: 1.05, tone: 'empolgado', volume: 1, original_volume: 0.25 },
    sample_video: null,
    output: { width: 1080, height: 1920, fps: 30, crf: 21 },
    overlays: [],
    extra_filters: [],
    min_clip_duration: 8,
    max_clip_duration: 45,
    whisper_model: 'base',
    whisper_language: null
  }
}

function LayoutPicker({ onPick, onClose }: { onPick(l: Layout): void; onClose?: () => void }) {
  return (
    <div className="fixed inset-0 z-40 grid place-items-center overflow-auto bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}>
      <Card className="w-full max-w-3xl p-5 sm:p-7">
        <div onClick={(e) => e.stopPropagation()}>
          <div className="mb-1 flex items-start justify-between gap-3">
            <h2 className="text-xl font-semibold">Qual o estilo do seu Short?</h2>
            {onClose && (
              <button onClick={onClose} className="text-muted hover:text-white">
                <X className="size-5" />
              </button>
            )}
          </div>
          <p className="mb-5 text-sm text-muted">Todos saem no formato vertical 9:16 (1080×1920). Depois você personaliza cores, legenda, voz e canal.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {LAYOUTS.map((l) => (
              <button key={l.id} onClick={() => onPick(l.id)} className="group rounded-2xl border border-line p-4 text-left transition hover:border-accent hover:bg-accent/5">
                <LayoutIcon layout={l.id} className="mx-auto mb-4 w-24 transition group-hover:scale-105" />
                <div className="font-semibold">{l.name}</div>
                <div className="mt-1 text-xs text-muted">{l.text}</div>
              </button>
            ))}
          </div>
        </div>
      </Card>
    </div>
  )
}

// ------------------------------------------------------------------ página
type Tab = 'estilo' | 'legenda' | 'voz' | 'canal' | 'duracao'

export function TemplatesPage() {
  const { templates, reloadTemplates, toast, tasks } = useStore()
  const [sel, setSel] = useState<string | null>(null)
  const [draft, setDraft] = useState<Template | null>(null)
  const [saving, setSaving] = useState(false)
  const [picking, setPicking] = useState(false)
  const [tab, setTab] = useState<Tab>('estilo')
  const [voices, setVoices] = useState<Voice[]>([])
  const [playing, setPlaying] = useState<string | null>(null)
  const [loadingVoice, setLoadingVoice] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    if (!sel && templates.length) setSel(templates[0].name)
  }, [templates, sel])
  useEffect(() => {
    const t = templates.find((x) => x.name === sel)
    if (t) setDraft(structuredClone(t))
  }, [sel, templates])
  useEffect(() => {
    api.voices().then(setVoices)
  }, [tasks])

  const original = templates.find((t) => t.name === sel)
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(original)
  const set = (fn: (t: Template) => void) =>
    setDraft((d) => {
      if (!d) return d
      const n = structuredClone(d)
      fn(n)
      return n
    })

  const save = async () => {
    if (!draft) return
    setSaving(true)
    try {
      await api.saveTemplate(original ? original.name : draft.name, draft)
      await reloadTemplates()
      setSel(draft.name)
      toast('Template salvo', 'ok')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const uniqueName = (base: string) => {
    let name = base
    let i = 1
    while (templates.some((t) => t.name === name)) name = `${base}_${++i}`
    return name
  }

  const create = async (t: Template) => {
    try {
      await api.saveTemplate(t.name, t)
      await reloadTemplates()
      setSel(t.name)
      setTab('estilo')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const remove = async () => {
    if (!sel || !confirm(`Apagar o template “${sel}”?`)) return
    try {
      await api.deleteTemplate(sel)
      setSel(null)
      await reloadTemplates()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const playVoice = async (v: Voice) => {
    audio.current?.pause()
    if (playing === v.id) return setPlaying(null)
    setLoadingVoice(v.id)
    try {
      const url = await voiceSample(v.id, draft?.narration.speed ?? 1)
      const a = new Audio(url)
      audio.current = a
      a.onended = () => setPlaying(null)
      await a.play()
      setPlaying(v.id)
      api.voices().then(setVoices)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setLoadingVoice(null)
    }
  }

  const sample = draft?.sample_video ? frameUrl(draft.sample_video) : null

  const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: 'estilo', label: 'Estilo', icon: <LayoutTemplate className="size-4" /> },
    { id: 'legenda', label: 'Legenda', icon: <Captions className="size-4" /> },
    { id: 'voz', label: 'Narração', icon: <Mic className="size-4" /> },
    { id: 'canal', label: 'Canal', icon: <Tv className="size-4" /> },
    { id: 'duracao', label: 'Duração', icon: <Clock className="size-4" /> }
  ]

  return (
    <>
      <PageHeader
        title="Templates"
        subtitle="O template é a “forma” do Short: decide como o vídeo final fica. Escolha um estilo e deixe do seu jeito."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setPicking(true)}>
            Novo template
          </Button>
        }
      />

      {/* Meus templates */}
      <div className="mb-6 flex gap-3 overflow-x-auto pb-2">
        {templates.map((t) => (
          <button
            key={t.name}
            onClick={() => setSel(t.name)}
            className={cx(
              'flex w-36 shrink-0 flex-col items-center gap-2 rounded-2xl border p-3 transition',
              sel === t.name ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'
            )}
          >
            <ShortPreview t={t} className="w-20" sample={t.sample_video ? frameUrl(t.sample_video) : null} />
            <span className="w-full truncate text-center text-sm font-medium">{t.name}</span>
            <span className="-mt-1.5 text-[11px] text-muted">{layoutName(t.layout)}</span>
          </button>
        ))}
        <button
          onClick={() => setPicking(true)}
          className="flex w-36 shrink-0 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line p-3 text-sm text-muted transition hover:border-accent hover:text-white"
        >
          <Plus className="size-6" /> Novo
        </button>
      </div>

      {draft && (
        <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
          {/* Prévia (celular) */}
          <div className="space-y-3 lg:sticky lg:top-6 lg:self-start">
            <ShortPreview t={draft} sample={sample} className="mx-auto w-[240px] sm:w-[280px]" badges />
            <div className="flex items-center gap-2 text-xs text-muted">
              <FileVideo className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate" title={draft.sample_video ?? ''}>
                {draft.sample_video ? draft.sample_video.split(/[\\/]/).pop() : 'Prévia com imagem de exemplo'}
              </span>
              <button
                className="shrink-0 text-accent hover:underline"
                onClick={async () => {
                  const p = await bridge.openVideo()
                  if (p) set((t) => void (t.sample_video = p))
                }}
              >
                {draft.sample_video ? 'Trocar' : 'Usar um vídeo meu'}
              </button>
            </div>
            <div className="flex gap-2">
              <Button variant="primary" className="flex-1" disabled={!dirty} loading={saving} icon={dirty ? <Save className="size-4" /> : <Check className="size-4" />} onClick={save}>
                {dirty ? 'Salvar template' : 'Salvo'}
              </Button>
              <Button title="Duplicar" icon={<Copy className="size-4" />} onClick={() => create({ ...structuredClone(draft), name: uniqueName(`${draft.name}_copia`) })} />
              <Button title="Apagar" variant="danger" icon={<Trash2 className="size-4" />} onClick={remove} />
            </div>
          </div>

          {/* Personalização */}
          <Card className="min-w-0">
            <div className="border-b border-line p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Input className="max-w-xs font-semibold" value={draft.name} onChange={(e) => set((t) => void (t.name = e.target.value.replace(/[^\w-]/g, '_')))} />
                <Badge tone="accent">{layoutName(draft.layout)}</Badge>
              </div>
            </div>
            <div className="flex flex-wrap gap-x-1 border-b border-line px-3">
              {TABS.map((x) => (
                <button
                  key={x.id}
                  onClick={() => setTab(x.id)}
                  className={cx(
                    '-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-sm font-medium transition',
                    tab === x.id ? 'border-accent text-white' : 'border-transparent text-muted hover:text-white'
                  )}
                >
                  {x.icon} {x.label}
                </button>
              ))}
            </div>

            <div className="space-y-6 p-4 sm:p-6">
              {tab === 'estilo' && (
                <>
                  <Field label="Estilo do Short">
                    <div className="grid grid-cols-3 gap-2">
                      {LAYOUTS.map((l) => (
                        <button
                          key={l.id}
                          onClick={() =>
                            set((t) => {
                              t.layout = l.id
                              if (l.id === 'stream_gameplay' && t.split === 0.5) t.split = 0.4
                              if (l.id === 'comparison') t.split = 0.5
                            })
                          }
                          className={cx(
                            'flex items-center gap-3 rounded-xl border p-2.5 text-left transition',
                            draft.layout === l.id ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'
                          )}
                        >
                          <LayoutIcon layout={l.id} className="w-8 shrink-0" />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium">{l.name}</span>
                            <span className="hidden text-xs text-muted sm:block">{l.short}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </Field>

                  {draft.layout === 'stream_gameplay' && (
                    <>
                      <Field label="Onde está a câmera do streamer no vídeo?">
                        <RegionPicker image={sample} region={draft.camera_region} onChange={(r) => set((t) => void (t.camera_region = r))} />
                      </Field>
                      <Field label="Altura da câmera no Short">
                        <Slider value={Math.round(draft.split * 100)} min={25} max={60} format={(v) => `${v}%`} onChange={(v) => set((t) => void (t.split = v / 100))} />
                      </Field>
                    </>
                  )}

                  {draft.layout === 'comparison' && (
                    <>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="Nome do vídeo de cima">
                          <Input value={draft.labels.top_text} onChange={(e) => set((t) => void (t.labels.top_text = e.target.value))} />
                        </Field>
                        <Field label="Nome do vídeo de baixo">
                          <Input value={draft.labels.bottom_text} onChange={(e) => set((t) => void (t.labels.bottom_text = e.target.value))} />
                        </Field>
                      </div>
                      <Toggle checked={draft.labels.enabled} onChange={(v) => set((t) => void (t.labels.enabled = v))} label="Mostrar os nomes em cima de cada vídeo" />
                      {draft.labels.enabled && <ColorField label="Cor da etiqueta" value={draft.labels.bg_color} onChange={(v) => set((t) => void (t.labels.bg_color = v))} />}
                      <Field label="Som de qual vídeo?">
                        <Choice
                          value={draft.audio_source}
                          options={[
                            ['top', 'Do vídeo de cima'],
                            ['bottom', 'Do vídeo de baixo']
                          ]}
                          onChange={(v) => set((t) => void (t.audio_source = v))}
                        />
                      </Field>
                    </>
                  )}

                  <Field label={draft.layout === 'stream_gameplay' ? 'Como encaixar o jogo' : 'Como encaixar o vídeo'}>
                    <Choice
                      value={draft.fit}
                      options={[
                        ['fill', 'Preencher', 'Corta as laterais, ocupa tudo'],
                        ['blur', 'Mostrar inteiro', 'Com fundo desfocado']
                      ]}
                      onChange={(v) => set((t) => void (t.fit = v))}
                    />
                  </Field>

                  {draft.layout !== 'fullscreen' && (
                    <div className="grid items-end gap-4 sm:grid-cols-2">
                      <Toggle checked={draft.divider} onChange={(v) => set((t) => void (t.divider = v))} label="Linha dividindo as partes" />
                      {draft.divider && <ColorField label="Cor da linha" value={draft.divider_color} onChange={(v) => set((t) => void (t.divider_color = v))} />}
                    </div>
                  )}
                </>
              )}

              {tab === 'legenda' && (
                <>
                  <Toggle
                    checked={draft.captions.enabled}
                    onChange={(v) => set((t) => void (t.captions.enabled = v))}
                    label="Mostrar legenda"
                    hint={draft.narration.enabled ? 'A legenda mostra o que a narração está falando.' : 'A legenda mostra a fala do próprio vídeo.'}
                  />
                  {draft.captions.enabled && (
                    <>
                      <Field label="Jeito da legenda">
                        <Choice
                          value={draft.captions.mode}
                          options={[
                            ['word', 'Palavra destacada', 'A palavra falada muda de cor'],
                            ['line', 'Frase inteira', 'Sem destaque']
                          ]}
                          onChange={(v) => set((t) => void (t.captions.mode = v))}
                        />
                      </Field>
                      <Field label="Fonte">
                        <div className="flex flex-wrap gap-2">
                          {FONTS.map((f) => (
                            <button
                              key={f}
                              onClick={() => set((t) => void (t.captions.font_name = f))}
                              className={cx(
                                'rounded-xl border px-3 py-2 text-base transition',
                                draft.captions.font_name === f ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'
                              )}
                              style={{ fontFamily: `"${f}"`, fontWeight: 900 }}
                            >
                              Aa {f}
                            </button>
                          ))}
                        </div>
                      </Field>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <ColorField label="Cor do texto" value={draft.captions.font_color} onChange={(v) => set((t) => void (t.captions.font_color = v))} />
                        {draft.captions.mode === 'word' && (
                          <ColorField label="Cor da palavra falada" value={draft.captions.highlight_color} onChange={(v) => set((t) => void (t.captions.highlight_color = v))} />
                        )}
                        <ColorField label="Cor do contorno" value={draft.captions.outline_color} onChange={(v) => set((t) => void (t.captions.outline_color = v))} />
                      </div>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <Field label="Tamanho">
                          <Slider value={draft.captions.font_size} min={40} max={130} onChange={(v) => set((t) => void (t.captions.font_size = v))} />
                        </Field>
                        <Field label="Contorno">
                          <Slider value={draft.captions.outline_width} min={0} max={12} onChange={(v) => set((t) => void (t.captions.outline_width = v))} />
                        </Field>
                      </div>
                      <Field label="Posição">
                        <Choice
                          value={draft.captions.position}
                          options={[
                            ['top', 'Em cima'],
                            ['center', 'No meio'],
                            ['bottom', 'Embaixo']
                          ]}
                          onChange={(v) => set((t) => void (t.captions.position = v))}
                        />
                      </Field>
                      <Toggle checked={draft.captions.uppercase} onChange={(v) => set((t) => void (t.captions.uppercase = v))} label="TUDO EM MAIÚSCULAS" />
                    </>
                  )}
                </>
              )}

              {tab === 'voz' && (
                <>
                  <Toggle
                    checked={draft.narration.enabled}
                    onChange={(v) => set((t) => void (t.narration.enabled = v))}
                    label="Narração com voz"
                    hint="Uma voz gerada no seu PC fala por cima do clipe. Por padrão a IA escreve o texto olhando o vídeo; no Novo corte você pode escrever o seu."
                  />
                  {draft.narration.enabled && (
                    <>
                      <Field label="Voz" hint="Clique em ▶ para ouvir. A voz é baixada na primeira vez (~60 MB).">
                        <div className="grid gap-2 sm:grid-cols-2">
                          {voices.map((v) => (
                            <div
                              key={v.id}
                              className={cx(
                                'flex items-center gap-3 rounded-xl border p-3 transition',
                                draft.narration.voice === v.id ? 'border-accent bg-accent/10' : 'border-line'
                              )}
                            >
                              <button
                                onClick={() => playVoice(v)}
                                className="grid size-9 shrink-0 place-items-center rounded-full bg-panel-2 text-accent hover:bg-accent hover:text-white"
                                title="Ouvir"
                              >
                                {loadingVoice === v.id ? (
                                  <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                                ) : playing === v.id ? (
                                  <Pause className="size-4" />
                                ) : (
                                  <Play className="ml-0.5 size-4" />
                                )}
                              </button>
                              <button className="min-w-0 flex-1 text-left" onClick={() => set((t) => void (t.narration.voice = v.id))}>
                                <span className="block text-sm font-medium">{v.name}</span>
                                <span className="block text-xs text-muted">
                                  {v.lang} · {v.gender}
                                  {v.downloaded ? '' : ' · baixa ao usar'}
                                </span>
                              </button>
                              {draft.narration.voice === v.id && <Check className="size-4 shrink-0 text-accent" />}
                            </div>
                          ))}
                        </div>
                      </Field>
                      <Field label="Tom da narração">
                        <Choice value={draft.narration.tone} options={TONES} onChange={(v) => set((t) => void (t.narration.tone = v))} />
                      </Field>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <Field label="Velocidade da voz">
                          <Slider value={draft.narration.speed} min={0.8} max={1.4} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => set((t) => void (t.narration.speed = v))} />
                        </Field>
                        <Field label="Som do vídeo durante a narração">
                          <Slider
                            value={Math.round(draft.narration.original_volume * 100)}
                            min={0}
                            max={100}
                            step={5}
                            format={(v) => `${v}%`}
                            onChange={(v) => set((t) => void (t.narration.original_volume = v / 100))}
                          />
                        </Field>
                      </div>
                    </>
                  )}
                </>
              )}

              {tab === 'canal' && (
                <>
                  <Toggle checked={draft.channel.enabled} onChange={(v) => set((t) => void (t.channel.enabled = v))} label="Mostrar o nome do canal" />
                  {draft.channel.enabled && (
                    <>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="Texto">
                          <Input value={draft.channel.text} onChange={(e) => set((t) => void (t.channel.text = e.target.value))} />
                        </Field>
                        <Field label="Posição">
                          <Choice
                            value={draft.channel.position}
                            options={[
                              ['top', 'Em cima'],
                              ['bottom', 'Embaixo']
                            ]}
                            onChange={(v) => set((t) => void (t.channel.position = v))}
                          />
                        </Field>
                      </div>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <ColorField label="Cor do texto" value={draft.channel.color} onChange={(v) => set((t) => void (t.channel.color = v))} />
                        <ColorField label="Cor do fundo" value={draft.channel.bg_color} onChange={(v) => set((t) => void (t.channel.bg_color = v))} />
                      </div>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <Field label="Tamanho">
                          <Slider value={draft.channel.font_size} min={24} max={90} onChange={(v) => set((t) => void (t.channel.font_size = v))} />
                        </Field>
                        <Field label="Fundo">
                          <Slider
                            value={Math.round(draft.channel.bg_opacity * 100)}
                            min={0}
                            max={100}
                            step={5}
                            format={(v) => (v ? `${v}%` : 'sem')}
                            onChange={(v) => set((t) => void (t.channel.bg_opacity = v / 100))}
                          />
                        </Field>
                      </div>
                    </>
                  )}
                </>
              )}

              {tab === 'duracao' && (
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="Duração mínima do Short">
                    <Slider value={draft.min_clip_duration} min={3} max={60} format={(v) => `${v}s`} onChange={(v) => set((t) => void (t.min_clip_duration = Math.min(v, t.max_clip_duration)))} />
                  </Field>
                  <Field label="Duração máxima do Short" hint="Shorts podem ter até 3 minutos; os mais curtos costumam reter mais.">
                    <Slider value={draft.max_clip_duration} min={10} max={180} format={(v) => `${v}s`} onChange={(v) => set((t) => void (t.max_clip_duration = Math.max(v, t.min_clip_duration)))} />
                  </Field>
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {picking && (
        <LayoutPicker
          onClose={() => setPicking(false)}
          onPick={(l) => {
            setPicking(false)
            create(blank(l, uniqueName(l === 'fullscreen' ? 'tela_cheia' : l === 'stream_gameplay' ? 'live_gameplay' : 'comparacao')))
          }}
        />
      )}
    </>
  )
}
