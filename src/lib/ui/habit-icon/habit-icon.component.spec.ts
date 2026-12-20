import { HABIT_ICONS, HABIT_ICON_DEFAULT, guessHabitIcon } from './habit-icon.component';

describe('ícone do hábito pelo nome', () => {
  it('cada hábito comum ganha o seu ícone, sem acento e sem maiúscula importar', () => {
    expect(guessHabitIcon('Ler')).toBe('📖');
    expect(guessHabitIcon('Meditar')).toBe('🧘');
    expect(guessHabitIcon('Escrever')).toBe('✍️');
    expect(guessHabitIcon('beber agua')).toBe('💧');
    expect(guessHabitIcon('Caminhar')).toBe('🚶');
  });
  it('sem palpite, o neutro, nunca o livro', () => {
    expect(guessHabitIcon('Ligar pra vó')).toBe(HABIT_ICON_DEFAULT);
    expect(guessHabitIcon('')).toBe(HABIT_ICON_DEFAULT);
    expect(HABIT_ICON_DEFAULT).not.toBe('📖');
  });
  it('ids únicos: o valor guardado nos hábitos antigos continua achando o desenho', () => {
    expect(new Set(HABIT_ICONS.map((i) => i.id)).size).toBe(HABIT_ICONS.length);
    for (const e of ['📖', '💧', '🚶', '🧘', '🏃', '🎸', '🥗', '😴', '✍️', '🧹']) expect(HABIT_ICONS.some((i) => i.id === e)).toBe(true);
  });
});
