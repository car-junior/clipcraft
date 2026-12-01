/**
 * Motor Python próprio do app (para funcionar em qualquer PC, sem o usuário instalar nada).
 *
 * Na primeira abertura do app instalado:
 *  1. baixa um Python portátil (python-build-standalone, ~22 MB) para a pasta de dados do app;
 *  2. instala as bibliotecas do requirements.txt com o pip (alguns minutos, só uma vez);
 *  3. grava um selo com o "hash" do requirements: se uma atualização mudar as bibliotecas, ele reinstala.
 *
 * Em desenvolvimento continua usando o .venv do projeto.
 */
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export interface RuntimeProgress {
  step: string // texto para a pessoa
  progress: number | null // 0..1, ou null se não dá para medir
}

const PY_RELEASES = 'https://api.github.com/repos/astral-sh/python-build-standalone/releases/latest'
const PY_ASSET = /cpython-3\.12\.\d+\+\d+-x86_64-pc-windows-msvc-install_only_stripped\.tar\.gz$/
// Se a API do GitHub falhar (limite de uso), usa esta versão conhecida
const PY_FALLBACK =
  'https://github.com/astral-sh/python-build-standalone/releases/download/20261124/cpython-3.12.16%2B20261124-x86_64-pc-windows-msvc-install_only_stripped.tar.gz'

export function runtimeDir(dataDir: string): string {
  return join(dataDir, 'runtime')
}

export function runtimePython(dataDir: string): string {
  return join(runtimeDir(dataDir), 'python', 'python.exe')
}

function reqHash(requirements: string): string {
  return createHash('sha256').update(readFileSync(requirements)).digest('hex').slice(0, 16)
}

/** O motor já está instalado e com as bibliotecas desta versão do app? */
export function runtimeReady(dataDir: string, requirements: string): boolean {
  const stamp = join(runtimeDir(dataDir), 'installed.txt')
  return existsSync(runtimePython(dataDir)) && existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === reqHash(requirements)
}

async function pythonUrl(): Promise<string> {
  try {
    const r = await fetch(PY_RELEASES, { headers: { Accept: 'application/vnd.github+json' } })
    if (r.ok) {
      const rel = (await r.json()) as { assets: { name: string; browser_download_url: string }[] }
      const a = rel.assets.find((x) => PY_ASSET.test(x.name))
      if (a) return a.browser_download_url
    }
  } catch {
    /* usa a versão conhecida */
  }
  return PY_FALLBACK
}

async function download(url: string, file: string, onProgress: (f: number | null) => void): Promise<void> {
  const r = await fetch(url, { redirect: 'follow' })
  if (!r.ok || !r.body) throw new Error(`Download falhou (${r.status}) em ${url}`)
  const total = Number(r.headers.get('content-length')) || 0
  let got = 0
  const body = Readable.fromWeb(r.body as never)
  body.on('data', (c: Buffer) => {
    got += c.length
    onProgress(total ? got / total : null)
  })
  await pipeline(body, createWriteStream(file))
}

function run(cmd: string, args: string[], onLine: (l: string) => void, env?: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, env: { ...process.env, ...env } })
    const feed = (d: Buffer) => String(d).split(/\r?\n/).filter(Boolean).forEach(onLine)
    p.stdout.on('data', feed)
    p.stderr.on('data', feed)
    p.on('error', reject)
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} terminou com código ${code}`))))
  })
}

/** Instala (ou atualiza) o motor. Chama onProgress com mensagens para a tela de abertura. */
export async function installRuntime(
  dataDir: string,
  requirements: string,
  onProgress: (p: RuntimeProgress) => void,
  onLog: (l: string) => void
): Promise<string> {
  const dir = runtimeDir(dataDir)
  const py = runtimePython(dataDir)
  mkdirSync(dir, { recursive: true })

  if (!existsSync(py)) {
    onProgress({ step: 'Baixando o motor do app (Python, ~22 MB)…', progress: 0 })
    const url = await pythonUrl()
    const tgz = join(dir, 'python.tar.gz')
    await download(url, tgz, (f) => onProgress({ step: 'Baixando o motor do app (Python, ~22 MB)…', progress: f }))
    onProgress({ step: 'Descompactando o motor…', progress: null })
    rmSync(join(dir, 'python'), { recursive: true, force: true })
    // tar.exe vem no Windows 10 e 11
    await run(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xzf', tgz, '-C', dir], onLog)
    rmSync(tgz, { force: true })
    if (!existsSync(py)) throw new Error('O Python baixado não tem o python.exe esperado.')
  }

  // Bibliotecas: mostra o nome de cada uma enquanto instala
  const total = readFileSync(requirements, 'utf8').split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')).length
  let seen = 0
  const env = { PYTHONUTF8: '1', PIP_DISABLE_PIP_VERSION_CHECK: '1', PIP_NO_INPUT: '1' }
  onProgress({ step: 'Instalando as bibliotecas (só na primeira vez, pode levar alguns minutos)…', progress: 0 })
  await run(py, ['-m', 'pip', 'install', '--upgrade', 'pip'], onLog, env).catch(() => undefined)
  await run(
    py,
    ['-m', 'pip', 'install', '--no-warn-script-location', '--prefer-binary', '-r', requirements],
    (l) => {
      onLog(l)
      const m = l.match(/^(Collecting|Downloading|Installing collected packages|Successfully installed)\s*(\S*)/)
      if (!m) return
      if (m[1] === 'Collecting') seen++
      const what = m[1] === 'Installing collected packages' ? 'Finalizando a instalação' : m[1] === 'Downloading' ? `Baixando ${m[2].split('/').pop()?.split('-')[0] ?? ''}` : `Preparando ${m[2]}`
      onProgress({ step: `${what}…`, progress: Math.min(0.95, seen / (total * 4)) })
    },
    env
  )
  writeFileSync(join(dir, 'installed.txt'), reqHash(requirements))
  onProgress({ step: 'Motor pronto!', progress: 1 })
  return py
}
