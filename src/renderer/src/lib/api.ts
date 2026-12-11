// Tipos e cliente HTTP do backend Python.

export type BackendState =
  | { status: 'starting'; logs: string[] }
  | { status: 'installing'; step: string; progress: number | null; logs: string[] }
  | { status: 'ready'; port: number; token: string }
  | { status: 'error'; error: string; logs: string[] }

export interface Bridge {
  getBackend(): Promise<BackendState>
  restartBackend(): Promise<BackendState>
  onBackend(cb: (s: BackendState) => void): () => void
  openVideo(): Promise<string | null>
  openAudio(): Promise<string | null>
  openFolder(): Promise<string | null>
  youtubeLogin(): Promise<{ ok: boolean; browser?: string; reason?: string; message?: string }>
  youtubeStatus(): Promise<{ loggedIn: boolean; browser: string | null }>
  youtubeLogout(): Promise<boolean>
  openPath(p: string): Promise<string>
  showItem(p: string): Promise<void>
  pathForFile(f: File): string
}

declare global {
  interface Window {
    clipcraft: Bridge
  }
}

/**
 * Fora do Electron (só para desenvolvimento e avaliação de interface): abre no navegador com
 * http://localhost:5173/?port=PORTA&token=TOKEN (os dois ficam em data/dev-backend.json).
 * Diálogos de arquivo viram uma caixa para colar o caminho.
 */
function browserBridge(): Bridge {
  const q = new URLSearchParams(location.search)
  const port = Number(q.get('port'))
  const token = q.get('token') ?? ''
  const state: BackendState = port
    ? { status: 'ready', port, token }
    : { status: 'error', error: 'Abra pelo app, ou no navegador com ?port=…&token=… (data/dev-backend.json).', logs: [] }
  const ask = async (what: string) => window.prompt(`Caminho do ${what}:`) || null
  return {
    getBackend: async () => state,
    restartBackend: async () => state,
    onBackend: () => () => {},
    openVideo: () => ask('vídeo'),
    openAudio: () => ask('áudio'),
    openFolder: () => ask('pasta'),
    youtubeLogin: async () => ({ ok: false, reason: 'browser', message: 'Disponível só no app.' }),
    youtubeStatus: async () => ({ loggedIn: false, browser: null }),
    youtubeLogout: async () => false,
    openPath: async () => '',
    showItem: async () => {},
    pathForFile: (f: File) => f.name
  }
}

export const bridge: Bridge = window.clipcraft ?? browserBridge()

export interface Clip {
  file: string
  thumbnail: string | null
  start: number
  end: number
  score: number
  reason: string
  second_start?: number | null
  narration?: string | null
}

export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'

export interface Job {
  id: string
  source: string
  context: string
  template: string
  title: string
  origin: string
  options: JobOptions
  status: JobStatus
  stage: string
  stage_progress: number
  progress: number
  message: string
  error: string | null
  error_code?: string | null
  created_at: number
  finished_at: number | null
  output_dir: string
  clips: Clip[]
  logs?: string[]
}

export interface JobOptions {
  top_k: number
  score_threshold: number
  interval: number
  window: number
  stride: number
  use_audio: boolean
  second_source?: string
  music_path?: string
  music_volume?: number
  narration_mode?: 'ai' | 'fixed'
  narration_text?: string
  search_mode?: 'auto' | 'speech' | 'visual' | 'both'
  top_label?: string
  bottom_label?: string
  title_text?: string
  instruction?: string
}

export interface EditPlan {
  playback: 'together' | 'top_first' | 'bottom_first'
  speed: number
  end_freeze: number
  original_audio: 'keep' | 'mute'
  audio_side: '' | 'top' | 'bottom' | 'both'
  unsupported: string[]
  summary: string
}

export interface LiveSession {
  id: string
  url: string
  context: string
  template: string
  segment_minutes: number
  status: 'recording' | 'stopping' | 'stopped' | 'error'
  error: string | null
  started_at: number
  stopped_at: number | null
  segments: number
  job_ids: string[]
}

export type Layout = 'fullscreen' | 'stream_gameplay' | 'comparison' | 'ranking'

export interface Region {
  x: number
  y: number
  w: number
  h: number
}

export interface CaptionStyle {
  enabled: boolean
  mode: 'line' | 'word'
  font_name: string
  font_file: string | null
  font_size: number
  font_color: string
  outline_color: string
  outline_width: number
  highlight_color: string
  position: 'bottom' | 'top' | 'center' | 'split'
  max_chars_per_line: number
  max_lines: number
  uppercase: boolean
  active_scale: number
  animation: boolean
  box: boolean
  box_color: string
  box_opacity: number
  preset: string
  language: string
}

export interface FontInfo {
  name: string
  file: string
  description: string
  source: 'google' | 'system'
  available: boolean
}

export interface TextCard {
  enabled: boolean
  text: string
  auto: boolean
  duration: number
  font_size: number
  color: string
  bg_color: string
}

export interface Template {
  name: string
  description: string
  layout: Layout
  fit: 'fill' | 'blur'
  split: number
  camera_region: Region
  camera_auto: boolean
  game_region: Region
  divider: boolean
  divider_color: string
  divider_width: number
  labels: {
    enabled: boolean
    top_text: string
    bottom_text: string
    font_size: number
    color: string
    bg_color: string
    top_color: string
    bottom_color: string
    style: 'tag' | 'text'
    position: 'left' | 'center' | 'right'
  }
  vs: { enabled: boolean; text: string; font_size: number; color: string; outline_color: string; tilt: boolean }
  hook: TextCard
  outro: TextCard
  ranking: {
    title: string
    title_size: number
    title_color: string
    accent_color: string
    item_size: number
    item_color: string
    order: 'countdown' | 'countup'
    clip_seconds: number
  }
  audio_source: 'top' | 'bottom'
  channel: {
    enabled: boolean
    text: string
    position: 'top' | 'bottom'
    font_size: number
    color: string
    bg_color: string
    bg_opacity: number
  }
  captions: CaptionStyle
  narration: {
    enabled: boolean
    voice: string
    speed: number
    tone: 'empolgado' | 'informativo' | 'engraçado' | 'dramático'
    volume: number
    original_volume: number
  }
  sample_video: string | null
  output: { width: number; height: number; fps: number; crf: number; [k: string]: unknown }
  overlays: unknown[]
  extra_filters: string[]
  min_clip_duration: number
  max_clip_duration: number
  whisper_model: string
  whisper_language: string | null
}

export interface Voice {
  id: string
  name: string
  lang: string
  gender: string
  downloaded: boolean
}

export interface Settings {
  vision_model: string
  whisper_model: string
  whisper_language: string
  output_dir: string
  keep_source_video: boolean
  cookies_browser: string
  text_model: string
  resolved_output_dir: string
}

export type StepId = 'ffmpeg' | 'ollama' | 'model' | 'whisper'

export interface Health {
  version: string
  ffmpeg: string | null
  ready: boolean
  steps: Record<StepId, boolean>
  output_dir: string
}

export interface SetupTask {
  id: string
  label: string
  status: 'running' | 'done' | 'error'
  progress: number | null
  message: string
  error: string | null
  started_at: number
}

export interface VisionModel {
  id: string
  name: string
  size_gb: number
  tier: string
  description: string
  recommended?: boolean
}

export interface WhisperModel {
  id: string
  name: string
  size_mb: number
  description: string
  recommended?: boolean
}

export interface SetupOverview {
  ffmpeg: { installed: boolean; path: string | null; portable: boolean }
  ollama: {
    installed: boolean
    path: string | null
    running: boolean
    version: string | null
    models: { id: string; size_gb: number; families: string[]; vision: boolean | null }[]
  }
  whisper: { downloaded: string[]; selected: string; catalog: WhisperModel[] }
  vision: { selected: string; catalog: VisionModel[]; default: string; gpu: { name: string; vram_gb: number } | null; recommended: string }
  text: { selected: string; effective: string }
  steps: Record<StepId, boolean>
  ready: boolean
  running_tasks: SetupTask[]
}

let base = ''
let token = ''

export function configure(port: number, t: string): void {
  base = `http://127.0.0.1:${port}`
  token = t
}

export function wsUrl(): string {
  return `${base.replace('http', 'ws')}/ws?token=${token}`
}

export function frameUrl(path: string, at = -1): string {
  return `${base}/api/frame?path=${encodeURIComponent(path)}&at=${at}&token=${token}`
}

/** Gera uma amostra da voz e devolve uma URL tocável. */
export async function voiceSample(voice: string, speed: number, text = ''): Promise<string> {
  const r = await fetch(`${base}/api/voices/sample`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-clipcraft-token': token },
    body: JSON.stringify({ voice, speed, text })
  })
  if (!r.ok) throw new ApiError((await r.json().catch(() => ({}))).detail ?? 'Falha ao gerar a voz')
  return URL.createObjectURL(await r.blob())
}

export function fontUrl(name: string): string {
  return `${base}/api/fonts/file/${encodeURIComponent(name)}?token=${token}`
}

/** Registra as fontes do Google no navegador para a prévia ficar igual ao vídeo. */
export async function loadFonts(): Promise<FontInfo[]> {
  const list = await req<FontInfo[]>('GET', '/api/fonts')
  await Promise.all(
    list
      .filter((f) => f.source === 'google')
      .map(async (f) => {
        try {
          const face = new FontFace(f.name, `url(${fontUrl(f.name)})`)
          document.fonts.add(await face.load())
        } catch {
          /* sem internet: a prévia usa a fonte padrão */
        }
      })
  )
  return list
}

export function mediaUrl(jobId: string, file: string): string {
  return `${base}/media/${encodeURIComponent(jobId)}/${encodeURIComponent(file)}?token=${token}`
}

export class ApiError extends Error {}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-clipcraft-token': token },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  if (!r.ok) {
    let msg = `Erro ${r.status}`
    try {
      const j = await r.json()
      if (typeof j.detail === 'string') msg = j.detail
      else if (Array.isArray(j.detail)) msg = j.detail.map((d: { msg: string }) => d.msg).join('; ')
    } catch {
      /* sem corpo */
    }
    throw new ApiError(msg)
  }
  return r.json() as Promise<T>
}

export const api = {
  health: () => req<Health>('GET', '/api/health'),
  settings: () => req<Settings>('GET', '/api/settings'),
  saveSettings: (s: Partial<Pick<Settings, 'whisper_language' | 'output_dir' | 'keep_source_video' | 'cookies_browser' | 'text_model'>>) =>
    req<Settings>('PUT', '/api/settings', s),
  setup: () => req<SetupOverview>('GET', '/api/setup'),
  installAll: () => req<SetupTask>('POST', '/api/setup/all'),
  installFfmpeg: () => req<SetupTask>('POST', '/api/setup/ffmpeg'),
  installOllama: () => req<SetupTask>('POST', '/api/setup/ollama'),
  startOllama: () => req<SetupTask>('POST', '/api/setup/ollama/start'),
  pullModel: (model: string) => req<SetupTask>('POST', '/api/setup/models/pull', { model }),
  selectModel: (model: string) => req<SetupOverview>('POST', '/api/setup/models/select', { model }),
  deleteModel: (model: string) => req<SetupOverview>('POST', '/api/setup/models/delete', { model }),
  downloadWhisper: (model: string) => req<SetupTask>('POST', '/api/setup/whisper', { model }),
  testAi: () => req<{ ok: boolean; reply?: string; error?: string; sees?: boolean }>('POST', '/api/settings/test'),
  templates: () => req<Template[]>('GET', '/api/templates'),
  saveTemplate: (originalName: string, t: Template) =>
    req<Template>('PUT', `/api/templates/${encodeURIComponent(originalName)}`, t),
  deleteTemplate: (name: string) => req('DELETE', `/api/templates/${encodeURIComponent(name)}`),
  jobs: () => req<Job[]>('GET', '/api/jobs'),
  job: (id: string) => req<Job>('GET', `/api/jobs/${id}`),
  createJob: (b: { source: string; context: string; template: string; options: Partial<JobOptions> }) =>
    req<Job>('POST', '/api/jobs', b),
  cancelJob: (id: string) => req<Job>('POST', `/api/jobs/${id}/cancel`),
  retryJob: (id: string) => req<Job>('POST', `/api/jobs/${id}/retry`),
  deleteJob: (id: string) => req('DELETE', `/api/jobs/${id}`),
  deleteClip: (id: string, file: string) => req('DELETE', `/api/jobs/${id}/clips/${encodeURIComponent(file)}`),
  youtube: () => req<{ session: boolean; browser: string; js_runtime: string }>('GET', '/api/youtube'),
  youtubeTest: () => req<{ ok: boolean; title?: string; error?: string }>('POST', '/api/youtube/test'),
  voices: () => req<Voice[]>('GET', '/api/voices'),
  fonts: () => req<FontInfo[]>('GET', '/api/fonts'),
  detectCamera: (video: string) => req<{ found: boolean; region: Region | null; at: number }>('POST', '/api/camera/detect', { video, at: -1 }),
  instruction: (text: string, template: string) => req<EditPlan>('POST', '/api/instruction', { text, template }),
  help: () => req<{ title: string; body: string }[]>('GET', '/api/help'),
  ask: (question: string) =>
    req<{ answer: string; sources: string[]; ai: boolean; model?: string }>('POST', '/api/help/ask', { question }),
  downloadVoice: (voice: string) => req<SetupTask>('POST', '/api/voices/download', { voice }),
  lives: () => req<LiveSession[]>('GET', '/api/lives'),
  startLive: (b: {
    url: string
    context: string
    template: string
    segment_minutes: number
    options: Partial<JobOptions>
  }) => req<LiveSession>('POST', '/api/lives', b),
  stopLive: (id: string) => req<LiveSession>('POST', `/api/lives/${id}/stop`)
}

export const DEFAULT_OPTIONS: JobOptions = {
  top_k: 5,
  score_threshold: 6,
  interval: 2,
  window: 10,
  stride: 5,
  use_audio: true
}

export function fmtTime(s: number): string {
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  const h = Math.floor(m / 60)
  return h ? `${h}:${String(m % 60).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}

export function fmtAgo(ts: number): string {
  const d = Date.now() / 1000 - ts
  if (d < 60) return 'agora'
  if (d < 3600) return `há ${Math.floor(d / 60)} min`
  if (d < 86400) return `há ${Math.floor(d / 3600)} h`
  return new Date(ts * 1000).toLocaleDateString('pt-BR')
}
