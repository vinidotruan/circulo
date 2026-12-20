import { vi } from 'vitest';
import { ProfilePhotos } from './profile-photo';

/** Foto de perfil: quando ir ao servidor e o que vai junto. Quem pode ler é testado em tests/firestore.rules.test.ts. */
const JPG = 'data:image/jpeg;base64,AAAA';
const snap = (photo: unknown, fromCache = false) => ({ data: () => (photo ? { photo } : undefined), metadata: { fromCache } });

function make() {
  const writes: unknown[][] = [];
  const sdk = {
    doc: (_: unknown, ...p: string[]) => p.join('/'),
    getDoc: vi.fn(async (): Promise<unknown> => snap(JPG)),
    getDocFromCache: vi.fn(async (): Promise<unknown> => snap(JPG, true)),
    serverTimestamp: () => 'AGORA',
    writeBatch: () => ({ set: (...a: unknown[]) => writes.push(['set', ...a]), delete: (...a: unknown[]) => writes.push(['delete', ...a]), update: (...a: unknown[]) => writes.push(['update', ...a]), commit: async () => undefined }),
  };
  return { sdk, writes, open: (uid = 'eu') => new ProfilePhotos(sdk as never, {} as never, uid) };
}

describe('foto de perfil', () => {
  beforeEach(() => localStorage.clear());

  it('busca uma vez; de novo só quando a hora do perfil muda, mesmo reabrindo o app', async () => {
    const { sdk, open } = make();
    expect(await open().load('lu', 'h1')).toBe(JPG);
    expect(await open().load('lu', 'h1')).toBe(JPG);
    expect(sdk.getDoc).toHaveBeenCalledTimes(1);
    await open().load('lu', 'h2');
    expect(sdk.getDoc).toHaveBeenCalledTimes(2);
  });
  it('outra conta no mesmo aparelho não aproveita a marca', async () => {
    const { sdk, open } = make();
    await open('eu').load('lu', 'h1');
    await open('outra').load('lu', 'h1');
    expect(sdk.getDoc).toHaveBeenCalledTimes(2);
  });
  it('cópia do aparelho já descartada: vai ao servidor', async () => {
    const { sdk, open } = make();
    await open().load('lu', 'h1');
    sdk.getDocFromCache.mockRejectedValue(new Error('unavailable'));
    expect(await open().load('lu', 'h1')).toBe(JPG);
    expect(sdk.getDoc).toHaveBeenCalledTimes(2);
  });
  it('resposta que veio sem internet não marca como vista', async () => {
    const { sdk, open } = make();
    sdk.getDoc.mockResolvedValueOnce(snap(null, true));
    expect(await open().load('lu', 'h1')).toBeNull();
    expect(await open().load('lu', 'h1')).toBe(JPG);
  });
  it('o que não é um JPEG pequeno vira sem foto', async () => {
    const { sdk, open } = make();
    for (const bad of ['https://exemplo.com/x.jpg', 12, 'data:image/jpeg;base64,' + 'A'.repeat(32_000)]) {
      sdk.getDoc.mockResolvedValueOnce(snap(bad));
      expect(await open().load('lu', String(bad).slice(0, 30))).toBeNull();
    }
  });
  it('trocar e tirar avisam os outros pela hora do perfil, no mesmo envio', async () => {
    const { writes, open } = make();
    await open().save(JPG);
    await open().save(null);
    expect(writes).toEqual([
      ['set', 'users/eu/moodPhotos/perfil', { photo: JPG, updatedAt: 'AGORA' }], ['update', 'users/eu', { updatedAt: 'AGORA' }],
      ['delete', 'users/eu/moodPhotos/perfil'], ['update', 'users/eu', { updatedAt: 'AGORA' }],
    ]);
  });
});
