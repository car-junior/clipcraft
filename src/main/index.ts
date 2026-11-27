/**
 * Processo principal do Electron.
 * - Inicia o backend Python (FastAPI) em uma porta livre com um token aleatório.
 * - Abre a janela e entrega porta/token para a interface via preload.
 * - Oferece diálogos nativos (escolher vídeo/pasta) e abrir arquivos no Explorer.
 */
import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron'
import { spawn, execFile, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

type BackendState =
  | { status: 'starting'; logs: string[] }
  | { status: 'ready'; port: number; token: string }
  | { status: 'error'; error: string; logs: string[] }

let win: BrowserWindow | null = null
let py: ChildProcess | null = null
let backend: BackendState = { status: 'starting', logs: [] }
const logs: string[] = []

function backendRoot(): string {
  // Em desenvolvimento o código Python fica na raiz do projeto.
  return app.isPackaged ? join(process.resourcesPath, 'backend') : app.getAppPath()
}

function findPython(root: string): string {
  if (process.env.CLIPCRAFT_PYTHON) return process.env.CLIPCRAFT_PYTHON
  const candidates = [
    join(app.getAppPath(), '.venv', 'Scripts', 'python.exe'),
    join(app.getAppPath(), '.venv', 'bin', 'python'),
    join(root, '.venv', 'Scripts', 'python.exe'),
    join(root, '.venv', 'bin', 'python')
  ]
  return candidates.find((c) => existsSync(c)) ?? (process.platform === 'win32' ? 'python' : 'python3')
}

function getDataDir(): string {
  return app.isPackaged ? join(app.getPath('userData'), 'data') : join(backendRoot(), 'data')
}

// ---------------- Login no YouTube (sem sair do app) ----------------
const YT_PARTITION = 'persist:youtube'
// O Google recusa login em navegadores "embutidos": a janela se apresenta como um Chrome comum.
const CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`

function ytSession() {
  const ses = session.fromPartition(YT_PARTITION)
  ses.setUserAgent(CHROME_UA)
  return ses
}

function cookiesPath(): string {
  return join(getDataDir(), 'cookies', 'youtube.txt')
}

/** Salva os cookies do YouTube/Google no formato que o yt-dlp lê (Netscape). */
async function exportYoutubeCookies(): Promise<boolean> {
  const all = await ytSession().cookies.get({})
  const wanted = all.filter((c) => /(youtube|google)\.com$/.test(c.domain ?? ''))
  if (!wanted.some((c) => c.name === 'LOGIN_INFO')) return false
  const lines = ['# Netscape HTTP Cookie File', '# Gerado pelo ClipCraft (Entrar no YouTube)', '']
  for (const c of wanted) {
    const raw = c.domain ?? ''
    const domain = c.hostOnly ? raw.replace(/^\./, '') : raw.startsWith('.') ? raw : `.${raw}`
    const fields = [
      domain,
      domain.startsWith('.') ? 'TRUE' : 'FALSE',
      c.path ?? '/',
      c.secure ? 'TRUE' : 'FALSE',
      String(Math.floor(c.expirationDate ?? 0)),
      c.name,
      c.value
    ]
    lines.push(fields.join('\t'))
  }
  mkdirSync(join(getDataDir(), 'cookies'), { recursive: true })
  writeFileSync(cookiesPath(), lines.join('\n') + '\n', 'utf-8')
  return true
}

async function youtubeLoggedIn(): Promise<boolean> {
  const c = await ytSession().cookies.get({ name: 'LOGIN_INFO' })
  return c.length > 0
}

let ytWin: BrowserWindow | null = null

/** Abre a janela de login. Resolve true quando a sessão foi salva. */
function openYoutubeLogin(): Promise<boolean> {
  if (ytWin) {
    ytWin.focus()
    return Promise.resolve(false)
  }
  ytSession() // aplica o user agent antes de abrir
  return new Promise((resolve) => {
    let done = false
    const w = new BrowserWindow({
      width: 520,
      height: 760,
      parent: win ?? undefined,
      title: 'Entrar no YouTube — ClipCraft',
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      webPreferences: { partition: YT_PARTITION, sandbox: true, contextIsolation: true }
    })
    ytWin = w
    const finish = async (ok: boolean) => {
      if (done) return
      done = true
      resolve(ok)
      if (!w.isDestroyed()) w.close()
    }
    const check = async () => {
      if (done || w.isDestroyed()) return
      const url = w.webContents.getURL()
      if (/^https:\/\/(www\.|m\.)?youtube\.com/.test(url) && (await youtubeLoggedIn())) {
        // Sai da página do YouTube antes de exportar (evita que os cookies sejam trocados depois)
        await w.loadURL('https://www.youtube.com/robots.txt').catch(() => null)
        finish(await exportYoutubeCookies())
      }
    }
    w.webContents.on('did-navigate', check)
    w.webContents.on('did-navigate-in-page', check)
    w.webContents.on('did-finish-load', check)
    w.on('closed', () => {
      ytWin = null
      if (!done) exportYoutubeCookies().then(finish, () => finish(false))
    })
    w.loadURL(
      'https://accounts.google.com/ServiceLogin?service=youtube&continue=' +
        encodeURIComponent('https://www.youtube.com/signin?action_handle_signin=true&next=%2F')
    )
  })
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolve(port))
    })
    srv.on('error', reject)
  })
}

function pushLog(line: string): void {
  logs.push(line)
  if (logs.length > 200) logs.shift()
}

function broadcast(): void {
  win?.webContents.send('backend:state', backend)
}

async function startBackend(): Promise<void> {
  backend = { status: 'starting', logs }
  broadcast()
  const root = backendRoot()
  const python = findPython(root)
  const port = await freePort()
  const token = randomBytes(24).toString('hex')
  const dataDir = getDataDir()

  pushLog(`Iniciando backend: ${python} -m clipcraft.server --port ${port}`)
  py = spawn(python, ['-m', 'clipcraft.server', '--port', String(port), '--data', dataDir], {
    cwd: root,
    env: {
      ...process.env,
      CLIPCRAFT_TOKEN: token,
      PYTHONUNBUFFERED: '1',
      PYTHONIOENCODING: 'utf-8',
      // O executável do Electron também serve de "Node" para o yt-dlp resolver os desafios do YouTube
      CLIPCRAFT_NODE: process.execPath,
      ELECTRON_RUN_AS_NODE: '1'
    },
    windowsHide: true
  })
  py.stdout?.on('data', (d) => String(d).split(/\r?\n/).filter(Boolean).forEach(pushLog))
  py.stderr?.on('data', (d) => String(d).split(/\r?\n/).filter(Boolean).forEach(pushLog))
  py.on('error', (err) => {
    backend = {
      status: 'error',
      error: `Não consegui iniciar o Python (${python}): ${err.message}. Instale o Python 3.10+ e rode "pip install -r requirements.txt".`,
      logs
    }
    broadcast()
  })
  py.on('exit', (code) => {
    if (backend.status !== 'error' && !quitting) {
      backend = {
        status: 'error',
        error: `O backend Python parou (código ${code}). Veja os detalhes abaixo.`,
        logs
      }
      broadcast()
    }
  })

  // Espera o servidor responder (o primeiro start pode demorar alguns segundos).
  const started = Date.now()
  while (Date.now() - started < 90_000) {
    if ((backend as BackendState).status === 'error') return
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/ping`)
      if (r.ok) {
        backend = { status: 'ready', port, token }
        broadcast()
        return
      }
    } catch {
      /* ainda subindo */
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  backend = { status: 'error', error: 'O backend demorou demais para iniciar.', logs }
  broadcast()
}

function stopBackend(): void {
  if (!py || py.exitCode !== null || !py.pid) return
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(py.pid), '/T', '/F'])
  } else {
    py.kill('SIGTERM')
  }
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 380,
    minHeight: 560,
    backgroundColor: '#0b0d12',
    title: 'ClipCraft',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win.once('ready-to-show', () => win?.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// ---------------- IPC ----------------
ipcMain.handle('backend:get', () => backend)
ipcMain.handle('backend:restart', async () => {
  stopBackend()
  await startBackend()
  return backend
})
ipcMain.handle('dialog:openVideo', async () => {
  const r = await dialog.showOpenDialog(win!, {
    title: 'Escolha um vídeo',
    properties: ['openFile'],
    filters: [{ name: 'Vídeos', extensions: ['mp4', 'mkv', 'mov', 'webm', 'avi', 'ts', 'flv', 'm4v'] }]
  })
  return r.canceled ? null : r.filePaths[0]
})
ipcMain.handle('dialog:openAudio', async () => {
  const r = await dialog.showOpenDialog(win!, {
    title: 'Escolha a música de fundo',
    properties: ['openFile'],
    filters: [{ name: 'Áudio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus'] }]
  })
  return r.canceled ? null : r.filePaths[0]
})
ipcMain.handle('dialog:openFolder', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Escolha uma pasta', properties: ['openDirectory', 'createDirectory'] })
  return r.canceled ? null : r.filePaths[0]
})
ipcMain.handle('youtube:login', () => openYoutubeLogin())
ipcMain.handle('youtube:status', async () => ({ loggedIn: await youtubeLoggedIn(), file: existsSync(cookiesPath()) }))
ipcMain.handle('youtube:logout', async () => {
  await ytSession().clearStorageData()
  rmSync(cookiesPath(), { force: true })
  return true
})
ipcMain.handle('shell:openPath', (_e, p: string) => shell.openPath(p))
ipcMain.handle('shell:showItem', (_e, p: string) => shell.showItemInFolder(p))

let quitting = false
app.whenReady().then(() => {
  createWindow()
  startBackend()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})
app.on('before-quit', () => {
  quitting = true
  stopBackend()
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
