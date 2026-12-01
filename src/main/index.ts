/**
 * Processo principal do Electron.
 * - Inicia o backend Python (FastAPI) em uma porta livre com um token aleatório.
 * - Abre a janela e entrega porta/token para a interface via preload.
 * - Oferece diálogos nativos (escolher vídeo/pasta) e abrir arquivos no Explorer.
 */
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { findBrowser, hasSession, loginWithBrowser, logout } from './youtubeLogin'
import { installRuntime, runtimePython, runtimeReady } from './runtime'
import { spawn, execFile, type ChildProcess } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

type BackendState =
  | { status: 'starting'; logs: string[] }
  | { status: 'installing'; step: string; progress: number | null; logs: string[] }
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

// ---------------- Login no YouTube (navegador de verdade, ver youtubeLogin.ts) ----------------
const ytProfile = () => join(getDataDir(), "browser-profile")
const cookiesPath = () => join(getDataDir(), "cookies", "youtube.txt")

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

/** App instalado (ou CLIPCRAFT_USE_RUNTIME=1 para testar): usa o Python próprio, instalado na 1ª abertura. */
async function resolvePython(root: string, dataDir: string): Promise<string | null> {
  if (process.env.CLIPCRAFT_PYTHON) return process.env.CLIPCRAFT_PYTHON
  if (!app.isPackaged && !process.env.CLIPCRAFT_USE_RUNTIME) return findPython(root)
  const req = join(root, 'requirements.txt')
  if (runtimeReady(dataDir, req)) return runtimePython(dataDir)
  try {
    let last = 0
    return await installRuntime(
      dataDir,
      req,
      (p) => {
        backend = { status: 'installing', step: p.step, progress: p.progress, logs }
        const now = Date.now()
        if (now - last > 250 || p.progress === 1) {
          last = now
          broadcast()
        }
      },
      pushLog
    )
  } catch (err) {
    backend = {
      status: 'error',
      error: `Não consegui preparar o motor do app: ${(err as Error).message}. Confira a internet e clique em “Tentar de novo”.`,
      logs
    }
    broadcast()
    return null
  }
}

async function startBackend(): Promise<void> {
  backend = { status: 'starting', logs }
  broadcast()
  const root = backendRoot()
  const dataDir = getDataDir()
  const python = await resolvePython(root, dataDir)
  if (!python) return
  backend = { status: 'starting', logs }
  broadcast()
  const port = await freePort()
  const token = randomBytes(24).toString('hex')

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
      error: `Não consegui iniciar o motor do app (${python}): ${err.message}.`,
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
        // Só no modo de desenvolvimento: deixa porta/token num arquivo para scripts de teste usarem a API.
        if (!app.isPackaged) {
          try {
            writeFileSync(join(dataDir, 'dev-backend.json'), JSON.stringify({ port, token }))
          } catch {
            /* opcional */
          }
        }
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
  const icon = [join(app.getAppPath(), 'build', 'icon.ico'), join(process.resourcesPath ?? '', 'icon.ico')].find((p) => existsSync(p))
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    // Abaixo disso o layout de computador quebra (a coluna da prévia some)
    minWidth: 1040,
    minHeight: 680,
    backgroundColor: '#0b0d12',
    title: 'ClipCraft',
    icon,
    autoHideMenuBar: true,
    // Sem a barra de título branca do Windows: a barra escura é desenhada pelo app (TitleBar)
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0b0d12', symbolColor: '#cbd2e1', height: 40 },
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
ipcMain.handle('youtube:login', async () => {
  const r = await loginWithBrowser(ytProfile(), cookiesPath())
  win?.focus()
  return r
})
ipcMain.handle('youtube:status', () => ({ loggedIn: hasSession(cookiesPath()), browser: findBrowser()?.name ?? null }))
ipcMain.handle('youtube:logout', () => {
  logout(ytProfile(), cookiesPath())
  return true
})
ipcMain.handle('shell:openPath', (_e, p: string) => shell.openPath(p))
ipcMain.handle('shell:showItem', (_e, p: string) => shell.showItemInFolder(p))

let quitting = false
app.setAppUserModelId('app.clipcraft')
// Uma janela só: abrir de novo traz a que já está aberta (evita dois motores e dois downloads)
if (app.isPackaged && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
}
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
