import { describe, expect, it } from 'vitest';
import {
  addAmount, stripInvisible, cleanAmount, cleanGoal, cleanSteps, cleanUnit, formatAmount, MAX_AMOUNT, MAX_STEPS, MAX_UNIT, parseAmount, progressOf,
} from './habit-amount';
import { MAX_HABITS, weekDays } from './habit-math';
import { DuoEntry, Habit, MAX_ASK_ENTRIES, randomId, roomForOneMore } from './habit-types';
import { hasShape } from '../e2e/shapes';

const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
/** Pior caso em bytes por unidade UTF-16 (o app corta por .length): letra de 3 B. */
const W = (n: number) => '中'.repeat(n);

describe('quantidade: limpeza', () => {
  it('valor: 2 casas, 0 a 99.999, NaN e negativo viram 0', () => {
    expect(cleanAmount(1.236)).toBe(1.24);
    expect(cleanAmount(-3)).toBe(0);
    expect(cleanAmount(NaN)).toBe(0);
    expect(cleanAmount(Infinity)).toBe(0);
    expect(cleanAmount('12')).toBe(12);
    expect(cleanAmount(1e9)).toBe(MAX_AMOUNT);
  });

  it('lê o que a pessoa digita em pt-BR', () => {
    expect(parseAmount('1,5')).toBe(1.5);
    expect(parseAmount('1.250')).toBe(1250);
    expect(parseAmount('0.25')).toBe(0.25);
    expect(parseAmount('abc')).toBe(0);
  });

  it('unidade: sem invisível, até 12 unidades UTF-16 sem cortar emoji, vazia vira vezes', () => {
    expect(cleanUnit('  copos  ')).toBe('copos');
    expect(cleanUnit('ml\u202e\u200b\u0007')).toBe('ml');
    expect(cleanUnit('')).toBe('vezes');
    expect(cleanUnit('\u200b')).toBe('vezes');
    expect(cleanUnit('k\u061cg\u2028\u2029')).toBe('kg');
    expect(stripInvisible('Á\u0001g\u202eua')).toBe('Água');
    const long = cleanUnit('🍎'.repeat(20));
    expect(long.length).toBeLessThanOrEqual(MAX_UNIT);
    expect(long).toBe('🍎'.repeat(6));
  });

  it('meta e botões', () => {
    expect(cleanGoal({ n: 2000 })).toEqual({ n: 2000, per: 'dia' });
    expect(cleanGoal({ n: 0, per: 'semana' })).toBeUndefined();
    expect(cleanSteps([500, 250, 250, -1, 'x', 100, 50])).toEqual([50, 100, 250]);
    expect(cleanSteps([1, 2, 3, 4]).length).toBe(MAX_STEPS);
  });

  it('formato pt-BR', () => {
    expect(formatAmount(1250, 'ml')).toBe('1.250 ml');
    expect(formatAmount(1.5, 'L')).toBe('1,5 L');
    expect(formatAmount(1, 'vezes')).toBe('1 vez');
    expect(formatAmount(3, 'vezes')).toBe('3 vezes');
    expect(addAmount(1750, 500)).toBe(2250);
    expect(addAmount(100, -250)).toBe(0);
  });
});

describe('quantidade: progresso', () => {
  const week = weekDays('2026-12-21');
  const logs: Record<string, Record<string, number>> = { '2026-12-21': { a: 1250 }, '2026-12-22': { a: 900, b: 3 }, '2026-12-23': { b: 4.5 } };
  const of = (d: string) => logs[d] ?? {};

  it('meta por dia soma só hoje', () => {
    expect(progressOf({ id: 'a', goal: { n: 2000, per: 'dia' } }, '2026-12-21', week, of)).toEqual({ done: 1250, goal: 2000, per: 'dia', ratio: 0.625, met: false });
  });

  it('meta por semana soma até hoje', () => {
    const p = progressOf({ id: 'b', goal: { n: 7.5, per: 'semana' } }, '2026-12-23', week, of)!;
    expect(p.done).toBe(7.5);
    expect(p.met).toBe(true);
    expect(p.ratio).toBe(1);
  });

  it('sem meta (hábito antigo): sem progresso', () => {
    expect(progressOf({ id: 'a' }, '2026-12-21', week, of)).toBeUndefined();
  });
});

describe('quantidade: cabe nos degraus da cifra', () => {
  it('hábito no pior caso < 512 B (degrau habit)', () => {
    const h: Habit = {
      id: randomId(), emoji: W(16), name: W(24), unit: cleanUnit(W(20)), usual: MAX_AMOUNT - 0.01, goal: { n: MAX_AMOUNT - 0.01, per: 'semana' },
      steps: [MAX_AMOUNT - 0.03, MAX_AMOUNT - 0.02, MAX_AMOUNT - 0.01], createdAt: new Date().toISOString(),
      duo: { with: 'u'.repeat(28), duoId: randomId() },
    };
    expect(h.unit.length).toBe(MAX_UNIT);
    expect(bytes(h)).toBeLessThan(512);
  });

  it('semana no pior caso (12 hábitos × 7 dias × 99.999,99) < 4096 B', () => {
    const ids = Array.from({ length: MAX_HABITS }, () => randomId());
    const logs = Object.fromEntries(weekDays('2026-12-14').map((d) => [d, Object.fromEntries(ids.map((id) => [id, 99_998.99]))]));
    expect(bytes({ logs })).toBeLessThan(4096);
  });

  it('pedido de dupla no pior caso (6 linhas, nome de 24 emojis, unidade de 12, marco) < 2048 B', () => {
    const entry = (): DuoEntry => ({
      duoId: randomId(), emoji: W(16), name: W(24), unit: 'vezes', u: cleanUnit(W(20)),
      since: '2026-12-21', state: 'recusado', mark: { until: '2026-W51', total: 100_000 },
    });
    const worst = Array.from({ length: MAX_ASK_ENTRIES }, entry);
    expect(worst.every((e) => hasShape('habitAsk', [e]))).toBe(true);
    expect(bytes(worst)).toBeLessThan(2048);
  });

  it('recusadas mais antigas saem para caber a nova; só duplas valendo: recusa', () => {
    const e = (state: DuoEntry['state']): DuoEntry => ({ duoId: randomId(), emoji: 'a', name: 'n', unit: 'vezes', since: '2026-12-21', state });
    const list = [e('recusado'), e('aceito'), e('recusado'), e('aceito'), e('pedido'), e('aceito')];
    const room = roomForOneMore(list)!;
    expect(room.length).toBe(MAX_ASK_ENTRIES - 1);
    expect(room).not.toContain(list[0]);
    expect(roomForOneMore(Array.from({ length: MAX_ASK_ENTRIES }, () => e('aceito')))).toBeNull();
  });
});

describe('quantidade: o que vem da dupla', () => {
  const base = { duoId: 'A'.repeat(22), emoji: 'agua', name: 'Água', unit: 'vezes', since: '2026-12-21', state: 'pedido' };
  it('aceita unidade escrita e recusa invisível', () => {
    expect(hasShape('habitAsk', [{ ...base, u: 'ml' }])).toBe(true);
    expect(hasShape('habitAsk', [{ ...base, u: 'copos' }])).toBe(true);
    expect(hasShape('habitAsk', [base])).toBe(true);
    expect(hasShape('habitAsk', [{ ...base, u: 'ml\u202e' }])).toBe(false);
    expect(hasShape('habitAsk', [{ ...base, u: '\u200b' }])).toBe(false);
    expect(hasShape('habitAsk', [{ ...base, u: 'x'.repeat(13) }])).toBe(false);
    expect(hasShape('habitAsk', [{ ...base, u: 5 }])).toBe(false);
    expect(hasShape('habitAsk', [{ ...base, unit: 'ml' }])).toBe(false);
  });
});
