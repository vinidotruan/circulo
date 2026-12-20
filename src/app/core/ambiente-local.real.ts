/**
 * Versão de staging e produção de ambiente-local.ts: nada de demo. As classes só existem como tipo (o modo
 * 'firebase' é obrigatório nesses ambientes, ver checkProject), e nenhum código fixo é aceito.
 */
import type { AppConfig } from './config';

export const DemoAuthBackend = null as unknown as typeof import('./auth/demo-auth').DemoAuthBackend;
export const LocalBackend = null as unknown as typeof import('./backend/local-backend').LocalBackend;
export const EMULATOR_PROJECT = '';
export function testCodeFor(_config: AppConfig): string | undefined {
  return undefined;
}
