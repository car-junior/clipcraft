import { useEffect, useState, type DragEvent } from 'react'
import { ChevronDown, FileVideo, Link2, Sparkles, Upload, Wand2 } from 'lucide-react'
import { api, bridge, DEFAULT_OPTIONS, type JobOptions } from '../lib/api'
import { useStore } from '../lib/store'
import { Button, Card, Field, Input, PageHeader, Slider, TextArea, Toggle, cx } from '../components/ui'
import { TemplatePreview, formatLabel } from '../components/TemplatePreview'

const SUGGESTIONS = ['carros batendo', 'gols e quase-gols', 'momentos engraçados', 'reações exageradas', 'jogadas incríveis', 'quedas e tombos']

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <Card className="p-5 sm:p-6">
      <div className="mb-4 flex items-center gap-3">
        <span
          className={cx(
            'grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold',
            done ? 'bg-gradient-to-br from-accent to-accent-2 text-white' : 'bg-line text-muted'
          )}
        >
          {n}
        </span>
        <h2 className="text-lg font-semibold">{title}</h2>
      </div>
      {children}
    </Card>
  )
}

export function NewClipPage() {
  const { templates, go, toast, setFocusJob, health } = useStore()
  const [mode, setMode] = useState<'url' | 'file'>('url')
  const [url, setUrl] = useState('')
  const [file, setFile] = useState('')
  const [context, setContext] = useState('')
  const [template, setTemplate] = useState('')
  const [opts, setOpts] = useState<JobOptions>(DEFAULT_OPTIONS)
  const [advanced, setAdvanced] = useState(false)
  const [sending, setSending] = useState(false)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    if (!template && templates.length) setTemplate(templates[0].name)
  }, [templates, template])

  const source = mode === 'url' ? url.trim() : file
  const sourceOk = mode === 'url' ? /^https?:\/\/\S+$/.test(source) : !!file
  const contextOk = context.trim().length >= 2
  const ready = sourceOk && contextOk && !!template

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const f = e.dataTransfer.files[0]
    if (f) {
      setMode('file')
      setFile(bridge.pathForFile(f))
    }
  }

  const submit = async () => {
    setSending(true)
    try {
      const job = await api.createJob({ source, context: context.trim(), template, options: opts })
      toast('Corte enviado para a fila', 'ok')
      setFocusJob(job.id)
      go('queue')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSending(false)
    }
  }

  return (
    <div onDragOver={(e) => (e.preventDefault(), setDragging(true))} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
      <PageHeader
        title="Novo corte"
        subtitle="Diga de onde vem o vídeo, o que você quer encontrar e como o clipe deve ficar."
      />

      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <Step n={1} title="De onde vem o vídeo?" done={sourceOk}>
            <div className="mb-4 inline-flex rounded-xl border border-line bg-bg p-1">
              {(['url', 'file'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={cx(
                    'flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition',
                    mode === m ? 'bg-panel-2 text-white shadow' : 'text-muted hover:text-white'
                  )}
                >
                  {m === 'url' ? <Link2 className="size-4" /> : <FileVideo className="size-4" />}
                  {m === 'url' ? 'Link' : 'Arquivo do PC'}
                </button>
              ))}
            </div>
            {mode === 'url' ? (
              <Field label="Link do vídeo" hint="YouTube, Twitch (VOD), Kick, X e outros sites suportados pelo yt-dlp. Para live ao vivo use a aba Lives.">
                <Input placeholder="https://www.youtube.com/watch?v=..." value={url} onChange={(e) => setUrl(e.target.value)} />
              </Field>
            ) : (
              <button
                onClick={async () => {
                  const p = await bridge.openVideo()
                  if (p) setFile(p)
                }}
                className={cx(
                  'flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition',
                  dragging ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/60 hover:bg-panel-2'
                )}
              >
                <Upload className="size-7 text-accent" />
                {file ? (
                  <span className="break-all text-sm font-medium">{file}</span>
                ) : (
                  <>
                    <span className="text-sm font-medium">Clique para escolher ou arraste um vídeo aqui</span>
                    <span className="text-xs text-muted">mp4, mkv, mov, webm, ts…</span>
                  </>
                )}
              </button>
            )}
          </Step>

          <Step n={2} title="O que você quer tirar do vídeo?" done={contextOk}>
            <Field
              label="Descreva o momento"
              hint="Seja específico. A IA olha os frames (e o áudio) e só corta o que combinar com isso."
            >
              <TextArea
                rows={3}
                placeholder="Ex.: carros batendo ou capotando, de preferência com o impacto visível"
                value={context}
                onChange={(e) => setContext(e.target.value)}
              />
            </Field>
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => setContext(s)}
                  className="rounded-full border border-line px-3 py-1 text-xs text-muted transition hover:border-accent hover:text-white"
                >
                  <Sparkles className="mr-1 inline size-3" />
                  {s}
                </button>
              ))}
            </div>
          </Step>

          <Step n={3} title="Como o clipe deve ficar?" done={!!template}>
            {templates.length === 0 ? (
              <p className="text-sm text-muted">Nenhum template. Crie um na aba Templates.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {templates.map((t) => (
                  <button
                    key={t.name}
                    onClick={() => setTemplate(t.name)}
                    className={cx(
                      'rounded-xl border p-3 text-left transition',
                      template === t.name ? 'border-accent bg-accent/10 ring-2 ring-accent/30' : 'border-line hover:border-accent/50'
                    )}
                  >
                    <div className="mb-3 flex h-36 items-center justify-center">
                      <TemplatePreview t={t} className={t.output.width > t.output.height ? 'w-full' : 'h-36'} />
                    </div>
                    <div className="truncate text-sm font-medium">{t.name}</div>
                    <div className="text-xs text-muted">
                      {formatLabel(t)}
                      {t.captions.enabled && ' · legendas'}
                    </div>
                  </button>
                ))}
              </div>
            )}
            <button className="mt-3 text-sm text-accent hover:underline" onClick={() => go('templates')}>
              Criar ou editar templates →
            </button>
          </Step>

          <Card>
            <button onClick={() => setAdvanced(!advanced)} className="flex w-full items-center justify-between px-5 py-4 text-sm font-medium sm:px-6">
              Opções avançadas
              <ChevronDown className={cx('size-4 transition', advanced && 'rotate-180')} />
            </button>
            {advanced && (
              <div className="grid gap-5 border-t border-line px-5 py-5 sm:grid-cols-2 sm:px-6">
                <Field label="Quantos clipes no máximo">
                  <Slider value={opts.top_k} min={1} max={20} onChange={(v) => setOpts({ ...opts, top_k: v })} />
                </Field>
                <Field label="Nota mínima (0–10)" hint="Mais baixa = mais clipes, menos certeiros.">
                  <Slider value={opts.score_threshold} min={0} max={10} step={0.5} onChange={(v) => setOpts({ ...opts, score_threshold: v })} />
                </Field>
                <Field label="Olhar um frame a cada" hint="Menor = mais preciso, mais caro.">
                  <Slider value={opts.interval} min={0.5} max={10} step={0.5} format={(v) => `${v}s`} onChange={(v) => setOpts({ ...opts, interval: v })} />
                </Field>
                <Field label="Tamanho da janela analisada">
                  <Slider value={opts.window} min={4} max={60} step={1} format={(v) => `${v}s`} onChange={(v) => setOpts({ ...opts, window: v, stride: Math.min(opts.stride, v) })} />
                </Field>
                <Field label="Avanço entre janelas">
                  <Slider value={opts.stride} min={1} max={opts.window} step={1} format={(v) => `${v}s`} onChange={(v) => setOpts({ ...opts, stride: v })} />
                </Field>
                <div className="pt-6">
                  <Toggle
                    checked={opts.use_audio}
                    onChange={(v) => setOpts({ ...opts, use_audio: v })}
                    label="Usar o áudio na análise"
                    hint="Transcreve com Whisper e manda o texto junto com os frames."
                  />
                </div>
              </div>
            )}
          </Card>
        </div>

        {/* Resumo fixo ao lado em telas grandes */}
        <div className="xl:sticky xl:top-8 xl:self-start">
          <Card className="p-5 sm:p-6">
            <h3 className="mb-4 flex items-center gap-2 font-semibold">
              <Wand2 className="size-4 text-accent" /> Resumo
            </h3>
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-muted">Vídeo</dt>
                <dd className="break-all">{source || '—'}</dd>
              </div>
              <div>
                <dt className="text-muted">Procurar</dt>
                <dd>{context.trim() || '—'}</dd>
              </div>
              <div>
                <dt className="text-muted">Template</dt>
                <dd>{template || '—'}</dd>
              </div>
              <div>
                <dt className="text-muted">Até</dt>
                <dd>
                  {opts.top_k} clipe(s) com nota ≥ {opts.score_threshold}
                </dd>
              </div>
            </dl>
            <Button
              variant="primary"
              size="lg"
              className="mt-6 w-full"
              disabled={!ready || !health?.ready}
              loading={sending}
              icon={<Wand2 className="size-5" />}
              onClick={submit}
            >
              Gerar clipes
            </Button>
            {!health?.ready ? (
              <p className="mt-3 text-center text-xs text-amber-200">
                Antes, termine a{' '}
                <button className="underline" onClick={() => go('settings')}>
                  configuração
                </button>
                .
              </p>
            ) : (
              !ready && <p className="mt-3 text-center text-xs text-muted">Preencha os 3 passos para continuar.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
