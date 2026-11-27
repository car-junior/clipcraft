import type { Template } from '../lib/api'
import { cx } from './ui'

/** Posição aproximada de um overlay a partir das expressões x/y do ffmpeg. */
function overlayPos(x: string, y: string): React.CSSProperties {
  const s: React.CSSProperties = {}
  if (/w-|W-/.test(x)) s.right = '5%'
  else if (/\(w-text_w\)\/2|\(W-w\)\/2|center/.test(x)) {
    s.left = '50%'
    s.transform = 'translateX(-50%)'
  } else s.left = '5%'
  if (/h-|H-/.test(y)) s.bottom = '5%'
  else if (/\(h-text_h\)\/2|\(H-h\)\/2/.test(y)) s.top = '50%'
  else s.top = '3%'
  return s
}

/**
 * Pré-visualização do template: mostra o formato, como um vídeo 16:9 é encaixado
 * (com barras ou cortado), as legendas e os textos fixos.
 */
export function TemplatePreview({ t, className, sample = true }: { t: Template; className?: string; sample?: boolean }) {
  const ratio = t.output.width / t.output.height
  const srcRatio = 16 / 9
  // Proporção do vídeo de origem dentro do quadro
  const fitW = t.fit_with_padding ? (ratio < srcRatio ? 100 : (srcRatio / ratio) * 100) : ratio < srcRatio ? (srcRatio / ratio) * 100 : 100
  const fitH = t.fit_with_padding ? (ratio < srcRatio ? (ratio / srcRatio) * 100 : 100) : ratio < srcRatio ? 100 : (ratio / srcRatio) * 100
  const fontPct = (t.captions.font_size / t.output.height) * 100
  const words = ['ESSE', 'CARRO', 'VOOU']
  const txt = (s: string) => (t.captions.uppercase ? s.toUpperCase() : s.toLowerCase())

  return (
    <div className={cx('relative mx-auto overflow-hidden rounded-xl bg-black ring-1 ring-line', className)} style={{ aspectRatio: `${ratio}`, containerType: 'size' }}>
      <div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-gradient-to-br from-sky-700 via-indigo-800 to-fuchsia-800"
        style={{ width: `${fitW}%`, height: `${fitH}%` }}
      >
        <div className="absolute inset-0 opacity-40 [background:radial-gradient(circle_at_30%_60%,#fbbf24_0,transparent_25%),radial-gradient(circle_at_70%_40%,#f43f5e_0,transparent_20%)]" />
        <span className="absolute bottom-1 left-1.5 text-[9px] text-white/60">vídeo original 16:9</span>
      </div>

      {sample && t.captions.enabled && (
        <div
          className={cx(
            'absolute inset-x-[6%] text-center font-black leading-tight',
            t.captions.position === 'top' && 'top-[14%]',
            t.captions.position === 'center' && 'top-1/2 -translate-y-1/2',
            t.captions.position === 'bottom' && 'bottom-[16%]'
          )}
        >
          <span style={{ fontSize: `clamp(7px, ${fontPct}cqh, 44px)` }} className="inline-block">
            {words.map((w, i) => {
              const active = t.captions.mode === 'word' && i === 1
              return (
                <span
                  key={w}
                  className="mx-[0.12em] inline-block"
                  style={{
                    color: active ? t.captions.highlight_color : t.captions.font_color,
                    WebkitTextStroke: `${Math.max(0.5, t.captions.outline_width / 3)}px ${t.captions.outline_color}`,
                    transform: active ? `scale(${t.captions.active_scale})` : undefined
                  }}
                >
                  {txt(w)}
                </span>
              )
            })}
          </span>
        </div>
      )}

      {t.overlays
        .filter((o) => o.type === 'text' && o.text)
        .map((o, i) => (
          <span
            key={i}
            className="absolute max-w-[80%] truncate text-[clamp(8px,4cqw,18px)] font-semibold text-white [text-shadow:0_1px_3px_#000]"
            style={overlayPos(o.x, o.y)}
          >
            {o.text}
          </span>
        ))}

      <span className="absolute bottom-1.5 right-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-medium text-white/80">
        {t.output.width}×{t.output.height}
      </span>
    </div>
  )
}

export function formatLabel(t: Template): string {
  const r = t.output.width / t.output.height
  if (Math.abs(r - 9 / 16) < 0.02) return '9:16 vertical'
  if (Math.abs(r - 1) < 0.02) return '1:1 quadrado'
  if (Math.abs(r - 16 / 9) < 0.02) return '16:9 horizontal'
  if (Math.abs(r - 4 / 5) < 0.02) return '4:5 feed'
  return `${t.output.width}×${t.output.height}`
}
