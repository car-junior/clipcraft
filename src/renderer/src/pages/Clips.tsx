import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Film, FolderOpen, Play, Repeat, Search, Star, Trash2, X } from 'lucide-react'
import { api, bridge, fmtAgo, fmtTime, mediaUrl, type Clip, type Job } from '../lib/api'
import { useStore } from '../lib/store'
import { Badge, Button, Empty, Input, PageHeader, Segmented, confirmAction } from '../components/ui'
import { prettyName } from '../components/TemplatePreview'
import { cleanTitle, plural } from '../lib/friendly'

interface Item {
  job: Job
  clip: Clip
}

const clipPath = (i: Item) => `${i.job.output_dir}\\clips\\${i.clip.file}`

/** Título do vídeo para o usuário: o pedido (o raciocínio da IA fica no player). */
const titleOf = (i: Item) => (i.job.template.includes('ranking') || i.clip.reason.startsWith('1. ') ? `Ranking: ${i.job.context}` : i.job.context)

function Player({ items, index, onIndex, onClose, onDelete }: { items: Item[]; index: number; onIndex(i: number): void; onClose(): void; onDelete(i: Item): void }) {
  const { editAgain } = useStore()
  const item = items[index]
  const { job, clip } = item
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight' && index < items.length - 1) onIndex(index + 1)
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [index, items.length, onClose, onIndex])
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Vídeo pronto"
        className="flex max-h-full w-full max-w-4xl flex-col gap-4 overflow-auto rounded-2xl border border-line bg-panel p-4 sm:flex-row sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative sm:max-w-[55%]">
          <video key={clip.file} src={mediaUrl(job.id, clip.file)} controls autoPlay className="max-h-[70vh] w-full rounded-xl bg-black sm:w-auto" />
          {index > 0 && (
            <button onClick={() => onIndex(index - 1)} aria-label="Vídeo anterior" className="absolute left-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-black/60 hover:bg-black/80">
              <ChevronLeft className="size-5" />
            </button>
          )}
          {index < items.length - 1 && (
            <button onClick={() => onIndex(index + 1)} aria-label="Próximo vídeo" className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-black/60 hover:bg-black/80">
              <ChevronRight className="size-5" />
            </button>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold">“{titleOf(item)}”</h3>
            <button onClick={onClose} className="text-muted hover:text-white" aria-label="Fechar (Esc)">
              <X className="size-5" />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge tone="accent">
              <Star className="size-3" /> nota {clip.score}/10
            </Badge>
            <Badge>
              do minuto {fmtTime(clip.start)} ao {fmtTime(clip.end)}
            </Badge>
            <Badge>{prettyName(job.template)}</Badge>
          </div>
          <p className="mt-4 text-sm leading-relaxed text-white/80">
            <span className="text-muted">Por que a IA escolheu: </span>
            {clip.reason || '—'}
          </p>
          {clip.narration && (
            <p className="mt-3 text-sm leading-relaxed text-white/80">
              <span className="text-muted">Narração: </span>“{clip.narration}”
            </p>
          )}
          <p className="mt-3 break-all text-xs text-muted">Vídeo original: {cleanTitle(job.title)}</p>
          <p className="mt-1 text-xs text-muted">
            {index + 1} de {items.length} · use ← → para navegar
          </p>
          <div className="mt-auto flex flex-wrap gap-2 pt-5">
            <Button variant="primary" icon={<FolderOpen className="size-4" />} onClick={() => bridge.showItem(clipPath(item))}>
              Pegar o arquivo
            </Button>
            <Button icon={<Repeat className="size-4" />} onClick={() => editAgain({ source: job.source, context: '', template: job.template, options: job.options })}>
              Outro corte deste vídeo
            </Button>
            <Button variant="ghost" className="ml-auto hover:text-red-300" icon={<Trash2 className="size-4" />} onClick={() => onDelete(item)}>
              Apagar
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function ClipsPage() {
  const { jobs, go, toast, clipsJob, showClips } = useStore()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'recent' | 'score'>('recent')
  const [playing, setPlaying] = useState<number | null>(null)
  const onlyJob = jobs.find((j) => j.id === clipsJob)

  const items = useMemo(() => {
    const all: Item[] = jobs.flatMap((job) => (job.status === 'done' && (!clipsJob || job.id === clipsJob) ? job.clips.map((clip) => ({ job, clip })) : []))
    const term = q.trim().toLowerCase()
    const filtered = term ? all.filter((i) => `${i.job.context} ${i.clip.reason} ${i.job.title}`.toLowerCase().includes(term)) : all
    return sort === 'score' ? [...filtered].sort((a, b) => b.clip.score - a.clip.score) : filtered
  }, [jobs, q, sort, clipsJob])

  const remove = async (i: Item) => {
    if (!(await confirmAction({ title: 'Apagar este vídeo?', text: 'O arquivo sai do seu computador.', ok: 'Apagar vídeo', cancel: 'Manter', danger: true }))) return
    try {
      await api.deleteClip(i.job.id, i.clip.file)
      setPlaying(null)
      toast('Vídeo apagado', 'ok')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const total = jobs.reduce((n, j) => n + (j.status === 'done' ? j.clips.length : 0), 0)

  return (
    <>
      <PageHeader title="Vídeos prontos" subtitle={total ? `${plural(total, 'vídeo pronto', 'vídeos prontos')} para postar.` : 'Seus Shorts aparecem aqui.'} />
      {onlyJob && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel-2/50 px-4 py-2.5 text-sm">
          Mostrando só os vídeos de <b>“{onlyJob.context}”</b>
          <button className="ml-auto text-accent hover:underline" onClick={() => showClips(null)}>
            Ver todos
          </button>
        </div>
      )}
      {total > 0 && (
        <div className="mb-5 flex flex-wrap gap-3">
          <div className="relative min-w-52 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input className="pl-9" placeholder="Buscar pelo que você pediu…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Segmented
            value={sort}
            options={[
              ['recent', 'Recentes'],
              ['score', 'Melhor nota']
            ]}
            onChange={setSort}
          />
        </div>
      )}

      {items.length === 0 ? (
        q.trim() ? (
          <div className="rounded-2xl border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
            Nada encontrado para “{q}”.{' '}
            <button className="text-accent hover:underline" onClick={() => setQ('')}>
              Limpar busca
            </button>
          </div>
        ) : (
          <Empty
            icon={<Film className="size-7" />}
            title="Nenhum vídeo pronto ainda"
            text="Os Shorts feitos aparecem aqui, prontos para postar."
            action={
              <Button variant="primary" onClick={() => go('new')}>
                Fazer um corte
              </Button>
            }
          />
        )
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
          {items.map((i, k) => (
            <div key={i.job.id + i.clip.file} className="group overflow-hidden rounded-2xl border border-line bg-panel">
              <button onClick={() => setPlaying(k)} className="relative block aspect-[9/16] w-full overflow-hidden bg-black" aria-label="Assistir">
                {i.clip.thumbnail ? (
                  <img src={mediaUrl(i.job.id, i.clip.thumbnail)} alt="" className="h-full w-full object-cover transition group-hover:scale-105" />
                ) : (
                  <Film className="mx-auto size-8 text-muted" />
                )}
                <span className="absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition group-hover:bg-black/40 group-hover:opacity-100">
                  <span className="grid size-12 place-items-center rounded-full bg-white/90 text-black">
                    <Play className="ml-0.5 size-5" />
                  </span>
                </span>
                <span className="absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-xs font-semibold">★ {i.clip.score}</span>
                <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-xs">{fmtTime(i.clip.end - i.clip.start)}</span>
              </button>
              <div className="p-3">
                <p className="line-clamp-2 text-sm font-medium">{titleOf(i)}</p>
                <div className="mt-1.5 flex items-center justify-between text-xs text-muted">
                  <span className="truncate">{fmtAgo(i.job.created_at)}</span>
                  <button className="flex items-center gap-1 hover:text-white" onClick={() => bridge.showItem(clipPath(i))} aria-label="Mostrar na pasta">
                    <FolderOpen className="size-4" /> Pasta
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {playing !== null && items[playing] && (
        <Player items={items} index={playing} onIndex={setPlaying} onClose={() => setPlaying(null)} onDelete={remove} />
      )}
    </>
  )
}
