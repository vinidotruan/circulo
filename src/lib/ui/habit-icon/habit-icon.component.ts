import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Ícones de linha dos hábitos, no mesmo traço da barra de abas (24×24, traço 1,9, pontas redondas).
 * O valor guardado no hábito (cifrado) continua sendo o mesmo identificador de antes (o emoji), então
 * hábitos antigos e pedidos de dupla seguem funcionando sem mudar dado nenhum: aqui só muda o desenho.
 */
export interface HabitIcon {
  /** Identificador guardado no hábito. */
  id: string;
  /** Nome lido pelo leitor de tela no seletor. */
  label: string;
  /** Traços do desenho (path d) e círculos [cx, cy, r]. */
  d: string[];
  c?: [number, number, number][];
  /** Palavras do nome que puxam este ícone sozinho. */
  words: string[];
}

export const HABIT_ICONS: HabitIcon[] = [
  { id: '📖', label: 'Ler', words: ['ler', 'leitura', 'livro', 'estud', 'revis'],
    d: ['M2.5 5.5c2.2-1 5.2-.8 9.5 1 4.3-1.8 7.3-2 9.5-1v13c-2.2-1-5.2-.8-9.5 1-4.3-1.8-7.3-2-9.5-1z', 'M12 6.5v13'] },
  { id: '💧', label: 'Água', words: ['agua', 'água', 'beber', 'hidrat'],
    d: ['M12 3c3.6 4.3 6 7.5 6 10.6a6 6 0 0 1-12 0C6 10.5 8.4 7.3 12 3z'] },
  { id: '🚶', label: 'Caminhar', words: ['caminh', 'andar', 'passos', 'passeio'],
    d: ['M7.2 3.5c1.6 0 2.6 1.8 2.6 4.2 0 2-1 3.2-1.2 4.8H6.1C5.7 10.9 4.6 9.8 4.6 7.8c0-2.5 1-4.3 2.6-4.3z', 'M6.2 15.2h2.4v1.4a1.2 1.2 0 0 1-2.4 0z',
      'M16.8 7.5c1.6 0 2.6 1.8 2.6 4.3 0 2-1.1 3.1-1.5 4.7h-2.5c-.2-1.6-1.2-2.8-1.2-4.8 0-2.4 1-4.2 2.6-4.2z', 'M15.4 19.2h2.4v1.1a1.2 1.2 0 0 1-2.4 0z'] },
  { id: '🧘', label: 'Meditar', words: ['medit', 'respir', 'yoga', 'ioga', 'oração', 'orar', 'calma'],
    d: ['M12 8.3v4.7', 'M5.5 10.5c1.9 1.6 4 2.5 6.5 2.5s4.6-.9 6.5-2.5', 'M4 20c2.3-3 5-4.3 8-4.3s5.7 1.3 8 4.3', 'M8 20h8'], c: [[12, 5, 2.3]] },
  { id: '🏃', label: 'Exercício', words: ['corr', 'treino', 'academia', 'exerc', 'musculaç', 'bike', 'pedal', 'nadar', 'alongar', 'along'],
    d: ['M3 12h4l2.2-5.5 4.6 11L16 12h5'] },
  { id: '🎸', label: 'Música', words: ['music', 'músic', 'violão', 'violao', 'guitarra', 'piano', 'cantar', 'tocar'],
    d: ['M9 18V5.5l11-2v12.5'], c: [[6, 18, 3], [17, 16, 3]] },
  { id: '🥗', label: 'Comer bem', words: ['comer', 'fruta', 'salada', 'dieta', 'cozinh', 'almo', 'jantar'],
    d: ['M12 7.2c-1.4-.9-2.9-1.3-4.4-1.1-2.6.4-3.8 2.8-3.4 6 .6 4.6 3.4 8.4 5.8 8.4.8 0 1.3-.4 2-.4s1.2.4 2 .4c2.4 0 5.2-3.8 5.8-8.4.4-3.2-.8-5.6-3.4-6-1.5-.2-3 .2-4.4 1.1z', 'M12 7.2c0-2 1-3.4 3-4'] },
  { id: '😴', label: 'Dormir', words: ['dormir', 'sono', 'deitar', 'cochil', 'descans'],
    d: ['M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z'] },
  { id: '✍️', label: 'Escrever', words: ['escrev', 'diário', 'diario', 'anotar', 'journal', 'desenh'],
    d: ['M4 20l1-4.2L15.8 5a2.1 2.1 0 0 1 3 3L8 18.9z', 'M14 7l3 3'] },
  { id: '🧹', label: 'Arrumar', words: ['arrum', 'limp', 'organiz', 'casa', 'louça', 'louca'],
    d: ['M15.5 3l-3.8 8.5', 'M8 11.5h7.5l1.5 9H6.5z', 'M9.5 16v4.5', 'M12.5 16v4.5'] },
  { id: '⭐', label: 'Outro', words: [],
    d: ['M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z'] },
];

/** Ícone neutro: o padrão quando o nome não sugere nenhum (nunca o livro por engano). */
export const HABIT_ICON_DEFAULT = '⭐';

const BY_ID = new Map(HABIT_ICONS.map((i) => [i.id, i]));
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Escolhe o ícone pelo nome do hábito ("Meditar" → meditar). Sem palavra conhecida, o neutro. */
export function guessHabitIcon(name: string): string {
  const n = norm(name);
  if (!n.trim()) return HABIT_ICON_DEFAULT;
  return HABIT_ICONS.find((i) => i.words.some((w) => n.includes(norm(w))))?.id ?? HABIT_ICON_DEFAULT;
}

@Component({
  selector: 'mm-habit-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `<svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"
    stroke-linecap="round" stroke-linejoin="round">
    @for (p of icon().d; track p) { <path [attr.d]="p" /> }
    @for (c of icon().c ?? []; track c) { <circle [attr.cx]="c[0]" [attr.cy]="c[1]" [attr.r]="c[2]" /> }
  </svg>`,
  styles: [':host { display: inline-grid; place-items: center; line-height: 0; flex: none; } svg { display: block; }'],
})
export class HabitIconComponent {
  /** Identificador guardado no hábito. Desconhecido (dado antigo) cai no neutro. */
  readonly id = input<string>(HABIT_ICON_DEFAULT, { alias: 'icon' });
  readonly size = input(24);
  protected readonly icon = computed(() => BY_ID.get(this.id()) ?? BY_ID.get(HABIT_ICON_DEFAULT)!);
}
