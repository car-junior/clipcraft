import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, wsUrl, type Health, type Job, type JobOptions, type LiveSession, type SetupOverview, type SetupTask, type Settings, type Template } from './api'

export type Page = 'new' | 'queue' | 'clips' | 'lives' | 'templates' | 'settings' | 'help'

interface Toast {
  id: number
  kind: 'ok' | 'error' | 'info'
  text: string
}

interface Store {
  page: Page
  go(p: Page): void
  jobs: Job[]
  lives: LiveSession[]
  templates: Template[]
  settings: Settings | null
  health: Health | null
  setup: SetupOverview | null
  tasks: Record<string, SetupTask>
  reloadSetup(): Promise<void>
  connected: boolean
  reloadTemplates(): Promise<void>
  reloadSettings(): Promise<void>
  reloadHealth(): Promise<void>
  toast(text: string, kind?: Toast['kind']): void
  toasts: Toast[]
  focusJob: string | null
  setFocusJob(id: string | null): void
  tourOpen: boolean
  startTour(): void
  endTour(): void
  /** Uma tela com alterações não salvas pode impedir a troca de tela (devolve false para ficar). */
  setLeaveGuard(fn: (() => Promise<boolean>) | null): void
  /** Novo corte preenchido (ex.: "Editar e tentar de novo"). */
  draft: JobDraft | null
  editAgain(d: JobDraft): void
  clearDraft(): void
  /** Vídeos prontos filtrados por um corte. */
  clipsJob: string | null
  showClips(jobId: string | null): void
}

export interface JobDraft {
  source: string
  context: string
  template: string
  options: Partial<JobOptions>
}

const TOUR_KEY = 'clipcraft.tour.done'

const Ctx = createContext<Store | null>(null)

export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('StoreProvider ausente')
  return s
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [page, setPage] = useState<Page>('new')
  const [jobsMap, setJobsMap] = useState<Record<string, Job>>({})
  const [livesMap, setLivesMap] = useState<Record<string, LiveSession>>({})
  const [templates, setTemplates] = useState<Template[]>([])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [health, setHealth] = useState<Health | null>(null)
  const [setup, setSetup] = useState<SetupOverview | null>(null)
  const [tasks, setTasks] = useState<Record<string, SetupTask>>({})
  const [connected, setConnected] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [focusJob, setFocusJob] = useState<string | null>(null)
  const toastId = useRef(0)
  const [tourOpen, setTourOpen] = useState(() => !localStorage.getItem(TOUR_KEY))
  const startTour = useCallback(() => setTourOpen(true), [])
  const guard = useRef<(() => Promise<boolean>) | null>(null)
  const setLeaveGuard = useCallback((fn: (() => Promise<boolean>) | null) => void (guard.current = fn), [])
  const go = useCallback(async (p: Page) => {
    if (guard.current && !(await guard.current())) return
    guard.current = null
    setPage(p)
  }, [])
  const [draft, setDraft] = useState<JobDraft | null>(null)
  const editAgain = useCallback(
    (d: JobDraft) => {
      setDraft(d)
      go('new')
    },
    [go]
  )
  const clearDraft = useCallback(() => setDraft(null), [])
  const [clipsJob, setClipsJob] = useState<string | null>(null)
  const showClips = useCallback(
    (jobId: string | null) => {
      setClipsJob(jobId)
      go('clips')
    },
    [go]
  )
  const endTour = useCallback(() => {
    localStorage.setItem(TOUR_KEY, '1')
    setTourOpen(false)
  }, [])

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastId.current
    setToasts((t) => [...t, { id, kind, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])

  const reloadTemplates = useCallback(async () => setTemplates(await api.templates()), [])
  const reloadSettings = useCallback(async () => setSettings(await api.settings()), [])
  const reloadHealth = useCallback(async () => setHealth(await api.health()), [])
  const reloadSetup = useCallback(async () => {
    const s = await api.setup()
    setSetup(s)
    setTasks((t) => ({ ...t, ...Object.fromEntries(s.running_tasks.map((x) => [x.id, x])) }))
  }, [])

  // Carga inicial
  useEffect(() => {
    api.jobs().then((js) => setJobsMap(Object.fromEntries(js.map((j) => [j.id, j]))))
    api.lives().then((ls) => setLivesMap(Object.fromEntries(ls.map((l) => [l.id, l]))))
    reloadTemplates()
    reloadSettings()
    reloadHealth().then(() => null)
    reloadSetup()
  }, [reloadTemplates, reloadSettings, reloadHealth, reloadSetup])

  // Primeira abertura: se falta algo, começa na tela de configuração
  const sentToSetup = useRef(false)
  useEffect(() => {
    if (health && !health.ready && !sentToSetup.current) {
      sentToSetup.current = true
      setPage('settings')
    }
  }, [health])

  const refreshAfterTask = useRef(() => {})
  refreshAfterTask.current = () => {
    reloadSetup()
    reloadHealth()
    reloadSettings()
  }

  // Eventos em tempo real
  useEffect(() => {
    let ws: WebSocket | null = null
    let closed = false
    let retry: ReturnType<typeof setTimeout>
    const connect = () => {
      ws = new WebSocket(wsUrl())
      ws.onopen = () => {
        setConnected(true)
        api.jobs().then((js) => setJobsMap(Object.fromEntries(js.map((j) => [j.id, j]))))
      }
      ws.onclose = () => {
        setConnected(false)
        if (!closed) retry = setTimeout(connect, 1500)
      }
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data)
        if (msg.type === 'job') {
          const j = msg.data as Job
          setJobsMap((m) => {
            const prev = m[j.id]
            if (prev?.status === 'running' && j.status === 'done') {
              const n = j.clips.length
              if (n) toast(`Pronto: ${n === 1 ? '1 Short' : `${n} Shorts`} de “${j.context}”`, 'ok')
              else toast(`A IA não achou “${j.context}” nesse vídeo. Veja em Meus cortes.`, 'info')
              notifyDone(j)
            } else if (prev?.status === 'running' && j.status === 'error') {
              toast(j.message, 'error')
            }
            return { ...m, [j.id]: { ...prev, ...j, logs: prev?.logs } }
          })
        } else if (msg.type === 'job_deleted') {
          setJobsMap((m) => {
            const n = { ...m }
            delete n[msg.data.id]
            return n
          })
        } else if (msg.type === 'setup') {
          const t = msg.data as SetupTask
          setTasks((m) => ({ ...m, [t.id]: t }))
          if (t.status !== 'running') {
            refreshAfterTask.current()
            if (t.status === 'done' && t.id !== 'ollama') toast(t.message, 'ok')
            if (t.status === 'error') toast(`${t.label}: ${t.error}`, 'error')
          }
        } else if (msg.type === 'live') {
          setLivesMap((m) => ({ ...m, [msg.data.id]: msg.data }))
        } else if (msg.type === 'log') {
          setJobsMap((m) => {
            const j = m[msg.data.job_id]
            if (!j) return m
            const logs = [...(j.logs ?? []), msg.data.line].slice(-300)
            return { ...m, [j.id]: { ...j, logs } }
          })
        }
      }
    }
    connect()
    return () => {
      closed = true
      clearTimeout(retry)
      ws?.close()
    }
  }, [toast])

  const jobs = useMemo(() => Object.values(jobsMap).sort((a, b) => b.created_at - a.created_at), [jobsMap])
  const lives = useMemo(() => Object.values(livesMap).sort((a, b) => b.started_at - a.started_at), [livesMap])

  const value: Store = {
    page,
    go,
    jobs,
    lives,
    templates,
    settings,
    health,
    setup,
    tasks,
    reloadSetup,
    connected,
    reloadTemplates,
    reloadSettings,
    reloadHealth,
    toast,
    toasts,
    focusJob,
    setFocusJob,
    tourOpen,
    startTour,
    endTour,
    setLeaveGuard,
    draft,
    editAgain,
    clearDraft,
    clipsJob,
    showClips
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** Aviso do Windows quando um corte termina (útil em esperas longas com o app minimizado). */
function notifyDone(j: Job) {
  try {
    if (!('Notification' in window) || document.hasFocus()) return
    const n = j.clips.length
    const go = () =>
      new Notification(n ? 'Seus Shorts estão prontos' : 'Corte terminado sem resultado', {
        body: n ? `${n === 1 ? '1 Short' : `${n} Shorts`} de “${j.context}”` : `A IA não achou “${j.context}”.`
      })
    if (Notification.permission === 'granted') go()
    else if (Notification.permission !== 'denied') Notification.requestPermission().then((p) => p === 'granted' && go())
  } catch {
    /* sem notificações */
  }
}
