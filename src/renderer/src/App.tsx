import { AlertTriangle, CheckCircle2, Film, Info, LayoutTemplate, ListVideo, Plus, Radio, Scissors, Settings2, XCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { useStore, type Page } from './lib/store'
import { cx } from './components/ui'
import { NewClipPage } from './pages/NewClip'
import { QueuePage } from './pages/Queue'
import { ClipsPage } from './pages/Clips'
import { LivesPage } from './pages/Lives'
import { TemplatesPage } from './pages/Templates'
import { SettingsPage } from './pages/Settings'

const NAV: { id: Page; label: string; icon: ReactNode }[] = [
  { id: 'new', label: 'Novo corte', icon: <Plus className="size-5" /> },
  { id: 'queue', label: 'Fila', icon: <ListVideo className="size-5" /> },
  { id: 'clips', label: 'Clipes', icon: <Film className="size-5" /> },
  { id: 'lives', label: 'Lives', icon: <Radio className="size-5" /> },
  { id: 'templates', label: 'Templates', icon: <LayoutTemplate className="size-5" /> },
  { id: 'settings', label: 'Configurar', icon: <Settings2 className="size-5" /> }
]

export function App() {
  const { page, go, jobs, lives, health, connected, toasts } = useStore()
  const running = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length
  const recording = lives.filter((l) => l.status === 'recording').length

  const badge = (id: Page) => (id === 'queue' ? running : id === 'lives' ? recording : 0)

  const STEP_NAMES = { ffmpeg: 'ffmpeg', ollama: 'Ollama', model: 'modelo de visão', whisper: 'Whisper' } as const
  const missing = health ? (Object.keys(STEP_NAMES) as (keyof typeof STEP_NAMES)[]).filter((k) => !health.steps[k]) : []
  const problems: { text: string; action?: Page }[] =
    missing.length && page !== 'settings'
      ? [{ text: `Falta configurar: ${missing.map((k) => STEP_NAMES[k]).join(', ')}.`, action: 'settings' }]
      : []

  return (
    <div className="flex h-full">
      {/* Barra lateral: ícones em telas médias, completa em telas grandes, escondida no celular */}
      <aside className="hidden w-[72px] shrink-0 flex-col border-r border-line bg-panel/60 md:flex lg:w-60">
        <div className="flex h-16 items-center gap-3 px-4 lg:px-5">
          <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-accent to-accent-2">
            <Scissors className="size-5 text-white" />
          </div>
          <span className="hidden text-lg font-semibold lg:block">ClipCraft</span>
        </div>
        <nav className="flex-1 space-y-1 px-3 py-2">
          {NAV.map((n) => (
            <button
              key={n.id}
              onClick={() => go(n.id)}
              title={n.label}
              className={cx(
                'relative flex h-11 w-full items-center justify-center gap-3 rounded-xl px-3 text-sm font-medium transition lg:justify-start',
                page === n.id ? 'bg-accent/15 text-white' : 'text-muted hover:bg-panel-2 hover:text-white'
              )}
            >
              <span className={cx(page === n.id && 'text-accent')}>{n.icon}</span>
              <span className="hidden lg:block">{n.label}</span>
              {badge(n.id) > 0 && (
                <span className="absolute right-1.5 top-1.5 grid min-w-5 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white lg:static lg:ml-auto">
                  {badge(n.id)}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="hidden px-5 py-4 text-xs text-muted lg:block">
          <span className={cx('mr-2 inline-block size-2 rounded-full', connected ? 'bg-emerald-400' : 'bg-amber-400')} />
          {connected ? 'Motor conectado' : 'Reconectando…'}
          {health && <span className="float-right">v{health.version}</span>}
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        {problems.length > 0 && (
          <div className="space-y-px">
            {problems.map((p) => (
              <div key={p.text} className="flex items-center gap-3 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200 sm:px-8">
                <AlertTriangle className="size-4 shrink-0" />
                <span className="flex-1">{p.text}</span>
                {p.action && (
                  <button className="font-medium underline underline-offset-2" onClick={() => go(p.action!)}>
                    Configurar
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 sm:px-8 md:pb-10 md:pt-8">
            {page === 'new' && <NewClipPage />}
            {page === 'queue' && <QueuePage />}
            {page === 'clips' && <ClipsPage />}
            {page === 'lives' && <LivesPage />}
            {page === 'templates' && <TemplatesPage />}
            {page === 'settings' && <SettingsPage />}
          </div>
        </div>
      </main>

      {/* Navegação inferior em janelas estreitas */}
      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-6 border-t border-line bg-panel/95 backdrop-blur md:hidden">
        {NAV.map((n) => (
          <button
            key={n.id}
            onClick={() => go(n.id)}
            className={cx('relative flex flex-col items-center gap-1 py-2.5 text-[10px]', page === n.id ? 'text-accent' : 'text-muted')}
          >
            {n.icon}
            <span className="truncate">{n.label}</span>
            {badge(n.id) > 0 && <span className="absolute right-1/4 top-1.5 size-2 rounded-full bg-accent" />}
          </button>
        ))}
      </nav>

      {/* Notificações */}
      <div className="pointer-events-none fixed bottom-20 right-4 z-30 flex w-[min(380px,calc(100%-2rem))] flex-col gap-2 md:bottom-6">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              'pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 text-sm shadow-2xl backdrop-blur',
              t.kind === 'ok' && 'border-emerald-500/30 bg-emerald-950/90 text-emerald-100',
              t.kind === 'error' && 'border-red-500/30 bg-red-950/90 text-red-100',
              t.kind === 'info' && 'border-line bg-panel-2/95'
            )}
          >
            {t.kind === 'ok' ? (
              <CheckCircle2 className="size-5 shrink-0" />
            ) : t.kind === 'error' ? (
              <XCircle className="size-5 shrink-0" />
            ) : (
              <Info className="size-5 shrink-0" />
            )}
            <span className="break-words">{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
