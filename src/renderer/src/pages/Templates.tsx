import { useEffect, useState } from 'react'
import { Copy, LayoutTemplate, Plus, Save, Trash2, X } from 'lucide-react'
import { api, type Overlay, type Template } from '../lib/api'
import { useStore } from '../lib/store'
import { Button, Card, Field, Input, PageHeader, Select, Slider, Toggle, cx } from '../components/ui'
import { TemplatePreview, formatLabel } from '../components/TemplatePreview'

const FORMATS = [
  { label: '9:16 Shorts/Reels/TikTok', w: 1080, h: 1920 },
  { label: '4:5 Feed', w: 1080, h: 1350 },
  { label: '1:1 Quadrado', w: 1080, h: 1080 },
  { label: '16:9 Horizontal', w: 1920, h: 1080 }
]

const OVERLAY_POS: Record<string, { x: string; y: string }> = {
  'Topo esquerda': { x: '40', y: '40' },
  'Topo centro': { x: '(w-text_w)/2', y: '60' },
  'Topo direita': { x: 'w-text_w-40', y: '40' },
  'Base centro': { x: '(w-text_w)/2', y: 'h-text_h-60' }
}

function blank(name: string): Template {
  return {
    name,
    description: '',
    output: { width: 1080, height: 1920, fps: 30, video_codec: 'libx264', video_bitrate: null, audio_codec: 'aac', preset: 'fast', crf: 23 },
    captions: {
      enabled: true,
      mode: 'word',
      font_file: null,
      font_size: 72,
      font_color: '#FFFFFF',
      outline_color: '#000000',
      outline_width: 5,
      highlight_color: '#FACC15',
      position: 'bottom',
      max_chars_per_line: 20,
      max_lines: 2,
      uppercase: true,
      active_scale: 1.15
    },
    overlays: [],
    extra_filters: [],
    fit_with_padding: false,
    min_clip_duration: 8,
    max_clip_duration: 45,
    whisper_model: 'base',
    whisper_language: null
  }
}

function posName(o: Overlay): string {
  return Object.entries(OVERLAY_POS).find(([, p]) => p.x === o.x && p.y === o.y)?.[0] ?? 'Personalizado'
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-4 border-t border-line pt-5 first:border-0 first:pt-0">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{title}</h3>
      {children}
    </div>
  )
}

function ColorInput({ value, onChange }: { value: string; onChange(v: string): void }) {
  const hex = /^#[0-9a-f]{6}$/i.test(value) ? value : value === 'white' ? '#ffffff' : value === 'black' ? '#000000' : value === 'yellow' ? '#ffff00' : '#ffffff'
  return (
    <div className="flex items-center gap-2">
      <input type="color" value={hex} onChange={(e) => onChange(e.target.value)} className="h-10 w-12 cursor-pointer rounded-lg border border-line bg-bg" />
      <Input value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

export function TemplatesPage() {
  const { templates, reloadTemplates, toast } = useStore()
  const [sel, setSel] = useState<string | null>(null)
  const [draft, setDraft] = useState<Template | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!sel && templates.length) setSel(templates[0].name)
  }, [templates, sel])

  useEffect(() => {
    const t = templates.find((x) => x.name === sel)
    if (t) setDraft(structuredClone(t))
  }, [sel, templates])

  const dirty = draft && JSON.stringify(draft) !== JSON.stringify(templates.find((t) => t.name === sel))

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
      await api.saveTemplate(sel && templates.some((t) => t.name === sel) ? sel : draft.name, draft)
      await reloadTemplates()
      setSel(draft.name)
      toast('Template salvo', 'ok')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const create = async (base?: Template) => {
    let i = 1
    let name = base ? `${base.name}_copia` : 'novo_template'
    while (templates.some((t) => t.name === name)) name = `${base ? base.name + '_copia' : 'novo_template'}_${++i}`
    const t = base ? { ...structuredClone(base), name } : blank(name)
    try {
      await api.saveTemplate(name, t)
      await reloadTemplates()
      setSel(name)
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

  return (
    <>
      <PageHeader
        title="Templates"
        subtitle="O template decide como o clipe sai: formato, enquadramento, legendas e textos fixos."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => create()}>
            Novo template
          </Button>
        }
      />

      {/* Lista de templates (rolagem horizontal) */}
      <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
        {templates.map((t) => (
          <button
            key={t.name}
            onClick={() => setSel(t.name)}
            className={cx(
              'flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm transition',
              sel === t.name ? 'border-accent bg-accent/10 text-white' : 'border-line text-muted hover:text-white'
            )}
          >
            <LayoutTemplate className="size-4" /> {t.name}
            <span className="text-xs text-muted">{formatLabel(t)}</span>
          </button>
        ))}
      </div>

      {draft && (
        <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
          <Card className="space-y-6 p-5 sm:p-6">
            <Section title="Geral">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Nome" hint="Letras, números, - e _">
                  <Input value={draft.name} onChange={(e) => set((t) => void (t.name = e.target.value.replace(/[^\w-]/g, '_')))} />
                </Field>
                <Field label="Descrição">
                  <Input value={draft.description} onChange={(e) => set((t) => void (t.description = e.target.value))} />
                </Field>
              </div>
            </Section>

            <Section title="Formato e enquadramento">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {FORMATS.map((f) => (
                  <button
                    key={f.label}
                    onClick={() => set((t) => ((t.output.width = f.w), (t.output.height = f.h), void 0))}
                    className={cx(
                      'rounded-xl border px-3 py-2.5 text-left text-sm transition',
                      draft.output.width === f.w && draft.output.height === f.h ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'
                    )}
                  >
                    {f.label}
                    <div className="text-xs text-muted">
                      {f.w}×{f.h}
                    </div>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  [false, 'Preencher a tela', 'Corta as laterais e o vídeo ocupa tudo'],
                  [true, 'Mostrar tudo', 'Mantém o vídeo inteiro com barras pretas']
                ].map(([v, l, h]) => (
                  <button
                    key={String(v)}
                    onClick={() => set((t) => void (t.fit_with_padding = v as boolean))}
                    className={cx(
                      'rounded-xl border p-3 text-left transition',
                      draft.fit_with_padding === v ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'
                    )}
                  >
                    <div className="text-sm font-medium">{l as string}</div>
                    <div className="text-xs text-muted">{h as string}</div>
                  </button>
                ))}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Duração mínima do clipe">
                  <Slider value={draft.min_clip_duration} min={2} max={60} format={(v) => `${v}s`} onChange={(v) => set((t) => void (t.min_clip_duration = Math.min(v, t.max_clip_duration)))} />
                </Field>
                <Field label="Duração máxima do clipe">
                  <Slider value={draft.max_clip_duration} min={5} max={180} format={(v) => `${v}s`} onChange={(v) => set((t) => void (t.max_clip_duration = Math.max(v, t.min_clip_duration)))} />
                </Field>
                <Field label="Qualidade" hint="Menor = melhor qualidade e arquivo maior.">
                  <Slider value={draft.output.crf} min={16} max={32} format={(v) => `CRF ${v}`} onChange={(v) => set((t) => void (t.output.crf = v))} />
                </Field>
                <Field label="Quadros por segundo">
                  <Select value={draft.output.fps} onChange={(e) => set((t) => void (t.output.fps = Number(e.target.value)))}>
                    {[24, 30, 60].map((f) => (
                      <option key={f} value={f}>
                        {f} fps
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </Section>

            <Section title="Legendas">
              <Toggle
                checked={draft.captions.enabled}
                onChange={(v) => set((t) => void (t.captions.enabled = v))}
                label="Legendas automáticas"
                hint="Transcreve a fala com Whisper e queima a legenda no vídeo."
              />
              {draft.captions.enabled && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Estilo">
                    <Select value={draft.captions.mode} onChange={(e) => set((t) => void (t.captions.mode = e.target.value as 'line' | 'word'))}>
                      <option value="word">Palavra por palavra (destaque)</option>
                      <option value="line">Linha inteira</option>
                    </Select>
                  </Field>
                  <Field label="Posição">
                    <Select value={draft.captions.position} onChange={(e) => set((t) => void (t.captions.position = e.target.value as 'top'))}>
                      <option value="bottom">Embaixo</option>
                      <option value="center">Centro</option>
                      <option value="top">Em cima</option>
                    </Select>
                  </Field>
                  <Field label="Tamanho da fonte">
                    <Slider value={draft.captions.font_size} min={24} max={140} onChange={(v) => set((t) => void (t.captions.font_size = v))} />
                  </Field>
                  <Field label="Contorno">
                    <Slider value={draft.captions.outline_width} min={0} max={12} onChange={(v) => set((t) => void (t.captions.outline_width = v))} />
                  </Field>
                  <Field label="Cor do texto">
                    <ColorInput value={draft.captions.font_color} onChange={(v) => set((t) => void (t.captions.font_color = v))} />
                  </Field>
                  <Field label="Cor de destaque">
                    <ColorInput value={draft.captions.highlight_color} onChange={(v) => set((t) => void (t.captions.highlight_color = v))} />
                  </Field>
                  <Field label="Cor do contorno">
                    <ColorInput value={draft.captions.outline_color} onChange={(v) => set((t) => void (t.captions.outline_color = v))} />
                  </Field>
                  <Field label="Letras por linha">
                    <Slider value={draft.captions.max_chars_per_line} min={8} max={40} onChange={(v) => set((t) => void (t.captions.max_chars_per_line = v))} />
                  </Field>
                  <Toggle checked={draft.captions.uppercase} onChange={(v) => set((t) => void (t.captions.uppercase = v))} label="TUDO EM MAIÚSCULAS" />
                  <Field label="Idioma da fala">
                    <Select value={draft.whisper_language ?? ''} onChange={(e) => set((t) => void (t.whisper_language = e.target.value || null))}>
                      <option value="">Detectar sozinho</option>
                      <option value="pt">Português</option>
                      <option value="en">Inglês</option>
                      <option value="es">Espanhol</option>
                    </Select>
                  </Field>
                </div>
              )}
            </Section>

            <Section title="Textos fixos (marca d’água, @ do canal)">
              {draft.overlays.map((o, i) => (
                <div key={i} className="flex flex-wrap items-end gap-2">
                  <Field label="Texto" className="min-w-40 flex-1">
                    <Input value={o.text ?? ''} onChange={(e) => set((t) => void (t.overlays[i].text = e.target.value))} />
                  </Field>
                  <Field label="Posição" className="w-44">
                    <Select
                      value={posName(o)}
                      onChange={(e) => {
                        const p = OVERLAY_POS[e.target.value]
                        if (p) set((t) => ((t.overlays[i].x = p.x), (t.overlays[i].y = p.y), void 0))
                      }}
                    >
                      {Object.keys(OVERLAY_POS).map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                      {posName(o) === 'Personalizado' && <option>Personalizado</option>}
                    </Select>
                  </Field>
                  <Button variant="ghost" icon={<X className="size-4" />} onClick={() => set((t) => void t.overlays.splice(i, 1))} />
                </div>
              ))}
              <Button
                size="sm"
                icon={<Plus className="size-4" />}
                onClick={() => set((t) => void t.overlays.push({ type: 'text', text: '@seu_canal', image_path: null, x: 'w-text_w-40', y: '40', start: 0, end: null }))}
              >
                Adicionar texto
              </Button>
            </Section>

            <Section title="Avançado (ffmpeg)">
              <Field label="Filtros extras" hint="Um filtro -vf por linha, aplicados no final. Ex.: eq=saturation=1.3">
                <textarea
                  rows={3}
                  value={draft.extra_filters.join('\n')}
                  onChange={(e) => set((t) => void (t.extra_filters = e.target.value.split('\n').filter((l) => l.trim())))}
                  className="w-full rounded-xl border border-line bg-bg p-3 font-mono text-xs outline-none focus:border-accent"
                />
              </Field>
            </Section>
          </Card>

          <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
            <Card className="p-5">
              <h3 className="mb-4 text-sm font-semibold text-muted">Pré-visualização</h3>
              <div className="flex h-[420px] items-center justify-center">
                <TemplatePreview t={draft} className="max-h-[420px] w-full max-w-[260px]" />
              </div>
            </Card>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" className="flex-1" disabled={!dirty} loading={saving} icon={<Save className="size-4" />} onClick={save}>
                {dirty ? 'Salvar' : 'Salvo'}
              </Button>
              <Button icon={<Copy className="size-4" />} title="Duplicar" onClick={() => create(draft)} />
              <Button variant="danger" icon={<Trash2 className="size-4" />} title="Apagar" onClick={remove} />
            </div>
          </div>
        </div>
      )}
    </>
  )
}
