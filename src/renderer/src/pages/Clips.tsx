import { useMemo, useState } from 'react'
import { Film, FolderOpen, Play, Search, Star, Trash2, X } from 'lucide-react'
import { api, bridge, fmtAgo, fmtTime, mediaUrl, type Clip, type Job } from '../lib/api'
import { useStore } from '../lib/store'
import { Badge, Button, Empty, Input, PageHeader, cx } from '../components/ui'

interface Item {
  job: Job
  clip: Clip
}

function Player({ item, onClose }: { item: Item; onClose(): void }) {
  const { job, clip } = item
  const path = `${job.output_dir}\\clips\\${clip.file}`
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="flex max-h-full w-full max-w-4xl flex-col gap-4 overflow-auto rounded-2xl border border-line bg-panel p-4 sm:flex-row sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <video src={mediaUrl(job.id, clip.file)} controls autoPlay className="max-h-[70vh] w-full rounded-xl bg-black sm:w-auto sm:max-w-[55%]" />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold">“{job.context}”</h3>
            <button onClick={onClose} className="text-muted hover:text-white">
              <X className="size-5" />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge tone="accent">
              <Star className="size-3" /> {clip.score}/10
            </Badge>
            <Badge>
              {fmtTime(clip.start)} – {fmtTime(clip.end)}
            </Badge>
            <Badge>{job.template}</Badge>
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
          <p className="mt-3 break-all text-xs text-muted">Origem: {job.title}</p>
          <div className="mt-auto flex flex-wrap gap-2 pt-5">
            <Button variant="primary" icon={<FolderOpen className="size-4" />} onClick={() => bridge.showItem(path)}>
              Mostrar na pasta
            </Button>
            <Button onClick={() => bridge.openPath(path)}>Abrir no player</Button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function ClipsPage() {
  const { jobs, go, toast } = useStore()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'recent' | 'score'>('recent')
  const [playing, setPlaying] = useState<Item | null>(null)

  const items = useMemo(() => {
    const all: Item[] = jobs.flatMap((job) => (job.status === 'done' ? job.clips.map((clip) => ({ job, clip })) : []))
    const term = q.trim().toLowerCase()
    const filtered = term ? all.filter((i) => `${i.job.context} ${i.clip.reason} ${i.job.title}`.toLowerCase().includes(term)) : all
    return sort === 'score' ? [...filtered].sort((a, b) => b.clip.score - a.clip.score) : filtered
  }, [jobs, q, sort])

  const remove = async (i: Item) => {
    if (!confirm('Apagar este clipe do disco?')) return
    try {
      await api.deleteClip(i.job.id, i.clip.file)
      toast('Clipe apagado', 'ok')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  return (
    <>
      <PageHeader title="Clipes" subtitle={`${items.length} clipe(s) prontos para postar.`} />
      <div className="mb-5 flex flex-wrap gap-3">
        <div className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input className="pl-9" placeholder="Buscar por contexto ou motivo…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="inline-flex rounded-xl border border-line bg-bg p-1">
          {(
            [
              ['recent', 'Recentes'],
              ['score', 'Melhor nota']
            ] as const
          ).map(([id, l]) => (
            <button
              key={id}
              onClick={() => setSort(id)}
              className={cx('rounded-lg px-3 py-1.5 text-sm', sort === id ? 'bg-panel-2 text-white' : 'text-muted')}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <Empty
          icon={<Film className="size-7" />}
          title="Nenhum clipe ainda"
          text="Os clipes gerados aparecem aqui com miniatura, nota e o motivo da escolha."
          action={<Button variant="primary" onClick={() => go('new')}>Novo corte</Button>}
        />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
          {items.map((i) => (
            <div key={i.job.id + i.clip.file} className="group overflow-hidden rounded-2xl border border-line bg-panel">
              <button onClick={() => setPlaying(i)} className="relative block aspect-[9/16] w-full overflow-hidden bg-black">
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
                <span className="absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold">★ {i.clip.score}</span>
                <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px]">
                  {fmtTime(i.clip.end - i.clip.start)}
                </span>
              </button>
              <div className="p-3">
                <p className="line-clamp-2 text-sm" title={i.clip.reason}>
                  {i.clip.reason || i.job.context}
                </p>
                <div className="mt-2 flex items-center justify-between text-xs text-muted">
                  <span className="truncate">{fmtAgo(i.job.created_at)}</span>
                  <span className="flex gap-1">
                    <button title="Mostrar na pasta" className="hover:text-white" onClick={() => bridge.showItem(`${i.job.output_dir}\\clips\\${i.clip.file}`)}>
                      <FolderOpen className="size-4" />
                    </button>
                    <button title="Apagar" className="hover:text-red-300" onClick={() => remove(i)}>
                      <Trash2 className="size-4" />
                    </button>
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {playing && <Player item={playing} onClose={() => setPlaying(null)} />}
    </>
  )
}
