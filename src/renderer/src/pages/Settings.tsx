import { useState, type ReactNode } from 'react'
import { Check, Cpu, Info, Download, FileVideo, FolderOpen, Loader2, Mic, Play, PlugZap, Sparkles, Trash2, Wand2, XCircle } from 'lucide-react'
import { api, bridge, type SetupTask } from '../lib/api'
import { useStore } from '../lib/store'
import { Badge, Button, Card, Field, Input, PageHeader, Progress, Select, Toggle, confirmAction, cx } from '../components/ui'
import { YoutubeCard } from '../components/YoutubeConnect'

/** Barra de progresso de uma instalação em andamento (ou o erro dela). */
function TaskLine({ task }: { task?: SetupTask }) {
  if (!task) return null
  if (task.status === 'error')
    return (
      <p className="mt-3 flex gap-2 rounded-lg bg-red-500/10 p-2.5 text-sm text-red-300">
        <XCircle className="size-4 shrink-0" /> {task.error}
      </p>
    )
  if (task.status !== 'running') return null
  return (
    <div className="mt-3 space-y-1.5">
      {task.progress === null ? (
        <div className="h-2 overflow-hidden rounded-full bg-line/70">
          <div className="bar-running h-full w-full" />
        </div>
      ) : (
        <Progress value={task.progress} running />
      )}
      <p className="text-xs text-muted">{task.message}</p>
    </div>
  )
}

function StepCard({
  n,
  done,
  icon,
  title,
  text,
  status,
  action,
  children
}: {
  n: number
  done: boolean
  icon: ReactNode
  title: string
  text: string
  status?: ReactNode
  action?: ReactNode
  children?: ReactNode
}) {
  return (
    <Card className={cx('p-5 sm:p-6', done && 'border-emerald-500/20')}>
      <div className="flex flex-wrap items-start gap-4">
        <span
          className={cx(
            'grid size-10 shrink-0 place-items-center rounded-xl',
            done ? 'bg-emerald-500/15 text-emerald-300' : 'bg-panel-2 text-accent'
          )}
        >
          {done ? <Check className="size-5" /> : icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted">Passo {n}</span>
            {status}
          </div>
          <h2 className="mt-0.5 text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted">{text}</p>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </Card>
  )
}

export function SettingsPage() {
  const { setup, tasks, settings, reloadSetup, reloadSettings, toast, go } = useStore()
  const [testing, setTesting] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; reply?: string; error?: string; sees?: boolean } | null>(null)
  const [custom, setCustom] = useState('')
  const [showCustom, setShowCustom] = useState(false)

  if (!setup || !settings) {
    return (
      <div className="grid h-64 place-items-center text-muted">
        <Loader2 className="size-6 animate-spin" />
      </div>
    )
  }

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      await reloadSetup()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const busy = (id: string) => tasks[id]?.status === 'running'
  const { steps } = setup
  const doneCount = Object.values(steps).filter(Boolean).length
  const installed = new Set(setup.ollama.models.map((m) => m.id))
  const extraModels = setup.ollama.models.filter((m) => !/embed/.test(m.id) && !setup.vision.catalog.some((c) => c.id === m.id))

  const visionName = setup.vision.catalog.find((m) => m.id === setup.vision.selected)?.name ?? setup.vision.selected
  const whisperName = setup.whisper.catalog.find((m) => m.id === setup.whisper.selected)?.name ?? setup.whisper.selected
  const bigDownload = async (what: string, size: string) =>
    confirmAction({ title: `Baixar ${what}?`, text: `São ${size}. Pode levar alguns minutos, dependendo da sua internet.`, ok: 'Baixar' })

  const savePref = async (p: Parameters<typeof api.saveSettings>[0]) => {
    try {
      await api.saveSettings(p)
      await reloadSettings()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const runTest = async () => {
    setTesting(true)
    setTest(null)
    try {
      setTest(await api.testAi())
    } finally {
      setTesting(false)
    }
  }

  return (
    <>
      <PageHeader title="Ajustes" subtitle="Tudo roda no seu computador, sem conta e sem chave. O app baixa e instala o que faltar." />

      {/* Resumo + instalar tudo */}
      <Card className="mb-5 overflow-hidden">
        <div className="flex flex-wrap items-center gap-4 p-5 sm:p-6">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">
              {setup.ready ? '✓ Tudo pronto para cortar vídeos' : `${doneCount} de 4 passos prontos`}
            </h2>
            <p className="text-sm text-muted">
              {setup.ready
                ? `A IA ${visionName} vê os vídeos e a ${whisperName} ouve a fala.`
                : 'Clique em “Instalar tudo” e espere. Os downloads podem levar alguns minutos.'}
            </p>
          </div>
          {setup.ready ? (
            <div className="flex flex-wrap gap-2">
              <Button loading={testing} icon={<PlugZap className="size-4" />} onClick={runTest}>
                Testar a IA
              </Button>
              <Button variant="primary" icon={<Wand2 className="size-4" />} onClick={() => go('new')}>
                Fazer um corte
              </Button>
            </div>
          ) : (
            <Button variant="primary" size="lg" loading={busy('all')} icon={<Wand2 className="size-5" />} onClick={() => run(api.installAll)}>
              Instalar tudo
            </Button>
          )}
        </div>
        <div className="h-1.5 bg-line/60">
          <div className="h-full bg-gradient-to-r from-accent to-accent-2 transition-all" style={{ width: `${(doneCount / 4) * 100}%` }} />
        </div>
        {(busy('all') || tasks.all?.status === 'error') && (
          <div className="px-5 pb-5 sm:px-6">
            <TaskLine task={tasks.all} />
          </div>
        )}
        {test && (
          <div className={cx('m-5 mt-0 flex gap-2 rounded-xl p-3 text-sm sm:m-6 sm:mt-0', test.ok ? 'bg-emerald-500/10 text-emerald-200' : 'bg-red-500/10 text-red-200')}>
            {test.ok ? <Check className="size-5 shrink-0" /> : <XCircle className="size-5 shrink-0" />}
            <span className="break-words">{!test.ok
                ? test.error
                : test.sees
                  ? 'Funcionando! A IA está respondendo e enxergando imagens.'
                  : `A IA respondeu, mas pode não estar enxergando bem as imagens (resposta: “${test.reply || 'vazia'}”). Tente outro modelo.`}</span>
          </div>
        )}
      </Card>

      {setup.ready && (
        <div className="mb-4 space-y-4">
          <YoutubeCard />
          <Preferences />
        </div>
      )}
      <details open={!setup.ready} className="group">
        <summary className="mb-4 flex cursor-pointer list-none items-center gap-2 rounded-xl border border-line bg-panel px-5 py-3.5 text-sm font-medium">
          <Cpu className="size-4 text-accent" /> Motor de IA {setup.ready && <span className="text-muted">(avançado)</span>}
          <span className="ml-auto text-xs font-normal text-muted">{setup.ready ? 'modelos, instalação e testes' : 'instale o que falta'}</span>
        </summary>
      <div className="space-y-4">
        {/* 1. ffmpeg */}
        <StepCard
          n={1}
          done={steps.ffmpeg}
          icon={<FileVideo className="size-5" />}
          title="Editor de vídeo"
          text="Corta, monta e coloca as legendas nos Shorts. (ffmpeg)"
          status={steps.ffmpeg ? <Badge tone="ok">instalado</Badge> : <Badge tone="warn">falta</Badge>}
          action={
            !steps.ffmpeg && (
              <Button icon={<Download className="size-4" />} loading={busy('ffmpeg')} onClick={() => run(api.installFfmpeg)}>
                Instalar (~100 MB)
              </Button>
            )
          }
        >
          <TaskLine task={tasks.ffmpeg} />
        </StepCard>

        {/* 2. Ollama */}
        <StepCard
          n={2}
          done={steps.ollama && setup.ollama.running}
          icon={<Cpu className="size-5" />}
          title="Motor de inteligência artificial"
          text="Roda a IA no seu computador, de graça e sem internet. (Ollama)"
          status={
            setup.ollama.running ? (
              <Badge tone="ok">rodando{setup.ollama.version ? ` · v${setup.ollama.version}` : ''}</Badge>
            ) : setup.ollama.installed ? (
              <Badge tone="warn">desligado</Badge>
            ) : (
              <Badge tone="warn">falta</Badge>
            )
          }
          action={
            !setup.ollama.installed ? (
              <Button icon={<Download className="size-4" />} loading={busy('ollama')} onClick={() => run(api.installOllama)}>
                Instalar
              </Button>
            ) : (
              !setup.ollama.running && (
                <Button icon={<Play className="size-4" />} loading={busy('ollama')} onClick={() => run(api.startOllama)}>
                  Ligar
                </Button>
              )
            )
          }
        >
          <TaskLine task={tasks.ollama} />
        </StepCard>

        {/* 3. Modelo de visão */}
        <StepCard
          n={3}
          done={steps.model}
          icon={<Sparkles className="size-5" />}
          title="IA que vê o vídeo"
          text="Olha as imagens e decide se o momento combina com o que você pediu. Escolha uma: o app baixa e já passa a usar."
          status={steps.model ? <Badge tone="ok">{visionName}</Badge> : <Badge tone="warn">escolha uma</Badge>}
        >
          {!setup.ollama.running && (
            <p className="mt-4 rounded-lg bg-amber-500/10 p-2.5 text-sm text-amber-200">Ligue o motor de IA (passo 2) para baixar modelos.</p>
          )}
          <ModelExplainer gpu={setup.vision.gpu} recommended={setup.vision.recommended} catalog={setup.vision.catalog} />
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {setup.vision.catalog.map((m) => {
              const has = installed.has(m.id)
              const using = setup.vision.selected === m.id && has
              const tid = `model:${m.id}`
              return (
                <div
                  key={m.id}
                  className={cx(
                    'flex flex-col rounded-xl border p-4 transition',
                    using ? 'border-accent bg-accent/10 ring-2 ring-accent/25' : 'border-line'
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{m.name}</span>
                    <Badge>{m.tier}</Badge>
                    {setup.vision.recommended === m.id && <Badge tone="ok">Ideal para o seu PC</Badge>}
                    <span className="ml-auto text-xs text-muted">{m.size_gb} GB</span>
                  </div>
                  <p className="mt-1.5 flex-1 text-sm text-muted">{m.description}</p>
                  <div className="mt-3 flex items-center gap-2">
                    {using ? (
                      <Badge tone="ok">
                        <Check className="size-3" /> Em uso
                      </Badge>
                    ) : has ? (
                      <Button size="sm" variant="primary" onClick={() => run(() => api.selectModel(m.id))}>
                        Usar este
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant={setup.vision.recommended === m.id ? 'primary' : 'secondary'}
                        icon={<Download className="size-4" />}
                        disabled={!setup.ollama.running}
                        loading={busy(tid)}
                        onClick={async () => (await bigDownload(m.name, `${m.size_gb} GB`)) && run(() => api.pullModel(m.id))}
                      >
                        Baixar e usar
                      </Button>
                    )}
                    {has && (
                      <button
                        title="Apagar do computador"
                        aria-label={`Apagar ${m.name} do computador`}
                        className="ml-auto text-muted hover:text-red-300"
                        onClick={async () =>
                          (await confirmAction({ title: `Apagar ${m.name}?`, text: `Libera ${m.size_gb} GB. Dá para baixar de novo depois.`, ok: 'Apagar', cancel: 'Manter', danger: true })) &&
                          run(() => api.deleteModel(m.id))
                        }
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                  <TaskLine task={tasks[tid]} />
                </div>
              )
            })}
          </div>

          <details className="mt-4 rounded-xl border border-line">
            <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-muted hover:text-white">Opções para quem entende de IA</summary>
            <div className="border-t border-line p-4">
          {extraModels.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-medium">Outros modelos no seu Ollama</p>
              <div className="flex flex-wrap gap-2">
                {extraModels.map((m) => (
                  <button
                    key={m.id}
                    disabled={m.vision === false}
                    title={m.vision === false ? 'Este modelo só entende texto: não serve para analisar vídeo' : 'Usar este modelo'}
                    onClick={() => run(() => api.selectModel(m.id))}
                    className={cx(
                      'rounded-full border px-3 py-1.5 text-sm transition disabled:cursor-not-allowed disabled:opacity-50',
                      setup.vision.selected === m.id ? 'border-accent bg-accent/10' : 'border-line text-muted hover:text-white'
                    )}
                  >
                    {setup.vision.selected === m.id && <Check className="mr-1 inline size-3.5" />}
                    {m.id} <span className="text-xs opacity-60">{m.size_gb} GB{m.vision === false ? ' · só texto' : ''}</span>
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-muted">Só funcionam modelos que entendem imagens (visão). Modelos só de texto não enxergam os frames.</p>
            </div>
          )}

          {setup.ollama.running && (
            <div className="mt-5 rounded-xl border border-line p-4">
              <div className="text-sm font-semibold">Modelo para ler conversas</div>
              <p className="mt-0.5 text-xs text-muted">
                Usado quando a busca é “pelo que é falado” (podcasts, histórias, entrevistas). Modelos de texto leem conversa melhor
                que um modelo de visão do mesmo tamanho.
              </p>
              <Select
                className="mt-3 max-w-md"
                value={setup.text.selected}
                onChange={async (e) => {
                  try {
                    await api.saveSettings({ text_model: e.target.value })
                    await reloadSetup()
                  } catch (err) {
                    toast((err as Error).message, 'error')
                  }
                }}
              >
                <option value="">Automático (agora: {setup.text.effective || 'o modelo de visão'})</option>
                {setup.ollama.models
                  .filter((m) => !/embed/.test(m.id))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id} ({m.size_gb} GB{m.vision ? ', visão' : ', texto'})
                    </option>
                  ))}
              </Select>
              {!setup.ollama.models.some((m) => /^qwen3:/.test(m.id)) && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
                  Recomendado:
                  <Button size="sm" icon={<Download className="size-4" />} loading={busy('model:qwen3:4b')} onClick={() => run(() => api.pullModel('qwen3:4b'))}>
                    Baixar qwen3:4b (2,5 GB)
                  </Button>
                </div>
              )}
              <TaskLine task={tasks['model:qwen3:4b']} />
            </div>
          )}

          <button className="mt-4 text-sm text-accent hover:underline" onClick={() => setShowCustom(!showCustom)}>
            {showCustom ? 'Fechar' : 'Baixar outro modelo pelo nome'}
          </button>
          {showCustom && (
            <div className="mt-2 flex gap-2">
              <Input placeholder="ex.: qwen2.5vl:7b" value={custom} onChange={(e) => setCustom(e.target.value)} />
              <Button
                icon={<Download className="size-4" />}
                disabled={!custom.trim() || !setup.ollama.running}
                loading={busy(`model:${custom.trim()}`)}
                onClick={() => run(() => api.pullModel(custom.trim()))}
              >
                Baixar
              </Button>
            </div>
          )}
          {custom.trim() && <TaskLine task={tasks[`model:${custom.trim()}`]} />}
            </div>
          </details>
        </StepCard>

        {/* 4. Whisper */}
        <StepCard
          n={4}
          done={steps.whisper}
          icon={<Mic className="size-5" />}
          title="IA que ouve o vídeo"
          text="Transforma a fala em texto para as legendas e para achar momentos pela conversa. (Whisper)"
          status={steps.whisper ? <Badge tone="ok">{whisperName}</Badge> : <Badge tone="warn">baixar</Badge>}
        >
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {setup.whisper.catalog.map((m) => {
              const has = setup.whisper.downloaded.includes(m.id)
              const using = setup.whisper.selected === m.id && has
              const tid = `whisper:${m.id}`
              return (
                <button
                  key={m.id}
                  disabled={busy(tid)}
                  onClick={async () => {
                    if (!has && m.size_mb > 500 && !(await bigDownload(`a IA de áudio ${m.name}`, m.size_mb >= 1000 ? `${(m.size_mb / 1000).toFixed(1)} GB` : `${m.size_mb} MB`))) return
                    run(() => api.downloadWhisper(m.id))
                  }}
                  className={cx(
                    'rounded-xl border p-3.5 text-left transition',
                    using ? 'border-accent bg-accent/10 ring-2 ring-accent/25' : 'border-line hover:border-accent/50'
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{m.name}</span>
                    {m.recommended && <Badge tone="accent">Recomendado</Badge>}
                    <span className="ml-auto text-xs text-muted">{m.size_mb >= 1000 ? `${(m.size_mb / 1000).toFixed(1)} GB` : `${m.size_mb} MB`}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted">{m.description}</p>
                  <p className="mt-2 text-xs font-medium">
                    {using ? (
                      <span className="text-emerald-300">✓ Em uso</span>
                    ) : has ? (
                      <span className="text-accent">Clique para usar</span>
                    ) : busy(tid) ? (
                      <span className="text-muted">Baixando…</span>
                    ) : (
                      <span className="text-accent">Baixar e usar</span>
                    )}
                  </p>
                  <TaskLine task={tasks[tid]} />
                </button>
              )
            })}
          </div>
        </StepCard>

        {!setup.ready && (
          <>
            <YoutubeCard />
            <Preferences />
          </>
        )}
      </div>
      </details>
    </>
  )
}

function Preferences() {
  const { settings, reloadSettings, toast } = useStore()
  if (!settings) return null
  const savePref = async (p: Parameters<typeof api.saveSettings>[0]) => {
    try {
      await api.saveSettings(p)
      await reloadSettings()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  return (

        <Card className="space-y-4 p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Preferências</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Idioma da fala" hint="Deixe em “detectar” se os vídeos variam.">
              <Select value={settings.whisper_language} onChange={(e) => savePref({ whisper_language: e.target.value })}>
                <option value="">Detectar sozinho</option>
                <option value="pt">Português</option>
                <option value="en">Inglês</option>
                <option value="es">Espanhol</option>
              </Select>
            </Field>
            <Field label="Pasta dos clipes" hint={settings.resolved_output_dir}>
              <div className="flex gap-2">
                <Button
                  className="flex-1"
                  icon={<FolderOpen className="size-4" />}
                  onClick={async () => {
                    const p = await bridge.openFolder()
                    if (p) savePref({ output_dir: p })
                  }}
                >
                  Trocar pasta
                </Button>
                <Button onClick={() => bridge.openPath(settings.resolved_output_dir)}>Abrir</Button>
              </div>
            </Field>
          </div>
          <Toggle
            checked={settings.keep_source_video}
            onChange={(v) => savePref({ keep_source_video: v })}
            label="Guardar o vídeo original baixado"
            hint="Desligue para economizar espaço: o original é apagado depois dos cortes."
          />
        </Card>
  )
}

const MODEL_BARS: Record<string, [number, number, number]> = {
  // acerto, velocidade, leveza (1 a 5)
  'qwen3-vl:2b-instruct': [2, 5, 5],
  'qwen3-vl:4b-instruct': [3, 4, 3],
  'qwen3-vl:8b-instruct': [5, 3, 2],
  'gemma3:4b': [3, 4, 3]
}

function Bars({ n }: { n: number }) {
  return (
    <span className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((k) => (
        <span key={k} className={cx('h-2 w-3 rounded-sm', k <= n ? 'bg-accent' : 'bg-line')} />
      ))}
    </span>
  )
}

/** Explica o que é o "modelo" e qual escolher, com a placa de vídeo do usuário. */
function ModelExplainer({
  gpu,
  recommended,
  catalog
}: {
  gpu: { name: string; vram_gb: number } | null
  recommended: string
  catalog: { id: string; name: string }[]
}) {
  const rec = catalog.find((m) => m.id === recommended)
  return (
    <details className="group mt-4 rounded-xl border border-line bg-panel-2/40">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium">
        <Info className="size-4 text-accent" />
        O que é o modelo e qual escolher?
        {rec && (
          <span className="ml-auto hidden text-xs font-normal text-muted sm:inline">
            Para o seu PC: <b className="text-white">{rec.name}</b>
          </span>
        )}
      </summary>
      <div className="space-y-3 border-t border-line px-4 py-4 text-sm text-white/85">
        <p>
          O <b>modelo</b> é a inteligência artificial que <b>assiste ao seu vídeo</b>: ele olha as imagens e decide quais momentos combinam
          com o que você pediu. Ele roda no seu computador, então nada sai do seu PC.
        </p>
        <p>
          Modelos maiores <b>acertam mais</b>, mas usam mais memória da placa de vídeo e demoram mais. Se o PC ficar lento, troque por um
          menor.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-1 pr-3 font-medium">Modelo</th>
                <th className="py-1 pr-3 font-medium">Acerto</th>
                <th className="py-1 pr-3 font-medium">Velocidade</th>
                <th className="py-1 font-medium">Leveza</th>
              </tr>
            </thead>
            <tbody>
              {catalog
                .filter((m) => MODEL_BARS[m.id])
                .map((m) => (
                  <tr key={m.id} className={cx(m.id === recommended && 'text-white')}>
                    <td className="py-1.5 pr-3 font-medium">{m.name}</td>
                    <td className="py-1.5 pr-3">
                      <Bars n={MODEL_BARS[m.id][0]} />
                    </td>
                    <td className="py-1.5 pr-3">
                      <Bars n={MODEL_BARS[m.id][1]} />
                    </td>
                    <td className="py-1.5">
                      <Bars n={MODEL_BARS[m.id][2]} />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <p className="rounded-lg bg-black/30 p-2.5 text-xs">
          {gpu ? (
            <>
              Sua placa de vídeo: <b>{gpu.name}</b> com <b>{gpu.vram_gb} GB</b>. Recomendamos o <b>{rec?.name ?? recommended}</b>.
            </>
          ) : (
            <>
              Não achamos uma placa de vídeo NVIDIA. Recomendamos o <b>{rec?.name ?? recommended}</b>, que roda bem só no processador.
            </>
          )}
        </p>
      </div>
    </details>
  )
}
