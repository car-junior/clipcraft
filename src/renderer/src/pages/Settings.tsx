import { useEffect, useState } from 'react'
import { CheckCircle2, FolderOpen, KeyRound, PlugZap, Save, XCircle } from 'lucide-react'
import { api, bridge } from '../lib/api'
import { useStore } from '../lib/store'
import { Badge, Button, Card, Field, Input, PageHeader, Select, Toggle } from '../components/ui'

const PROVIDERS = [
  { label: 'OpenAI', url: '', model: 'gpt-4o-mini' },
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1', model: 'google/gemini-2.5-flash' },
  { label: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'gemini-2.5-flash' },
  { label: 'Groq', url: 'https://api.groq.com/openai/v1', model: 'meta-llama/llama-4-scout-17b-16e-instruct' },
  { label: 'Ollama (local)', url: 'http://localhost:11434/v1', model: 'llava' }
]

const WHISPER = [
  ['tiny', 'tiny · mais rápido (75 MB)'],
  ['base', 'base · equilibrado (140 MB)'],
  ['small', 'small · melhor (460 MB)'],
  ['medium', 'medium · ótimo, lento (1,5 GB)'],
  ['large-v3', 'large-v3 · máximo (3 GB, ideal com GPU)']
]

export function SettingsPage() {
  const { settings, health, reloadSettings, reloadHealth, toast } = useStore()
  const [form, setForm] = useState(settings)
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; reply?: string; error?: string } | null>(null)

  useEffect(() => setForm(settings), [settings])
  if (!form) return null

  const provider = PROVIDERS.find((p) => p.url === form.base_url)?.label ?? 'Outro'

  const save = async () => {
    setSaving(true)
    try {
      await api.saveSettings({ ...form, api_key: key ? key : null })
      setKey('')
      await Promise.all([reloadSettings(), reloadHealth()])
      toast('Ajustes salvos', 'ok')
      return true
    } catch (e) {
      toast((e as Error).message, 'error')
      return false
    } finally {
      setSaving(false)
    }
  }

  const runTest = async () => {
    if (!(await save())) return
    setTesting(true)
    setTest(null)
    try {
      setTest(await api.testAi())
    } finally {
      setTesting(false)
    }
  }

  return (
    <>
      <PageHeader title="Ajustes" subtitle="IA de visão, transcrição e onde os arquivos ficam." />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-4 p-5 sm:p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <KeyRound className="size-4 text-accent" /> IA de visão
          </h2>
          <p className="text-sm text-muted">
            É a IA que olha os frames e decide o que combina com o seu contexto. Funciona com qualquer serviço compatível com a API da OpenAI que aceite
            imagens.
          </p>
          <Field label="Serviço">
            <Select
              value={provider}
              onChange={(e) => {
                const p = PROVIDERS.find((x) => x.label === e.target.value)
                if (p) setForm({ ...form, base_url: p.url, vision_model: p.model })
              }}
            >
              {PROVIDERS.map((p) => (
                <option key={p.label}>{p.label}</option>
              ))}
              <option>Outro</option>
            </Select>
          </Field>
          {provider === 'Outro' && (
            <Field label="Endereço da API (base URL)">
              <Input value={form.base_url} placeholder="https://…/v1" onChange={(e) => setForm({ ...form, base_url: e.target.value })} />
            </Field>
          )}
          <Field
            label="Chave da API"
            hint={form.has_api_key ? `Uma chave já está salva (${form.api_key_hint || 'oculta'}). Deixe em branco para mantê-la.` : 'Fica salva só neste computador.'}
          >
            <Input type="password" value={key} placeholder={form.has_api_key ? '••••••••••••' : 'cole sua chave aqui'} onChange={(e) => setKey(e.target.value)} />
          </Field>
          <Field label="Modelo" hint="Use um modelo com visão. Modelos rápidos e baratos funcionam bem.">
            <Input value={form.vision_model} onChange={(e) => setForm({ ...form, vision_model: e.target.value })} />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" loading={saving && !testing} icon={<Save className="size-4" />} onClick={save}>
              Salvar
            </Button>
            <Button loading={testing} icon={<PlugZap className="size-4" />} onClick={runTest}>
              Salvar e testar
            </Button>
          </div>
          {test && (
            <div className={`flex gap-2 rounded-xl p-3 text-sm ${test.ok ? 'bg-emerald-500/10 text-emerald-200' : 'bg-red-500/10 text-red-200'}`}>
              {test.ok ? <CheckCircle2 className="size-5 shrink-0" /> : <XCircle className="size-5 shrink-0" />}
              <span className="break-words">{test.ok ? `Funcionando! Resposta: “${test.reply}”` : test.error}</span>
            </div>
          )}
        </Card>

        <div className="space-y-5">
          <Card className="space-y-4 p-5 sm:p-6">
            <h2 className="font-semibold">Transcrição (Whisper, roda no seu PC)</h2>
            <Field label="Modelo padrão" hint="Baixado automaticamente no primeiro uso. Templates podem sobrescrever.">
              <Select value={form.whisper_model} onChange={(e) => setForm({ ...form, whisper_model: e.target.value })}>
                {WHISPER.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                    {health?.whisper_cached.includes(v) ? ' ✓ baixado' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Idioma padrão">
              <Select value={form.whisper_language} onChange={(e) => setForm({ ...form, whisper_language: e.target.value })}>
                <option value="">Detectar sozinho</option>
                <option value="pt">Português</option>
                <option value="en">Inglês</option>
                <option value="es">Espanhol</option>
              </Select>
            </Field>
          </Card>

          <Card className="space-y-4 p-5 sm:p-6">
            <h2 className="font-semibold">Arquivos</h2>
            <Field label="Pasta dos clipes" hint={`Atual: ${form.resolved_output_dir}`}>
              <div className="flex gap-2">
                <Input value={form.output_dir} placeholder="Padrão do app" onChange={(e) => setForm({ ...form, output_dir: e.target.value })} />
                <Button
                  icon={<FolderOpen className="size-4" />}
                  onClick={async () => {
                    const p = await bridge.openFolder()
                    if (p) setForm({ ...form, output_dir: p })
                  }}
                />
              </div>
            </Field>
            <Toggle
              checked={form.keep_source_video}
              onChange={(v) => setForm({ ...form, keep_source_video: v })}
              label="Guardar o vídeo baixado"
              hint="Desligue para economizar espaço; o original é apagado depois dos cortes."
            />
            <Button size="sm" icon={<FolderOpen className="size-4" />} onClick={() => bridge.openPath(form.resolved_output_dir)}>
              Abrir pasta
            </Button>
          </Card>

          <Card className="space-y-3 p-5 sm:p-6">
            <h2 className="font-semibold">Sistema</h2>
            {[
              ['ffmpeg', health?.ffmpeg],
              ['ffprobe', health?.ffprobe]
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3 text-sm">
                <span>{k}</span>
                {v ? <Badge tone="ok">encontrado</Badge> : <Badge tone="error">não encontrado</Badge>}
              </div>
            ))}
            {!health?.ffmpeg && (
              <p className="text-xs text-muted">
                Instale no PowerShell: <code className="rounded bg-bg px-1.5 py-0.5">winget install Gyan.FFmpeg</code> e reinicie o app.
              </p>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
