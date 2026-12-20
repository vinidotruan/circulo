import { Capacitor } from '@capacitor/core';
import { storage } from '../storage';

/** O que a pessoa já tinha mudado na tela e ainda não salvou: no site, ir até o Spotify recarrega o app. */
export interface SpotifyDraft {
  personId: string;
  wants: Record<string, number>;
  facts: Record<string, string>;
}

/** Um login em andamento. Nunca guarda token: só o que serve pra conferir a volta. */
export interface SpotifyAttempt {
  verifier: string;
  state: string;
  at: number;
  draft: SpotifyDraft;
  /** O login está no app do Spotify: quem recebe a volta é o plugin, e não o endereço. */
  app?: boolean;
}

export const ATTEMPT_KEY = 'mm.spotify.login';
export const ATTEMPT_MAX_AGE = 10 * 60_000;
/** Endereço de volta do app Android e iPhone. Igual ao cadastrado no painel do Spotify, sem barra no fim. */
export const NATIVE_REDIRECT = 'app.circulo.habitos://spotify';

export const loadAttempt = () => storage.get<SpotifyAttempt | null>(ATTEMPT_KEY, null);

let waiting: string | null = null;

/** O endereço de volta do Spotify, uma vez só. */
export function takeReturn(): string | null {
  const url = waiting;
  waiting = null;
  return url;
}

/**
 * Roda antes do app abrir. Se esta abertura é a volta do Spotify, guarda o endereço só na memória e
 * limpa a barra de endereço (o código não fica no histórico), já na tela de onde a pessoa saiu.
 * No celular só entra aqui quando o sistema fechou o app enquanto a pessoa estava no navegador.
 */
export async function catchSpotifyReturn(): Promise<void> {
  const attempt = loadAttempt();
  const screen = attempt?.draft?.personId ? `#/pessoas/${encodeURIComponent(attempt.draft.personId)}` : '#/pessoas';
  if (!Capacitor.isNativePlatform()) {
    if (location.pathname.endsWith('/spotify')) {
      waiting = location.href;
      history.replaceState(null, '', new URL(`./${screen}`, location.href));
      return;
    }
  } else if (attempt && !attempt.app) {
    try {
      const { App } = await import('@capacitor/app');
      const url = (await App.getLaunchUrl())?.url;
      if (url?.startsWith(`${NATIVE_REDIRECT}?`)) {
        waiting = url;
        history.replaceState(null, '', screen);
        return;
      }
    } catch {
      /* abre normal */
    }
  }
  if (attempt && !(Date.now() - attempt.at < ATTEMPT_MAX_AGE)) storage.remove(ATTEMPT_KEY);
}
