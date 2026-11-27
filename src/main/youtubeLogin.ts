/**
 * Login no YouTube usando um navegador de verdade (Chrome ou Edge).
 *
 * O Google não aceita login dentro de janelas de apps (Electron/webview), por
 * segurança. Então abrimos o Chrome/Edge instalado, com um perfil separado só
 * do ClipCraft. A pessoa faz login normalmente; o app lê a sessão desse perfil
 * pelo protocolo de depuração (só em 127.0.0.1), salva os cookies no formato do
 * yt-dlp e fecha a janela sozinho.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'

const LOGIN_URL =
  'https://accounts.google.com/ServiceLogin?service=youtube&continue=' +
  encodeURIComponent('https://www.youtube.com/signin?action_handle_signin=true&next=%2F')

export interface Browser {
  name: string
  path: string
}

export function findBrowser(): Browser | null {
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files'
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
  const local = process.env.LOCALAPPDATA ?? ''
  const candidates: Browser[] = [
    { name: 'Google Chrome', path: join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe') },
    { name: 'Google Chrome', path: join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe') },
    { name: 'Google Chrome', path: join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') },
    { name: 'Microsoft Edge', path: join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe') },
    { name: 'Microsoft Edge', path: join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe') },
    { name: 'Brave', path: join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') },
    { name: 'Brave', path: join(local, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') },
    // macOS / Linux
    { name: 'Google Chrome', path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
    { name: 'Google Chrome', path: '/usr/bin/google-chrome' },
    { name: 'Chromium', path: '/usr/bin/chromium' }
  ]
  return candidates.find((b) => existsSync(b.path)) ?? null
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.listen(0, '127.0.0.1', () => {
      const a = srv.address()
      const port = typeof a === 'object' && a ? a.port : 0
      srv.close(() => resolve(port))
    })
    srv.on('error', reject)
  })
}

interface CdpCookie {
  name: string
  value: string
  domain: string
  path: string
  expires: number
  secure: boolean
  session: boolean
}

/** Cookies no formato Netscape (o que o yt-dlp e o streamlink leem). */
function toNetscape(cookies: CdpCookie[]): string {
  const lines = ['# Netscape HTTP Cookie File', '# Gerado pelo ClipCraft (Entrar no YouTube)', '']
  for (const c of cookies) {
    const sub = c.domain.startsWith('.')
    lines.push(
      [c.domain, sub ? 'TRUE' : 'FALSE', c.path || '/', c.secure ? 'TRUE' : 'FALSE', String(c.session ? 0 : Math.floor(c.expires)), c.name, c.value].join(
        '\t'
      )
    )
  }
  return lines.join('\n') + '\n'
}

export function hasSession(cookiesFile: string): boolean {
  try {
    return existsSync(cookiesFile) && readFileSync(cookiesFile, 'utf-8').includes('LOGIN_INFO')
  } catch {
    return false
  }
}

let runningProc: ChildProcess | null = null
let runningPromise: Promise<LoginResult> | null = null

export type LoginResult = { ok: true; browser: string } | { ok: false; reason: 'no_browser' | 'closed' | 'error'; message: string }

/**
 * Abre o navegador com o perfil do ClipCraft na página de login e espera a sessão.
 * Se o perfil já estiver logado, só atualiza o arquivo e fecha em poucos segundos.
 */
export function loginWithBrowser(profileDir: string, cookiesFile: string): Promise<LoginResult> {
  if (runningPromise) return runningPromise
  const browser = findBrowser()
  if (!browser) {
    return Promise.resolve({
      ok: false,
      reason: 'no_browser',
      message: 'Não achei o Chrome nem o Edge. Instale um deles ou use a opção de ler o login de outro navegador.'
    })
  }

  const promise = (async (): Promise<LoginResult> => {
    mkdirSync(profileDir, { recursive: true })
    const port = await freePort()
    const proc = spawn(
      browser.path,
      [
        `--user-data-dir=${profileDir}`,
        `--remote-debugging-port=${port}`,
        '--remote-allow-origins=http://127.0.0.1',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-sync',
        '--window-size=560,820',
        '--new-window',
        LOGIN_URL
      ],
      { stdio: 'ignore', detached: false }
    )
    runningProc = proc
    let exited = false
    proc.on('exit', () => (exited = true))

    // Conecta no navegador (protocolo de depuração, só local)
    let wsUrl = ''
    for (let i = 0; i < 60 && !exited && !wsUrl; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/json/version`)
        wsUrl = (await r.json()).webSocketDebuggerUrl
      } catch {
        await new Promise((r) => setTimeout(r, 500))
      }
    }
    if (!wsUrl) {
      return { ok: false, reason: 'error', message: `Não consegui abrir o ${browser.name}. Feche-o e tente de novo.` }
    }

    const ws = new WebSocket(wsUrl)
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve()
      ws.onerror = () => reject(new Error('ws'))
    })
    let id = 0
    const pending = new Map<number, (v: unknown) => void>()
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data))
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)!(m.result)
        pending.delete(m.id)
      }
    }
    const send = (method: string, params: object = {}) =>
      new Promise<any>((resolve) => {
        const i = ++id
        pending.set(i, resolve)
        ws.send(JSON.stringify({ id: i, method, params }))
      })

    // Espera o LOGIN_INFO do YouTube aparecer (até 15 minutos)
    const deadline = Date.now() + 15 * 60_000
    while (!exited && Date.now() < deadline && ws.readyState === WebSocket.OPEN) {
      const res = await send('Storage.getCookies')
      const cookies: CdpCookie[] = (res?.cookies ?? []).filter((c: CdpCookie) => /(^|\.)(youtube|google)\.com$/.test(c.domain))
      if (cookies.some((c) => c.name === 'LOGIN_INFO' && /youtube\.com$/.test(c.domain))) {
        mkdirSync(join(cookiesFile, '..'), { recursive: true })
        writeFileSync(cookiesFile, toNetscape(cookies), 'utf-8')
        // Fecha o navegador: parado, ele não "gira" os cookies que acabamos de salvar
        await send('Browser.close').catch(() => null)
        ws.close()
        return { ok: true, browser: browser.name }
      }
      await new Promise((r) => setTimeout(r, 1500))
    }
    try {
      ws.close()
    } catch {
      /* já fechado */
    }
    if (!exited) proc.kill()
    return { ok: false, reason: 'closed', message: 'A janela foi fechada antes de terminar o login.' }
  })().finally(() => {
    runningProc = null
    runningPromise = null
  })
  runningPromise = promise
  return promise
}

export function cancelLogin(): void {
  runningProc?.kill()
}

export function logout(profileDir: string, cookiesFile: string): void {
  cancelLogin()
  rmSync(cookiesFile, { force: true })
  rmSync(profileDir, { recursive: true, force: true })
}
