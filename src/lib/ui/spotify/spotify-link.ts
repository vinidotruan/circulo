/** O que a pessoa colou. `outro` é link do Spotify que não é de música (álbum, playlist, podcast…). null é texto comum. */
export type SpotifyLink = { kind: 'musica'; id: string } | { kind: 'curto'; url: string } | { kind: 'outro' } | null;

const HOST = /^(?:https?:\/\/)?open\.spotify\.com(?:\/|$)/i;
const TRACK = /^(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-z]{2,5}(?:-[a-z]{2,5})?\/)?track\/([A-Za-z0-9]{22})\/?(?:[?#]\S*)?$/i;
const SHORT = /^(?:https?:\/\/)?spotify\.link\/([A-Za-z0-9]{4,40})\/?(?:[?#]\S*)?$/i;

/** Só reconhece quando o texto inteiro é o link. Daqui pra frente vale o id, nunca o texto colado. */
export function readSpotifyLink(text: string | undefined): SpotifyLink {
  const value = (text ?? '').trim();
  const track = TRACK.exec(value);
  if (track) return { kind: 'musica', id: track[1] };
  const short = SHORT.exec(value);
  if (short) return { kind: 'curto', url: `https://spotify.link/${short[1]}` };
  return HOST.test(value) && !/\s/.test(value) ? { kind: 'outro' } : null;
}

export const spotifyTrackId = (text: string | undefined): string | null => {
  const link = readSpotifyLink(text);
  return link?.kind === 'musica' ? link.id : null;
};

/** O que fica salvo: sem ?si= e sem idioma, 53 caracteres (o limite da coisinha é 80). */
export const spotifyTrackUrl = (id: string) => `https://open.spotify.com/track/${id}`;

export interface SpotifyInfo {
  id: string;
  title: string;
  /** null quando o Spotify não manda capa ou manda de um endereço que não é dele. */
  cover: string | null;
}

const known = new Map<string, SpotifyInfo>();

/**
 * Nome e capa pelo serviço público do Spotify (oEmbed): sem login, sem chave e sem cookie.
 * Também é ele que diz qual é a música de um link curto. Sem internet ou sem resposta: null.
 */
export async function spotifyInfo(url: string): Promise<SpotifyInfo | null> {
  const saved = known.get(url);
  if (saved) return saved;
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`, {
      credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const id = /^https:\/\/open\.spotify\.com\/embed\/track\/([A-Za-z0-9]{22})(?:\?|$)/.exec(String(data.iframe_url))?.[1];
    if (!id) return null;
    const cover = String(data.thumbnail_url);
    const info = { id, title: String(data.title ?? '').trim(), cover: /^https:\/\/[a-z0-9-]+\.(?:spotifycdn\.com|scdn\.co)\//.test(cover) ? cover : null };
    known.set(url, info);
    return info;
  } catch {
    return null;
  }
}
