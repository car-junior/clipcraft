import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Loader2 } from 'lucide-react'

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(' ')
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
  icon?: ReactNode
}) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition select-none',
        'disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-accent',
        size === 'sm' && 'h-8 px-3 text-sm',
        size === 'md' && 'h-10 px-4 text-sm',
        size === 'lg' && 'h-12 px-6 text-base',
        variant === 'primary' &&
          'bg-gradient-to-r from-[#7c3aed] to-[#c026d3] text-white shadow-lg shadow-accent/20 hover:brightness-110 disabled:from-[#3a3f4d] disabled:to-[#3a3f4d] disabled:shadow-none disabled:opacity-100 disabled:text-white/60',
        variant === 'secondary' && 'bg-panel-2 border border-line hover:bg-line/60',
        variant === 'ghost' && 'hover:bg-panel-2 text-muted hover:text-white',
        variant === 'danger' && 'bg-red-500/10 text-red-300 border border-red-500/30 hover:bg-red-500/20',
        className
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('rounded-2xl border border-line bg-panel', className)}>{children}</div>
}

export function Field({
  label,
  hint,
  children,
  className
}: {
  label: string
  hint?: ReactNode
  children: ReactNode
  className?: string
}) {
  // div (e não <label>): um <label> repassa o clique ao primeiro botão de dentro e mudava opções sozinho
  return (
    <div role="group" aria-label={label} className={cx('block space-y-1.5', className)}>
      <div className="text-sm font-medium text-white/90">{label}</div>
      {children}
      {hint && <div className="text-xs text-muted">{hint}</div>}
    </div>
  )
}

const inputCls =
  'w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-sm placeholder:text-muted/60 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/25'

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputCls, props.className)} />
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return <textarea {...props} className={cx(inputCls, 'resize-none', props.className)} />
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(inputCls, 'cursor-pointer', props.className)} />
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange(v: boolean): void; label: string; hint?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-start gap-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-accent"
    >
      <span
        className={cx(
          'mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition',
          checked ? 'bg-accent' : 'bg-line'
        )}
      >
        <span className={cx('size-5 rounded-full bg-white shadow transition', checked && 'translate-x-5')} />
      </span>
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </button>
  )
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  format
}: {
  value: number
  min: number
  max: number
  step?: number
  onChange(v: number): void
  format?: (v: number) => string
}) {
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--color-accent)]"
      />
      <span className="w-14 shrink-0 text-right text-sm tabular-nums text-white/90">{format ? format(value) : value}</span>
    </div>
  )
}

export function Badge({ tone = 'default', children }: { tone?: 'default' | 'ok' | 'warn' | 'error' | 'accent'; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium',
        tone === 'default' && 'bg-line/70 text-white/80',
        tone === 'ok' && 'bg-emerald-500/15 text-emerald-300',
        tone === 'warn' && 'bg-amber-500/15 text-amber-300',
        tone === 'error' && 'bg-red-500/15 text-red-300',
        tone === 'accent' && 'bg-accent/15 text-violet-300'
      )}
    >
      {children}
    </span>
  )
}

export function Progress({ value, running }: { value: number; running?: boolean }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-line/70">
      <div
        className={cx('h-full rounded-full transition-[width] duration-500', running ? 'bar-running' : 'bg-accent')}
        style={{ width: `${Math.max(2, Math.round(value * 100))}%` }}
      />
    </div>
  )
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-14 text-center">
      <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-panel-2 text-accent">{icon}</div>
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

// ------------------------------------------------------------------ diálogo de confirmação do app
interface ConfirmOpts {
  title: string
  text?: ReactNode
  ok: string
  cancel?: string
  danger?: boolean
  /** terceiro botão opcional (ex.: "Descartar") */
  alt?: string
}
type ConfirmResult = 'ok' | 'alt' | 'cancel'
let openConfirm: ((o: ConfirmOpts) => Promise<ConfirmResult>) | null = null

/** Pergunta com o diálogo do app. Devolve 'ok', 'alt' ou 'cancel'. */
export function ask(o: ConfirmOpts): Promise<ConfirmResult> {
  return openConfirm ? openConfirm(o) : Promise.resolve(window.confirm(o.title) ? 'ok' : 'cancel')
}

export async function confirmAction(o: ConfirmOpts): Promise<boolean> {
  return (await ask(o)) === 'ok'
}

export function ConfirmHost() {
  const [state, setState] = useState<{ o: ConfirmOpts; done(r: ConfirmResult): void } | null>(null)
  useEffect(() => {
    openConfirm = (o) => new Promise((done) => setState({ o, done }))
    return () => {
      openConfirm = null
    }
  }, [])
  useEffect(() => {
    if (!state) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close('cancel')
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  if (!state) return null
  const close = (r: ConfirmResult) => {
    state.done(r)
    setState(null)
  }
  const { o } = state
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => close('cancel')}>
      <div role="alertdialog" aria-modal="true" aria-label={o.title} className="w-full max-w-sm rounded-2xl border border-line bg-panel p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-base font-semibold">{o.title}</h2>
        {o.text && <div className="mt-2 text-sm text-muted">{o.text}</div>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => close('cancel')}>
            {o.cancel ?? 'Cancelar'}
          </Button>
          {o.alt && (
            <Button variant="secondary" onClick={() => close('alt')}>
              {o.alt}
            </Button>
          )}
          <Button autoFocus variant={o.danger ? 'danger' : 'primary'} onClick={() => close('ok')}>
            {o.ok}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Escolha em botões lado a lado (um só padrão de seleção no app). */
export function Segmented<T extends string>({
  value,
  options,
  onChange
}: {
  value: T
  options: readonly (readonly [NoInfer<T>, ReactNode])[]
  onChange(v: NoInfer<T>): void
}) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-xl border border-line bg-panel p-1">
      {options.map(([v, label]) => (
        <button
          key={v}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cx(
            'rounded-lg px-3 py-1.5 text-sm transition focus-visible:outline-2 focus-visible:outline-accent',
            value === v ? 'bg-accent/20 text-white' : 'text-muted hover:text-white'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
