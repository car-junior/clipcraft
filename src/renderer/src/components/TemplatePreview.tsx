import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Mic, Music2 } from 'lucide-react'
import type { Layout, Region, Template } from '../lib/api'
import { cx } from './ui'

const OUT_W = 1080
const OUT_H = 1920
const px = (v: number) => `${(v * 100) / OUT_W}cqw` // tamanho do Short -> tamanho na prévia

export const LAYOUTS: { id: Layout; name: string; short: string; text: string }[] = [
  {
    id: 'fullscreen',
    name: 'Tela cheia',
    short: 'Gameplay ocupando a tela toda',
    text: 'O vídeo ocupa o Short inteiro. Ótimo para gameplay com narração e legenda embaixo.'
  },
  {
    id: 'stream_gameplay',
    name: 'Live + gameplay',
    short: 'Câmera em cima, jogo embaixo',
    text: 'Do mesmo vídeo da live: a câmera do streamer vai para cima e o jogo para baixo.'
  },
  {
    id: 'comparison',
    name: 'Comparação',
    short: 'Um vídeo em cima, outro embaixo',
    text: 'Dois vídeos empilhados (ex.: GTA 5 × GTA 6). A IA acha o mesmo tipo de momento nos dois.'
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
      <span className="absolute inset-0 grid place-items-center font-black tracking-wider text-white/85" style={{ fontSize: px(70) }}>
        {label}
      </span>
    </div>
  )
}

const SAMPLE_WORDS = ['OLHA', 'ESSE', 'CARRO', 'VOANDO']

/** Prévia 9:16 do Short que o template vai gerar. */
export function ShortPreview({
  t,
  sample,
  secondSample,
  className,
  badges = false,
  music = false
}: {
  t: Template
  sample?: string | null
  secondSample?: string | null
  className?: string
  badges?: boolean
  music?: boolean
}) {
  const topPct = t.layout === 'fullscreen' ? 100 : t.split * 100
  const c = t.captions
  const stroke = Math.max(1, c.outline_width * 0.6)
  const capStyle: CSSProperties = {
    fontFamily: `"${c.font_name}", "Arial Black", sans-serif`,
    fontSize: px(c.font_size),
    fontWeight: 900,
    lineHeight: 1.15,
    WebkitTextStroke: c.outline_width ? `${(stroke * 100) / OUT_W}cqw ${c.outline_color}` : undefined,
    paintOrder: 'stroke fill'
  }
  const capPos: CSSProperties =
    c.position === 'top' ? { top: '12%' } : c.position === 'center' ? { top: '50%', transform: 'translateY(-50%)' } : { bottom: '18%' }
  const word = (w: string) => (c.uppercase ? w : w.toLowerCase())
  const alpha = Math.round(t.channel.bg_opacity * 255)
    .toString(16)
    .padStart(2, '0')

  return (
    <div
      className={cx('relative overflow-hidden rounded-[6%/3.4%] bg-black shadow-2xl ring-1 ring-white/10', className)}
      style={{ aspectRatio: '9 / 16', containerType: 'inline-size' }}
    >
      {t.layout === 'fullscreen' && (
        <CropView src={sample} region={t.game_region} fit={t.fit} fallback={<Placeholder label="GAMEPLAY" tone="game" fit={t.fit} />} />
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
            <CropView src={sample} region={FULL} fit={t.fit} fallback={<Placeholder label="VÍDEO 1" tone="game" />} />
          </div>
          <div className="absolute inset-x-0 bottom-0" style={{ height: `${100 - topPct}%` }}>
            <CropView src={secondSample} region={FULL} fit={t.fit} fallback={<Placeholder label="VÍDEO 2" tone="b" />} />
          </div>
        </>
      )}

      {t.layout !== 'fullscreen' && t.divider && (
        <div className="absolute inset-x-0" style={{ top: `calc(${topPct}% - ${px(4)})`, height: px(8), background: t.divider_color }} />
      )}

      {t.layout === 'comparison' &&
        t.labels.enabled &&
        (
          [
            [t.labels.top_text, 0],
            [t.labels.bottom_text, topPct]
          ] as const
        ).map(([text, top]) =>
          text.trim() ? (
            <span
              key={top}
              className="absolute font-black"
              style={{
                left: px(40),
                top: `calc(${top}% + ${px(40)})`,
                fontSize: px(t.labels.font_size),
                color: t.labels.color,
                background: t.labels.bg_color,
                padding: `${px(8)} ${px(18)}`,
                borderRadius: px(10),
                fontFamily: `"${c.font_name}", sans-serif`
              }}
            >
              {text}
            </span>
          ) : null
        )}

      {t.channel.enabled && t.channel.text.trim() && (
        <span
          className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap font-bold"
          style={{
            ...(t.channel.position === 'top'
              ? { top: `${((t.layout === 'comparison' && t.labels.enabled ? 150 : 70) * 100) / OUT_H}%` }
              : { bottom: `${(90 * 100) / OUT_H}%` }),
            fontSize: px(t.channel.font_size),
            color: t.channel.color,
            background: t.channel.bg_opacity > 0 ? `${t.channel.bg_color}${alpha}` : undefined,
            padding: `${px(10)} ${px(18)}`,
            borderRadius: px(8),
            fontFamily: `"${c.font_name}", sans-serif`
          }}
        >
          {t.channel.text}
        </span>
      )}

      {c.enabled && (
        <div className="absolute inset-x-[6%] text-center" style={capPos}>
          <span style={capStyle}>
            {c.mode === 'word' ? (
              SAMPLE_WORDS.map((w, i) => (
                <span key={w}>
                  <span
                    style={{
                      color: i === 2 ? c.highlight_color : c.font_color,
                      display: 'inline-block',
                      transform: i === 2 ? `scale(${c.active_scale})` : undefined
                    }}
                  >
                    {word(w)}
                  </span>
                  {i === 1 ? <br /> : ' '}
                </span>
              ))
            ) : (
              <span style={{ color: c.font_color }}>
                {word('OLHA ESSE')}
                <br />
                {word('CARRO VOANDO')}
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
          <div className="absolute inset-x-0 top-0 h-[40%] bg-gradient-to-br from-rose-500 to-purple-700" />
          <div className="absolute inset-x-0 bottom-0 h-[60%] bg-gradient-to-br from-sky-600 to-violet-800" />
        </>
      )}
      {layout === 'comparison' && (
        <>
          <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-br from-sky-600 to-violet-800" />
          <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-br from-emerald-500 to-cyan-700" />
        </>
      )}
      {layout !== 'fullscreen' && <div className="absolute inset-x-0 h-[2%] bg-white" style={{ top: layout === 'comparison' ? '49%' : '39%' }} />}
      <div className="absolute inset-x-[15%] bottom-[16%] h-[5%] rounded-sm bg-white/90" />
      <div className="absolute inset-x-[30%] bottom-[10%] h-[4%] rounded-sm bg-yellow-300/90" />
    </div>
  )
}

export function layoutName(l: Layout): string {
  return LAYOUTS.find((x) => x.id === l)?.name ?? l
}
