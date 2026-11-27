import { useEffect, useState } from 'react'
import { AlertTriangle, RotateCw, Scissors } from 'lucide-react'
import { bridge, configure, type BackendState } from './lib/api'
import { StoreProvider } from './lib/store'
import { App } from './App'
import { Button } from './components/ui'

/** Espera o backend Python ficar pronto antes de montar o app. */
export function Boot() {
  const [state, setState] = useState<BackendState>({ status: 'starting', logs: [] })

  useEffect(() => {
    bridge.getBackend().then(setState)
    return bridge.onBackend(setState)
  }, [])

  if (state.status === 'ready') {
    configure(state.port, state.token)
    return (
      <StoreProvider>
        <App />
      </StoreProvider>
    )
  }

  return (
    <div className="grid h-full place-items-center p-6">
      <div className="w-full max-w-lg text-center">
        <div className="mx-auto mb-6 grid size-16 place-items-center rounded-2xl bg-gradient-to-br from-accent to-accent-2 shadow-xl shadow-accent/30">
          <Scissors className="size-8 text-white" />
        </div>
        <h1 className="text-2xl font-semibold">ClipCraft</h1>
        {state.status === 'starting' ? (
          <>
            <p className="mt-2 text-muted">Ligando o motor de vídeo…</p>
            <div className="mx-auto mt-6 h-1.5 w-48 overflow-hidden rounded-full bg-line">
              <div className="bar-running h-full w-full" />
            </div>
          </>
        ) : (
          <div className="mt-6 space-y-4 text-left">
            <div className="flex gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
              <AlertTriangle className="size-5 shrink-0" />
              <span>{state.error}</span>
            </div>
            {state.logs.length > 0 && (
              <pre className="max-h-56 overflow-auto rounded-xl border border-line bg-panel p-3 text-xs text-muted">
                {state.logs.slice(-30).join('\n')}
              </pre>
            )}
            <div className="text-center">
              <Button variant="primary" icon={<RotateCw className="size-4" />} onClick={() => bridge.restartBackend()}>
                Tentar de novo
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
