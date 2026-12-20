import { computed, inject, Injectable, InjectionToken, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { APP_CONFIG } from '../config';
import { storage } from '../storage';
import { SPOTIFY_APP } from './spotify-app';
import { ATTEMPT_KEY, ATTEMPT_MAX_AGE, loadAttempt, NATIVE_REDIRECT, SpotifyAttempt, SpotifyDraft, takeReturn } from './spotify-return';

/** Público por natureza (login com PKCE, sem segredo). Vazio = o botão não aparece. */
export const SPOTIFY_CLIENT_ID = new InjectionToken<string>('SPOTIFY_CLIENT_ID', {
  providedIn: 'root',
  factory: () => APP_CONFIG.spotifyClientId ?? '',
});

export interface SpotifySong {
  id: string;
  name: string;
  artists: string;
  cover: string | null;
}

export type SpotifyStep = 'fechado' | 'entrando' | 'lendo' | 'lista' | 'aviso';
/** Por que não deu. `conta`: o Spotify ainda não liberou esta conta (403). */
export type SpotifyNotice = 'cancelou' | 'conta' | 'vazia' | 'internet' | 'espera' | 'erro';

const LIMIT = 20;
const SCOPE = 'user-top-read';
const COVER = /^https:\/\/[a-z0-9-]+\.(?:spotifycdn\.com|scdn\.co)\//;

/** No site o Spotify devolve pra cá. É uma função pra o teste trocar sem sair da página. */
export const leave = { to: (url: string) => location.assign(url) };

class Stop extends Error {
  constructor(readonly why: SpotifyNotice) {
    super(why);
  }
}

/**
 * Entrar no Spotify só pra escolher uma das músicas mais ouvidas.
 *
 * O token existe apenas dentro de `read()`, na memória: acaba quando a lista chega. Nada do Spotify é
 * guardado nem registrado; o que sobra é o link da música que a pessoa escolheu, e só se ela salvar.
 */
@Injectable({ providedIn: 'root' })
export class SpotifyLoginService {
  private readonly clientId = inject(SPOTIFY_CLIENT_ID);
  readonly available = !!this.clientId;
  readonly step = signal<SpotifyStep>('fechado');
  readonly songs = signal<readonly SpotifySong[]>([]);
  readonly notice = signal<SpotifyNotice>('erro');
  readonly open = computed(() => this.step() !== 'fechado');

  private readonly app = inject(SPOTIFY_APP);
  private readonly native = Capacitor.isNativePlatform();
  /** Muda a cada começo, volta ou desistência: resposta atrasada de uma tentativa velha não mexe na tela. */
  private run = 0;
  private listening = false;

  /** Abre o login. No site sai da página; no celular abre o app do Spotify ou, sem ele, o navegador por cima. */
  async start(draft: SpotifyDraft): Promise<void> {
    if (!this.available) return;
    const run = ++this.run;
    this.songs.set([]);
    if (!navigator.onLine) return this.warn('internet');
    this.step.set('entrando');
    try {
      const attempt: SpotifyAttempt = { verifier: random(64), state: random(32), at: Date.now(), draft };
      const code_challenge = await challenge(attempt.verifier);
      const url = `https://accounts.spotify.com/authorize?${new URLSearchParams({
        client_id: this.clientId,
        response_type: 'code',
        redirect_uri: this.redirect(),
        scope: SCOPE,
        state: attempt.state,
        code_challenge_method: 'S256',
        code_challenge,
      })}`;
      if (run !== this.run) return;
      if (this.native) {
        storage.set(ATTEMPT_KEY, { ...attempt, app: true });
        if (await this.openApp(run, attempt.state, code_challenge)) return;
        storage.set(ATTEMPT_KEY, attempt);
        await this.openBrowser(url);
      } else {
        storage.set(ATTEMPT_KEY, attempt);
        // Voltar do Spotify pelo botão do navegador pode trazer esta mesma página, parada em "Abrindo".
        addEventListener('pageshow', (e) => e.persisted && this.step() === 'entrando' && this.close(), { once: true });
        leave.to(url);
      }
    } catch {
      if (run === this.run) this.warn('erro');
    }
  }

  /**
   * A tela da pessoa chama ao abrir. Devolve o que ela tinha mudado antes de ir ao Spotify,
   * e segue com o login se esta abertura for a volta de lá.
   */
  resume(personId: string): SpotifyDraft | null {
    const attempt = loadAttempt();
    if (attempt?.draft?.personId !== personId) return null;
    const url = takeReturn();
    if (url) void this.receive(url);
    else if (!this.open()) storage.remove(ATTEMPT_KEY);
    return attempt.draft;
  }

  /** A volta do Spotify. Só segue se for a resposta do login que saiu daqui (`state`). */
  async receive(url: string): Promise<void> {
    const attempt = loadAttempt();
    // Sem login em andamento, um endereço desses é de outra origem: nem abre a janela.
    if (!attempt) return;
    storage.remove(ATTEMPT_KEY);
    await this.show(++this.run, () => {
      const back = new URL(url).searchParams;
      if (back.get('state') !== attempt.state || !(Date.now() - attempt.at < ATTEMPT_MAX_AGE)) throw new Stop('erro');
      if (back.get('error')) throw new Stop(back.get('error') === 'access_denied' ? 'cancelou' : 'erro');
      const code = back.get('code');
      if (!code) throw new Stop('erro');
      return this.trade(code, attempt.verifier);
    });
  }

  /** Busca a lista e mostra, ou mostra por que não deu. `token` joga o motivo quando a resposta já não serve. */
  private async show(run: number, token: () => string | Promise<string>): Promise<void> {
    this.songs.set([]);
    try {
      const pending = token();
      this.step.set('lendo');
      const songs = await this.read(await pending);
      if (run !== this.run) return;
      if (!songs.length) throw new Stop('vazia');
      this.songs.set(songs);
      this.step.set('lista');
    } catch (e) {
      if (run === this.run) this.warn(e instanceof Stop ? e.why : 'erro');
    }
  }

  close(): void {
    const run = ++this.run;
    if (this.step() === 'entrando') storage.remove(ATTEMPT_KEY);
    this.step.set('fechado');
    // A lista some da memória assim que a janela termina de fechar.
    setTimeout(() => run === this.run && this.songs.set([]), 300);
  }

  private warn(why: SpotifyNotice): void {
    this.notice.set(why);
    this.step.set('aviso');
  }

  private redirect(): string {
    return this.native ? NATIVE_REDIRECT : new URL('spotify', document.baseURI).href;
  }

  private async trade(code: string, verifier: string): Promise<string> {
    const token = await ask('https://accounts.spotify.com/api/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code', code, redirect_uri: this.redirect(), client_id: this.clientId, code_verifier: verifier,
      }),
    });
    return String(token['access_token']);
  }

  private async read(token: string): Promise<SpotifySong[]> {
    const top = await ask(`https://api.spotify.com/v1/me/top/tracks?limit=${LIMIT}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const items = Array.isArray(top['items']) ? top['items'] : [];
    return items.map(song).filter((s) => s !== null).slice(0, LIMIT);
  }

  /** Entra pelo app do Spotify, sem digitar nada. Falso: não tem o app, ou ele recusou, e o navegador resolve. */
  private async openApp(run: number, state: string, challenge: string): Promise<boolean> {
    const back = await this.app
      .login({ clientId: this.clientId, redirectUri: NATIVE_REDIRECT, scope: SCOPE, state, challenge })
      .catch(() => ({ result: 'navegador' as const }));
    // Desistiu ou começou de novo enquanto o Spotify estava na frente.
    if (run !== this.run) return true;
    switch (back.result) {
      case 'codigo':
        await this.receive(`${NATIVE_REDIRECT}?${new URLSearchParams({ code: back.code, state: back.state })}`);
        return true;
      case 'token':
        storage.remove(ATTEMPT_KEY);
        await this.show(run, () => back.token);
        return true;
      case 'cancelou':
        storage.remove(ATTEMPT_KEY);
        this.warn('cancelou');
        return true;
      default:
        return false;
    }
  }

  private async openBrowser(url: string): Promise<void> {
    const [{ App }, { Browser }] = await Promise.all([import('@capacitor/app'), import('@capacitor/browser')]);
    if (!this.listening) {
      this.listening = true;
      await App.addListener('appUrlOpen', ({ url: back }) => {
        if (!back.startsWith(`${NATIVE_REDIRECT}?`)) return;
        // O iPhone entrega atrasado o endereço de um login antigo feito pelo app do Spotify.
        const attempt = loadAttempt();
        if (!attempt || attempt.app || new URL(back).searchParams.get('state') !== attempt.state) return;
        // No Android o navegador já sai sozinho e esta chamada nem existe.
        Browser.close().catch(() => undefined);
        void this.receive(back);
      });
      // Fechou o navegador sem entrar. Na volta normal este aviso também chega, às vezes antes do endereço.
      await Browser.addListener('browserFinished', () => {
        const run = this.run;
        setTimeout(() => {
          if (run !== this.run || this.step() !== 'entrando') return;
          storage.remove(ATTEMPT_KEY);
          this.warn('cancelou');
        }, 1200);
      });
    }
    await Browser.open({ url });
  }
}

/** Pergunta ao Spotify sem cookie e sem dizer de que tela veio. */
async function ask(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new Stop('internet');
  }
  if (res.ok) return (await res.json()) ?? {};
  // 504 sem internet é o service worker do site respondendo no lugar da rede.
  const why: Record<number, SpotifyNotice> = { 403: 'conta', 429: 'espera', 504: 'internet' };
  throw new Stop(why[res.status] ?? 'erro');
}

function song(raw: { id?: unknown; name?: unknown; artists?: { name?: unknown }[]; album?: { images?: { url?: unknown; width?: number }[] } } | null): SpotifySong | null {
  const id = String(raw?.id ?? '');
  const name = String(raw?.name ?? '').trim();
  if (!/^[A-Za-z0-9]{22}$/.test(id) || !name) return null;
  // Vêm da maior pra menor: a menor que ainda fica nítida em 48px numa tela boa.
  const images = raw?.album?.images ?? [];
  const cover = String((images.filter((i) => (i.width ?? 0) >= 144).at(-1) ?? images[0])?.url ?? '');
  return {
    id,
    name,
    artists: (raw?.artists ?? []).map((a) => String(a?.name ?? '').trim()).filter(Boolean).join(', '),
    cover: COVER.test(cover) ? cover : null,
  };
}

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (size: number) => base64url(crypto.getRandomValues(new Uint8Array(size)));
const challenge = async (verifier: string) => base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
