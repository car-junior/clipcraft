import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Mic, Music2 } from 'lucide-react'
import type { Layout, Region, Template } from '../lib/api'
import { cx } from './ui'

const OUT_W = 1080
const OUT_H = 1920
const px = (v: number) => `${(v * 100) / OUT_W}cqw` // tamanho do Short -> tamanho na prévia
const py = (v: number) => `${(v * 100) / OUT_H}%` // posição vertical do Short -> % da prévia

export type Moment = 'start' | 'middle' | 'end'

/** "gameplay_tela_cheia" -> "Gameplay tela cheia" (o nome do arquivo continua sendo o id). */
export function prettyName(name: string): string {
  const t = name.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trimStart()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Nome digitado -> id de arquivo seguro ("Cortes do Canal" -> "cortes_do_canal"). */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)
}

export const LAYOUTS: { id: Layout; name: string; short: string; text: string }[] = [
  {
    id: 'fullscreen',
    name: 'Tela cheia',
    short: 'Gameplay ocupando a tela toda',
    text: 'O vídeo ocupa o Short inteiro. Ótimo para gameplay com narração, título de abertura e legenda.'
  },
  {
    id: 'stream_gameplay',
    name: 'Live + gameplay',
    short: 'Câmera em cima, jogo embaixo',
    text: 'Do mesmo vídeo da live: a câmera do streamer vai para cima, o jogo para baixo e a fala vira legenda na divisória.'
  },
  {
    id: 'comparison',
    name: 'Comparação',
    short: 'Um vídeo em cima, outro embaixo',
    text: 'Dois vídeos empilhados com selo VS (ex.: GTA 5 × GTA 6). A IA acha o mesmo tipo de momento nos dois.'
  },
  {
    id: 'ranking',
    name: 'Ranking',
    short: 'Top 5 num Short só',
    text: 'Os melhores momentos num Short só, com a lista numerada no topo revelada do último ao 1º lugar.'
  }
]

function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}

/** Mostra a região `region` da imagem `src` encaixada na caixa (cortando ou com fundo desfocado). */
function CropView({ src, region, fit, fallback }: { src?: string | null; region: Region; fit: 'fill' | 'blur'; fallback: ReactNode }) {
  const [ref, box] = useBox<HTMLDivElement>()
  // Tamanho real da imagem, guardado junto com a URL (evita perder o onLoad vindo do cache)
  const [loaded, setLoaded] = useState<{ src: string; w: number; h: number } | null>(null)
  const nat = loaded && loaded.src === src ? loaded : null

  // Posição da imagem inteira para que a região caiba na caixa (cover = preenche, contain = inteira)
  const place = (mode: 'cover' | 'contain', bw: number, bh: number): CSSProperties | null => {
    if (!nat || !bw) return null
    const rw = region.w * nat.w
    const rh = region.h * nat.h
    const s = mode === 'cover' ? Math.max(bw / rw, bh / rh) : Math.min(bw / rw, bh / rh)
    return {
      position: 'absolute',
      width: nat.w * s,
      height: nat.h * s,
      maxWidth: 'none',
      left: -region.x * nat.w * s + (bw - rw * s) / 2,
      top: -region.y * nat.h * s + (bh - rh * s) / 2
    }
  }

  const cover = place('cover', box.w, box.h)
  let inner: { w: number; h: number } | null = null
  if (nat && box.w) {
    const s = Math.min(box.w / (region.w * nat.w), box.h / (region.h * nat.h))
    inner = { w: region.w * nat.w * s, h: region.h * nat.h * s }
  }
  const contain = inner ? place('cover', inner.w, inner.h) : null

  return (
    <div ref={ref} className="absolute inset-0 overflow-hidden">
      {!src && fallback}
      {src && (
        <>
          <img src={src} onLoad={(e) => setLoaded({ src, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} className="hidden" alt="" />
          {cover && <img src={src} style={{ ...cover, filter: fit === 'blur' ? 'blur(14px) brightness(0.85)' : undefined }} alt="" />}
          {fit === 'blur' && inner && contain && (
            <div
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden"
              style={{ width: inner.w, height: inner.h }}
            >
              <img src={src} style={contain} alt="" />
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Placeholder({ label, tone, fit }: { label: string; tone: 'game' | 'cam' | 'b'; fit?: 'fill' | 'blur' }) {
  const bg =
    tone === 'cam'
      ? 'from-rose-500 via-fuchsia-600 to-purple-700'
      : tone === 'b'
        ? 'from-emerald-500 via-teal-600 to-cyan-700'
        : 'from-sky-600 via-indigo-700 to-violet-800'
  return (
    <div className={cx('absolute inset-0 bg-gradient-to-br', bg)}>
      <div className="absolute inset-0 opacity-30 [background:radial-gradient(circle_at_25%_65%,#fde047_0,transparent_22%),radial-gradient(circle_at_75%_35%,#fb7185_0,transparent_18%)]" />
      {fit === 'blur' && <div className="absolute inset-x-0 top-1/2 aspect-video -translate-y-1/2 border-y-2 border-white/40 bg-black/20" />}
      {label && (
        <span className="absolute inset-0 grid place-items-center font-black tracking-wider text-white/85" style={{ fontSize: px(70) }}>
          {label}
        </span>
      )}
    </div>
  )
}

const SAMPLE_WORDS = ['OLHA', 'ESSE', 'CARRO', 'VOANDO']
const RANK_COLORS = ['#FACC15', '#E5E7EB', '#F97316']
const SAMPLE_ITEMS = ['DRIBLE DA VACA', 'CANETA NO ZAGUEIRO', 'CHAPÉU E GOL', 'LAMBRETA', 'ELÁSTICO']
const TOP_SAFE = 110

/** Mesma conta do backend (overlays.ranking_geometry). */
export function rankingGeometry(t: Template, n: number): { yList: number; step: number; yVideo: number } {
  const r = t.ranking
  const title = r.title.replace('{n}', String(n))
  const lines = Math.max(1, Math.ceil((title.replace(/\*/g, '').length * r.title_size * 0.66) / (OUT_W - 120)))
  const yList = TOP_SAFE + Math.floor(lines * r.title_size * 1.2) + 24
  const step = Math.floor(r.item_size * 1.36)
  return { yList, step, yVideo: Math.round((yList + n * step + 24) / 2) * 2 }
}

/** 'TOP *MELHORES*' → palavra entre * na cor de destaque */
function Emph({ text, color, accent }: { text: string; color: string; accent: string }) {
  return (
    <>
      {text.split('*').map((part, i) => (
        <span key={i} style={{ color: i % 2 ? accent : color }}>
          {part}
        </span>
      ))}
    </>
  )
}

const outline = (w: number, color = '#000'): CSSProperties => ({
  WebkitTextStroke: `${(w * 100) / OUT_W}cqw ${color}`,
  paintOrder: 'stroke fill'
})


/** Prévia 9:16 do Short que o template vai gerar (mesmas posições do renderizador). */
export function ShortPreview({
  t,
  sample,
  secondSample,
  className,
  badges = false,
  music = false,
  hookText,
  moment = 'middle',
  bare = false
}: {
  t: Template
  sample?: string | null
  secondSample?: string | null
  className?: string
  badges?: boolean
  music?: boolean
  hookText?: string
  /** Começo mostra o título de abertura; meio, a legenda; final, a pergunta. */
  moment?: Moment
  /** Miniatura: sem textos de exemplo. */
  bare?: boolean
}) {
  const stacked = t.layout === 'comparison' || t.layout === 'stream_gameplay'
  const rankN = 5
  const geo = t.layout === 'ranking' ? rankingGeometry(t, rankN) : null
  const topPx = geo ? geo.yVideo : stacked ? Math.round((OUT_H * t.split) / 2) * 2 : OUT_H
  const topPct = (topPx * 100) / OUT_H
  const c = t.captions
  const F = `"${c.font_name}", "Arial Black", sans-serif`
  const lb = t.labels
  const vsOn = t.layout === 'comparison' && t.vs.enabled
  const capStyle: CSSProperties = {
    fontFamily: `"${c.font_name}", "Arial Black", sans-serif`,
    fontSize: px(c.font_size),
    fontWeight: 900,
    lineHeight: 1.15,
    ...(c.box
      ? {
          background: `${c.box_color}${Math.round(c.box_opacity * 255)
            .toString(16)
            .padStart(2, '0')}`,
          padding: `${px(6)} ${px(16)}`,
          borderRadius: px(6),
          boxDecorationBreak: 'clone',
          WebkitBoxDecorationBreak: 'clone'
        }
      : c.outline_width
        ? outline(Math.max(1, c.outline_width * 1.6), c.outline_color)
        : {})
  }
  let capPos: CSSProperties
  if (c.position === 'top') capPos = { top: '12%' }
  else if (c.position === 'center') capPos = { top: '50%', transform: 'translateY(-50%)' }
  else if (c.position === 'split') capPos = { top: stacked ? py(topPx + (vsOn ? 190 : 0)) : '62%', transform: 'translateY(-50%)' }
  else capPos = { bottom: '18%' }
  const word = (w: string) => (c.uppercase ? w : w.toLowerCase())
  const alpha = Math.round(t.channel.bg_opacity * 255)
    .toString(16)
    .padStart(2, '0')
  const accent = (which: 'top' | 'bottom') => (which === 'top' ? lb.top_color : lb.bottom_color) || lb.bg_color
  const hook =
    !bare && moment === 'start' && t.layout !== 'ranking' && t.hook.enabled ? hookText || t.hook.text || (t.hook.auto ? 'SEU TÍTULO AQUI' : '') : ''
  const outro = !bare && moment === 'end' && t.outro.enabled ? t.outro.text : ''
  const showCaption = !bare && c.enabled && moment === 'middle'
  const cardTop =
    t.layout === 'comparison' ? topPx - 170 : t.layout === 'stream_gameplay' ? topPx - 230 : t.layout === 'ranking' ? OUT_H * 0.78 : OUT_H * 0.3

  const label = (text: string, which: 'top' | 'bottom', style: CSSProperties) =>
    text.trim() ? (
      <span
        key={which}
        className="absolute whitespace-nowrap font-black uppercase leading-none"
        style={{
          fontFamily: F,
          ...(lb.style === 'tag'
            ? {
                fontSize: px(lb.font_size),
                color: lb.color,
                background: accent(which),
                padding: `${px(10)} ${px(16)}`,
                borderRadius: px(6)
              }
            : { fontSize: px(lb.font_size * 1.3), color: accent(which), ...outline(12) }),
          ...style
        }}
      >
        {text}
      </span>
    ) : null
  const place = (fromBottom: boolean, y: number): CSSProperties => {
    const v: CSSProperties = fromBottom ? { bottom: `${100 - (y * 100) / OUT_H}%` } : { top: py(y) }
    if (lb.position === 'center') return { ...v, left: '50%', transform: 'translateX(-50%)' }
    return lb.position === 'right' ? { ...v, right: px(40) } : { ...v, left: px(40) }
  }

  return (
    <div
      className={cx('relative overflow-hidden rounded-[6%/3.4%] bg-black shadow-2xl ring-1 ring-white/10', className)}
      style={{ aspectRatio: '9 / 16', containerType: 'inline-size' }}
    >
      {t.layout === 'fullscreen' && (
        <CropView src={sample} region={t.game_region} fit={t.fit} fallback={<Placeholder label="GAMEPLAY" tone="game" fit={t.fit} />} />
      )}
      {geo && (
        <>
          <div className="absolute inset-0 [filter:blur(10px)_brightness(0.55)]">
            <CropView src={sample} region={t.game_region} fit="fill" fallback={<Placeholder label="" tone="game" />} />
          </div>
          <div
            className="absolute inset-x-0"
            style={{ top: py(geo.yVideo), height: py(Math.min(OUT_H * 0.5, OUT_H - geo.yVideo - OUT_H * 0.12)) }}
          >
            <CropView src={sample} region={t.game_region} fit={t.fit} fallback={<Placeholder label="MOMENTO" tone="b" />} />
          </div>
        </>
      )}
      {t.layout === 'stream_gameplay' && (
        <>
          <div className="absolute inset-x-0 top-0" style={{ height: `${topPct}%` }}>
            <CropView src={sample} region={t.camera_region} fit="fill" fallback={<Placeholder label="CÂMERA" tone="cam" />} />
          </div>
          <div className="absolute inset-x-0 bottom-0" style={{ height: `${100 - topPct}%` }}>
            <CropView src={sample} region={t.game_region} fit={t.fit} fallback={<Placeholder label="JOGO" tone="game" fit={t.fit} />} />
          </div>
        </>
      )}
      {t.layout === 'comparison' && (
        <>
          <div className="absolute inset-x-0 top-0" style={{ height: `${topPct}%` }}>
            <CropView src={sample} region={FULL} fit={t.fit} fallback={<Placeholder label="" tone="game" />} />
          </div>
          <div className="absolute inset-x-0 bottom-0" style={{ height: `${100 - topPct}%` }}>
            <CropView src={secondSample} region={FULL} fit={t.fit} fallback={<Placeholder label="" tone="b" />} />
          </div>
        </>
      )}

      {stacked && t.divider && (
        <div
          className="absolute inset-x-0"
          style={{
            top: `calc(${topPct}% - ${px(Math.max(2, t.divider_width) / 2)})`,
            height: px(Math.max(2, t.divider_width)),
            background: t.divider_color
          }}
        />
      )}

      {/* Nomes de cada lado / do streamer */}
      {lb.enabled && t.layout === 'comparison' && (
        <>
          {label(lb.top_text, 'top', place(false, TOP_SAFE))}
          {label(lb.bottom_text, 'bottom', place(false, topPx + 40 + (vsOn && lb.position === 'center' ? 90 : 0)))}
        </>
      )}
      {lb.enabled && t.layout === 'stream_gameplay' && (
        <>
          {label(lb.top_text, 'top', place(true, topPx - (c.enabled && c.position === 'split' ? c.font_size * 0.6 + 24 + 14 : 30)))}
          {label(lb.bottom_text, 'bottom', place(false, topPx + 30))}
        </>
      )}

      {/* Selo VS */}
      {vsOn && t.vs.text.trim() && (
        <span
          className="absolute left-1/2 whitespace-nowrap font-black"
          style={{
            top: `${topPct}%`,
            transform: `translate(-50%, -50%)${t.vs.tilt ? ' rotate(-6deg)' : ''}`,
            fontFamily: F,
            fontSize: px(t.vs.font_size),
            lineHeight: 1,
            color: t.vs.color,
            ...outline(20, t.vs.outline_color),
            filter: 'drop-shadow(0 4px 6px rgba(0,0,0,.6))'
          }}
        >
          {t.vs.text}
        </span>
      )}

      {/* Ranking */}
      {geo && (
        <>
          <div
            className="absolute inset-x-[5%] text-center font-black uppercase leading-[1.2]"
            style={{ top: py(TOP_SAFE), fontSize: px(t.ranking.title_size), fontFamily: F, ...outline(12) }}
          >
            <Emph text={t.ranking.title.replace('{n}', String(rankN))} color={t.ranking.title_color} accent={t.ranking.accent_color} />
          </div>
          {SAMPLE_ITEMS.map((it, i) => (
            <div
              key={i}
              className="absolute whitespace-nowrap font-black"
              style={{ left: px(60), top: py(geo.yList + i * geo.step), fontSize: px(t.ranking.item_size), fontFamily: F, ...outline(9) }}
            >
              <span style={{ color: RANK_COLORS[i] ?? t.ranking.item_color }}>{i + 1}.</span>{' '}
              {i >= 2 && <span style={{ color: t.ranking.item_color, opacity: i === 2 ? 1 : 0.55 }}>{it}</span>}
            </div>
          ))}
        </>
      )}

      {/* @ do canal */}
      {t.channel.enabled && t.channel.text.trim() && (
        <span
          className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap font-black"
          style={{
            ...(t.channel.position === 'top' && t.layout !== 'ranking'
              ? { top: py(t.layout === 'comparison' ? 60 : TOP_SAFE) }
              : { bottom: '13%' }),
            fontSize: px(t.channel.font_size),
            color: t.channel.color,
            opacity: t.channel.bg_opacity > 0 ? 1 : 0.82,
            background: t.channel.bg_opacity > 0 ? `${t.channel.bg_color}${alpha}` : undefined,
            padding: t.channel.bg_opacity > 0 ? `${px(8)} ${px(16)}` : undefined,
            borderRadius: px(8),
            fontFamily: F,
            ...(t.channel.bg_opacity > 0 ? {} : outline(5))
          }}
        >
          {t.channel.text}
        </span>
      )}

      {/* Título de abertura / pergunta final */}
      {(hook || outro) && (
        <span
          className="absolute left-1/2 max-w-[78%] -translate-x-1/2 -translate-y-1/2 text-center font-black uppercase leading-tight"
          style={{
            top: py(cardTop),
            fontFamily: F,
            fontSize: px((hook ? t.hook : t.outro).font_size),
            color: (hook ? t.hook : t.outro).color,
            background: (hook ? t.hook : t.outro).bg_color,
            padding: `${px(14)} ${px(22)}`,
            borderRadius: px(6)
          }}
        >
          {hook || outro}
        </span>
      )}

      {showCaption && (
        <div className="absolute inset-x-[6%] text-center" style={capPos}>
          <span style={capStyle}>
            {c.mode === 'word' ? (
              SAMPLE_WORDS.slice(0, c.max_lines > 1 ? 4 : 2).map((w, i) => (
                <span key={w}>
                  <span
                    style={{
                      color: i === 1 ? c.highlight_color : c.font_color,
                      display: 'inline-block',
                      transform: i === 1 ? `scale(${c.active_scale})` : undefined
                    }}
                  >
                    {word(w)}
                  </span>
                  {i === 1 && c.max_lines > 1 ? <br /> : ' '}
                </span>
              ))
            ) : (
              <span style={{ color: c.font_color }}>
                {word('OLHA ESSE')}
                {c.max_lines > 1 && (
                  <>
                    <br />
                    {word('CARRO VOANDO')}
                  </>
                )}
              </span>
            )}
          </span>
        </div>
      )}

      {badges && (t.narration.enabled || music) && (
        <div className="absolute bottom-[3%] left-[4%] flex gap-1">
          {t.narration.enabled && (
            <span className="flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] text-white">
              <Mic className="size-3" /> voz
            </span>
          )}
          {music && (
            <span className="flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] text-white">
              <Music2 className="size-3" /> música
            </span>
          )}
        </div>
      )}
    </div>
  )
}

const FULL: Region = { x: 0, y: 0, w: 1, h: 1 }

/** Desenho simples de cada estilo (para os cartões de escolha). */
export function LayoutIcon({ layout, className }: { layout: Layout; className?: string }) {
  return (
    <div className={cx('relative aspect-[9/16] overflow-hidden rounded-lg bg-black ring-1 ring-white/10', className)}>
      {layout === 'fullscreen' && <div className="absolute inset-0 bg-gradient-to-br from-sky-600 to-violet-800" />}
      {layout === 'stream_gameplay' && (
        <>
          <div className="absolute inset-x-0 top-0 h-[42%] bg-gradient-to-br from-rose-500 to-purple-700" />
          <div className="absolute inset-x-0 bottom-0 h-[58%] bg-gradient-to-br from-sky-600 to-violet-800" />
          <div className="absolute left-[8%] top-[34%] h-[4%] w-[34%] rounded-sm bg-purple-500" />
        </>
      )}
      {layout === 'comparison' && (
        <>
          <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-br from-sky-600 to-violet-800" />
          <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-br from-emerald-500 to-cyan-700" />
          <div className="absolute inset-x-0 top-[49.5%] h-[1%] bg-white" />
          <div className="absolute left-1/2 top-1/2 h-[9%] w-[34%] -translate-x-1/2 -translate-y-1/2 -rotate-6 rounded-sm bg-red-500" />
        </>
      )}
      {layout === 'ranking' && (
        <>
          <div className="absolute inset-0 bg-gradient-to-br from-sky-950 to-violet-950" />
          <div className="absolute inset-x-0 top-[40%] h-[42%] bg-gradient-to-br from-sky-600 to-violet-800" />
          <div className="absolute inset-x-[14%] top-[7%] h-[5%] rounded-sm bg-white/90" />
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className={cx(
                'absolute left-[10%] h-[3%] rounded-sm',
                i === 0 ? 'bg-yellow-300' : i === 1 ? 'bg-zinc-200' : i === 2 ? 'bg-orange-400' : 'bg-white/60'
              )}
              style={{ top: `${16 + i * 4.4}%`, width: `${50 - i * 5}%` }}
            />
          ))}
        </>
      )}
      {layout !== 'ranking' && (
        <>
          <div className="absolute inset-x-[15%] bottom-[16%] h-[5%] rounded-sm bg-white/90" />
          <div className="absolute inset-x-[30%] bottom-[10%] h-[4%] rounded-sm bg-yellow-300/90" />
        </>
      )}
    </div>
  )
}

export function layoutName(l: Layout): string {
  return LAYOUTS.find((x) => x.id === l)?.name ?? l
}
