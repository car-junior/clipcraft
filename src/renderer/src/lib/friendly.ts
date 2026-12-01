/** Erros técnicos → explicação simples + o que fazer (o texto original fica nos detalhes). */
export interface Friendly {
  title: string
  todo: string
  action?: 'youtube' | 'link' | 'settings' | 'retry' | 'model'
}

export function friendlyError(raw: string | null | undefined, code?: string | null): Friendly {
  const e = (raw ?? '').toLowerCase()
  if (code === 'youtube_login' || /not a bot|sign in to confirm|cookies/.test(e))
    return { title: 'O YouTube pediu para confirmar que você não é um robô.', todo: 'Entre no YouTube pelo app e o corte recomeça sozinho.', action: 'youtube' }
  if (/unsupported url|video unavailable|private video|is private|404|not found|this video is unavailable|unable to extract/.test(e))
    return { title: 'Não consegui abrir esse link.', todo: 'Confira se o vídeo é público e se o link está completo.', action: 'link' }
  if (/arquivo não encontrado|no such file/.test(e))
    return { title: 'Não achei o arquivo do vídeo.', todo: 'Ele foi movido ou apagado? Escolha o arquivo de novo.', action: 'link' }
  if (/no space left|errno 28|espaço/.test(e))
    return { title: 'Falta espaço no disco.', todo: 'Libere espaço ou troque a pasta dos vídeos em Ajustes.', action: 'settings' }
  if (/out of memory|cuda error|memória/.test(e))
    return { title: 'A memória do computador não foi suficiente.', todo: 'Use um modelo de IA mais leve em Ajustes e feche programas pesados.', action: 'model' }
  if (/não está baixado|escolha um modelo|não enxerga/.test(e))
    return { title: 'Falta escolher ou baixar a IA que vê o vídeo.', todo: 'Termine a instalação em Ajustes.', action: 'settings' }
  if (/ollama|connection|timed out|timeout|não está respondendo|não respondeu|refused/.test(e))
    return { title: 'A IA do computador não respondeu.', todo: 'Feche programas pesados e tente de novo. Se continuar, ligue o motor de IA em Ajustes.', action: 'retry' }
  if (/dois vídeos|segundo vídeo|só um dos vídeos/.test(e))
    return { title: 'A comparação precisa achar o momento nos dois vídeos.', todo: 'Descreva o momento de um jeito mais geral e tente de novo.', action: 'retry' }
  if (/interrompido/.test(e)) return { title: 'O app foi fechado no meio do corte.', todo: 'É só repetir.', action: 'retry' }
  return { title: 'Algo deu errado neste corte.', todo: 'Tente de novo. Se continuar, copie os detalhes e peça ajuda.', action: 'retry' }
}

/** "Ronaldinho_Gaucho_-_Melhores.mp4" → "Ronaldinho Gaucho - Melhores" */
export function cleanTitle(t: string): string {
  return t
    .split(' × ')
    .map((p) => p.replace(/\.(mp4|mkv|webm|mov|avi|ts)$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim())
    .join(' × ')
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

export function fmtDuration(sec: number): string {
  if (sec < 60) return 'menos de 1 min'
  const m = Math.round(sec / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}
