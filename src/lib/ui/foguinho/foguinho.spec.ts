import { describe, expect, it } from 'vitest';
import { dayKey, streak, Streak, streakLine } from './foguinho';

/** Dezembro de 2026, no fuso do aparelho. 14/12 é segunda; 18/12, sexta. */
const at = (d: number, h = 15) => new Date(2026, 11, d, h).getTime();
const days = (...ds: number[]) => ds.map((d) => at(d));
const both = (ds: number[], now = at(18), extra: Partial<Parameters<typeof streak>[0]> = {}) =>
  streak({ mine: days(...ds), theirs: days(...ds), now, ...extra });

describe('foguinho: contagem', () => {
  it('sem recados: nova, sem número', () => {
    expect(streak({ mine: [], theirs: [], now: at(18) })).toMatchObject({ state: 'nova', days: 0, best: 0 });
  });

  it('só um dos dois no dia não acende', () => {
    expect(streak({ mine: days(18), theirs: [], now: at(18) })).toMatchObject({ state: 'nova', days: 0, mineToday: true, theirsToday: false });
  });

  it('os dois hoje: acesa', () => {
    expect(both([18])).toMatchObject({ state: 'acesa', days: 1 });
    expect(both([16, 17, 18])).toMatchObject({ state: 'acesa', days: 3 });
  });

  it('hoje ainda aberto: vale até ontem', () => {
    const s = streak({ mine: days(16, 17), theirs: days(16, 17, 18), now: at(18) });
    expect(s).toMatchObject({ state: 'hoje', days: 2, theirsToday: true, mineToday: false });
  });

  it('ontem em branco: dá pra retomar hoje', () => {
    expect(both([15, 16])).toMatchObject({ state: 'retomar', days: 2 });
  });

  it('perdoa um dia em branco por semana, não dois', () => {
    // 13 (domingo) é da semana anterior; 17 é desta. Os dois perdoados.
    expect(both([12, 14, 15, 16, 18])).toMatchObject({ state: 'acesa', days: 5 });
    // 15 e 17 na mesma semana: só um perdão.
    expect(both([14, 16, 18])).toMatchObject({ state: 'acesa', days: 2 });
  });

  it('dois dias seguidos em branco quebram', () => {
    expect(both([14, 15, 18])).toMatchObject({ state: 'acesa', days: 1, best: 2 });
  });

  it('apagada lembra o melhor já feito', () => {
    expect(both([1, 2, 3, 4, 5])).toMatchObject({ state: 'apagada', days: 0, best: 5 });
  });

  it('pausa: os dias pausados não contam nem quebram', () => {
    const pause = { from: at(13, 9), until: at(20, 9) };
    expect(both([10, 11, 12], at(18), { pause })).toMatchObject({ state: 'pausada', days: 3, pausedUntil: pause.until });
    // Acabou a pausa e os dois voltaram: continua de onde parou.
    expect(both([10, 11, 12, 21], at(21), { pause })).toMatchObject({ state: 'acesa', days: 4 });
  });

  it('pausar e retomar com a hora do servidor um pouco à frente do aparelho já mudam a tela', () => {
    const pause = { from: at(15, 9), until: at(18, 12) + 5_000 };
    expect(both([12, 13, 14], at(18, 12), { pause }).state).not.toBe('pausada');
    expect(both([12, 13, 14], at(18, 12) - 120_000, { pause }).state).toBe('pausada');
    expect(both([12, 13, 14], at(15, 9) - 5_000, { pause }).state).toBe('pausada');
  });

  it('pausar depois de postar mostra a pausa, com hoje contado', () => {
    const pause = { from: at(18, 14), until: at(19, 14) };
    expect(both([16, 17, 18], at(18), { pause })).toMatchObject({ state: 'pausada', days: 3 });
  });

  it('retomar a pausa antes da hora volta a contar normal', () => {
    const pause = { from: at(15, 9), until: at(17, 10) };
    expect(both([12, 13, 14], at(17, 11), { pause })).toMatchObject({ state: 'hoje', days: 3 });
  });

  it('dia é o do fuso do aparelho, perto da meia-noite também', () => {
    expect(dayKey(new Date(2026, 11, 18, 23, 59).getTime())).toBe('2026-12-18');
    expect(dayKey(new Date(2026, 11, 19, 0, 1).getTime())).toBe('2026-12-19');
  });
});

describe('foguinho: frases', () => {
  const s = (o: Partial<Streak>): Streak => ({ state: 'nova', days: 0, best: 0, mineToday: false, theirsToday: false, pausedUntil: null, ...o });
  const all = [
    s({ state: 'acesa', days: 1 }), s({ state: 'acesa', days: 4 }),
    s({ state: 'hoje', days: 1 }), s({ state: 'hoje', days: 3, theirsToday: true }), s({ state: 'hoje', days: 3, mineToday: true }),
    s({ state: 'retomar', days: 2 }), s({ state: 'pausada', days: 3, pausedUntil: at(20) }), s({ state: 'pausada', pausedUntil: at(20) }),
    s({ state: 'apagada', best: 6 }), s({ state: 'nova' }),
  ];

  it('nenhuma frase cobra ou culpa', () => {
    for (const x of all) expect(streakLine(x, 'Dany')).not.toMatch(/perd|esque|falta|não deixe|ainda não|cadê/i);
  });

  it('singular e plural certos', () => {
    expect(streakLine(s({ state: 'hoje', days: 1 }), 'Dany')).toBe('1 dia seguido até ontem. Hoje tem espaço pra mais um.');
    expect(streakLine(s({ state: 'acesa', days: 4 }), 'Dany')).toBe('4 dias seguidos com algo dos dois 💜');
    expect(streakLine(s({ state: 'hoje', days: 3, theirsToday: true }), 'Dany')).toContain('Dany já passou por aqui hoje');
    expect(streakLine(s({ state: 'pausada', days: 3, pausedUntil: at(20) }), 'Dany')).toBe('Foguinho pausado até 20/12. A sequência de 3 dias espera vocês.');
    expect(streakLine(s({ state: 'apagada', best: 6 }), 'Dany')).toContain('Vocês já fizeram 6 dias seguidos');
  });
});
