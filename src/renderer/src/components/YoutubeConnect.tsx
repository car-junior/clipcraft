import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, LogIn, LogOut, MonitorPlay, PlugZap, XCircle } from 'lucide-react'
import { api, bridge } from '../lib/api'
import { useStore } from '../lib/store'
import { Badge, Button, Card, Field, Select, cx } from './ui'

/** Botão que abre a janela de login do YouTube dentro do app. */
export function YoutubeLoginButton({
  onSuccess,
  label = 'Entrar no YouTube',
  size = 'md',
  variant = 'primary'
}: {
  onSuccess?: () => void
  label?: string
  size?: 'sm' | 'md'
  variant?: 'primary' | 'secondary'
}) {
  const { toast } = useStore()
  const [busy, setBusy] = useState(false)
  return (
    <Button
      size={size}
      variant={variant}
      loading={busy}
      icon={<LogIn className="size-4" />}
      onClick={async () => {
        setBusy(true)
        try {
          toast('Abrindo o navegador… Faça login na janela e ela fecha sozinha.', 'info')
          const r = await bridge.youtubeLogin()
          if (r.ok) {
            toast('Pronto! O app agora baixa do YouTube com a sua sessão.', 'ok')
            onSuccess?.()
          } else {
            toast(r.message ?? 'O login não foi concluído.', r.reason === 'closed' ? 'info' : 'error')
          }
        } finally {
          setBusy(false)
        }
      }}
    >
      {label}
    </Button>
  )
}

const BROWSERS = [
  ['', 'Não usar'],
  ['firefox', 'Firefox'],
  ['chrome', 'Google Chrome'],
  ['edge', 'Microsoft Edge'],
  ['brave', 'Brave'],
  ['opera', 'Opera']
] as const

/** Cartão da tela Configurar: estado da conexão com o YouTube. */
export function YoutubeCard() {
  const { settings, reloadSettings, toast } = useStore()
  const [status, setStatus] = useState<{ session: boolean; browser: string | null } | null>(null)
  const [testing, setTesting] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; title?: string; error?: string } | null>(null)
  const [showAlt, setShowAlt] = useState(false)

  const refresh = useCallback(async () => {
    const [b, s] = await Promise.all([bridge.youtubeStatus(), api.youtube()])
    setStatus({ session: s.session || b.loggedIn, browser: b.browser })
  }, [])
  useEffect(() => {
    refresh()
  }, [refresh])

  const connected = !!status?.session
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start gap-4">
        <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', connected ? 'bg-emerald-500/15 text-emerald-300' : 'bg-panel-2 text-red-400')}>
          <MonitorPlay className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted">Opcional</span>
            {connected ? <Badge tone="ok">conectado</Badge> : <Badge>não conectado</Badge>}
          </div>
          <h2 className="mt-0.5 text-lg font-semibold">Conta do YouTube</h2>
          <p className="text-sm text-muted">
            Às vezes o YouTube bloqueia downloads pedindo para “confirmar que você não é um robô”. Ao clicar em Entrar, abre uma janela do{' '}
            {status?.browser ?? 'Chrome/Edge'} só do ClipCraft (separada do seu navegador normal). Faça login nela e ela fecha sozinha. Sugestão:
            use uma conta secundária.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {connected ? (
            <>
              <Button
                icon={<PlugZap className="size-4" />}
                loading={testing}
                onClick={async () => {
                  setTesting(true)
                  setTest(null)
                  try {
                    setTest(await api.youtubeTest())
                  } finally {
                    setTesting(false)
                  }
                }}
              >
                Testar
              </Button>
              <YoutubeLoginButton variant="secondary" label="Atualizar" onSuccess={refresh} />
              <Button
                variant="ghost"
                icon={<LogOut className="size-4" />}
                onClick={async () => {
                  await bridge.youtubeLogout()
                  setTest(null)
                  await refresh()
                  toast('Você saiu da conta do YouTube no app.', 'info')
                }}
              >
                Sair
              </Button>
            </>
          ) : (
            <YoutubeLoginButton onSuccess={refresh} />
          )}
        </div>
      </div>

      {test && (
        <div className={cx('mt-4 flex gap-2 rounded-xl p-3 text-sm', test.ok ? 'bg-emerald-500/10 text-emerald-200' : 'bg-red-500/10 text-red-200')}>
          {test.ok ? <CheckCircle2 className="size-5 shrink-0" /> : <XCircle className="size-5 shrink-0" />}
          <span className="break-words">{test.ok ? `Funcionando: o YouTube liberou o vídeo “${test.title}”.` : test.error}</span>
        </div>
      )}

      {!connected && (
        <div className="mt-4">
          <button className="text-sm text-accent hover:underline" onClick={() => setShowAlt(!showAlt)}>
            {showAlt ? 'Fechar' : 'Prefere usar o login de um navegador que você já usa?'}
          </button>
          {showAlt && settings && (
            <Field
              className="mt-3 max-w-sm"
              label="Pegar a sessão do navegador"
              hint="O app lê o login do YouTube desse navegador. Chrome e Edge às vezes precisam estar fechados; o Firefox costuma funcionar melhor."
            >
              <Select
                value={settings.cookies_browser}
                onChange={async (e) => {
                  try {
                    await api.saveSettings({ cookies_browser: e.target.value })
                    await reloadSettings()
                  } catch (err) {
                    toast((err as Error).message, 'error')
                  }
                }}
              >
                {BROWSERS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      )}
    </Card>
  )
}
