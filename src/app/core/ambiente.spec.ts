import { describe, expect, it } from 'vitest';
import { environment as padrao } from '../../environments/environment';
import { environment as emuladores } from '../../environments/environment.emulators';
import { environment as staging } from '../../environments/environment.staging';
import { onlyEmulator } from './config';

/** Trava da Segurança (20/12): todo ambiente do Círculo é o emulador até o ok de publicação. */
describe('ambientes do Círculo', () => {
  for (const [nome, env] of [['padrão', padrao], ['emuladores', emuladores], ['staging', staging]] as const) {
    it(`${nome}: projeto demo- e emulador ligado`, () => {
      expect(env.firebase?.projectId.startsWith('demo-')).toBe(true);
      expect(env.useEmulators).toBe(true);
      expect(JSON.stringify(env)).not.toMatch(/moodometro/i);
    });
  }
  it('a trava recusa projeto de verdade ou emulador desligado', () => {
    expect(() => onlyEmulator({ ...emuladores, firebase: { ...emuladores.firebase!, projectId: 'circulo-prod' } })).toThrow();
    expect(() => onlyEmulator({ ...emuladores, useEmulators: false })).toThrow();
    expect(onlyEmulator(emuladores)).toBe(emuladores);
  });
});
