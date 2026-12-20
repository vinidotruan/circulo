/**
 * Configuração do app. Os valores ficam em src/environments/, um arquivo por ambiente:
 *   environment.ts            → alpha, com gente de verdade (é o padrão)
 *   environment.staging.ts    → staging, outro projeto do Firebase, só com contas demo
 *   environment.emulators.ts  → emuladores neste computador, com as mesmas contas demo
 * O angular.json troca o arquivo conforme a configuração do build.
 *
 * mode: 'demo'     → contas (usuário e senha) e dados só no navegador (localStorage). Sem rede.
 * mode: 'firebase' → login real com usuário e senha (Firebase Auth) + dados no Firestore.
 *
 * Para ligar o modo firebase:
 * 1. Console do Firebase → crie um projeto e um app Web; ponha o config em src/environments/environment.ts
 *    e a apiKey em src/environments/keys.alpha.json (fora do git; copie de keys.alpha.example.json).
 * 2. Authentication → Sign-in method → ative "E-mail/senha". O usuário vira um e-mail
 *    sintético (mari@usuarios.circulo.app), então o próprio Firebase garante que é único.
 * 3. Authentication → Settings → Authorized domains: o domínio onde o app roda.
 * 4. Firestore Database → criar (modo produção). Depois, no terminal:
 *      npx firebase login
 *      npx firebase use <id-do-projeto>
 *      npx firebase deploy --only firestore
 * 5. Troque mode para 'firebase'.
 *
 * useEmulators: true → aponta Auth e Firestore pros emuladores locais
 * (npm run emulators). Bom pra desenvolver sem mexer em dado real.
 */
import { environment } from '../../environments/environment';

/** Página pública que explica o que o app guarda e quem consegue ver. */
/** A landing fica na raiz e o app em ./app/ (Shared/circulo/design/landing): a privacidade é a página da landing. */
export const PRIVACY_URL = '../privacidade.html';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

export interface AppConfig {
  mode: 'demo' | 'firebase';
  firebase: FirebaseWebConfig | null;
  useEmulators: boolean;
  /** Chave pública da moderação: só quem tem a privada abre uma denúncia (scripts/moderacao.mts). Sem ela não dá pra denunciar. */
  moderationKey?: string;
  /**
   * Client ID do app no painel do Spotify (developer.spotify.com). É público: o login usa PKCE, sem segredo,
   * e nenhum segredo do Spotify deve entrar aqui. Vazio: o botão "Escolher do meu Spotify" não aparece.
   * Os endereços de volta cadastrados lá são <site>/spotify e app.circulo.habitos://spotify, sem barra no fim.
   */
  spotifyClientId?: string;
  /**
   * Mandar desenho pelo mural. Vai legível pro banco, como os recados e as fotos, até o mural ser cifrado de
   * ponta a ponta (decisão do Ruan em 17/12/2026).
   */
  drawing?: boolean;
  /** Endereço do site, com barra no fim. Entra nos convites criados dentro do app, onde o endereço da página é local. */
  siteUrl?: string;
  /** Nome do ambiente de teste. Aparece na tela, pra ninguém confundir com o app de verdade. */
  testLabel?: string;
  /** Contas demo com entrada em um toque. NUNCA no ambiente de verdade: a senha vai dentro do app. */
  demoAccounts?: readonly DemoAccount[];
  /**
   * Só no staging: código de recuperação fixo e conhecido, pra quem testa não ter que guardar nem digitar código.
   * Não protege nada, por isso só vale nos projetos de teste (ver `testRecoveryCode`). NUNCA no ambiente de verdade.
   */
  testRecoveryCode?: string;
}

export interface DemoAccount {
  username: string;
  name: string;
  password: string;
  /** Código de recuperação da chave. Só existe aqui porque a conta é de teste. */
  code: string;
  /** Pra que serve essa conta no teste. */
  hint: string;
}

/**
 * Trava (Segurança, 20/12): enquanto o Ruan não der ok para um projeto de verdade, o Círculo só abre no emulador
 * ("demo-" + useEmulators). Tirar esta trava faz parte da publicação, com o ok dele.
 */
export function onlyEmulator(config: AppConfig): AppConfig {
  if (!config.firebase?.projectId.startsWith('demo-') || !config.useEmulators) throw new Error('Círculo: só roda no emulador (projeto demo-) até o ok de publicação.');
  return config;
}

export const APP_CONFIG: AppConfig = onlyEmulator(environment);

/** Endereço de um documento do banco pra quem lê sem o SDK (o widget). */
export const documentUrl = (path: string) =>
  `${APP_CONFIG.useEmulators ? 'http://localhost:8181' : 'https://firestore.googleapis.com'}/v1/projects/${APP_CONFIG.firebase?.projectId}/databases/(default)/documents/${path}`;

export const isFirebaseMode = APP_CONFIG.mode === 'firebase' && APP_CONFIG.firebase !== null;

/** Projetos onde um código fixo é aceitável: só dados inventados. */
const TEST_PROJECTS = ['demo-circulo'];

/**
 * Código fixo do staging, ou nada. Mesmo que alguém ponha `testRecoveryCode` no ambiente de verdade por engano,
 * fora dos projetos de teste ele é ignorado e cada conta continua com o seu código sorteado.
 */
export function testRecoveryCode(config: AppConfig = APP_CONFIG): string | undefined {
  const project = config.firebase?.projectId ?? '';
  return config.testRecoveryCode && TEST_PROJECTS.includes(project) ? config.testRecoveryCode : undefined;
}
