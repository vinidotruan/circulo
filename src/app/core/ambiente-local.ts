/**
 * Peças que só existem no emulador e no modo demo. Nos builds de staging e produção este arquivo é trocado por
 * ambiente-local.real.ts (angular.json), e o pacote fica sem contas demo, código fixo nem o projeto do emulador.
 */
import type { AppConfig } from './config';

export { DemoAuthBackend } from './auth/demo-auth';
export { LocalBackend } from './backend/local-backend';

/** Projeto do emulador local. */
export const EMULATOR_PROJECT = 'demo-circulo';

/** Código fixo de recuperação, só nos projetos de teste (dados inventados). */
export function testCodeFor(config: AppConfig): string | undefined {
  return config.testRecoveryCode && config.firebase?.projectId === EMULATOR_PROJECT ? config.testRecoveryCode : undefined;
}
