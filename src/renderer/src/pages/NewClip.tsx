import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { AlertTriangle, Check, ChevronDown, ClipboardPaste, Eye, FileVideo, Link2, Loader2, MessageSquareText, Mic, Music2, SlidersHorizontal, Sparkles, Upload, Wand2, X } from 'lucide-react'
import { api, bridge, DEFAULT_OPTIONS, frameUrl, type EditPlan, type JobOptions, type Layout } from '../lib/api'
import { useStore } from '../lib/store'
import { Button, Card, Field, Input, PageHeader, Segmented, Slider, TextArea, Toggle, cx } from '../components/ui'
import { ShortPreview, layoutName, prettyName } from '../components/TemplatePreview'

const SEARCH_MODES = [
  ['auto', 'Automática (recomendado)', 'A IA decide pelo seu pedido'],
  ['speech', 'Pelo que é falado', 'Histórias, falas, podcasts'],
  ['visual', 'Pelo que aparece', 'Batidas, gols, jogadas'],
  ['both', 'Os dois', 'Fala e imagem (mais lento)']
] as const

const USE: Record<Layout, string> = {
  fullscreen: 'Um vídeo ocupando tudo',
  stream_gameplay: 'Câmera em cima, jogo embaixo',
  comparison: 'Precisa de 2 vídeos',
  ranking: 'Top 5 num vídeo só'
}

const SUGGESTIONS: Record<Layout, string[]> = {
  fullscreen: ['carros batendo', 'gols e quase-gols', 'momentos engraçados', 'jogadas incríveis'],
  stream_gameplay: ['o streamer gritando ou rindo muito', 'reação exagerada', 'uma história engraçada', 'uma opinião polêmica'],
  comparison: ['andando de carro pela cidade', 'dribles parecidos', 'explosões', 'gráficos da água'],
  ranking: ['os dribles mais bonitos', 'as batidas mais fortes', 'os sustos mais engraçados', 'as jogadas mais difíceis']
}

const EXAMPLES: Record<Layout, [string, string]> = {
  fullscreen: ['carro capotando depois de bater', 'faz um corte legal'],
  stream_gameplay: ['ele grita quando é atropelado no jogo', 'pega a parte boa da live'],
  comparison: ['jogador driblando um adversário', 'compara os dois e vê quem é melhor'],
  ranking: ['jogador driblando um adversário de forma humilhante', 'faz um top 5']
}

const LAST_TPL = 'clipcraft.lastTemplate'

const INSTRUCTION_EXAMPLES: Record<Layout, string[]> = {
  comparison: [
    'Primeiro o vídeo de cima toca e o de baixo fica parado; depois o de baixo toca e o de cima fica parado',
    'Os dois em câmera lenta, com o som dos dois vídeos',
    'Congela a última imagem por 2 segundos no final'
  ],
  fullscreen: ['Em câmera lenta', 'Sem o som original', 'Congela a última imagem por 2 segundos no final'],
  stream_gameplay: ['Congela a última imagem por 2 segundos no final', 'Um pouco acelerado'],
  ranking: ['Cada momento em câmera lenta', 'Sem o som original']
}

function Step({ id, n, title, done, children, aside }: { id: string; n: number; title: string; done: boolean; children: ReactNode; aside?: ReactNode }) {
  return (
    <Card className="scroll-mt-6 p-5 sm:p-6">
      <div id={id} className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span
          className={cx(
            'grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold',
            done ? 'bg-gradient-to-br from-[#7c3aed] to-[#c026d3] text-white' : 'bg-line text-muted'
          )}
          aria-label={done ? 'Passo concluído' : `Passo ${n}`}
        >
          {done ? <Check className="size-4" /> : n}
        </span>
        <h2 className="min-w-0 flex-1 text-lg font-semibold">{title}</h2>
        {aside && <div className="basis-full pl-11 sm:basis-auto sm:pl-0">{aside}</div>}
      </div>
      {children}
    </Card>
  )
}

/** Link digitado → link completo (aceita "youtube.com/..." sem https). */
function normalizeUrl(v: string): string {
  const t = v.trim()
  if (/^(www\.|m\.)?(youtube\.com|youtu\.be|twitch\.tv|kick\.com|x\.com|twitter\.com|tiktok\.com|instagram\.com)\//i.test(t)) return `https://${t}`
  return t
}
function youtubeId(url: string): string | null {
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/)
  return m ? m[1] : null
}
function linkProblem(v: string): string | null {
  const t = v.trim()
  if (!t || !/^https?:|^(www\.)?[a-z0-9-]+\.[a-z]/i.test(t)) return null
  if (/youtube\.com\/results\?/.test(t)) return 'Esse é o link de uma pesquisa. Abra um vídeo e copie o link dele.'
  if (!/^https?:\/\/\S+\.\S+/.test(t)) return 'Esse link está incompleto. Ele começa com https://'
  return null
}
const isUrl = (s: string) => /^https?:\/\/\S+\.\S+/.test(s.trim())
const okSource = (s: string) => (isUrl(s) && !linkProblem(s)) || (!!s.trim() && !/^https?:|^www\./.test(s.trim()) && /[\\/]/.test(s))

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
  const problem = mode === 'url' ? linkProblem(value) : null
  const yt = mode === 'url' && !problem ? youtubeId(value) : null
  return (
    <div onDragOver={(e) => (e.preventDefault(), setDrag(true))} onDragLeave={() => setDrag(false)} onDrop={onDrop}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {label && <span className="text-sm font-semibold">{label}</span>}
        <Segmented
          value={mode}
          options={[
            [
              'url',
              <span key="u" className="flex items-center gap-1.5">
                <Link2 className="size-4" /> Link
              </span>
            ],
            [
              'file',
              <span key="f" className="flex items-center gap-1.5">
                <FileVideo className="size-4" /> Arquivo do PC
              </span>
            ]
          ]}
          onChange={(m) => {
            setMode(m)
            onChange('')
          }}
        />
      </div>
      {mode === 'url' ? (
        <>
          <div className="flex gap-2">
            <Input
              aria-label="Link do vídeo"
              placeholder="Cole aqui o link (YouTube, Twitch, Kick, X…)"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onBlur={() => value && onChange(normalizeUrl(value))}
            />
            <Button
              type="button"
              icon={<ClipboardPaste className="size-4" />}
              onClick={async () => {
                try {
                  const t = await navigator.clipboard.readText()
                  if (t) onChange(normalizeUrl(t))
                } catch {
                  /* sem acesso à área de transferência */
                }
              }}
            >
              Colar
            </Button>
          </div>
          {problem && (
            <p className="mt-2 flex items-center gap-1.5 text-sm text-amber-200">
              <AlertTriangle className="size-4 shrink-0" /> {problem}
            </p>
          )}
          {yt && (
            <div className="mt-3 flex items-center gap-3 rounded-xl border border-line bg-panel-2/60 p-2">
              <img src={`https://i.ytimg.com/vi/${yt}/mqdefault.jpg`} alt="" className="h-14 w-24 shrink-0 rounded-md object-cover" />
              <span className="text-sm text-muted">
                <span className="flex items-center gap-1 text-emerald-300">
                  <Check className="size-4" /> Vídeo do YouTube
                </span>
                O app baixa sozinho quando você gerar.
              </span>
            </div>
          )}
        </>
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
            <span className="break-all text-sm font-medium">{value.split(/[\\/]/).pop()}</span>
          ) : (
            <span className="text-sm font-medium">Clique para escolher ou arraste o vídeo aqui</span>
          )}
        </button>
      )}
    </div>
  )
}

export function NewClipPage() {
  const { templates, go, toast, setFocusJob, health, setup, draft, clearDraft, reloadTemplates } = useStore()
  const [searchMode, setSearchMode] = useState<'auto' | 'speech' | 'visual' | 'both'>('auto')
  const [showSearch, setShowSearch] = useState(false)
  const [template, setTemplate] = useState('')
  const [source, setSource] = useState('')
  const [second, setSecond] = useState('')
  const [topLabel, setTopLabel] = useState('')
  const [bottomLabel, setBottomLabel] = useState('')
  const [context, setContext] = useState('')
  const [titleText, setTitleText] = useState('')
  const [rankCount, setRankCount] = useState(5)
  const [opts, setOpts] = useState<JobOptions>(DEFAULT_OPTIONS)
  const [music, setMusic] = useState('')
  const [musicVol, setMusicVol] = useState(15)
  const [narrMode, setNarrMode] = useState<'ai' | 'fixed'>('ai')
  const [narrText, setNarrText] = useState('')
  const [advanced, setAdvanced] = useState(false)
  const [sending, setSending] = useState(false)
  const [myAt, setMyAt] = useState('')
  const [instruction, setInstruction] = useState('')
  const [plan, setPlan] = useState<EditPlan | null>(null)
  const [checking, setChecking] = useState(false)
  const checkedFor = useRef('')
  const ctxRef = useRef<HTMLTextAreaElement>(null)

  // Estilo inicial: o último usado; sem histórico, o primeiro de tela cheia
  useEffect(() => {
    if (template || !templates.length) return
    const last = localStorage.getItem(LAST_TPL)
    const pick = templates.find((t) => t.name === last) ?? templates.find((t) => t.layout === 'fullscreen') ?? templates[0]
    setTemplate(pick.name)
  }, [templates, template])

  // "Editar e tentar de novo" vindo de Meus cortes
  useEffect(() => {
    if (!draft) return
    setTemplate(draft.template)
    setSource(draft.source)
    setContext(draft.context)
    const o = draft.options
    setSecond(o.second_source ?? '')
    setTopLabel(o.top_label ?? '')
    setBottomLabel(o.bottom_label ?? '')
    setTitleText(o.title_text ?? '')
    setInstruction(o.instruction ?? '')
    setMusic(o.music_path ?? '')
    if (o.music_volume) setMusicVol(Math.round(o.music_volume * 100))
    if (o.search_mode) setSearchMode(o.search_mode)
    if (o.narration_mode) setNarrMode(o.narration_mode)
    setNarrText(o.narration_text ?? '')
    setOpts({ ...DEFAULT_OPTIONS, ...o })
    if (o.top_k) setRankCount(o.top_k)
    clearDraft()
  }, [draft, clearDraft])

  const tpl = templates.find((t) => t.name === template)
  const layout: Layout = tpl?.layout ?? 'fullscreen'
  const comparison = layout === 'comparison'
  const stream = layout === 'stream_gameplay'
  const ranking = layout === 'ranking'
  const showTitle = ranking || !!tpl?.hook.enabled
  const contextOk = context.trim().length >= 2
  const narrOk = !tpl?.narration.enabled || narrMode === 'ai' || narrText.trim().length > 3

  // O que falta, na ordem dos passos
  const missing: { text: string; target: string } | null = !tpl
    ? { text: 'Escolha um estilo (passo 1)', target: 'passo-1' }
    : !okSource(source)
      ? { text: comparison ? 'Falta o vídeo de cima (passo 2)' : 'Falta colar o link do vídeo (passo 2)', target: 'passo-2' }
      : comparison && !okSource(second)
        ? { text: 'Falta o vídeo de baixo (passo 2)', target: 'passo-2' }
        : !contextOk
          ? { text: 'Falta dizer o que procurar (passo 3)', target: 'passo-3' }
          : !narrOk
            ? { text: 'Escreva o texto da narração (passo 4)', target: 'passo-4' }
            : null
  const ready = !missing
  const sourceOk = okSource(source) && (!comparison || okSource(second))

  const checkInstruction = async (text = instruction) => {
    const t = text.trim()
    if (!t || checkedFor.current === `${template}|${t}`) return
    checkedFor.current = `${template}|${t}`
    setChecking(true)
    try {
      setPlan(await api.instruction(t, template))
    } catch {
      setPlan(null)
    } finally {
      setChecking(false)
    }
  }

  const goTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    if (id === 'passo-3') setTimeout(() => ctxRef.current?.focus(), 400)
  }

  const submit = async () => {
    if (!ready || !tpl) return
    setSending(true)
    try {
      localStorage.setItem(LAST_TPL, template)
      const job = await api.createJob({
        source: normalizeUrl(source),
        context: context.trim(),
        template,
        options: {
          ...opts,
          ...(ranking ? { top_k: rankCount } : {}),
          second_source: comparison ? normalizeUrl(second) : '',
          top_label: comparison || stream ? topLabel.trim() : '',
          bottom_label: comparison ? bottomLabel.trim() : '',
          title_text: showTitle ? titleText.trim() : '',
          instruction: instruction.trim(),
          music_path: music,
          music_volume: musicVol / 100,
          narration_mode: narrMode,
          narration_text: narrText.trim(),
          search_mode: searchMode
        }
      })
      toast('Corte enviado. Acompanhe em Meus cortes.', 'ok')
      setFocusJob(job.id)
      go('queue')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSending(false)
    }
  }

  const localFrame = (p: string) => (p && !/^https?:/.test(p) ? frameUrl(p) : null)
  const ytThumb = (p: string) => {
    const id = youtubeId(p)
    return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null
  }
  const sample = localFrame(source) ?? ytThumb(source) ?? (tpl?.sample_video ? frameUrl(tpl.sample_video) : null)
  const secondSample = localFrame(second) ?? ytThumb(second)
  const previewTpl = useMemo(
    () => (tpl && ranking && titleText.trim() ? { ...tpl, ranking: { ...tpl.ranking, title: titleText.trim() } } : tpl),
    [tpl, ranking, titleText]
  )
  const defaultAt = !!tpl?.channel.enabled && /^@?seu_canal$/i.test(tpl.channel.text.trim())
  const exigente = opts.score_threshold <= 4.5 ? 'mais' : opts.score_threshold >= 7.5 ? 'melhores' : 'normal'
  const capricho = opts.interval >= 3.5 ? 'rapido' : opts.interval <= 1.25 ? 'detalhado' : 'normal'
  const lightModel =
    setup && setup.vision.recommended !== setup.vision.selected && /:2b|moondream/.test(setup.vision.selected) && !/:2b/.test(setup.vision.recommended)
  const [good, bad] = EXAMPLES[layout]

  const generate = (
    <Button variant="primary" size="lg" className="w-full" disabled={!ready || !health?.ready} loading={sending} icon={<Wand2 className="size-5" />} onClick={submit}>
      Gerar {ranking ? 'ranking' : 'Shorts'}
    </Button>
  )
  const status = !health?.ready ? (
    <button className="text-xs text-amber-200 underline" onClick={() => go('settings')}>
      Antes, termine a instalação
    </button>
  ) : missing ? (
    <button className="text-xs text-muted underline-offset-2 hover:text-white hover:underline" onClick={() => goTo(missing.target)}>
      {missing.text}
    </button>
  ) : (
    <span className="text-xs text-emerald-300">Tudo pronto!</span>
  )

  return (
    <div>
      <PageHeader title="Novo corte" subtitle="Escolha o estilo, mande o vídeo e diga o que a IA deve procurar." />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px] xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          <Step
            id="passo-1"
            n={1}
            title="Que tipo de Short?"
            done={!!tpl}
            aside={
              <button className="text-sm text-accent hover:underline" onClick={() => go('templates')}>
                Editar estilos
              </button>
            }
          >
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
              {templates.map((t) => (
                <button
                  key={t.name}
                  onClick={() => setTemplate(t.name)}
                  aria-pressed={template === t.name}
                  className={cx(
                    'flex w-44 shrink-0 items-center gap-3 rounded-xl border p-2 text-left transition',
                    template === t.name ? 'border-accent bg-accent/10 ring-2 ring-accent/30' : 'border-line hover:border-accent/50'
                  )}
                >
                  <ShortPreview t={t} bare className="w-11 shrink-0" sample={t.sample_video ? frameUrl(t.sample_video) : null} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{prettyName(t.name)}</span>
                    <span className="block text-xs leading-tight text-muted">{USE[t.layout]}</span>
                  </span>
                </button>
              ))}
            </div>
          </Step>

          <Step id="passo-2" n={2} title={comparison ? 'Quais vídeos vamos comparar?' : 'Qual vídeo?'} done={sourceOk}>
            {comparison ? (
              <div className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Nome em cima" hint="Aparece no vídeo de cima">
                    <Input placeholder={tpl?.labels.top_text || 'Vídeo 1'} value={topLabel} onChange={(e) => setTopLabel(e.target.value)} />
                  </Field>
                  <Field label="Nome embaixo" hint="Aparece no vídeo de baixo">
                    <Input placeholder={tpl?.labels.bottom_text || 'Vídeo 2'} value={bottomLabel} onChange={(e) => setBottomLabel(e.target.value)} />
                  </Field>
                </div>
                <VideoInput label={`Em cima: ${topLabel || tpl?.labels.top_text || 'vídeo 1'}`} value={source} onChange={setSource} />
                <div className="border-t border-line" />
                <VideoInput label={`Embaixo: ${bottomLabel || tpl?.labels.bottom_text || 'vídeo 2'}`} value={second} onChange={setSecond} />
              </div>
            ) : (
              <div className="space-y-4">
                <VideoInput value={source} onChange={setSource} />
                {stream && tpl?.labels.enabled && (
                  <Field label="Nome do streamer" hint="Aparece na etiqueta no pé da câmera">
                    <Input placeholder={tpl.labels.top_text || 'STREAMER'} value={topLabel} onChange={(e) => setTopLabel(e.target.value)} />
                  </Field>
                )}
              </div>
            )}
            <p className="mt-3 text-xs text-muted">
              Para gravar uma live que está acontecendo agora, use{' '}
              <button className="underline" onClick={() => go('lives')}>
                Lives
              </button>
              .
            </p>
          </Step>

          <Step id="passo-3" n={3} title="O que a IA deve procurar?" done={contextOk}>
            <TextArea
              ref={ctxRef}
              rows={3}
              aria-label="O que a IA deve procurar"
              placeholder={`Ex.: ${good}`}
              value={context}
              onChange={(e) => setContext(e.target.value)}
            />
            <div className="mt-2 space-y-0.5 text-[13px]">
              <p className="text-emerald-300">✓ Bom: “{good}”</p>
              <p className="text-red-300/90">✗ Fraco: “{bad}”</p>
              <p className="text-xs text-muted">
                {comparison
                  ? 'Descreva o momento: a IA procura nos dois vídeos e junta os mais parecidos.'
                  : ranking
                    ? 'A IA acha os melhores momentos disso, dá uma nota a cada um e monta a lista.'
                    : 'Descreva o que aparece ou o que é falado no momento. A IA não reconhece pessoas pelo nome.'}
              </p>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTIONS[layout].map((s) => (
                <button
                  key={s}
                  onClick={() => setContext((c) => (c.trim() ? `${c.trim()}, ${s}` : s))}
                  className="rounded-full border border-line px-3 py-1 text-xs text-muted transition hover:border-accent hover:text-white"
                >
                  <Sparkles className="mr-1 inline size-3" />
                  {s}
                </button>
              ))}
            </div>

            <div className="mt-4 text-sm">
              {!showSearch ? (
                <p className="text-muted">
                  Busca: <b className="text-white">{SEARCH_MODES.find((m) => m[0] === searchMode)?.[1]}</b> ·{' '}
                  <button className="text-accent hover:underline" onClick={() => setShowSearch(true)}>
                    Mudar
                  </button>
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {SEARCH_MODES.map(([v, l, h]) => (
                    <button
                      key={v}
                      onClick={() => {
                        setSearchMode(v)
                        setShowSearch(false)
                      }}
                      aria-pressed={searchMode === v}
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
              )}
            </div>
          </Step>

          <Step id="passo-4" n={4} title="Extras (opcional)" done={!!music || !!titleText || !!tpl?.narration.enabled}>
            <div className="space-y-5">
              {ranking && (
                <Field label="Quantos momentos no ranking" hint="Os rankings mais vistos usam 5.">
                  <Slider value={rankCount} min={2} max={10} format={(v) => `Top ${v}`} onChange={setRankCount} />
                </Field>
              )}
              {showTitle && (
                <Field
                  label={ranking ? 'Título da lista' : 'Título de abertura'}
                  hint={
                    ranking
                      ? `Vazio = “${(tpl?.ranking.title ?? '').replace('{n}', String(rankCount)).replace(/\*/g, '')}”. Palavra entre *asteriscos* sai colorida.`
                      : 'Aparece nos primeiros segundos. Deixe vazio e a IA escreve um para cada Short.'
                  }
                >
                  <Input
                    placeholder={ranking ? 'Ex.: TOP 5 *DRIBLES* MAIS HUMILHANTES' : 'Ex.: QUEM DRIBLA MELHOR?'}
                    value={titleText}
                    onChange={(e) => setTitleText(e.target.value)}
                  />
                </Field>
              )}

              <div>
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <SlidersHorizontal className="size-4 text-accent" /> Instrução de edição
                </div>
                <TextArea
                  rows={2}
                  aria-label="Instrução de edição"
                  placeholder="Ex.: primeiro o vídeo de cima toca e o de baixo fica parado; depois o contrário"
                  value={instruction}
                  onChange={(e) => {
                    setInstruction(e.target.value)
                    setPlan(null)
                    checkedFor.current = ''
                  }}
                  onBlur={() => checkInstruction()}
                />
                <p className="mt-1 text-xs text-muted">
                  Um pedido só para este corte, além do estilo. A IA entende e mostra o que vai fazer antes de gerar.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {INSTRUCTION_EXAMPLES[layout].map((ex) => (
                    <button
                      key={ex}
                      onClick={() => {
                        setInstruction(ex)
                        checkedFor.current = ''
                        checkInstruction(ex)
                      }}
                      className="rounded-full border border-line px-3 py-1 text-left text-xs text-muted transition hover:border-accent hover:text-white"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
                {instruction.trim() && (
                  <div className="mt-3 rounded-xl border border-line bg-panel-2/50 p-3 text-sm">
                    {checking ? (
                      <span className="flex items-center gap-2 text-muted">
                        <Loader2 className="size-4 animate-spin" /> Entendendo o pedido…
                      </span>
                    ) : plan ? (
                      <>
                        <p className="flex items-start gap-2 text-emerald-200">
                          <Check className="mt-0.5 size-4 shrink-0" />
                          <span>
                            <b>Entendi:</b> {plan.summary}
                          </span>
                        </p>
                        {plan.unsupported.length > 0 && (
                          <p className="mt-2 flex items-start gap-2 text-amber-200">
                            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                            <span>Ainda não sei fazer: {plan.unsupported.join('; ')}.</span>
                          </p>
                        )}
                      </>
                    ) : (
                      <button className="text-accent hover:underline" onClick={() => checkInstruction()}>
                        Ver o que a IA entendeu
                      </button>
                    )}
                  </div>
                )}
              </div>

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
                      <button onClick={() => setMusic('')} className="text-muted hover:text-red-300" aria-label="Tirar a música">
                        <X className="size-4" />
                      </button>
                    </div>
                    <Field label="Volume da música" hint="Ela repete até o fim do Short e some suavemente no final.">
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
                    <Mic className="size-4 text-accent" /> Narração com voz
                  </div>
                  <div className="mb-3 grid grid-cols-2 gap-2">
                    {(
                      [
                        ['ai', 'A IA escreve', 'Olha cada Short e cria a fala'],
                        ['fixed', 'Eu escrevo', 'O mesmo texto em todos']
                      ] as const
                    ).map(([v, l, h]) => (
                      <button
                        key={v}
                        onClick={() => setNarrMode(v)}
                        aria-pressed={narrMode === v}
                        className={cx('rounded-xl border px-3 py-2.5 text-left text-sm', narrMode === v ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50')}
                      >
                        <span className="block font-medium">{l}</span>
                        <span className="block text-xs text-muted">{h}</span>
                      </button>
                    ))}
                  </div>
                  {narrMode === 'fixed' && <TextArea rows={3} placeholder="O que a voz vai falar…" value={narrText} onChange={(e) => setNarrText(e.target.value)} />}
                </div>
              ) : (
                <p className="text-xs text-muted">
                  Quer uma voz narrando? Ligue em{' '}
                  <button className="underline" onClick={() => go('templates')}>
                    Meus estilos → Narração
                  </button>
                  .
                </p>
              )}
            </div>
          </Step>

          <Card>
            <button onClick={() => setAdvanced(!advanced)} aria-expanded={advanced} className="flex w-full items-center justify-between px-5 py-4 text-sm font-medium sm:px-6">
              Opções avançadas
              <ChevronDown className={cx('size-4 transition', advanced && 'rotate-180')} />
            </button>
            {advanced && (
              <div className="grid gap-5 border-t border-line px-5 py-5 sm:grid-cols-2 sm:px-6">
                {!ranking && (
                  <Field label="Quantos vídeos gerar (no máximo)">
                    <Slider value={opts.top_k} min={1} max={20} onChange={(v) => setOpts({ ...opts, top_k: v })} />
                  </Field>
                )}
                <Field label="Quão exigente a IA deve ser" hint="“Aceita mais” gera mais vídeos, menos certeiros.">
                  <Segmented
                    value={exigente}
                    options={[
                      ['mais', 'Aceita mais'],
                      ['normal', 'Normal'],
                      ['melhores', 'Só os melhores']
                    ]}
                    onChange={(v) => setOpts({ ...opts, score_threshold: v === 'mais' ? 4 : v === 'melhores' ? 8 : 6 })}
                  />
                </Field>
                <Field label="Capricho da análise" hint="Detalhado acha mais, mas demora mais e pesa mais no PC.">
                  <Segmented
                    value={capricho}
                    options={[
                      ['rapido', 'Rápido'],
                      ['normal', 'Normal'],
                      ['detalhado', 'Detalhado']
                    ]}
                    onChange={(v) => setOpts({ ...opts, interval: v === 'rapido' ? 4 : v === 'detalhado' ? 1 : 2 })}
                  />
                </Field>
                <div className="pt-1">
                  <Toggle checked={opts.use_audio} onChange={(v) => setOpts({ ...opts, use_audio: v })} label="Ouvir o que é falado" hint="Ajuda a achar momentos pela conversa." />
                </div>
              </div>
            )}
          </Card>
        </div>

        {/* Prévia + gerar (fica à vista ao rolar) */}
        <div className="hidden lg:sticky lg:top-6 lg:block lg:self-start">
          <Card className="p-4">
            {previewTpl && (
              <ShortPreview
                t={previewTpl}
                sample={sample}
                secondSample={secondSample}
                className="mx-auto mb-4 w-[min(200px,26vh)]"
                badges
                music={!!music}
                moment={showTitle && !ranking && titleText.trim() ? 'start' : 'middle'}
                hookText={titleText.trim() || undefined}
              />
            )}
            <dl className="mb-4 space-y-1.5 text-sm">
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-muted">Estilo</dt>
                <dd className="min-w-0 truncate">{tpl ? `${prettyName(tpl.name)} (${layoutName(tpl.layout)})` : '—'}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-muted">Procurar</dt>
                <dd className="line-clamp-2 min-w-0">{context.trim() || '—'}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-muted">Gera</dt>
                <dd>{ranking ? `1 vídeo com o top ${rankCount}` : `até ${opts.top_k} vídeos`}</dd>
              </div>
            </dl>
            {defaultAt && (
              <div className="mb-4 rounded-lg bg-amber-500/10 p-2.5 text-xs text-amber-200">
                Seu Short vai sair com <b>@seu_canal</b>.
                <div className="mt-2 flex gap-1.5">
                  <input
                    value={myAt}
                    onChange={(e) => setMyAt(e.target.value)}
                    placeholder="@meucanal"
                    className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1 text-xs text-white outline-none focus:border-accent"
                  />
                  <button
                    className="rounded-md bg-amber-400/20 px-2 font-medium text-amber-100 hover:bg-amber-400/30 disabled:opacity-50"
                    disabled={!myAt.trim()}
                    onClick={async () => {
                      const at = myAt.trim().startsWith('@') ? myAt.trim() : `@${myAt.trim()}`
                      for (const t of templates) await api.saveTemplate(t.name, { ...t, channel: { ...t.channel, text: at } })
                      await reloadTemplates()
                      toast(`Pronto: ${at} em todos os estilos`, 'ok')
                    }}
                  >
                    Usar
                  </button>
                </div>
              </div>
            )}
            {lightModel && (
              <p className="mb-4 flex gap-2 rounded-lg bg-amber-500/10 p-2.5 text-xs text-amber-200">
                <AlertTriangle className="size-4 shrink-0" />
                <span>
                  O modelo leve erra mais. Seu PC aguenta um melhor:{' '}
                  <button className="underline" onClick={() => go('settings')}>
                    ver em Ajustes
                  </button>
                  .
                </span>
              </p>
            )}
            {generate}
            <div className="mt-2 text-center">{status}</div>
          </Card>
        </div>
      </div>

      {/* Barra fixa em janelas estreitas: o botão de gerar sempre à vista */}
      <div className="fixed inset-x-0 bottom-16 z-10 border-t border-line bg-panel/95 px-4 py-3 backdrop-blur md:bottom-0 md:left-[72px] lg:hidden">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          {previewTpl && <ShortPreview t={previewTpl} bare sample={sample} secondSample={secondSample} className="w-9 shrink-0" />}
          <div className="min-w-0 flex-1">{status}</div>
          <div className="w-44 shrink-0">{generate}</div>
        </div>
      </div>
    </div>
  )
}
