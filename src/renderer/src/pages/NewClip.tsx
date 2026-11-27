import { useEffect, useState, type DragEvent, type ReactNode } from 'react'
import { AlertTriangle, ChevronDown, Eye, FileVideo, Link2, MessageSquareText, Mic, Music2, Sparkles, Upload, Wand2, X } from 'lucide-react'
import { api, bridge, DEFAULT_OPTIONS, frameUrl, type JobOptions } from '../lib/api'
import { useStore } from '../lib/store'
import { Button, Card, Field, Input, PageHeader, Slider, TextArea, Toggle, cx } from '../components/ui'
import { ShortPreview, layoutName } from '../components/TemplatePreview'

const SEARCH_MODES = [
  ['auto', 'Automático', 'A IA decide pelo seu pedido'],
  ['speech', 'Pelo que é falado', 'Lê a conversa: histórias, falas, podcasts'],
  ['visual', 'Pelo que aparece', 'Olha as imagens: batidas, gols, jogadas'],
  ['both', 'Os dois', 'Fala e imagem (mais lento)']
] as const

const SUGGESTIONS = ['carros batendo', 'andando de carro pela cidade', 'gols e quase-gols', 'momentos engraçados', 'reações exageradas', 'jogadas incríveis']

function Step({ n, title, done, children, aside }: { n: number; title: string; done: boolean; children: ReactNode; aside?: ReactNode }) {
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
        <h2 className="flex-1 text-lg font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </Card>
  )
}

/** Escolher um vídeo: link ou arquivo do PC (também aceita arrastar). */
function VideoInput({ label, value, onChange }: { label?: string; value: string; onChange(v: string): void }) {
  const [mode, setMode] = useState<'url' | 'file'>(value && !/^https?:/.test(value) ? 'file' : 'url')
  const [drag, setDrag] = useState(false)
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDrag(false)
    const f = e.dataTransfer.files[0]
    if (f) {
      setMode('file')
      onChange(bridge.pathForFile(f))
    }
  }
  return (
    <div onDragOver={(e) => (e.preventDefault(), setDrag(true))} onDragLeave={() => setDrag(false)} onDrop={onDrop}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {label && <span className="text-sm font-semibold">{label}</span>}
        <div className="inline-flex rounded-xl border border-line bg-bg p-1">
          {(['url', 'file'] as const).map((m) => (
            <button
              key={m}
              onClick={() => {
                setMode(m)
                onChange('')
              }}
              className={cx(
                'flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition',
                mode === m ? 'bg-panel-2 text-white shadow' : 'text-muted hover:text-white'
              )}
            >
              {m === 'url' ? <Link2 className="size-4" /> : <FileVideo className="size-4" />}
              {m === 'url' ? 'Link' : 'Arquivo do PC'}
            </button>
          ))}
        </div>
      </div>
      {mode === 'url' ? (
        <Input placeholder="https://www.youtube.com/watch?v=..." value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <button
          onClick={async () => {
            const p = await bridge.openVideo()
            if (p) onChange(p)
          }}
          className={cx(
            'flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-6 text-center transition',
            drag ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/60 hover:bg-panel-2'
          )}
        >
          <Upload className="size-6 text-accent" />
          {value ? (
            <span className="break-all text-sm font-medium">{value}</span>
          ) : (
            <span className="text-sm font-medium">Clique para escolher ou arraste o vídeo aqui</span>
          )}
        </button>
      )}
    </div>
  )
}

const okSource = (s: string) => /^https?:\/\/\S+$/.test(s.trim()) || (!!s && !/^https?:/.test(s))

export function NewClipPage() {
  const { templates, go, toast, setFocusJob, health, setup } = useStore()
  const [searchMode, setSearchMode] = useState<'auto' | 'speech' | 'visual' | 'both'>('auto')
  const [template, setTemplate] = useState('')
  const [source, setSource] = useState('')
  const [second, setSecond] = useState('')
  const [topLabel, setTopLabel] = useState('')
  const [bottomLabel, setBottomLabel] = useState('')
  const [context, setContext] = useState('')
  const [opts, setOpts] = useState<JobOptions>(DEFAULT_OPTIONS)
  const [music, setMusic] = useState('')
  const [musicVol, setMusicVol] = useState(15)
  const [narrMode, setNarrMode] = useState<'ai' | 'fixed'>('ai')
  const [narrText, setNarrText] = useState('')
  const [advanced, setAdvanced] = useState(false)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!template && templates.length) setTemplate(templates[0].name)
  }, [templates, template])

  const tpl = templates.find((t) => t.name === template)
  const comparison = tpl?.layout === 'comparison'
  const sourceOk = okSource(source) && (!comparison || okSource(second))
  const contextOk = context.trim().length >= 2
  const narrOk = !tpl?.narration.enabled || narrMode === 'ai' || narrText.trim().length > 3
  const ready = !!tpl && sourceOk && contextOk && narrOk

  const submit = async () => {
    setSending(true)
    try {
      const job = await api.createJob({
        source: source.trim(),
        context: context.trim(),
        template,
        options: {
          ...opts,
          second_source: comparison ? second.trim() : '',
          top_label: comparison ? topLabel.trim() : '',
          bottom_label: comparison ? bottomLabel.trim() : '',
          music_path: music,
          music_volume: musicVol / 100,
          narration_mode: narrMode,
          narration_text: narrText.trim(),
          search_mode: searchMode
        }
      })
      toast('Corte enviado para a fila', 'ok')
      setFocusJob(job.id)
      go('queue')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSending(false)
    }
  }

  const localFrame = (p: string) => (p && !/^https?:/.test(p) ? frameUrl(p) : null)

  return (
    <div>
      <PageHeader title="Novo corte" subtitle="Escolha como o Short vai ficar, mande o vídeo e diga o que a IA deve procurar." />

      <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          <Step
            n={1}
            title="Como o Short vai ficar?"
            done={!!tpl}
            aside={
              <button className="text-sm text-accent hover:underline" onClick={() => go('templates')}>
                Criar / editar templates
              </button>
            }
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {templates.map((t) => (
                <button
                  key={t.name}
                  onClick={() => setTemplate(t.name)}
                  className={cx(
                    'flex flex-col items-center gap-2 rounded-xl border p-3 transition',
                    template === t.name ? 'border-accent bg-accent/10 ring-2 ring-accent/30' : 'border-line hover:border-accent/50'
                  )}
                >
                  <ShortPreview t={t} className="w-24" sample={t.sample_video ? frameUrl(t.sample_video) : null} />
                  <span className="w-full truncate text-center text-sm font-medium">{t.name}</span>
                  <span className="-mt-1.5 text-[11px] text-muted">
                    {layoutName(t.layout)}
                    {t.narration.enabled && ' · voz'}
                  </span>
                </button>
              ))}
            </div>
          </Step>

          <Step n={2} title={comparison ? 'Quais vídeos vamos comparar?' : 'De onde vem o vídeo?'} done={sourceOk}>
            {comparison ? (
              <div className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Nome em cima" hint="Aparece na etiqueta do vídeo de cima">
                    <Input placeholder={tpl?.labels.top_text || 'Vídeo 1'} value={topLabel} onChange={(e) => setTopLabel(e.target.value)} />
                  </Field>
                  <Field label="Nome embaixo" hint="Aparece na etiqueta do vídeo de baixo">
                    <Input placeholder={tpl?.labels.bottom_text || 'Vídeo 2'} value={bottomLabel} onChange={(e) => setBottomLabel(e.target.value)} />
                  </Field>
                </div>
                <VideoInput label={`Em cima: ${topLabel || tpl?.labels.top_text || 'vídeo 1'}`} value={source} onChange={setSource} />
                <div className="border-t border-line" />
                <VideoInput label={`Embaixo: ${bottomLabel || tpl?.labels.bottom_text || 'vídeo 2'}`} value={second} onChange={setSecond} />
              </div>
            ) : (
              <VideoInput value={source} onChange={setSource} />
            )}
            <p className="mt-3 text-xs text-muted">
              Links do YouTube, Twitch (VOD), Kick, X e outros sites. Para gravar uma live ao vivo, use a aba Lives.
            </p>
          </Step>

          <Step n={3} title="O que a IA deve procurar?" done={contextOk}>
            <TextArea
              rows={3}
              placeholder={comparison ? 'Ex.: andando de carro pela cidade' : 'Ex.: carros batendo ou capotando, com o impacto visível'}
              value={context}
              onChange={(e) => setContext(e.target.value)}
            />
            <p className="mt-2 text-xs text-muted">
              {comparison
                ? 'A IA procura isso nos dois vídeos e coloca os melhores momentos lado a lado (um em cima, outro embaixo).'
                : 'Descreva o MOMENTO, não o pedido. Bom: “ele conta como aconteceu o acidente e viu o dedo caído”. Fraco: “quero o clipe da parte do dedo”.'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => setContext(s)} className="rounded-full border border-line px-3 py-1 text-xs text-muted transition hover:border-accent hover:text-white">
                  <Sparkles className="mr-1 inline size-3" />
                  {s}
                </button>
              ))}
            </div>

            <div className="mt-5">
              <div className="mb-2 text-sm font-semibold">Como a IA deve procurar?</div>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {SEARCH_MODES.map(([v, l, h]) => (
                  <button
                    key={v}
                    onClick={() => setSearchMode(v)}
                    className={cx(
                      'rounded-xl border px-3 py-2.5 text-left text-sm transition',
                      searchMode === v ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'
                    )}
                  >
                    <span className="flex items-center gap-1.5 font-medium">
                      {v === 'speech' ? <MessageSquareText className="size-4" /> : v === 'visual' ? <Eye className="size-4" /> : <Sparkles className="size-4" />}
                      {l}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted">{h}</span>
                  </button>
                ))}
              </div>
            </div>
          </Step>

          <Step n={4} title="Extras (opcional)" done={!!music || !!tpl?.narration.enabled}>
            <div className="space-y-5">
              <div>
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <Music2 className="size-4 text-accent" /> Música de fundo
                </div>
                {music ? (
                  <div className="space-y-3 rounded-xl border border-line p-3">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 truncate" title={music}>
                        {music.split(/[\\/]/).pop()}
                      </span>
                      <button onClick={() => setMusic('')} className="text-muted hover:text-red-300" title="Tirar a música">
                        <X className="size-4" />
                      </button>
                    </div>
                    <Field label="Volume da música" hint="A música repete até o fim do Short e some suavemente no final.">
                      <Slider value={musicVol} min={2} max={60} format={(v) => `${v}%`} onChange={setMusicVol} />
                    </Field>
                  </div>
                ) : (
                  <Button
                    icon={<Music2 className="size-4" />}
                    onClick={async () => {
                      const p = await bridge.openAudio()
                      if (p) setMusic(p)
                    }}
                  >
                    Escolher música (mp3, wav…)
                  </Button>
                )}
              </div>

              {tpl?.narration.enabled ? (
                <div>
                  <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                    <Mic className="size-4 text-accent" /> Narração
                  </div>
                  <div className="mb-3 grid grid-cols-2 gap-2">
                    {(
                      [
                        ['ai', 'A IA escreve', 'Olha cada clipe e cria a fala'],
                        ['fixed', 'Eu escrevo', 'O mesmo texto em todos os clipes']
                      ] as const
                    ).map(([v, l, h]) => (
                      <button
                        key={v}
                        onClick={() => setNarrMode(v)}
                        className={cx('rounded-xl border px-3 py-2.5 text-left text-sm', narrMode === v ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50')}
                      >
                        <span className="block font-medium">{l}</span>
                        <span className="block text-xs text-muted">{h}</span>
                      </button>
                    ))}
                  </div>
                  {narrMode === 'fixed' && (
                    <TextArea rows={3} placeholder="O que a voz vai falar…" value={narrText} onChange={(e) => setNarrText(e.target.value)} />
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted">
                  Quer uma voz narrando? Ligue a narração no template (aba Narração em{' '}
                  <button className="underline" onClick={() => go('templates')}>
                    Templates
                  </button>
                  ).
                </p>
              )}
            </div>
          </Step>

          <Card>
            <button onClick={() => setAdvanced(!advanced)} className="flex w-full items-center justify-between px-5 py-4 text-sm font-medium sm:px-6">
              Opções avançadas
              <ChevronDown className={cx('size-4 transition', advanced && 'rotate-180')} />
            </button>
            {advanced && (
              <div className="grid gap-5 border-t border-line px-5 py-5 sm:grid-cols-2 sm:px-6">
                <Field label="Quantos Shorts no máximo">
                  <Slider value={opts.top_k} min={1} max={20} onChange={(v) => setOpts({ ...opts, top_k: v })} />
                </Field>
                <Field label="Nota mínima (0–10)" hint="Mais baixa = mais clipes, menos certeiros.">
                  <Slider value={opts.score_threshold} min={0} max={10} step={0.5} onChange={(v) => setOpts({ ...opts, score_threshold: v })} />
                </Field>
                <Field label="Olhar um frame a cada" hint="Menor = mais preciso e mais lento.">
                  <Slider value={opts.interval} min={0.5} max={10} step={0.5} format={(v) => `${v}s`} onChange={(v) => setOpts({ ...opts, interval: v })} />
                </Field>
                <div className="pt-6">
                  <Toggle checked={opts.use_audio} onChange={(v) => setOpts({ ...opts, use_audio: v })} label="Usar o áudio na análise" hint="Transcreve com Whisper e manda o texto junto com os frames." />
                </div>
              </div>
            )}
          </Card>
        </div>

        {/* Prévia + gerar */}
        <div className="xl:sticky xl:top-8 xl:self-start">
          <Card className="p-5">
            {tpl && (
              <ShortPreview
                t={tpl}
                sample={localFrame(source) ?? (tpl.sample_video ? frameUrl(tpl.sample_video) : null)}
                secondSample={localFrame(second)}
                className="mx-auto mb-5 w-[200px]"
                badges
                music={!!music}
              />
            )}
            <dl className="space-y-2 text-sm">
              <div className="flex gap-2">
                <dt className="w-20 shrink-0 text-muted">Estilo</dt>
                <dd className="min-w-0 truncate">{tpl ? `${tpl.name} (${layoutName(tpl.layout)})` : '—'}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-20 shrink-0 text-muted">Procurar</dt>
                <dd className="min-w-0">{context.trim() || '—'}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-20 shrink-0 text-muted">Busca</dt>
                <dd>{SEARCH_MODES.find((m) => m[0] === searchMode)?.[1]}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-20 shrink-0 text-muted">Shorts</dt>
                <dd>
                  até {opts.top_k}, nota ≥ {opts.score_threshold}
                </dd>
              </div>
            </dl>
            {setup && /:2b|moondream/.test(setup.vision.selected) && (
              <p className="mt-4 flex gap-2 rounded-lg bg-amber-500/10 p-2.5 text-xs text-amber-200">
                <AlertTriangle className="size-4 shrink-0" />
                <span>
                  Você está usando o modelo leve ({setup.vision.selected}), que erra mais. Para cortes certeiros, baixe o Qwen3-VL 8B em{' '}
                  <button className="underline" onClick={() => go('settings')}>
                    Configurar
                  </button>
                  .
                </span>
              </p>
            )}
            <Button
              variant="primary"
              size="lg"
              className="mt-5 w-full"
              disabled={!ready || !health?.ready}
              loading={sending}
              icon={<Wand2 className="size-5" />}
              onClick={submit}
            >
              Gerar Shorts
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
              !ready && <p className="mt-3 text-center text-xs text-muted">Complete os passos 1, 2 e 3.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
