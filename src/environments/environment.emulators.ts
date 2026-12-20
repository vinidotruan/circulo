import type { AppConfig, DemoAccount } from '../app/core/config';

/**
 * Círculo, por enquanto só nos emuladores deste computador (npm run emulators). Projeto "demo-" nunca fala com a
 * nuvem. Os projetos de verdade só existem depois do ok do Ruan; até lá, todo ambiente aponta para cá.
 * Trava: `npm run build` e os testes unitários recusam projectId sem "demo-" ou useEmulators desligado.
 */
/** Senha das contas demo do emulador. Não protege nada: o emulador só tem dado inventado e não sai do computador. */
const password = 'circulo-demo-emulador';
/** Código de recuperação das contas demo. Não protege nada: aqui só tem dado inventado. */
const code = 'Z45J-KPJV-SM8R-B9DA-8VG2-DM4M-SPDJ-JEER';

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { username: 'mari.demo', name: 'Mari', password, code, hint: 'hábitos e dupla com Ana' },
  { username: 'ana.demo', name: 'Ana', password, code, hint: 'dupla com Mari' },
  { username: 'pedro.demo', name: 'Pedro', password, code, hint: 'conexão com Mari, sem dupla' },
  { username: 'caio.demo', name: 'Caio', password, code, hint: 'pediu pra se conectar com Mari' },
];

export const environment: AppConfig = {
  mode: 'firebase',
  firebase: { apiKey: 'demo', authDomain: 'localhost', projectId: 'demo-circulo', appId: 'demo' },
  useEmulators: true,
  emulatorHost: 'localhost',
  drawing: false,
  spotifyClientId: '',
  testLabel: 'Emulador',
  demoAccounts: DEMO_ACCOUNTS,
};
