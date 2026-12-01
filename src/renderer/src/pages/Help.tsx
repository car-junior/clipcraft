import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BookOpen, ChevronDown, Compass, Search, Send, Sparkles } from 'lucide-react'
import { api } from '../lib/api'
import { useStore } from '../lib/store'
import { Button, Card, PageHeader, cx } from '../components/ui'

interface Section {
  title: string
  body: string
}
interface Msg {
  role: 'user' | 'ai'
  text: string
  sources?: string[]
  ai?: boolean
}

const QUICK = [
  'Como faço meu primeiro corte?',
  'Como baixo um vídeo do YouTube?',
  'Como corto uma live ao vivo?',
  'Qual modelo de IA devo usar?',
  'Como deixo a legenda bonita?',
  'Meu computador ficou lento'
]

/** Markdown bem simples do guia: **negrito**, listas e parágrafos. */
function Md({ text }: { text: string }) {
  const inline = (s: string): ReactNode[] =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') ? <strong key={i} className="text-white">{p.slice(2, -2)}</strong> : p))
  const blocks: ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  const flush = () => {
    if (!list) return
    const L = list.ordered ? 'ol' : 'ul'
    blocks.push(
      <L key={blocks.length} className={cx('space-y-1 pl-5', list.ordered ? 'list-decimal' : 'list-disc')}>
        {list.items.map((it, i) => (
          <li key={i}>{inline(it)}</li>
        ))}
      </L>
    )
    list = null
  }
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(\d+\.|-)\s+(.*)$/)
    if (m) {
      const ordered = m[1] !== '-'
      if (!list || list.ordered !== ordered) {
        flush()
        list = { ordered, items: [] }
      }
      list.items.push(m[2])
    } else {
      flush()
      if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line)}</p>)
    }
  }
  flush()
  return <div className="space-y-2 text-sm leading-relaxed text-white/80">{blocks}</div>
}

export function HelpPage() {
  const { startTour } = useStore()
  const [sections, setSections] = useState<Section[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [q, setQ] = useState('')
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api.help().then(setSections).catch(() => {})
  }, [])
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [msgs, busy])

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase()
    return f ? sections.filter((s) => (s.title + s.body).toLowerCase().includes(f)) : sections
  }, [sections, filter])

  const ask = async (question: string) => {
    const text = question.trim()
    if (!text || busy) return
    setQ('')
    setMsgs((m) => [...m, { role: 'user', text }])
    setBusy(true)
    try {
      const r = await api.ask(text)
      setMsgs((m) => [...m, { role: 'ai', text: r.answer, sources: r.sources, ai: r.ai }])
    } catch (e) {
      setMsgs((m) => [...m, { role: 'ai', text: (e as Error).message }])
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Dúvidas"
        subtitle="Pergunte do seu jeito ou consulte o guia. Quem responde é a IA do seu computador, com base no guia do app."
        actions={
          <Button icon={<Compass className="size-4" />} onClick={startTour}>
            Fazer o tour de novo
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        {/* Perguntar */}
        <Card className="flex min-h-[420px] flex-col">
          <div className="flex items-center gap-2 border-b border-line px-5 py-4 font-semibold">
            <Sparkles className="size-4 text-accent" /> Pergunte ao assistente
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto p-5">
            {msgs.length === 0 && (
              <div className="space-y-3">
                <p className="text-sm text-muted">Comece por uma destas:</p>
                <div className="flex flex-wrap gap-2">
                  {QUICK.map((x) => (
                    <button
                      key={x}
                      onClick={() => ask(x)}
                      className="rounded-full border border-line px-3 py-1.5 text-xs text-muted transition hover:border-accent hover:text-white"
                    >
                      {x}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) =>
              m.role === 'user' ? (
                <div key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-accent px-4 py-2.5 text-sm text-white">
                  {m.text}
                </div>
              ) : (
                <div key={i} className="max-w-[92%] rounded-2xl rounded-bl-md border border-line bg-panel-2 px-4 py-3">
                  <Md text={m.text} />
                  {!!m.sources?.length && (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-2">
                      {m.sources.map((s) => (
                        <button
                          key={s}
                          onClick={() => setOpen(s)}
                          className="rounded-md bg-black/30 px-2 py-0.5 text-[11px] text-muted hover:text-white"
                        >
                          <BookOpen className="mr-1 inline size-3" />
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                  {m.ai === false && <p className="mt-2 text-[11px] text-amber-200">A IA está desligada; mostrei o trecho do guia.</p>}
                </div>
              )
            )}
            {busy && (
              <div className="flex w-fit items-center gap-2 rounded-2xl border border-line bg-panel-2 px-4 py-3 text-sm text-muted">
                <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" /> Pensando…
              </div>
            )}
            <div ref={end} />
          </div>
          <form
            className="flex gap-2 border-t border-line p-3"
            onSubmit={(e) => {
              e.preventDefault()
              ask(q)
            }}
          >
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Ex.: como coloco música de fundo?"
              className="min-w-0 flex-1 rounded-xl border border-line bg-panel-2 px-4 py-2.5 text-sm outline-none focus:border-accent"
            />
            <Button type="submit" variant="primary" disabled={!q.trim() || busy} icon={<Send className="size-4" />}>
              Perguntar
            </Button>
          </form>
        </Card>

        {/* Guia */}
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Procurar no guia…"
              className="w-full rounded-xl border border-line bg-panel px-9 py-2.5 text-sm outline-none focus:border-accent"
            />
          </div>
          {shown.map((s) => (
            <Card key={s.title}>
              <button onClick={() => setOpen(open === s.title ? null : s.title)} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left">
                <span className="font-medium">{s.title}</span>
                <ChevronDown className={cx('size-4 shrink-0 text-muted transition', open === s.title && 'rotate-180')} />
              </button>
              {open === s.title && (
                <div className="border-t border-line px-5 py-4">
                  <Md text={s.body} />
                </div>
              )}
            </Card>
          ))}
          {!shown.length && <p className="text-sm text-muted">Nada no guia com “{filter}”. Pergunte ao assistente ao lado.</p>}
        </div>
      </div>
    </>
  )
}
