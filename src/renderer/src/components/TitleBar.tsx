import icon from '../assets/icon.png'

/**
 * Barra de título escura do app (a do Windows foi escondida). Dá para arrastar a janela por ela;
 * os botões minimizar/maximizar/fechar ficam à direita, desenhados pelo Windows por cima.
 */
export function TitleBar() {
  return (
    <div className="titlebar flex h-10 shrink-0 select-none items-center gap-2.5 border-b border-line/70 bg-bg pl-3.5 pr-[150px]">
      <img src={icon} alt="" className="size-5 rounded-[5px]" draggable={false} />
      <span className="text-[13px] font-semibold tracking-tight text-white/90">ClipCraft</span>
    </div>
  )
}
