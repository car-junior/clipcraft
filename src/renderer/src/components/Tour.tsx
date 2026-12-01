import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Cpu, Film, HelpCircle, LayoutTemplate, Link2, ListVideo, Radio, Scissors, Sparkles, X } from 'lucide-react'
import { useStore, type Page } from '../lib/store'
import { Button, cx } from './ui'

interface Step {
  page?: Page
  target?: string // data-tour do elemento destacado
  icon: ReactNode
  title: string
  body: ReactNode
}

const STEPS: Step[] = [
  {
    icon: <Scissors className="size-6" />,
    title: 'Bem-vindo ao ClipCraft',
    body: (
      <>
        <p>Ele transforma vídeos e lives em <b>Shorts prontos</b> sozinho, com legenda, título e música.</p>
        <ol className="mt-3 space-y-1.5">
          <li>
            <b>1.</b> Você manda o vídeo (link ou arquivo).
          </li>
          <li>
            <b>2.</b> Escreve o que procura, como “carros batendo”.
          </li>
          <li>
            <b>3.</b> A IA do seu PC acha os momentos e monta os Shorts.
          </li>
        </ol>
        <p className="mt-3 text-muted">Leva 1 minuto. Vamos lá?</p>
      </>
    )
  },
  {
    page: 'settings',
    target: 'settings',
    icon: <Cpu className="size-6" />,
    title: 'Primeiro: instalar tudo (uma vez só)',
    body: (
      <>
        <p>
          Em <b>Ajustes</b>, clique em <b>Instalar tudo</b> (se ainda não instalou). O app baixa o editor de vídeo, o motor de IA e os modelos.
        </p>
        <p className="mt-2">
          <b>Por que um “modelo”?</b> É a IA que assiste ao vídeo. Maior = acerta mais, mas pesa mais:
        </p>
        <ul className="mt-1.5 space-y-1 text-muted">
          <li>
            • <b className="text-white">Qwen3-VL 8B</b>: recomendado (placa de vídeo de 8 GB+)
          </li>
          <li>
            • <b className="text-white">4B</b>: equilíbrio · <b className="text-white">2B</b>: PC mais fraco
          </li>
        </ul>
      </>
    )
  },
  {
    page: 'new',
    target: 'new',
    icon: <Sparkles className="size-6" />,
    title: 'Fazer um corte',
    body: (
      <>
        <p>
          Em <b>Novo corte</b>: escolha o estilo, mande o vídeo e diga o que procurar.
        </p>
        <p className="mt-2 rounded-lg bg-black/30 p-2.5 text-[13px]">
          💡 Descreva o <b>momento</b>, não o pedido. Bom: “carro capotando depois de bater”. Fraco: “faz um corte legal”.
        </p>
      </>
    )
  },
  {
    page: 'new',
    target: 'new',
    icon: <Link2 className="size-6" />,
    title: 'Baixar do YouTube, Twitch, Kick…',
    body: (
      <>
        <p>
          É só <b>colar o link</b> do vídeo. O app baixa sozinho. Também dá para <b>arrastar um arquivo</b> do seu PC.
        </p>
        <p className="mt-2 text-muted">
          Se o YouTube pedir login, aparece o botão <b className="text-white">Entrar no YouTube</b>: você entra no seu navegador e o app continua.
        </p>
      </>
    )
  },
  {
    page: 'lives',
    target: 'lives',
    icon: <Radio className="size-6" />,
    title: 'Cortar uma live ao vivo',
    body: (
      <>
        <p>
          Em <b>Lives</b>, cole o link da live, escreva o que procurar e clique em gravar. A cada poucos minutos o app analisa o trecho e
          gera os cortes, <b>enquanto a live ainda está rolando</b>.
        </p>
        <p className="mt-2 text-muted">Live que já acabou? Use o Novo corte com o link do vídeo.</p>
      </>
    )
  },
  {
    page: 'queue',
    target: 'queue',
    icon: <ListVideo className="size-6" />,
    title: 'Acompanhar em Meus cortes',
    body: <p>Cada corte aparece em <b>Meus cortes</b> com o que a IA está fazendo, etapa por etapa. Um vídeo por vez, para não pesar no PC.</p>
  },
  {
    page: 'clips',
    target: 'clips',
    icon: <Film className="size-6" />,
    title: 'Seus Shorts prontos',
    body: <p>Em <b>Vídeos prontos</b> você assiste, pega o arquivo ou apaga. Os arquivos já saem em 1080×1920, prontos para postar.</p>
  },
  {
    page: 'templates',
    target: 'templates',
    icon: <LayoutTemplate className="size-6" />,
    title: 'Deixar do seu jeito',
    body: (
      <p>
        Em <b>Meus estilos</b> você escolhe um <b>estilo de legenda pronto</b> com um clique, coloca o @ do seu canal, o título de abertura e a
        narração por voz. A prévia mostra como vai ficar.
      </p>
    )
  },
  {
    page: 'help',
    target: 'help',
    icon: <HelpCircle className="size-6" />,
    title: 'Ficou com dúvida?',
    body: (
      <p>
        Em <b>Dúvidas</b> você pergunta do seu jeito e um assistente responde com base no guia do app. Dá para refazer este tour por lá.
      </p>
    )
  }
]

/** Acha o elemento visível marcado com data-tour (barra lateral no PC, barra de baixo no celular). */
function findTarget(id?: string): DOMRect | null {
  if (!id) return null
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${id}"]`))) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) return r
  }
  return null
}

export function Tour() {
  const { tourOpen, endTour, go, health } = useStore()
  const [i, setI] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const step = STEPS[i]

  useEffect(() => {
    if (tourOpen) setI(0)
  }, [tourOpen])
  useEffect(() => {
    if (tourOpen && step.page) go(step.page)
  }, [tourOpen, step, go])
  useLayoutEffect(() => {
    if (!tourOpen) return
    const upd = () => setRect(findTarget(step.target))
    upd()
    window.addEventListener('resize', upd)
    return () => window.removeEventListener('resize', upd)
  }, [tourOpen, step])
  useEffect(() => {
    if (!tourOpen) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') endTour()
      if (e.key === 'ArrowRight') setI((x) => Math.min(STEPS.length - 1, x + 1))
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [tourOpen, endTour])

  if (!tourOpen) return null
  const last = i === STEPS.length - 1
  const pad = 6

  // Cartão ao lado do item destacado (PC) ou centralizado (celular / sem alvo)
  const side = rect && rect.left < 300 && window.innerWidth >= 768
  const cardStyle = side
    ? { left: rect!.right + 20, top: Math.min(Math.max(16, rect!.top - 40), window.innerHeight - 360) }
    : undefined

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Tour do ClipCraft">
      {/* fundo escuro com "buraco" no item destacado */}
      {rect ? (
        <div
          className="pointer-events-none absolute rounded-xl ring-2 ring-accent transition-all duration-300"
          style={{
            left: rect.left - pad,
            top: rect.top - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            boxShadow: '0 0 0 9999px rgba(5,5,12,.72)'
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-[rgba(5,5,12,.72)]" />
      )}
      <div
        className={cx(
          'absolute w-[min(380px,calc(100%-2rem))] rounded-2xl border border-line bg-panel p-5 shadow-2xl',
          !side && 'left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2'
        )}
        style={cardStyle}
      >
        <button onClick={endTour} className="absolute right-3 top-3 text-muted hover:text-white" title="Fechar tour">
          <X className="size-4" />
        </button>
        <div className="mb-3 grid size-11 place-items-center rounded-xl bg-gradient-to-br from-accent to-accent-2 text-white">{step.icon}</div>
        <h2 className="mb-2 pr-6 text-lg font-semibold">{step.title}</h2>
        <div className="text-sm leading-relaxed text-white/85">{step.body}</div>
        <div className="mt-5 flex items-center gap-2">
          <div className="flex flex-1 gap-1">
            {STEPS.map((_, k) => (
              <button
                key={k}
                onClick={() => setI(k)}
                className={cx('h-1.5 rounded-full transition-all', k === i ? 'w-5 bg-accent' : 'w-1.5 bg-line hover:bg-muted')}
                aria-label={`Passo ${k + 1}`}
              />
            ))}
          </div>
          {i > 0 && <Button size="sm" variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => setI(i - 1)} aria-label="Voltar" />}
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              if (last) {
                endTour()
                go(health?.ready ? 'new' : 'settings')
              } else setI(i + 1)
            }}
          >
            {i === 0 ? 'Começar' : last ? 'Concluir' : 'Próximo'} {!last && <ArrowRight className="size-4" />}
          </Button>
        </div>
        {i === 0 && (
          <button onClick={endTour} className="mt-3 w-full text-center text-xs text-muted hover:text-white">
            Pular o tour
          </button>
        )}
      </div>
    </div>
  )
}
