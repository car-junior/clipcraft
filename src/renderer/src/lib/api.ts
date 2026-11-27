// Tipos e cliente HTTP do backend Python.

export type BackendState =
  | { status: 'starting'; logs: string[] }
  | { status: 'ready'; port: number; token: string }
  | { status: 'error'; error: string; logs: string[] }

export interface Bridge {
  getBackend(): Promise<BackendState>
  restartBackend(): Promise<BackendState>
  onBackend(cb: (s: BackendState) => void): () => void
  openVideo(): Promise<string | null>
  openFolder(): Promise<string | null>
  openPath(p: string): Promise<string>
  showItem(p: string): Promise<void>
  pathForFile(f: File): string
}

declare global {
  interface Window {
    clipcraft: Bridge
  }
}

export const bridge = window.clipcraft

export interface Clip {
  file: string
  thumbnail: string | null
  start: number
  end: number
  score: number
  reason: string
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

export interface Overlay {
  type: 'text' | 'image'
  text: string | null
  image_path: string | null
  x: string
  y: string
  start: number
  end: number | null
}

export interface Template {
  name: string
  description: string
  output: {
    width: number
    height: number
    fps: number
    video_codec: string
    video_bitrate: string | null
    audio_codec: string
    preset: string
    crf: number
  }
  captions: {
    enabled: boolean
    mode: 'line' | 'word'
    font_file: string | null
    font_size: number
    font_color: string
    outline_color: string
    outline_width: number
    highlight_color: string
    position: 'bottom' | 'top' | 'center'
    max_chars_per_line: number
    max_lines: number
    uppercase: boolean
    active_scale: number
  }
  overlays: Overlay[]
  extra_filters: string[]
  fit_with_padding: boolean
  min_clip_duration: number
  max_clip_duration: number
  whisper_model: string
  whisper_language: string | null
}

export interface Settings {
  vision_model: string
  whisper_model: string
  whisper_language: string
  output_dir: string
  keep_source_video: boolean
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
  vision: { selected: string; catalog: VisionModel[]; default: string }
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
  saveSettings: (s: Partial<Pick<Settings, 'whisper_language' | 'output_dir' | 'keep_source_video'>>) =>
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
