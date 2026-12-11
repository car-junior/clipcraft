import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import {
  Captions,
  Check,
  ChevronDown,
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
  Type,
  X
} from 'lucide-react'
import { api, bridge, frameUrl, voiceSample, type FontInfo, type Layout, type Region, type Template, type Voice } from '../lib/api'
import { CAPTION_PRESETS, applyPreset } from '../lib/captionPresets'
import { useStore } from '../lib/store'
import { Badge, Button, Card, Field, Input, PageHeader, Segmented, Slider, Toggle, confirmAction, ask, cx } from '../components/ui'
import { LAYOUTS, LayoutIcon, ShortPreview, layoutName, prettyName, slugify, type Moment } from '../components/TemplatePreview'

// ------------------------------------------------------------------ peças
const PALETTE = ['#FFFFFF', '#FACC15', '#22D3EE', '#4ADE80', '#F472B6', '#FB923C', '#EF4444', '#8B5CF6', '#000000']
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
const card = (enabled: boolean, text = '', auto = false, duration = 3): Template['hook'] => ({
  enabled,
  text,
  auto,
  duration,
  font_size: 58,
  color: '#111111',
  bg_color: '#FFFFFF'
})

/** Padrões de cada estilo, iguais aos templates de exemplo (baseados nos Shorts mais vistos de cada formato). */
function blank(layout: Layout, name: string): Template {
  const comparison = layout === 'comparison'
  const stream = layout === 'stream_gameplay'
  return {
    name,
    description: '',
    layout,
    fit: 'fill',
    split: stream ? 0.42 : 0.5,
    camera_region: { x: 0, y: 0, w: 0.28, h: 0.32 },
    camera_auto: true,
    game_region: { x: 0, y: 0, w: 1, h: 1 },
    divider: comparison,
    divider_color: '#FFFFFF',
    divider_width: 4,
    labels: {
      enabled: true,
      top_text: stream ? 'STREAMER' : 'VÍDEO 1',
      bottom_text: stream ? '' : 'VÍDEO 2',
      font_size: stream ? 44 : 60,
      color: '#FFFFFF',
      bg_color: stream ? '#9146FF' : '#8B5CF6',
      top_color: stream ? '#9146FF' : '#22C55E',
      bottom_color: stream ? '#9146FF' : '#FACC15',
      style: stream ? 'tag' : 'text',
      position: stream ? 'left' : 'right'
    },
    vs: { enabled: true, text: 'VS', font_size: 140, color: '#FFFFFF', outline_color: '#EF4444', tilt: true },
    hook: card(layout !== 'ranking', '', true, comparison ? 2.5 : 3),
    outro: card(comparison || layout === 'ranking', comparison ? 'QUAL FOI MELHOR? COMENTA' : layout === 'ranking' ? 'CONCORDA COM O TOP 1?' : '', false, 2.5),
    ranking: {
      title: 'TOP {n} *MELHORES* MOMENTOS',
      title_size: 108,
      title_color: '#FFFFFF',
      accent_color: '#22C55E',
      item_size: 60,
      item_color: '#FFFFFF',
      order: 'countdown',
      clip_seconds: 7
    },
    audio_source: 'top',
    channel: { enabled: true, text: '@seu_canal', position: layout === 'ranking' ? 'bottom' : 'top', font_size: 34, color: '#FFFFFF', bg_color: '#000000', bg_opacity: 0 },
    captions: {
      enabled: !comparison,
      mode: 'word',
      font_name: 'Poppins Black',
      font_file: null,
      font_size: layout === 'fullscreen' ? 92 : 100,
      font_color: '#FFFFFF',
      outline_color: '#000000',
      outline_width: 7,
      box: false,
      box_color: '#000000',
      box_opacity: 0.75,
      preset: 'viral',
      language: 'auto',
      highlight_color: '#FACC15',
      position: stream || comparison ? 'split' : layout === 'ranking' ? 'bottom' : 'center',
      max_chars_per_line: layout === 'fullscreen' ? 16 : 14,
      max_lines: layout === 'fullscreen' ? 2 : 1,
      uppercase: true,
      active_scale: 1.12,
      animation: true
    },
    narration: { enabled: layout === 'fullscreen', voice: 'pt_BR-faber-medium', speed: 1.05, tone: 'empolgado', volume: 1, original_volume: 0.25 },
    sample_video: null,
    output: { width: 1080, height: 1920, fps: 30, crf: 21 },
    overlays: [],
    extra_filters: [],
    min_clip_duration: layout === 'ranking' ? 4 : comparison ? 6 : 8,
    max_clip_duration: layout === 'ranking' ? 15 : comparison ? 20 : 45,
    whisper_model: 'base',
    whisper_language: null
  }
}

function LayoutPicker({ onCreate, onClose }: { onCreate(l: Layout, title: string): void; onClose(): void }) {
  const [layout, setLayout] = useState<Layout | null>(null)
  const [title, setTitle] = useState('')
  return (
    <div className="fixed inset-0 z-40 grid place-items-center overflow-auto bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}>
      <Card className="w-full max-w-3xl p-5 sm:p-7">
        <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Novo estilo">
          <div className="mb-1 flex items-start justify-between gap-3">
            <h2 className="text-xl font-semibold">{layout ? 'Dê um nome ao estilo' : 'Que tipo de Short você quer?'}</h2>
            <button onClick={onClose} className="text-muted hover:text-white" aria-label="Fechar">
              <X className="size-5" />
            </button>
          </div>
          {!layout ? (
            <>
              <p className="mb-5 text-sm text-muted">Todos saem no formato vertical 9:16. Depois você personaliza legenda, títulos, voz e canal.</p>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {LAYOUTS.map((l) => (
                  <button
                    key={l.id}
                    onClick={() => {
                      setLayout(l.id)
                      setTitle(l.name)
                    }}
                    className="group rounded-2xl border border-line p-4 text-left transition hover:border-accent hover:bg-accent/5"
                  >
                    <LayoutIcon layout={l.id} className="mx-auto mb-4 w-24 transition group-hover:scale-105" />
                    <div className="font-semibold">{l.name}</div>
                    <div className="mt-1 text-xs text-muted">{l.text}</div>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                if (title.trim()) onCreate(layout, title.trim())
              }}
            >
              <div className="flex items-center gap-4">
                <LayoutIcon layout={layout} className="w-16 shrink-0" />
                <div className="min-w-0 flex-1">
                  <Field label="Nome" hint="Ex.: Cortes do meu canal, Ranking de dribles">
                    <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
                  </Field>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setLayout(null)}>
                  Voltar
                </Button>
                <Button type="submit" variant="primary" disabled={!title.trim()}>
                  Criar estilo
                </Button>
              </div>
            </form>
          )}
        </div>
      </Card>
    </div>
  )
}

// ------------------------------------------------------------------ página
type Tab = 'estilo' | 'legenda' | 'textos' | 'voz' | 'canal' | 'duracao'

export function TemplatesPage() {
  const { templates, reloadTemplates, toast, tasks, setLeaveGuard } = useStore()
  const [sel, setSel] = useState<string | null>(null)
  const [draft, setDraft] = useState<Template | null>(null)
  const [saving, setSaving] = useState(false)
  const [picking, setPicking] = useState(false)
  const [tab, setTab] = useState<Tab>('estilo')
  const [moment, setMoment] = useState<Moment>('middle')
  const [findingCam, setFindingCam] = useState(false)
  const [applyingAt, setApplyingAt] = useState(false)
  const [voices, setVoices] = useState<Voice[]>([])
  const [fontList, setFontList] = useState<FontInfo[]>([])
  const [playing, setPlaying] = useState<string | null>(null)
  const [loadingVoice, setLoadingVoice] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    if (!sel && templates.length) setSel(templates[0].name)
  }, [templates, sel])
  const loadedFor = useRef<string | null>(null)
  useEffect(() => {
    const t = templates.find((x) => x.name === sel)
    if (t && loadedFor.current !== sel) {
      loadedFor.current = sel
      setDraft(structuredClone(t))
    }
  }, [sel, templates])
  useEffect(() => {
    api.voices().then(setVoices)
  }, [tasks])
  useEffect(() => {
    api.fonts().then(setFontList).catch(() => {})
  }, [])

  const original = templates.find((t) => t.name === sel)
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(original)

  // Alterações não salvas: pergunta antes de trocar de estilo ou de tela
  const confirmLeave = async (): Promise<boolean> => {
    if (!dirty) return true
    const r = await ask({
      title: 'Salvar as alterações?',
      text: `Você mudou o estilo “${prettyName(original?.name ?? '')}” e ainda não salvou.`,
      ok: 'Salvar',
      alt: 'Descartar',
      cancel: 'Continuar editando'
    })
    if (r === 'ok') return await save()
    if (r === 'alt') {
      if (original) setDraft(structuredClone(original))
      return true
    }
    return false
  }
  const leaveRef = useRef(confirmLeave)
  leaveRef.current = confirmLeave
  useEffect(() => {
    setLeaveGuard(dirty ? () => leaveRef.current() : null)
    return () => setLeaveGuard(null)
  }, [dirty, setLeaveGuard])
  const select = async (name: string) => {
    if (name === sel || !(await confirmLeave())) return
    setSel(name)
  }
  const set = (fn: (t: Template) => void) =>
    setDraft((d) => {
      if (!d) return d
      const n = structuredClone(d)
      fn(n)
      return n
    })

  const save = async (): Promise<boolean> => {
    if (!draft) return false
    setSaving(true)
    try {
      const t = { ...draft, name: slugify(draft.name) || original?.name || 'estilo' }
      await api.saveTemplate(original ? original.name : t.name, t)
      loadedFor.current = t.name
      setDraft(structuredClone(t))
      await reloadTemplates()
      setSel(t.name)
      toast('Estilo salvo', 'ok')
      return true
    } catch (e) {
      toast((e as Error).message, 'error')
      return false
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
    if (!(await confirmLeave())) return
    try {
      await api.saveTemplate(t.name, t)
      await reloadTemplates()
      loadedFor.current = null
      setSel(t.name)
      setTab('estilo')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const remove = async () => {
    if (
      !sel ||
      !(await confirmAction({
        title: `Apagar o estilo “${prettyName(sel)}”?`,
        text: 'Os vídeos já feitos com ele continuam salvos.',
        ok: 'Apagar estilo',
        cancel: 'Manter',
        danger: true
      }))
    )
      return
    try {
      await api.deleteTemplate(sel)
      setLeaveGuard(null)
      loadedFor.current = null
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
    { id: 'textos', label: 'Títulos', icon: <Type className="size-4" /> },
    { id: 'voz', label: 'Narração', icon: <Mic className="size-4" /> },
    { id: 'canal', label: 'Canal', icon: <Tv className="size-4" /> },
    { id: 'duracao', label: 'Duração', icon: <Clock className="size-4" /> }
  ]

  return (
    <>
      <PageHeader
        title="Meus estilos"
        subtitle="O estilo é a “forma” do Short: legenda, títulos, @ do canal e narração. Escolha um e deixe do seu jeito."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setPicking(true)}>
            Novo estilo
          </Button>
        }
      />

      {/* Meus templates */}
      <div className="mb-6 flex gap-2 overflow-x-auto pb-2">
        {templates.map((t) => (
          <button
            key={t.name}
            onClick={() => select(t.name)}
            aria-pressed={sel === t.name}
            className={cx(
              'flex w-52 shrink-0 items-center gap-3 rounded-xl border p-2 text-left transition',
              sel === t.name ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'
            )}
          >
            <ShortPreview t={t} bare className="w-10 shrink-0" sample={t.sample_video ? frameUrl(t.sample_video) : null} />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 truncate text-sm font-medium">
                {prettyName(t.name)}
                {sel === t.name && dirty && <span className="size-2 shrink-0 rounded-full bg-amber-400" title="Alterações não salvas" />}
              </span>
              <span className="block text-xs text-muted">{layoutName(t.layout)}</span>
            </span>
          </button>
        ))}
        <button
          onClick={() => setPicking(true)}
          className="flex w-32 shrink-0 items-center justify-center gap-2 rounded-xl border border-dashed border-line p-2 text-sm text-muted transition hover:border-accent hover:text-white"
        >
          <Plus className="size-5" /> Novo
        </button>
      </div>

      {draft && (
        <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
          {/* Prévia (celular) */}
          <div className="space-y-3 lg:sticky lg:top-6 lg:self-start">
            <div className="flex justify-center">
              <Segmented<Moment>
                value={moment}
                options={[
                  ['start', 'Começo'],
                  ['middle', 'Meio'],
                  ['end', 'Final']
                ]}
                onChange={setMoment}
              />
            </div>
            <ShortPreview t={draft} sample={sample} moment={moment} className="mx-auto w-[min(260px,calc((100vh-300px)*9/16))] min-w-[160px]" badges />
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
            {dirty ? (
              <div className="flex gap-2">
                <Button variant="primary" className="flex-1" loading={saving} icon={<Save className="size-4" />} onClick={save}>
                  Salvar alterações
                </Button>
                <Button variant="ghost" onClick={() => original && setDraft(structuredClone(original))}>
                  Desfazer
                </Button>
              </div>
            ) : (
              <p className="flex items-center justify-center gap-1.5 py-2 text-sm text-emerald-300">
                <Check className="size-4" /> Tudo salvo
              </p>
            )}
            <div className="flex justify-center gap-1">
              <Button size="sm" variant="ghost" icon={<Copy className="size-4" />} onClick={() => create({ ...structuredClone(draft), name: uniqueName(`${slugify(draft.name)}_copia`) })}>
                Duplicar
              </Button>
              <Button size="sm" variant="ghost" className="hover:text-red-300" icon={<Trash2 className="size-4" />} onClick={remove}>
                Apagar
              </Button>
            </div>
          </div>

          {/* Personalização */}
          <Card className="min-w-0">
            <div className="border-b border-line p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Input aria-label="Nome do estilo" className="max-w-xs font-semibold" value={prettyName(draft.name)} onChange={(e) => set((t) => void (t.name = e.target.value))} />
                <Badge tone="accent">{layoutName(draft.layout)}</Badge>
              </div>
            </div>
            <div className="flex gap-x-1 overflow-x-auto border-b border-line px-3">
              {TABS.map((x) => (
                <button
                  key={x.id}
                  onClick={() => {
                    setTab(x.id)
                    if (x.id === 'textos') setMoment('start')
                    else if (x.id === 'legenda') setMoment('middle')
                  }}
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
                    <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
                      {LAYOUTS.map((l) => (
                        <button
                          key={l.id}
                          onClick={() =>
                            set((t) => {
                              t.layout = l.id
                              if (l.id === 'stream_gameplay' && t.split === 0.5) t.split = 0.42
                              if (l.id === 'comparison') t.split = 0.5
                              if (l.id === 'ranking') t.hook.enabled = false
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
                      <Toggle
                        checked={draft.camera_auto}
                        onChange={(v) => set((t) => void (t.camera_auto = v))}
                        label="Achar a câmera do streamer sozinho (recomendado)"
                        hint="Em cada corte a IA procura onde está a câmera, mesmo que cada streamer coloque num canto diferente. Trecho sem câmera sai em tela cheia."
                      />
                      <Field
                        label={draft.camera_auto ? 'Testar no vídeo de exemplo' : 'Onde está a câmera do streamer no vídeo?'}
                        hint={draft.camera_auto ? 'Só para conferir: em cada corte a câmera é procurada de novo.' : undefined}
                      >
                        <RegionPicker image={sample} region={draft.camera_region} onChange={(r) => set((t) => void (t.camera_region = r))} />
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            loading={findingCam}
                            disabled={!draft.sample_video}
                            onClick={async () => {
                              if (!draft.sample_video) return
                              setFindingCam(true)
                              try {
                                const r = await api.detectCamera(draft.sample_video)
                                if (r.found && r.region) {
                                  set((t) => void (t.camera_region = r.region!))
                                  toast('Câmera encontrada', 'ok')
                                } else toast('Não achei câmera de streamer nesse vídeo. Ele sairia em tela cheia.', 'info')
                              } catch (e) {
                                toast((e as Error).message, 'error')
                              } finally {
                                setFindingCam(false)
                              }
                            }}
                          >
                            {draft.camera_auto ? 'Ver onde a IA acha a câmera' : 'Achar a câmera para mim'}
                          </Button>
                          {!draft.sample_video && <span className="text-xs text-muted">Escolha um vídeo de exemplo (abaixo da prévia) para testar.</span>}
                        </div>
                      </Field>
                      <Field label="Altura da câmera no Short" hint="Nos clipes de live mais vistos a câmera ocupa ~40% da tela.">
                        <Slider value={Math.round(draft.split * 100)} min={25} max={60} format={(v) => `${v}%`} onChange={(v) => set((t) => void (t.split = v / 100))} />
                      </Field>
                      <Toggle
                        checked={draft.labels.enabled}
                        onChange={(v) => set((t) => void (t.labels.enabled = v))}
                        label="Nome do streamer no pé da câmera"
                        hint="Etiqueta pequena, como nas clipadas de live. Você também pode trocar o nome em cada corte."
                      />
                      {draft.labels.enabled && (
                        <div className="grid gap-4 sm:grid-cols-2">
                          <Field label="Nome do streamer">
                            <Input value={draft.labels.top_text} onChange={(e) => set((t) => void (t.labels.top_text = e.target.value))} />
                          </Field>
                          <ColorField label="Cor da etiqueta" value={draft.labels.top_color || draft.labels.bg_color} onChange={(v) => set((t) => void (t.labels.top_color = v))} />
                        </div>
                      )}
                    </>
                  )}

                  {draft.layout === 'ranking' && (
                    <>
                      <Field label="Título da lista" hint="Palavra entre *asteriscos* sai na cor de destaque. {n} vira o número de momentos.">
                        <Input value={draft.ranking.title} onChange={(e) => set((t) => void (t.ranking.title = e.target.value))} />
                      </Field>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <ColorField label="Cor do título" value={draft.ranking.title_color} onChange={(v) => set((t) => void (t.ranking.title_color = v))} />
                        <ColorField label="Cor de destaque" value={draft.ranking.accent_color} onChange={(v) => set((t) => void (t.ranking.accent_color = v))} />
                      </div>
                      <Field label="Ordem">
                        <Choice
                          value={draft.ranking.order}
                          options={[
                            ['countdown', 'Do último ao 1º', 'Guarda o melhor para o final'],
                            ['countup', 'Do 1º ao último', 'Começa pelo melhor']
                          ]}
                          onChange={(v) => set((t) => void (t.ranking.order = v))}
                        />
                      </Field>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <Field label="Tempo de cada momento">
                          <Slider value={draft.ranking.clip_seconds} min={3} max={20} format={(v) => `${v}s`} onChange={(v) => set((t) => void (t.ranking.clip_seconds = v))} />
                        </Field>
                        <Field label="Tamanho do título">
                          <Slider value={draft.ranking.title_size} min={60} max={120} onChange={(v) => set((t) => void (t.ranking.title_size = v))} />
                        </Field>
                      </div>
                      <p className="text-xs text-muted">Quantos momentos entram no ranking: escolha em “Quantos momentos no ranking”, no passo 4 do Novo corte (3 a 5 é o mais comum).</p>
                    </>
                  )}

                  {draft.layout === 'comparison' && (
                    <>
                      <Toggle checked={draft.labels.enabled} onChange={(v) => set((t) => void (t.labels.enabled = v))} label="Mostrar o nome de cada vídeo" />
                      {draft.labels.enabled && (
                        <>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <Field label="Nome do vídeo de cima">
                              <Input value={draft.labels.top_text} onChange={(e) => set((t) => void (t.labels.top_text = e.target.value))} />
                            </Field>
                            <Field label="Nome do vídeo de baixo">
                              <Input value={draft.labels.bottom_text} onChange={(e) => set((t) => void (t.labels.bottom_text = e.target.value))} />
                            </Field>
                          </div>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <Field label="Jeito do nome">
                              <Choice
                                value={draft.labels.style}
                                options={[
                                  ['text', 'Texto colorido', 'Grande, com contorno'],
                                  ['tag', 'Etiqueta', 'Texto numa faixa colorida']
                                ]}
                                onChange={(v) => set((t) => void (t.labels.style = v))}
                              />
                            </Field>
                            <Field label="Lado">
                              <Choice
                                value={draft.labels.position}
                                options={[
                                  ['left', 'Esquerda'],
                                  ['center', 'Meio'],
                                  ['right', 'Direita']
                                ]}
                                onChange={(v) => set((t) => void (t.labels.position = v))}
                              />
                            </Field>
                          </div>
                          <div className="grid gap-5 sm:grid-cols-2">
                            <ColorField label="Cor de cima" value={draft.labels.top_color || draft.labels.bg_color} onChange={(v) => set((t) => void (t.labels.top_color = v))} />
                            <ColorField label="Cor de baixo" value={draft.labels.bottom_color || draft.labels.bg_color} onChange={(v) => set((t) => void (t.labels.bottom_color = v))} />
                          </div>
                        </>
                      )}
                      <Toggle checked={draft.vs.enabled} onChange={(v) => set((t) => void (t.vs.enabled = v))} label="Selo “VS” no meio" hint="Marca da comparação nos Shorts mais vistos desse formato." />
                      {draft.vs.enabled && (
                        <div className="grid gap-5 sm:grid-cols-2">
                          <ColorField label="Cor do contorno do VS" value={draft.vs.outline_color} onChange={(v) => set((t) => void (t.vs.outline_color = v))} />
                          <Field label="Tamanho do VS">
                            <Slider value={draft.vs.font_size} min={80} max={200} onChange={(v) => set((t) => void (t.vs.font_size = v))} />
                          </Field>
                        </div>
                      )}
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

                  {(draft.layout === 'comparison' || draft.layout === 'stream_gameplay') && (
                    <>
                      <Toggle checked={draft.divider} onChange={(v) => set((t) => void (t.divider = v))} label="Linha dividindo as partes" />
                      {draft.divider && (
                        <div className="grid gap-5 sm:grid-cols-2">
                          <ColorField label="Cor da linha" value={draft.divider_color} onChange={(v) => set((t) => void (t.divider_color = v))} />
                          <Field label="Espessura">
                            <Slider value={draft.divider_width} min={2} max={20} format={(v) => `${v}px`} onChange={(v) => set((t) => void (t.divider_width = v))} />
                          </Field>
                        </div>
                      )}
                    </>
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
                      <Field label="Estilo pronto" hint="Um clique troca fonte, cores e tamanho. Depois, se quiser, ajuste abaixo.">
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                          {CAPTION_PRESETS.map((p) => {
                            const st = p.style
                            const on = draft.captions.preset === p.id
                            return (
                              <button
                                key={p.id}
                                onClick={() => set((t) => void (t.captions = applyPreset(t.captions, p)))}
                                className={cx(
                                  'group overflow-hidden rounded-xl border text-left transition',
                                  on ? 'border-accent ring-2 ring-accent/30' : 'border-line hover:border-accent/50'
                                )}
                              >
                                <div className="grid h-16 place-items-center bg-[linear-gradient(135deg,#334155,#0f172a)] px-2">
                                  <span
                                    className="whitespace-nowrap leading-none"
                                    style={{
                                      fontFamily: `"${st.font_name}", "Arial Black", sans-serif`,
                                      fontSize: 20,
                                      color: st.font_color,
                                      ...(st.box
                                        ? { background: '#000000bf', padding: '3px 8px', borderRadius: 4 }
                                        : { WebkitTextStroke: `${Math.max(2, (st.outline_width ?? 5) / 2)}px ${st.outline_color}`, paintOrder: 'stroke fill' })
                                    }}
                                  >
                                    {st.uppercase ? 'OLHA ' : 'Olha '}
                                    <span style={{ color: st.highlight_color }}>{st.uppercase ? 'ISSO' : 'isso'}</span>
                                  </span>
                                </div>
                                <div className="px-2.5 py-2">
                                  <div className="flex items-center gap-1 text-sm font-medium">
                                    {p.name} {on && <Check className="size-3.5 text-accent" />}
                                  </div>
                                  <div className="text-[11px] leading-tight text-muted">{p.hint}</div>
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      </Field>

                      <Field label="Posição">
                        <Choice
                          value={draft.captions.position}
                          options={[
                            ['top', 'Em cima'],
                            ['center', 'No meio'],
                            ['split', draft.layout === 'comparison' || draft.layout === 'stream_gameplay' ? 'Na divisória' : 'Meio-baixo'],
                            ['bottom', 'Embaixo']
                          ]}
                          onChange={(v) => set((t) => void (t.captions.position = v))}
                        />
                      </Field>

                      <Field
                        label="Idioma da legenda"
                        hint={
                          draft.narration.enabled
                            ? 'Com narração ligada, a legenda mostra o que a voz fala (no idioma da voz); escolher outro idioma traduz.'
                            : 'Igual ao falado: a legenda sai no idioma em que a pessoa fala no vídeo. Outro idioma: a IA traduz cada frase.'
                        }
                      >
                        <Choice
                          value={draft.captions.language || 'auto'}
                          options={[
                            ['auto', 'Igual ao falado', 'Recomendado'],
                            ['pt', 'Português'],
                            ['en', 'Inglês'],
                            ['es', 'Espanhol']
                          ]}
                          onChange={(v) => set((t) => void (t.captions.language = v))}
                        />
                      </Field>

                      <details className="group rounded-xl border border-line">
                        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium">
                          Ajustar fonte, cores e tamanho
                          <ChevronDown className="size-4 transition group-open:rotate-180" />
                        </summary>
                        <div className="space-y-5 border-t border-line p-4">
                          <Field label="Fonte" hint="Também usada nos títulos, nomes e ranking. As do Google são baixadas sozinhas.">
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                              {fontList.map((f) => (
                                <button
                                  key={f.name}
                                  onClick={() =>
                                    set((t) => {
                                      t.captions.font_name = f.name
                                      t.captions.preset = ''
                                    })
                                  }
                                  className={cx(
                                    'rounded-xl border px-3 py-2 text-left transition',
                                    draft.captions.font_name === f.name ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'
                                  )}
                                >
                                  <span className="block truncate text-lg leading-tight" style={{ fontFamily: `"${f.name}", sans-serif` }}>
                                    {f.name}
                                  </span>
                                  <span className="block truncate text-[11px] text-muted">{f.description}</span>
                                </button>
                              ))}
                            </div>
                          </Field>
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
                          <Field label="Quanto texto por vez">
                            <Choice
                              value={draft.captions.max_lines === 1 ? 'one' : 'two'}
                              options={[
                                ['one', 'Poucas palavras', 'Uma linha curta, estilo clipe de live'],
                                ['two', 'Frase', 'Até duas linhas']
                              ]}
                              onChange={(v) =>
                                set((t) => {
                                  t.captions.max_lines = v === 'one' ? 1 : 2
                                  t.captions.max_chars_per_line = v === 'one' ? 14 : 18
                                })
                              }
                            />
                          </Field>
                          <div className="grid gap-5 sm:grid-cols-2">
                            <ColorField label="Cor do texto" value={draft.captions.font_color} onChange={(v) => set((t) => void (t.captions.font_color = v))} />
                            {draft.captions.mode === 'word' && (
                              <ColorField label="Cor da palavra falada" value={draft.captions.highlight_color} onChange={(v) => set((t) => void (t.captions.highlight_color = v))} />
                            )}
                          </div>
                          <Toggle checked={draft.captions.box} onChange={(v) => set((t) => void (t.captions.box = v))} label="Faixa atrás do texto" hint="Ajuda a ler em vídeos muito claros ou agitados." />
                          <div className="grid gap-5 sm:grid-cols-2">
                            {draft.captions.box ? (
                              <ColorField label="Cor da faixa" value={draft.captions.box_color} onChange={(v) => set((t) => void (t.captions.box_color = v))} />
                            ) : (
                              <ColorField label="Cor do contorno" value={draft.captions.outline_color} onChange={(v) => set((t) => void (t.captions.outline_color = v))} />
                            )}
                            {draft.captions.box ? (
                              <Field label="Força da faixa">
                                <Slider
                                  value={Math.round(draft.captions.box_opacity * 100)}
                                  min={20}
                                  max={100}
                                  step={5}
                                  format={(v) => `${v}%`}
                                  onChange={(v) => set((t) => void (t.captions.box_opacity = v / 100))}
                                />
                              </Field>
                            ) : (
                              <Field label="Contorno">
                                <Slider value={draft.captions.outline_width} min={0} max={12} onChange={(v) => set((t) => void (t.captions.outline_width = v))} />
                              </Field>
                            )}
                          </div>
                          <Field label="Tamanho">
                            <Slider value={draft.captions.font_size} min={40} max={150} onChange={(v) => set((t) => void (t.captions.font_size = v))} />
                          </Field>
                          <Toggle checked={draft.captions.animation} onChange={(v) => set((t) => void (t.captions.animation = v))} label="Palavra “salta” ao aparecer" />
                          <Toggle checked={draft.captions.uppercase} onChange={(v) => set((t) => void (t.captions.uppercase = v))} label="TUDO EM MAIÚSCULAS" />
                        </div>
                      </details>
                    </>
                  )}
                </>
              )}

              {tab === 'textos' && (
                <>
                  {draft.layout !== 'ranking' && (
                    <>
                      <Toggle
                        checked={draft.hook.enabled}
                        onChange={(v) => set((t) => void (t.hook.enabled = v))}
                        label="Título de abertura"
                        hint="Um texto curto nos primeiros segundos para prender quem está passando os Shorts."
                      />
                      {draft.hook.enabled && (
                        <>
                          <Field label="Texto" hint="Deixe vazio para a IA escrever um título para cada corte. No Novo corte você também pode escrever.">
                            <Input
                              value={draft.hook.text}
                              placeholder="A IA escreve (ex.: QUEM DRIBLA MELHOR?)"
                              onChange={(e) =>
                                set((t) => {
                                  t.hook.text = e.target.value
                                  t.hook.auto = !e.target.value.trim()
                                })
                              }
                            />
                          </Field>
                          <div className="grid gap-5 sm:grid-cols-2">
                            <ColorField label="Cor do fundo" value={draft.hook.bg_color} onChange={(v) => set((t) => void (t.hook.bg_color = v))} />
                            <ColorField label="Cor do texto" value={draft.hook.color} onChange={(v) => set((t) => void (t.hook.color = v))} />
                          </div>
                          <Field label="Quanto tempo fica na tela">
                            <Slider value={draft.hook.duration} min={1} max={6} step={0.5} format={(v) => `${v}s`} onChange={(v) => set((t) => void (t.hook.duration = v))} />
                          </Field>
                        </>
                      )}
                    </>
                  )}
                  <Toggle
                    checked={draft.outro.enabled}
                    onChange={(v) => set((t) => void (t.outro.enabled = v))}
                    label="Pergunta no final"
                    hint="Chama comentários nos últimos segundos (ex.: “QUAL FOI MELHOR? COMENTA”)."
                  />
                  {draft.outro.enabled && (
                    <>
                      <Field label="Pergunta">
                        <Input value={draft.outro.text} onChange={(e) => set((t) => void (t.outro.text = e.target.value))} />
                      </Field>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <ColorField label="Cor do fundo" value={draft.outro.bg_color} onChange={(v) => set((t) => void (t.outro.bg_color = v))} />
                        <ColorField label="Cor do texto" value={draft.outro.color} onChange={(v) => set((t) => void (t.outro.color = v))} />
                      </div>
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
                  <Toggle
                    checked={draft.channel.enabled}
                    onChange={(v) => set((t) => void (t.channel.enabled = v))}
                    label="Mostrar o nome do canal"
                    hint="Os canais grandes usam o @ pequeno e discreto, sem fundo, para não competir com o vídeo."
                  />
                  {draft.channel.enabled && (
                    <>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="Seu @">
                          <Input value={draft.channel.text} placeholder="@meucanal" onChange={(e) => set((t) => void (t.channel.text = e.target.value))} />
                          <button
                            type="button"
                            disabled={applyingAt || !draft.channel.text.trim()}
                            className="mt-1.5 text-xs text-accent hover:underline disabled:opacity-50"
                            onClick={async () => {
                              const at = draft.channel.text.trim()
                              if (!(await confirmAction({ title: `Usar “${at}” em todos os estilos?`, text: 'Troca o @ de todos os seus estilos de uma vez.', ok: 'Usar em todos' })))
                                return
                              setApplyingAt(true)
                              try {
                                for (const t of templates) {
                                  if (t.name === draft.name) continue
                                  await api.saveTemplate(t.name, { ...t, channel: { ...t.channel, text: at, enabled: true } })
                                }
                                if (dirty || draft.channel.text !== original?.channel.text) await save()
                                await reloadTemplates()
                                toast(`Pronto: ${at} em todos os estilos`, 'ok')
                              } catch (e) {
                                toast((e as Error).message, 'error')
                              } finally {
                                setApplyingAt(false)
                              }
                            }}
                          >
                            Usar este @ em todos os meus estilos
                          </button>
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
          onCreate={(l, title) => {
            setPicking(false)
            create(blank(l, uniqueName(slugify(title) || 'estilo')))
          }}
        />
      )}
    </>
  )
}
