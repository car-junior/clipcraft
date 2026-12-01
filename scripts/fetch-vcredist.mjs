// Baixa o Visual C++ Redistributable oficial da Microsoft para dentro do instalador (build/), se faltar.
import { existsSync, createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const out = 'build/vc_redist.x64.exe'
if (existsSync(out)) process.exit(0)
const r = await fetch('https://aka.ms/vs/17/release/vc_redist.x64.exe', { redirect: 'follow' })
if (!r.ok) throw new Error(`Falha ao baixar o VC++ Redistributable: ${r.status}`)
await pipeline(Readable.fromWeb(r.body), createWriteStream(out))
console.log('VC++ Redistributable baixado em', out)
