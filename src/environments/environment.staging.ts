import type { AppConfig } from '../app/core/config';
import { firebaseConfig } from './firebase.stg.local';

/**
 * Staging do Círculo: login e banco no moodometro-staging (conta única com o Moodômetro, plano Spark); o site fica
 * em circulo-habitos-stg. Os dados do Círculo ficam em `apps/circulo`.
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
