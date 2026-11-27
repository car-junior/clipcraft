import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, wsUrl, type Health, type Job, type LiveSession, type Settings, type Template } from './api'

export type Page = 'new' | 'queue' | 'clips' | 'lives' | 'templates' | 'settings'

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
  connected: boolean
  reloadTemplates(): Promise<void>
  reloadSettings(): Promise<void>
  reloadHealth(): Promise<void>
  toast(text: string, kind?: Toast['kind']): void
  toasts: Toast[]
  focusJob: string | null
  setFocusJob(id: string | null): void
}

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
  const [connected, setConnected] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [focusJob, setFocusJob] = useState<string | null>(null)
  const toastId = useRef(0)

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastId.current
    setToasts((t) => [...t, { id, kind, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])

  const reloadTemplates = useCallback(async () => setTemplates(await api.templates()), [])
  const reloadSettings = useCallback(async () => setSettings(await api.settings()), [])
  const reloadHealth = useCallback(async () => setHealth(await api.health()), [])

  // Carga inicial
  useEffect(() => {
    api.jobs().then((js) => setJobsMap(Object.fromEntries(js.map((j) => [j.id, j]))))
    api.lives().then((ls) => setLivesMap(Object.fromEntries(ls.map((l) => [l.id, l]))))
    reloadTemplates()
    reloadSettings()
    reloadHealth()
  }, [reloadTemplates, reloadSettings, reloadHealth])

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
              toast(`Pronto: ${j.clips.length} clipe(s) de “${j.context}”`, 'ok')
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
    go: setPage,
    jobs,
    lives,
    templates,
    settings,
    health,
    connected,
    reloadTemplates,
    reloadSettings,
    reloadHealth,
    toast,
    toasts,
    focusJob,
    setFocusJob
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
