import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Ban, Check, ChevronDown, Copy, FolderOpen, ListVideo, Pencil, Plus, RotateCw, SearchX, Terminal, Trash2 } from 'lucide-react'
import { api, bridge, fmtAgo, mediaUrl, type Job } from '../lib/api'
import { useStore } from '../lib/store'
import { Badge, Button, Card, Empty, PageHeader, Progress, Segmented, confirmAction, cx } from '../components/ui'
import { YoutubeLoginButton } from '../components/YoutubeConnect'
import { prettyName } from '../components/TemplatePreview'
import { cleanTitle, fmtDuration, friendlyError, plural } from '../lib/friendly'

const STAGES = [
  ['download', 'Baixando'],
  ['transcribe', 'Ouvindo'],
  ['frames', 'Vendo o vídeo'],
  ['analyze', 'Escolhendo'],
  ['render', 'Montando']
] as const

type Status = Job['status'] | 'empty'
const STATUS: Record<Status, { label: string; tone: 'default' | 'ok' | 'warn' | 'error' | 'accent' }> = {
  queued: { label: 'Na fila', tone: 'default' },
  running: { label: 'Fazendo', tone: 'accent' },
  done: { label: 'Pronto', tone: 'ok' },
  empty: { label: 'Nada encontrado', tone: 'warn' },
  error: { label: 'Deu erro', tone: 'error' },
  cancelled: { label: 'Cancelado', tone: 'warn' }
}

const statusOf = (j: Job): Status => (j.status === 'done' && j.clips.length === 0 ? 'empty' : j.status)

function Stages({ job }: { job: Job }) {
  const cur = STAGES.findIndex(([s]) => s === job.stage)
  return (
    <ol className="flex items-center gap-1.5">
      {STAGES.map(([id, label], i) => {
        const done = i < cur || (i === cur && job.stage_progress >= 1)
        const active = i === cur && !done
        return (
          <li key={id} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span
              className={cx(
                'grid size-6 place-items-center rounded-full text-xs font-bold',
                done && 'bg-accent text-white',
                active && 'animate-pulse bg-accent/30 text-white ring-2 ring-accent',
                !done && !active && 'bg-line text-muted'
              )}
            >
              {done ? <Check className="size-3.5" /> : i + 1}
            </span>
            <span className={cx('max-w-full truncate text-xs', active || done ? 'text-white/90' : 'text-muted')}>{label}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** "42% · há 3 min · faltam cerca de 5 min" (estimativa só quando há dados suficientes). */
function useEta(job: Job): string {
  const [now, setNow] = useState(Date.now() / 1000)
  const startRef = useRef<{ t: number; p: number } | null>(null)
  useEffect(() => {
    if (job.status !== 'running') return
    const id = setInterval(() => setNow(Date.now() / 1000), 5000)
    return () => clearInterval(id)
  }, [job.status])
  if (job.status !== 'running') return ''
  if (!startRef.current) startRef.current = { t: now, p: job.progress }
  const elapsed = now - job.created_at
  const s = startRef.current
  let eta = ''
  const dp = job.progress - s.p
  const dt = now - s.t
  if (dp > 0.05 && dt > 30) {
    const left = ((1 - job.progress) * dt) / dp
    if (left > 30 && left < 4 * 3600) eta = ` · faltam cerca de ${fmtDuration(left)}`
  }
  return `${Math.round(job.progress * 100)}% · começou há ${fmtDuration(elapsed)}${eta}`
}

function JobCard({ job, focused, position }: { job: Job; focused: boolean; position: number }) {
  const { toast, go, editAgain, showClips } = useStore()
  const [open, setOpen] = useState(false)
  const [logs, setLogs] = useState<string[] | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const status = statusOf(job)
  const st = STATUS[status]
  const active = job.status === 'running' || job.status === 'queued'
  const eta = useEta(job)
  const err = job.status === 'error' ? friendlyError(job.error ?? job.message, job.error_code) : null

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [focused])

  useEffect(() => {
    if (open && logs === null) api.job(job.id).then((j) => setLogs(j.logs ?? []))
  }, [open, logs, job.id])

  const allLogs = [...(logs ?? []), ...(job.logs ?? []).filter((l) => !logs?.includes(l))]

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn()
      if (ok) toast(ok, 'ok')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const draft = { source: job.source, context: job.context, template: job.template, options: job.options }
  const retryLooser = () =>
    act(
      () => api.createJob({ ...draft, options: { ...job.options, score_threshold: Math.max(2, job.options.score_threshold - 2) } }),
      'Enviado de novo, aceitando trechos menos certeiros'
    )

  return (
    <div ref={ref}>
      <Card className={cx('p-4 sm:p-5', focused && 'ring-2 ring-accent/40', status === 'done' && focused && 'reveal')}>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={st.tone}>{st.label}</Badge>
              {job.origin.startsWith('live:') && <Badge tone="error">LIVE</Badge>}
              <span className="text-xs text-muted">{fmtAgo(job.created_at)}</span>
            </div>
            <h3 className="mt-1.5 line-clamp-2 font-semibold">“{job.context}”</h3>
            <p className="truncate text-xs text-muted" title={job.source}>
              {cleanTitle(job.title)} · {prettyName(job.template)}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {active && (
              <Button
                size="sm"
                variant="ghost"
                icon={<Ban className="size-4" />}
                onClick={async () =>
                  (await confirmAction({ title: 'Cancelar este corte?', text: 'O que já foi feito nele será perdido.', ok: 'Cancelar corte', cancel: 'Continuar', danger: true })) &&
                  act(() => api.cancelJob(job.id))
                }
              >
                Cancelar
              </Button>
            )}
            {!active && (
              <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => editAgain(draft)}>
                Editar e tentar de novo
              </Button>
            )}
            {job.output_dir && !active && (
              <Button size="sm" variant="ghost" icon={<FolderOpen className="size-4" />} onClick={() => bridge.openPath(job.output_dir)} aria-label="Abrir a pasta" title="Abrir a pasta" />
            )}
            {!active && (
              <Button
                size="sm"
                variant="ghost"
                className="hover:text-red-300"
                icon={<Trash2 className="size-4" />}
                aria-label="Apagar corte e vídeos"
                title="Apagar corte e vídeos"
                onClick={async () =>
                  (await confirmAction({
                    title: 'Apagar este corte?',
                    text: job.clips.length ? `Os ${plural(job.clips.length, 'vídeo', 'vídeos')} dele também serão apagados.` : undefined,
                    ok: 'Apagar',
                    cancel: 'Manter',
                    danger: true
                  })) && act(() => api.deleteJob(job.id))
                }
              />
            )}
          </div>
        </div>

        {job.status === 'queued' && (
          <p className="mt-3 text-sm text-muted">
            {position > 0 ? `${position}º na fila: começa quando o atual terminar.` : 'Começando…'} Pode usar o app normalmente.
          </p>
        )}
        {job.status === 'running' && (
          <div className="mt-4 space-y-3">
            <Stages job={job} />
            <Progress value={job.progress} running />
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <span className="text-white/85">{job.message}</span>
              <span className="text-xs text-muted">{eta}</span>
            </div>
            <p className="text-xs text-muted">Pode usar o app normalmente. Deixe o computador ligado.</p>
          </div>
        )}

        {status === 'empty' && (
          <div className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
            <p className="flex items-start gap-2 text-sm text-amber-100">
              <SearchX className="mt-0.5 size-4 shrink-0" />
              A IA não achou esse momento no vídeo. Tente descrever o que aparece ou o que é falado com outras palavras.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="primary" icon={<Pencil className="size-4" />} onClick={() => editAgain(draft)}>
                Editar e tentar de novo
              </Button>
              <Button size="sm" icon={<RotateCw className="size-4" />} onClick={retryLooser}>
                Aceitar trechos menos certeiros
              </Button>
            </div>
          </div>
        )}

        {err && (
          <div className="mt-3 rounded-xl border border-red-500/25 bg-red-500/5 p-3">
            <p className="flex items-start gap-2 text-sm font-medium text-red-100">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {err.title}
            </p>
            <p className="mt-1 pl-6 text-sm text-white/70">{err.todo}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 pl-6">
              {err.action === 'youtube' ? (
                <YoutubeLoginButton size="sm" label="Entrar no YouTube e repetir" onSuccess={() => act(() => api.retryJob(job.id), 'Corte enviado de novo')} />
              ) : err.action === 'link' ? (
                <Button size="sm" variant="primary" icon={<Pencil className="size-4" />} onClick={() => editAgain(draft)}>
                  Trocar o link
                </Button>
              ) : err.action === 'settings' || err.action === 'model' ? (
                <Button size="sm" variant="primary" onClick={() => go('settings')}>
                  {err.action === 'model' ? 'Escolher modelo' : 'Abrir Ajustes'}
                </Button>
              ) : null}
              <Button size="sm" icon={<RotateCw className="size-4" />} onClick={() => act(() => api.retryJob(job.id), 'Enviado de novo')}>
                Repetir
              </Button>
            </div>
          </div>
        )}
        {job.status === 'cancelled' && (
          <div className="mt-3">
            <Button size="sm" icon={<RotateCw className="size-4" />} onClick={() => act(() => api.retryJob(job.id), 'Enviado de novo')}>
              Repetir
            </Button>
          </div>
        )}

        {job.status === 'done' && job.clips.length > 0 && (
          <div className="mt-4 flex items-center gap-3 overflow-x-auto pb-1">
            {job.clips.map((c, i) =>
              c.thumbnail ? (
                <button key={c.file} onClick={() => showClips(job.id)} className="shrink-0" aria-label={`Abrir o vídeo ${i + 1}`}>
                  <img
                    src={mediaUrl(job.id, c.thumbnail)}
                    style={{ animationDelay: `${i * 90}ms` }}
                    className="pop-in h-24 rounded-lg ring-1 ring-line transition hover:ring-accent"
                    alt=""
                  />
                </button>
              ) : null
            )}
            <Button variant="primary" onClick={() => showClips(job.id)} className="shrink-0">
              Ver {job.clips.length === 1 ? 'o vídeo' : `os ${job.clips.length} vídeos`}
            </Button>
          </div>
        )}

        <button onClick={() => setOpen(!open)} aria-expanded={open} className="mt-3 flex items-center gap-1.5 text-xs text-muted hover:text-white">
          <Terminal className="size-3.5" /> Registro técnico
          <ChevronDown className={cx('size-3.5 transition', open && 'rotate-180')} />
        </button>
        {open && (
          <div className="relative mt-2">
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-bg p-3 pr-20 text-xs leading-relaxed text-muted">
              {[job.error, ...allLogs].filter(Boolean).join('\n') || 'Sem registros ainda.'}
            </pre>
            <Button
              size="sm"
              variant="ghost"
              className="absolute right-2 top-2"
              icon={<Copy className="size-3.5" />}
              onClick={() => navigator.clipboard.writeText([job.error, ...allLogs].filter(Boolean).join('\n')).then(() => toast('Copiado', 'ok'))}
            >
              Copiar
            </Button>
          </div>
        )}
      </Card>
    </div>
  )
}

type Filter = 'all' | 'active' | 'done' | 'error'

export function QueuePage() {
  const { jobs, go, focusJob } = useStore()
  const [filter, setFilter] = useState<Filter>('all')
  const isActive = (j: Job) => j.status === 'running' || j.status === 'queued'
  const isProblem = (j: Job) => j.status === 'error' || j.status === 'cancelled' || statusOf(j) === 'empty'
  const match: Record<Filter, (j: Job) => boolean> = {
    all: () => true,
    active: isActive,
    done: (j) => statusOf(j) === 'done',
    error: isProblem
  }
  const list = jobs.filter(match[filter])
  const queued = jobs.filter((j) => j.status === 'queued').sort((a, b) => a.created_at - b.created_at)
  const count = (f: Filter) => jobs.filter(match[f]).length

  return (
    <>
      <PageHeader
        title="Meus cortes"
        subtitle="Acompanhe cada corte. Um vídeo é feito por vez, para não pesar no computador."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => go('new')}>
            Novo corte
          </Button>
        }
      />
      {jobs.length > 0 && (
        <div className="mb-5">
          <Segmented<Filter>
            value={filter}
            options={[
              ['all', `Todos (${count('all')})`],
              ['active', `Em andamento (${count('active')})`],
              ['done', `Prontos (${count('done')})`],
              ['error', `Com problema (${count('error')})`]
            ]}
            onChange={setFilter}
          />
        </div>
      )}
      {list.length === 0 ? (
        jobs.length === 0 ? (
          <Empty
            icon={<ListVideo className="size-7" />}
            title="Nenhum corte ainda"
            text="Quando você mandar um vídeo, ele aparece aqui com o andamento de cada etapa."
            action={
              <Button variant="primary" onClick={() => go('new')}>
                Fazer o primeiro corte
              </Button>
            }
          />
        ) : (
          <p className="rounded-2xl border border-dashed border-line px-6 py-10 text-center text-sm text-muted">Nenhum corte neste filtro.</p>
        )
      ) : (
        <div className="space-y-3">
          {list.map((j) => (
            <JobCard key={j.id} job={j} focused={j.id === focusJob} position={j.status === 'queued' ? queued.findIndex((q) => q.id === j.id) + (jobs.some((x) => x.status === 'running') ? 1 : 0) : 0} />
          ))}
        </div>
      )}
    </>
  )
}
