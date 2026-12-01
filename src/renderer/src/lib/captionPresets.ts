import type { CaptionStyle } from './api'

/** Estilos de legenda prontos: um clique troca fonte, cores, tamanho e jeito de mostrar. */
export interface CaptionPreset {
  id: string
  name: string
  hint: string
  style: Partial<CaptionStyle>
}

export const CAPTION_PRESETS: CaptionPreset[] = [
  {
    id: 'viral',
    name: 'Viral',
    hint: 'Poucas palavras, a falada em amarelo',
    style: {
      font_name: 'Poppins Black',
      font_size: 100,
      font_color: '#FFFFFF',
      highlight_color: '#FACC15',
      outline_color: '#000000',
      outline_width: 7,
      box: false,
      mode: 'word',
      max_lines: 1,
      max_chars_per_line: 14,
      uppercase: true,
      active_scale: 1.12,
      animation: true
    }
  },
  {
    id: 'impacto',
    name: 'Impacto',
    hint: 'Alta e condensada, destaque verde',
    style: {
      font_name: 'Anton',
      font_size: 120,
      font_color: '#FFFFFF',
      highlight_color: '#22C55E',
      outline_color: '#000000',
      outline_width: 6,
      box: false,
      mode: 'word',
      max_lines: 1,
      max_chars_per_line: 16,
      uppercase: true,
      active_scale: 1.1,
      animation: true
    }
  },
  {
    id: 'caixa',
    name: 'Faixa',
    hint: 'Frase numa faixa escura, fácil de ler',
    style: {
      font_name: 'Poppins ExtraBold',
      font_size: 70,
      font_color: '#FFFFFF',
      highlight_color: '#FACC15',
      outline_width: 0,
      box: true,
      box_color: '#000000',
      box_opacity: 0.75,
      mode: 'word',
      max_lines: 2,
      max_chars_per_line: 20,
      uppercase: false,
      active_scale: 1.05,
      animation: true
    }
  },
  {
    id: 'quadrinhos',
    name: 'Quadrinhos',
    hint: 'Divertida, amarela com contorno',
    style: {
      font_name: 'Bangers',
      font_size: 110,
      font_color: '#FDE047',
      highlight_color: '#FFFFFF',
      outline_color: '#000000',
      outline_width: 7,
      box: false,
      mode: 'word',
      max_lines: 1,
      max_chars_per_line: 14,
      uppercase: true,
      active_scale: 1.15,
      animation: true
    }
  },
  {
    id: 'elegante',
    name: 'Elegante',
    hint: 'Fina, destaque rosa',
    style: {
      font_name: 'Bebas Neue',
      font_size: 130,
      font_color: '#FFFFFF',
      highlight_color: '#F472B6',
      outline_color: '#000000',
      outline_width: 4,
      box: false,
      mode: 'word',
      max_lines: 1,
      max_chars_per_line: 18,
      uppercase: true,
      active_scale: 1.08,
      animation: true
    }
  },
  {
    id: 'amigavel',
    name: 'Amigável',
    hint: 'Arredondada, frase em duas linhas',
    style: {
      font_name: 'Lilita One',
      font_size: 96,
      font_color: '#FFFFFF',
      highlight_color: '#22D3EE',
      outline_color: '#1E1B4B',
      outline_width: 7,
      box: false,
      mode: 'word',
      max_lines: 2,
      max_chars_per_line: 16,
      uppercase: false,
      active_scale: 1.1,
      animation: true
    }
  },
  {
    id: 'classico',
    name: 'Clássico',
    hint: 'Arial Black, a de sempre',
    style: {
      font_name: 'Arial Black',
      font_size: 80,
      font_color: '#FFFFFF',
      highlight_color: '#FACC15',
      outline_color: '#000000',
      outline_width: 6,
      box: false,
      mode: 'word',
      max_lines: 2,
      max_chars_per_line: 18,
      uppercase: true,
      active_scale: 1.12,
      animation: true
    }
  }
]

export function applyPreset(c: CaptionStyle, p: CaptionPreset): CaptionStyle {
  return { ...c, ...p.style, preset: p.id }
}
