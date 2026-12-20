import { describe, expect, it } from 'vitest';
import {
  addDays, advanceCheckpoint, canLog, EMPTY_CHECKPOINT, habitDay, isoWeek, mergeCheckpoints, togetherDays,
  MAX_HABITS, pruneWeek, totalTogether, weekBits, weekDays, weekPoints, weeksBetween,
} from './habit-math';
import { myDuoPaths, randomId, recentWeeks } from './habit-types';

describe('hábitos: tamanho da semana cifrada', () => {
  it('o pior caso (12 hábitos × 7 dias, 1440 min cada) cabe no degrau de habitWeek', () => {
    const ids = Array.from({ length: MAX_HABITS }, () => randomId());
    const logs = Object.fromEntries(weekDays('2026-12-14').map((d) => [d, Object.fromEntries(ids.map((id) => [id, 1440]))]));
    const bytes = new TextEncoder().encode(JSON.stringify({ logs })).length;
    expect(bytes).toBeLessThan(4096); // SIZES.habitWeek em core/e2e/e2e.ts
  });

  it('hábito apagado e dia vazio saem da semana', () => {
    const logs = { '2026-12-14': { a: 10, b: 5 }, '2026-12-15': { b: 3 }, '2026-12-16': { a: 0 } };
    expect(pruneWeek(logs, new Set(['a']))).toEqual({ '2026-12-14': { a: 10 } });
  });
});

/** Dezembro de 2026, no fuso do aparelho. 14/12 é segunda. */
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

describe('hábitos: o dia', () => {
  it('vira às 4h: madrugada conta no dia anterior', () => {
    expect(habitDay(at(18, 3, 59))).toBe('2026-12-17');
    expect(habitDay(at(18, 4))).toBe('2026-12-18');
    expect(habitDay(at(18, 23, 59))).toBe('2026-12-18');
  });

  it('virada do mês e do ano pela madrugada', () => {
    expect(habitDay(new Date(2027, 0, 1, 2).getTime())).toBe('2026-12-31');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('pode marcar hoje e até 2 dias pra trás, nunca o futuro', () => {
    expect(canLog('2026-12-18', '2026-12-18')).toBe(true);
    expect(canLog('2026-12-16', '2026-12-18')).toBe(true);
    expect(canLog('2026-12-15', '2026-12-18')).toBe(false);
    expect(canLog('2026-12-19', '2026-12-18')).toBe(false);
  });
});

describe('hábitos: a semana ISO', () => {
  it('segunda a domingo, a quinta decide o ano', () => {
    expect(isoWeek('2026-12-14')).toBe('2026-W51');
    expect(isoWeek('2026-12-20')).toBe('2026-W51');
    expect(isoWeek('2026-12-21')).toBe('2026-W52');
    expect(isoWeek('2027-01-01')).toBe('2026-W53');
    expect(isoWeek('2027-01-04')).toBe('2027-W01');
    expect(isoWeek('2024-12-30')).toBe('2025-W01');
    expect(isoWeek('2021-01-03')).toBe('2020-W53');
    expect(isoWeek('2026-01-05')).toBe('2026-W02');
  });

  it('os 7 dias começam na segunda', () => {
    expect(weekDays('2026-12-18')).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    expect(weekDays('2026-12-20')[0]).toBe('2026-12-14');
  });

  it('semanas entre dois dias, sem repetir', () => {
    expect(weeksBetween('2026-12-18', '2026-12-29')).toEqual(['2026-W51', '2026-W52', '2026-W53']);
  });

  it('semanas que ainda podem estar no banco: 6, da mais nova', () => {
    expect(recentWeeks('2026-12-18')).toEqual(['2026-W51', '2026-W50', '2026-W49', '2026-W48', '2026-W47', '2026-W46']);
  });
});

describe('hábitos: bits e pontos', () => {
  const days = weekDays('2026-12-14');

  it('bits da dupla, segunda primeiro', () => {
    expect(weekBits(days, (d) => d === '2026-12-14' || d === '2026-12-20')).toBe('1000001');
  });

  it('+1 por hábito no dia e +1 quando a dupla também fez', () => {
    const logs = { '2026-12-14': { a: 15, b: 2 }, '2026-12-15': { a: 30 }, '2026-12-16': { a: 0 } };
    expect(weekPoints({ logs, days })).toBe(3);
    expect(weekPoints({ logs, days, duoDays: { a: new Set(['2026-12-14', '2026-12-16']) } })).toBe(4);
  });

  it('registro de outra semana não conta', () => {
    expect(weekPoints({ logs: { '2026-12-13': { a: 10 } }, days })).toBe(0);
  });
});

describe('hábitos: dias juntos', () => {
  it('só os dias em que os dois fizeram', () => {
    const mine = new Set(['2026-12-14', '2026-12-15']);
    const theirs = new Set(['2026-12-15', '2026-12-16']);
    expect(togetherDays(mine, theirs, weekDays('2026-12-14'))).toEqual(['2026-12-15']);
  });

  it('total = marco + dias depois dele; dia repetido conta uma vez', () => {
    expect(totalTogether(EMPTY_CHECKPOINT, ['2026-12-15', '2026-12-15', '2026-12-16'])).toBe(2);
    expect(totalTogether({ until: '2026-W50', total: 9 }, ['2026-12-11', '2026-12-15'])).toBe(10);
  });

  it('o marco só fecha semana com mais de 2 semanas e não conta duas vezes', () => {
    const together = ['2026-11-23', '2026-11-30', '2026-12-15'];
    const cp = advanceCheckpoint(EMPTY_CHECKPOINT, together, '2026-12-18');
    expect(cp).toEqual({ until: '2026-W49', total: 2 });
    expect(advanceCheckpoint(cp, together, '2026-12-18')).toBe(cp);
    expect(totalTogether(cp, together)).toBe(3);
  });

  it('o total sobrevive aos bits sumirem do banco (TTL)', () => {
    const cp = advanceCheckpoint(EMPTY_CHECKPOINT, ['2026-11-23', '2026-11-30'], '2026-12-18');
    expect(totalTogether(cp, [])).toBe(2);
  });

  it('dos dois marcos, fica o mais adiantado', () => {
    const a = { until: '2026-W49', total: 4 };
    const b = { until: '2026-W48', total: 7 };
    expect(mergeCheckpoints(a, b)).toBe(a);
    expect(mergeCheckpoints({ until: 'x', total: 1 }, { until: 'x', total: 2 }).total).toBe(2);
  });
});

describe('hábitos: ids e caminhos', () => {
  it('id ao acaso de 22 letras no formato da regra', () => {
    const ids = new Set(Array.from({ length: 50 }, randomId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it('o que é meu numa conexão: o pedido e as semanas de bits e pontos', () => {
    const paths = myDuoPaths('a_b', 'a', '2026-12-18');
    expect(paths[0]).toBe('connections/a_b/habitAsk/a');
    expect(paths).toContain('connections/a_b/habitDays/a_2026-W51');
    expect(paths).toContain('connections/a_b/points/a_2026-W46');
    expect(paths).toHaveLength(13);
  });
});
