import type { AppConfig } from '../app/core/config';
import { firebaseConfig } from './firebase.prod.local';

/**
 * Produção do Círculo: o site fica em circulo-habitos-prod; login e banco vão pro moodometro-alpha (conta única) só com
 * o ok do Ruan. Até lá, firebase.prod.local.ts ainda aponta pro projeto antigo e a trava (checkProject) recusa o build. Sem contas demo, sem código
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
