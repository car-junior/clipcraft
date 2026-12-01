import { useEffect, useState } from 'react'
import { Radio, Square } from 'lucide-react'
import { api, DEFAULT_OPTIONS, fmtTime, type LiveSession } from '../lib/api'
import { useStore } from '../lib/store'
import { Badge, Button, Card, Empty, Field, Input, PageHeader, Select, Slider, TextArea, confirmAction } from '../components/ui'
import { prettyName, layoutName } from '../components/TemplatePreview'

function Elapsed({ live }: { live: LiveSession }) {
  const [now, setNow] = useState(Date.now() / 1000)
  useEffect(() => {
    if (live.status !== 'recording') return
    const t = setInterval(() => setNow(Date.now() / 1000), 1000)
    return () => clearInterval(t)
  }, [live.status])
  const end = live.stopped_at ?? now
  return <span className="tabular-nums">{fmtTime(Math.max(0, end - live.started_at))}</span>
}

export function LivesPage() {
  const { lives, jobs, templates, toast, go, health } = useStore()
  const [url, setUrl] = useState('')
  const [context, setContext] = useState('')
  const [template, setTemplate] = useState('')
  const [minutes, setMinutes] = useState(5)
  const [busy, setBusy] = useState(false)

  // Comparação precisa de dois vídeos, então não serve para live
  const usable = templates.filter((t) => t.layout !== 'comparison')
  useEffect(() => {
    if (!template && usable.length) setTemplate(usable[0].name)
  }, [usable, template])

  const start = async () => {
    setBusy(true)
    try {
      await api.startLive({ url: url.trim(), context: context.trim(), template, segment_minutes: minutes, options: DEFAULT_OPTIONS })
      toast('Gravação iniciada. Os cortes saem a cada bloco gravado.', 'ok')
      setUrl('')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const urlOk = /^https?:\/\/\S+\.\S+/.test(url.trim())
  const ok = urlOk && context.trim().length >= 2 && !!template && !!health?.ready
  const missing = !health?.ready
    ? 'Antes, termine a instalação em Ajustes.'
    : !urlOk
      ? 'Cole o link da live.'
      : context.trim().length < 2
        ? 'Diga o que procurar.'
        : ''

  return (
    <>
      <PageHeader title="Lives" subtitle="Grave uma live ao vivo e receba os cortes enquanto ela ainda está rolando." />
      <div className="grid gap-5 lg:grid-cols-[400px_1fr]">
        <Card className="space-y-4 p-5 sm:p-6 lg:self-start">
          <h2 className="flex items-center gap-2 font-semibold">
            <Radio className="size-4 text-red-400" /> Nova gravação
          </h2>
          <Field label="Link da live" hint="Twitch, YouTube Live, Kick…">
            <Input placeholder="https://www.twitch.tv/canal" value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <Field label="O que procurar">
            <TextArea rows={2} placeholder="Ex.: carros batendo" value={context} onChange={(e) => setContext(e.target.value)} />
          </Field>
          <Field label="Estilo do Short" hint="Comparação não aparece aqui: ela precisa de dois vídeos.">
            <Select value={template} onChange={(e) => setTemplate(e.target.value)}>
              {usable.map((t) => (
                <option key={t.name} value={t.name}>
                  {prettyName(t.name)} ({layoutName(t.layout)})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Gerar cortes a cada" hint={`A live é gravada em blocos. O primeiro corte começa a ser preparado depois de ${minutes} min.`}>
            <Slider value={minutes} min={1} max={30} format={(v) => `${v} min`} onChange={setMinutes} />
          </Field>
          <Button variant="primary" className="w-full" disabled={!ok} loading={busy} icon={<Radio className="size-4" />} onClick={start}>
            Começar a gravar
          </Button>
          {missing ? <p className="text-center text-xs text-muted">{missing}</p> : <p className="text-center text-xs text-muted">Deixe o app aberto durante a gravação.</p>}
        </Card>

        <div className="space-y-3">
          {lives.length === 0 ? (
            <Empty icon={<Radio className="size-7" />} title="Nenhuma live gravando" text="Preencha o formulário para começar. Live que já acabou? Use o Novo corte com o link do vídeo." />
          ) : (
            lives.map((l) => {
              const lj = jobs.filter((j) => l.job_ids.includes(j.id))
              const clips = lj.reduce((n, j) => n + j.clips.length, 0)
              return (
                <Card key={l.id} className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {l.status === 'recording' ? (
                          <Badge tone="error">
                            <span className="size-2 animate-pulse rounded-full bg-red-400" /> AO VIVO
                          </Badge>
                        ) : l.status === 'error' ? (
                          <Badge tone="error">Erro</Badge>
                        ) : (
                          <Badge>{l.status === 'stopping' ? 'Parando…' : 'Encerrada'}</Badge>
                        )}
                        <span className="text-sm text-muted">
                          <Elapsed live={l} />
                        </span>
                      </div>
                      <h3 className="mt-1.5 truncate font-semibold">{l.url}</h3>
                      <p className="text-sm text-muted">
                        “{l.context}” · {prettyName(l.template)} · cortes a cada {l.segment_minutes} min
                      </p>
                    </div>
                    {l.status === 'recording' && (
                      <Button size="sm" variant="danger" icon={<Square className="size-3.5" />} onClick={async () => {
                          if (!(await confirmAction({ title: 'Parar a gravação?', text: 'O que já foi gravado continua sendo cortado.', ok: 'Parar', cancel: 'Continuar gravando', danger: true }))) return
                          try {
                            await api.stopLive(l.id)
                          } catch (e) {
                            toast((e as Error).message, 'error')
                          }
                        }}>
                        Parar
                      </Button>
                    )}
                  </div>
                  {l.error && <p className="mt-3 rounded-lg bg-red-500/10 p-2.5 text-sm text-red-300">{l.error}</p>}
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                    {[
                      ['Blocos gravados', l.segments],
                      ['Analisando', lj.filter((j) => j.status === 'running' || j.status === 'queued').length],
                      ['Vídeos prontos', clips]
                    ].map(([k, v]) => (
                      <div key={k} className="rounded-xl bg-bg py-3">
                        <div className="text-xl font-semibold">{v}</div>
                        <div className="text-xs text-muted">{k}</div>
                      </div>
                    ))}
                  </div>
                  {clips > 0 && (
                    <button className="mt-3 text-sm text-accent hover:underline" onClick={() => go('clips')}>
                      Ver vídeos prontos →
                    </button>
                  )}
                </Card>
              )
            })
          )}
        </div>
      </div>
    </>
  )
}
