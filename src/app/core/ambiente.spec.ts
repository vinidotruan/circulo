import { describe, expect, it } from 'vitest';
import { environment as padrao } from '../../environments/environment';
import { environment as emuladores } from '../../environments/environment.emulators';
import { environment as staging } from '../../environments/environment.staging';
import { environment as prod } from '../../environments/environment.prod';
import { checkProject } from './config';

/** Trava da Segurança (20/12): emulador só com demo-circulo; projetos de verdade sem demo, sem código fixo. */
describe('ambientes do Círculo', () => {
  for (const [nome, env] of [['padrão', padrao], ['emuladores', emuladores]] as const) {
    it(`${nome}: projeto demo-circulo e emulador ligado`, () => {
      expect(env.firebase?.projectId).toBe('demo-circulo');
      expect(env.useEmulators).toBe(true);
      expect(checkProject(env)).toBe(env);
    });
  }
  for (const [nome, env, projeto] of [['staging', staging, 'circulo-habitos-stg'], ['produção', prod, 'circulo-habitos-prod']] as const) {
    it(`${nome}: projeto próprio, sem emulador, sem contas demo nem código fixo`, () => {
      expect(env.firebase?.projectId).toBe(projeto);
      expect(env.useEmulators).toBe(false);
      expect(env.emulatorHost).toBeUndefined();
      expect(env.demoAccounts).toBeUndefined();
      expect(env.testRecoveryCode).toBeUndefined();
      expect(JSON.stringify(env)).not.toMatch(/moodometro|localhost/i);
      expect(checkProject(env)).toBe(env);
    });
  }
  it('a trava recusa projeto desconhecido, mistura de emulador e Moodômetro', () => {
    const fb = emuladores.firebase!;
    expect(() => checkProject({ ...emuladores, firebase: { ...fb, projectId: 'circulo-prod' } })).toThrow();
    expect(() => checkProject({ ...emuladores, useEmulators: false })).toThrow();
    expect(() => checkProject({ ...staging, useEmulators: true })).toThrow();
    expect(() => checkProject({ ...prod, demoAccounts: emuladores.demoAccounts })).toThrow();
    expect(() => checkProject({ ...prod, testRecoveryCode: 'X' })).toThrow();
    expect(() => checkProject({ ...prod, firebase: { ...prod.firebase!, projectId: 'moodometro-x' } })).toThrow();
    expect(() => checkProject({ ...prod, firebase: { ...prod.firebase!, authDomain: 'moodometro.web.app' } })).toThrow();
  });
});

describe('ambiente-local.real (staging e produção)', () => {
  it('não aceita código fixo nem projeto de emulador', async () => {
    const real = await import('./ambiente-local.real');
    expect(real.EMULATOR_PROJECT).toBe('');
    expect(real.testCodeFor({ ...emuladores, testRecoveryCode: 'X' })).toBeUndefined();
    expect(real.DemoAuthBackend).toBeNull();
    expect(real.LocalBackend).toBeNull();
  });
});
