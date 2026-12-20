import { InjectionToken } from '@angular/core';
import { registerPlugin } from '@capacitor/core';

/**
 * `codigo`: o Android devolve o código e a troca acontece aqui. `token`: no iPhone a biblioteca do Spotify
 * já troca sozinha. `navegador`: sem o app, ou ele não aceitou o pedido.
 */
export type SpotifyAppReturn =
  | { result: 'codigo'; code: string; state: string }
  | { result: 'token'; token: string }
  | { result: 'cancelou' }
  | { result: 'navegador' };

export interface SpotifyApp {
  login(ask: { clientId: string; redirectUri: string; scope: string; state: string; challenge: string }): Promise<SpotifyAppReturn>;
}

const plugin = registerPlugin<SpotifyApp>('SpotifyApp');

/** Login pelo app do Spotify instalado (SpotifyAppPlugin no Android e no iPhone). */
export const SPOTIFY_APP = new InjectionToken<SpotifyApp>('SPOTIFY_APP', {
  providedIn: 'root',
  // O plugin finge ter qualquer método, e o Angular chamaria o `ngOnDestroy` dele.
  factory: () => ({ login: (ask) => plugin.login(ask) }),
});
