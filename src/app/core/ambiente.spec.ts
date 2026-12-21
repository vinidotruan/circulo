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
  it('staging: projeto moodometro-staging (conta única), sem emulador, sem contas demo nem código fixo', () => {
    expect(staging.firebase?.projectId).toBe('moodometro-staging');
    expect(staging.useEmulators).toBe(false);
    expect(staging.emulatorHost).toBeUndefined();
    expect(staging.demoAccounts).toBeUndefined();
    expect(staging.testRecoveryCode).toBeUndefined();
    expect(JSON.stringify(staging)).not.toMatch(/localhost|demo-/i);
    expect(checkProject(staging)).toBe(staging);
  });
  // A config de produção só troca pro moodometro-alpha com o ok do Ruan; aqui vale a regra, com config de exemplo.
  it('produção: só moodometro-alpha, com o authDomain dele', () => {
    const alpha = { ...prod, firebase: { ...prod.firebase!, projectId: 'moodometro-alpha', authDomain: 'moodometro-alpha.firebaseapp.com' } };
    expect(checkProject(alpha)).toBe(alpha);
    expect(prod.useEmulators).toBe(false);
    expect(prod.testRecoveryCode).toBeUndefined();
  });
  it('a trava recusa projeto desconhecido, mistura de emulador e Moodômetro', () => {
    const fb = emuladores.firebase!;
    expect(() => checkProject({ ...emuladores, firebase: { ...fb, projectId: 'circulo-prod' } })).toThrow();
    expect(() => checkProject({ ...emuladores, useEmulators: false })).toThrow();
    expect(() => checkProject({ ...staging, useEmulators: true })).toThrow();
    expect(() => checkProject({ ...prod, demoAccounts: emuladores.demoAccounts })).toThrow();
    expect(() => checkProject({ ...prod, testRecoveryCode: 'X' })).toThrow();
    expect(() => checkProject({ ...prod, firebase: { ...prod.firebase!, projectId: 'moodometro-x' } })).toThrow();
    expect(() => checkProject({ ...staging, firebase: { ...staging.firebase!, authDomain: 'moodometro.web.app' } })).toThrow();
    // Os projetos antigos do Círculo não têm mais banco do app: só o site.
    for (const old of ['circulo-habitos-stg', 'circulo-habitos-prod']) {
      expect(() => checkProject({ ...staging, firebase: { ...staging.firebase!, projectId: old, authDomain: `${old}.firebaseapp.com` } })).toThrow();
    }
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
