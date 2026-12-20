import { TestBed } from '@angular/core/testing';
import { CoupleFactsComponent, readSpotifyLink, spotifyInfo, SpotifyTrackComponent, spotifyTrackId, spotifyTrackUrl } from '..';

const ID = '4uLU6hMCjMI75M1A2tKUQC';
const CLEAN = `https://open.spotify.com/track/${ID}`;
const el = (f: { nativeElement: unknown }) => f.nativeElement as HTMLElement;
const answer = (id: string, more = {}) => ({
  ok: true,
  json: async () => ({ title: 'Never Gonna Give You Up', iframe_url: `https://open.spotify.com/embed/track/${id}?utm_source=oembed`, thumbnail_url: 'https://image-cdn-ak.spotifycdn.com/image/abc', ...more }),
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('leitor de link do Spotify', () => {
  it.each([
    ['limpo', CLEAN],
    ['com ?si=', `${CLEAN}?si=0123456789abcdef`],
    ['com idioma', `https://open.spotify.com/intl-pt/track/${ID}?si=abc&utm_source=copy-link`],
    ['com idioma e país', `https://open.spotify.com/intl-pt-BR/track/${ID}`],
    ['sem https e com espaço em volta', `  open.spotify.com/track/${ID}/ `],
    ['cortado em 80 pelo campo', `https://open.spotify.com/intl-pt/track/${ID}?si=0123456789abcdef&utm_source=x`.slice(0, 80)],
  ])('música: %s', (_, text) => {
    expect(readSpotifyLink(text)).toEqual({ kind: 'musica', id: ID });
    expect(spotifyTrackUrl(spotifyTrackId(text)!)).toBe(CLEAN);
  });

  it('o que fica salvo cabe no limite da coisinha', () => expect(CLEAN.length).toBe(53));

  it.each(['album', 'playlist', 'artist', 'episode', 'show'])('%s não é música', (kind) => {
    expect(readSpotifyLink(`https://open.spotify.com/${kind}/${ID}?si=abc`)).toEqual({ kind: 'outro' });
  });

  it('id do tamanho errado não vira música', () => {
    expect(readSpotifyLink(`${CLEAN}x`)).toEqual({ kind: 'outro' });
    expect(readSpotifyLink(CLEAN.slice(0, -1))).toEqual({ kind: 'outro' });
  });

  it('link curto é separado, já sem o que vem depois do código', () => {
    expect(readSpotifyLink('https://spotify.link/hRkBrwub9xb?_p=1')).toEqual({ kind: 'curto', url: 'https://spotify.link/hRkBrwub9xb' });
  });

  it.each([
    `https://open.spotify.com.golpe.com/track/${ID}`,
    `https://golpe.com/open.spotify.com/track/${ID}`,
    `https://open.spotify.com@golpe.com/track/${ID}`,
    `https://spotify.com/track/${ID}`,
    `javascript:alert(1)//open.spotify.com/track/${ID}`,
    `https://www.youtube.com/watch?v=${ID}`,
    `A nossa: ${CLEAN}`,
    'Evidências',
    '',
    undefined,
  ])('texto comum ou outro site: %s', (text) => expect(readSpotifyLink(text)).toBeNull());
});

describe('nome e capa', () => {
  it('sem internet, com erro ou com resposta estranha devolve null, sem quebrar', async () => {
    const url = spotifyTrackUrl('A'.repeat(22));
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    expect(await spotifyInfo(url)).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
    expect(await spotifyInfo(url)).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer('x', { iframe_url: `https://golpe.com/embed/track/${ID}` })));
    expect(await spotifyInfo(url)).toBeNull();
  });

  it('não usa capa de endereço que não é do Spotify e pergunta sem cookie', async () => {
    const fetch = vi.fn().mockResolvedValue(answer('B'.repeat(22), { thumbnail_url: 'https://golpe.com/a.png' }));
    vi.stubGlobal('fetch', fetch);
    expect((await spotifyInfo(spotifyTrackUrl('B'.repeat(22))))?.cover).toBeNull();
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
  });
});

describe('cartão da música', () => {
  const create = (id: string) => {
    const f = TestBed.createComponent(SpotifyTrackComponent);
    f.componentRef.setInput('trackId', id);
    f.detectChanges();
    return f;
  };

  it('mostra capa e nome, sem player, e o cartão inteiro abre no Spotify', async () => {
    const id = 'C'.repeat(22);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(id)));
    const f = create(id);
    await vi.waitFor(() => {
      f.detectChanges();
      expect(el(f).textContent).toContain('Never Gonna Give You Up');
    });
    expect(el(f).querySelector('iframe')).toBeNull();
    const link = el(f).querySelector('a')!;
    expect(link.href).toBe(spotifyTrackUrl(id));
    expect(link.rel).toContain('noopener');
    expect(link.getAttribute('aria-label')).toBe('Never Gonna Give You Up. Ouvir no Spotify');
    expect(link.querySelector('img')).not.toBeNull();
  });

  it('sem internet continua um cartão que abre no Spotify', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    const id = 'D'.repeat(22);
    const f = create(id);
    await new Promise((r) => setTimeout(r));
    f.detectChanges();
    expect(el(f).textContent).toContain('Música no Spotify');
    expect(el(f).querySelector('a')!.href).toBe(spotifyTrackUrl(id));
  });
});

describe('campo Música', () => {
  const create = (inputs: object) => {
    const f = TestBed.createComponent(CoupleFactsComponent);
    const all = { facts: [{ id: 'cor', label: 'Cor', emoji: '🎨', example: '' }, { id: 'musica', label: 'Música', emoji: '🎵', example: '', spotify: true }], partnerName: 'Dany', ...inputs };
    for (const [k, v] of Object.entries(all)) f.componentRef.setInput(k, v);
    const sent: { id: string; value: string }[] = [];
    f.componentInstance.edit.subscribe((e) => {
      sent.push(e);
      f.componentRef.setInput('mine', { [e.id]: e.value });
    });
    f.detectChanges();
    const type = (i: number, value: string) => {
      const field = el(f).querySelectorAll('input')[i];
      field.value = value;
      field.dispatchEvent(new Event('input'));
      f.detectChanges();
      return field;
    };
    return { f, sent, type };
  };

  it('limpa o link ao colar, e deixa texto comum e os outros campos como estão', () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    const { sent, type } = create({ editing: true });
    type(1, 'Evidências');
    type(0, `${CLEAN}?si=abc`);
    expect(type(1, `${CLEAN}?si=abc`).value).toBe(CLEAN);
    expect(sent.map((s) => s.value)).toEqual(['Evidências', `${CLEAN}?si=abc`, CLEAN]);
  });

  it('com música, o campo vira cartão; Trocar música devolve o campo vazio', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    const { f, sent } = create({ editing: true, mine: { musica: CLEAN } });
    expect(el(f).querySelectorAll('input').length).toBe(1);
    expect(el(f).querySelector('form mm-spotify-track')).not.toBeNull();
    const change = [...el(f).querySelectorAll('button')].find((b) => b.textContent?.includes('Trocar música'))!;
    change.click();
    f.detectChanges();
    expect(sent).toEqual([{ id: 'musica', value: '' }]);
    expect(el(f).querySelectorAll('input')[1].value).toBe('');
  });

  it('o botão do Spotify só aparece quando a página liga, e só na Música', () => {
    const find = (f: { nativeElement: unknown }) => [...el(f).querySelectorAll('button')].filter((b) => b.textContent?.includes('Escolher do meu Spotify'));
    const off = create({ editing: true });
    expect(find(off.f).length).toBe(0);
    const on = create({ editing: true, spotifyPick: true });
    let asked = 0;
    on.f.componentInstance.pickSpotify.subscribe(() => asked++);
    expect(find(on.f).length).toBe(1);
    find(on.f)[0].click();
    expect(asked).toBe(1);
  });

  it('link curto vira o link da música quando o Spotify responde', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(ID)));
    const { f, sent, type } = create({ editing: true });
    type(1, 'https://spotify.link/abcd1');
    expect(el(f).textContent).toContain('Conferindo o link');
    await vi.waitFor(() => expect(sent.at(-1)?.value).toBe(CLEAN));
  });

  it('link curto sem resposta explica o que fazer e não apaga o texto', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    const { f, sent, type } = create({ editing: true });
    type(1, 'https://spotify.link/abcd2');
    await vi.waitFor(() => {
      f.detectChanges();
      expect(el(f).textContent).toContain('Não deu pra conferir este link curto');
    });
    expect(sent.length).toBe(1);
  });

  it('mostra o cartão só pra link de música; texto comum continua texto', () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    const { f } = create({ theirs: { musica: CLEAN, cor: CLEAN }, mine: { musica: 'Evidências' } });
    expect(el(f).querySelectorAll('mm-spotify-track').length).toBe(1);
    expect(el(f).textContent).toContain('Evidências');
    expect(el(f).textContent).toContain(CLEAN);
  });
});
