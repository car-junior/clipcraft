import { useEffect, useRef, useState } from 'react'
import { Ban, Check, ChevronDown, FolderOpen, ListVideo, Plus, RotateCw, Terminal, Trash2 } from 'lucide-react'
import { api, bridge, fmtAgo, mediaUrl, type Job } from '../lib/api'
import { useStore } from '../lib/store'
import { Badge, Button, Card, Empty, PageHeader, Progress, cx } from '../components/ui'
import { YoutubeLoginButton } from '../components/YoutubeConnect'

const STAGES = [
  ['download', 'Vídeo'],
  ['transcribe', 'Áudio'],
  ['frames', 'Frames'],
  ['analyze', 'IA'],
  ['render', 'Render']
] as const

const STATUS: Record<Job['status'], { label: string; tone: 'default' | 'ok' | 'warn' | 'error' | 'accent' }> = {
  queued: { label: 'Na fila', tone: 'default' },
  running: { label: 'Processando', tone: 'accent' },
  done: { label: 'Pronto', tone: 'ok' },
  error: { label: 'Erro', tone: 'error' },
  cancelled: { label: 'Cancelado', tone: 'warn' }
}

function Stages({ job }: { job: Job }) {
  const cur = STAGES.findIndex(([s]) => s === job.stage)
  return (
    <ol className="flex items-center gap-1.5">
      {STAGES.map(([id, label], i) => {
        const done = job.status === 'done' || i < cur || (i === cur && job.stage_progress >= 1)
        const active = job.status === 'running' && i === cur && !done
        return (
          <li key={id} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span
              className={cx(
                'grid size-6 place-items-center rounded-full text-[10px] font-bold',
                done && 'bg-accent text-white',
                active && 'animate-pulse bg-accent/30 text-white ring-2 ring-accent',
                !done && !active && 'bg-line text-muted'
              )}
            >
              {done ? <Check className="size-3.5" /> : i + 1}
            </span>
            <span className={cx('truncate text-[11px]', active || done ? 'text-white/90' : 'text-muted')}>{label}</span>
          </li>
        )
      })}
    </ol>
  )
}

function JobCard({ job, focused }: { job: Job; focused: boolean }) {
  const { toast, go } = useStore()
  const [open, setOpen] = useState(focused)
  const [logs, setLogs] = useState<string[] | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const st = STATUS[job.status]
  const active = job.status === 'running' || job.status === 'queued'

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

  return (
    <div ref={ref}>
      <Card className={cx('p-4 sm:p-5', focused && 'ring-2 ring-accent/40')}>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={st.tone}>{st.label}</Badge>
              {job.origin.startsWith('live:') && <Badge tone="error">LIVE</Badge>}
              <span className="text-xs text-muted">{fmtAgo(job.created_at)}</span>
            </div>
            <h3 className="mt-1.5 truncate font-semibold" title={job.title}>
              “{job.context}”
            </h3>
            <p className="truncate text-xs text-muted" title={job.source}>
              {job.title} · {job.template}
            </p>
          </div>
          <div className="flex gap-1.5">
            {active && (
              <Button size="sm" variant="ghost" icon={<Ban className="size-4" />} onClick={() => act(() => api.cancelJob(job.id))}>
                <span className="hidden sm:inline">Cancelar</span>
              </Button>
            )}
            {(job.status === 'error' || job.status === 'cancelled') && (
              <Button size="sm" variant="ghost" icon={<RotateCw className="size-4" />} onClick={() => act(() => api.retryJob(job.id), 'Enviado de novo')}>
                <span className="hidden sm:inline">Repetir</span>
              </Button>
            )}
            {job.output_dir && (
              <Button size="sm" variant="ghost" icon={<FolderOpen className="size-4" />} onClick={() => bridge.openPath(job.output_dir)} title="Abrir pasta" />
            )}
            {!active && (
              <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} title="Apagar job e arquivos" onClick={() => confirm('Apagar este job e os clipes dele?') && act(() => api.deleteJob(job.id))} />
            )}
          </div>
        </div>

        {(job.status === 'running' || job.status === 'done') && (
          <div className="mt-4">
            <Stages job={job} />
          </div>
        )}
        {job.status === 'running' && (
          <div className="mt-4">
            <Progress value={job.progress} running />
          </div>
        )}
        <p className={cx('mt-3 text-sm', job.status === 'error' ? 'text-red-300' : 'text-white/80')}>{job.message}</p>
        {job.status === 'error' && job.error_code === 'youtube_login' && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-red-500/20 bg-red-500/5 p-3">
            <YoutubeLoginButton size="sm" label="Entrar no YouTube e repetir" onSuccess={() => act(() => api.retryJob(job.id), 'Corte enviado de novo')} />
            <span className="text-xs text-muted">Abre o Chrome/Edge numa janela só do ClipCraft. Faça login e ela fecha sozinha.</span>
          </div>
        )}

        {job.status === 'done' && job.clips.length > 0 && (
          <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-1">
            {job.clips.map((c) =>
              c.thumbnail ? (
                <img key={c.file} src={mediaUrl(job.id, c.thumbnail)} className="h-20 shrink-0 rounded-lg ring-1 ring-line" alt="" />
              ) : null
            )}
            <Button size="sm" variant="secondary" onClick={() => go('clips')} className="shrink-0">
              Ver clipes
            </Button>
          </div>
        )}

        <button onClick={() => setOpen(!open)} className="mt-3 flex items-center gap-1.5 text-xs text-muted hover:text-white">
          <Terminal className="size-3.5" /> Detalhes
          <ChevronDown className={cx('size-3.5 transition', open && 'rotate-180')} />
        </button>
        {open && (
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-bg p-3 text-[11px] leading-relaxed text-muted">
            {allLogs.length ? allLogs.join('\n') : 'Sem registros ainda.'}
          </pre>
        )}
      </Card>
    </div>
  )
}

export function QueuePage() {
  const { jobs, go, focusJob } = useStore()
  const [filter, setFilter] = useState<'all' | 'active' | 'done' | 'error'>('all')
  const list = jobs.filter((j) =>
    filter === 'all'
      ? true
      : filter === 'active'
        ? j.status === 'running' || j.status === 'queued'
        : filter === 'done'
          ? j.status === 'done'
          : j.status === 'error' || j.status === 'cancelled'
  )

  return (
    <>
      <PageHeader
        title="Fila"
        subtitle="Acompanhe cada corte etapa por etapa. Um vídeo é processado por vez."
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => go('new')}>Novo corte</Button>}
      />
      <div className="mb-5 flex flex-wrap gap-2">
        {(
          [
            ['all', 'Todos'],
            ['active', 'Em andamento'],
            ['done', 'Prontos'],
            ['error', 'Com problema']
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setFilter(id)}
            className={cx(
              'rounded-full px-3.5 py-1.5 text-sm transition',
              filter === id ? 'bg-white text-black' : 'bg-panel-2 text-muted hover:text-white'
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <Empty
          icon={<ListVideo className="size-7" />}
          title="Nada por aqui"
          text="Quando você enviar um vídeo, ele aparece aqui com o progresso de cada etapa."
          action={<Button variant="primary" onClick={() => go('new')}>Fazer o primeiro corte</Button>}
        />
      ) : (
        <div className="space-y-3">
          {list.map((j) => (
            <JobCard key={j.id} job={j} focused={j.id === focusJob} />
          ))}
        </div>
      )}
    </>
  )
}
