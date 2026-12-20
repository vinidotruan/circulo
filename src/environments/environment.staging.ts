import type { AppConfig } from '../app/core/config';
import { firebaseConfig } from './firebase.stg.local';

/**
 * Staging do Círculo: projeto Firebase próprio (circulo-habitos-stg, plano Spark), separado da produção.
 * Sem contas demo e sem código fixo: quem testa cria conta como qualquer pessoa. A config vem de
 * firebase.stg.local.ts, fora do git (gerar com `firebase apps:sdkconfig`).
 */
export const environment: AppConfig = {
  mode: 'firebase',
  firebase: firebaseConfig,
  useEmulators: false,
  drawing: false,
  spotifyClientId: '',
  siteUrl: 'https://circulo-habitos-stg.web.app/app/',
  testLabel: 'Staging',
};
