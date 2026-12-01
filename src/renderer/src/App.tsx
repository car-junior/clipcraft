import { AlertTriangle, CheckCircle2, Film, HelpCircle, Info, LayoutTemplate, ListVideo, Plus, Radio, Scissors, Settings2, XCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { useStore, type Page } from './lib/store'
import { ConfirmHost, cx } from './components/ui'
import { NewClipPage } from './pages/NewClip'
import { QueuePage } from './pages/Queue'
import { ClipsPage } from './pages/Clips'
import { LivesPage } from './pages/Lives'
import { TemplatesPage } from './pages/Templates'
import { SettingsPage } from './pages/Settings'
import { HelpPage } from './pages/Help'
import { Tour } from './components/Tour'
import { TitleBar } from './components/TitleBar'

const NAV: { id: Page; label: string; icon: ReactNode }[] = [
  { id: 'new', label: 'Novo corte', icon: <Plus className="size-5" /> },
  { id: 'queue', label: 'Meus cortes', icon: <ListVideo className="size-5" /> },
  { id: 'clips', label: 'Vídeos prontos', icon: <Film className="size-5" /> },
  { id: 'lives', label: 'Lives', icon: <Radio className="size-5" /> },
  { id: 'templates', label: 'Meus estilos', icon: <LayoutTemplate className="size-5" /> },
  { id: 'settings', label: 'Ajustes', icon: <Settings2 className="size-5" /> },
  { id: 'help', label: 'Dúvidas', icon: <HelpCircle className="size-5" /> }
]

export function App() {
  const { page, go, jobs, lives, health, connected, toasts } = useStore()
  const running = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length
  const recording = lives.filter((l) => l.status === 'recording').length

  const badge = (id: Page) => (id === 'queue' ? running : id === 'lives' ? recording : 0)

  const missing = health ? Object.values(health.steps).filter((ok) => !ok).length : 0
  const problems: { text: string; action?: Page }[] =
    missing && page !== 'settings' ? [{ text: 'Falta terminar a instalação (1 clique).', action: 'settings' }] : []

  return (
    <div className="flex h-full flex-col">
    <TitleBar />
    <div className="flex min-h-0 flex-1">
      {/* Barra lateral: ícones em telas médias, completa em telas grandes, escondida no celular */}
      <aside className="hidden w-[72px] shrink-0 flex-col border-r border-line bg-panel/60 md:flex lg:w-60">
        <nav className="flex-1 space-y-1 px-3 py-3">
          {NAV.map((n) => (
            <button
              key={n.id}
              data-tour={n.id}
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
        {!connected && (
          <div className="hidden px-5 py-4 text-xs text-amber-200 lg:block">
            <span className="mr-2 inline-block size-2 animate-pulse rounded-full bg-amber-400" />
            Reconectando ao motor…
          </div>
        )}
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
                    Terminar
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 sm:px-8 md:pb-24 md:pt-8 lg:pb-10">
            {page === 'new' && <NewClipPage />}
            {page === 'queue' && <QueuePage />}
            {page === 'clips' && <ClipsPage />}
            {page === 'lives' && <LivesPage />}
            {page === 'templates' && <TemplatesPage />}
            {page === 'settings' && <SettingsPage />}
            {page === 'help' && <HelpPage />}
          </div>
        </div>
      </main>

      {/* Navegação inferior em janelas estreitas */}
      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-7 border-t border-line bg-panel/95 backdrop-blur md:hidden">
        {NAV.map((n) => (
          <button
            key={n.id}
            data-tour={n.id}
            onClick={() => go(n.id)}
            className={cx('relative flex min-w-0 flex-col items-center gap-1 px-0.5 py-2.5 text-[11px] leading-tight', page === n.id ? 'text-accent' : 'text-muted')}
          >
            {n.icon}
            <span className="truncate">{n.label}</span>
            {badge(n.id) > 0 && <span className="absolute right-1/4 top-1.5 size-2 rounded-full bg-accent" />}
          </button>
        ))}
      </nav>

      <Tour />
      <ConfirmHost />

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
    </div>
  )
}
