import type { AppConfig } from '../app/core/config';
import { firebaseConfig } from './firebase.prod.local';

/**
 * Produção do Círculo: projeto Firebase próprio (circulo-habitos-prod, plano Spark). Sem contas demo, sem código
 * fixo e sem selo de teste. A config vem de firebase.prod.local.ts, fora do git (gerar com `firebase apps:sdkconfig`).
 */
export const environment: AppConfig = {
  mode: 'firebase',
  firebase: firebaseConfig,
  useEmulators: false,
  drawing: false,
  spotifyClientId: '',
  siteUrl: 'https://circulo-habitos-prod.web.app/app/',
};
