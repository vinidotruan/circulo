import { signal } from '@angular/core';
import type { Shelf } from '../photo-shelf';
import type { Identity } from './e2e';
import type { Crypto } from './load';

/** Minhas fotos de humor. As outras ficam por conexão, com o id dela. */
export const MINE = 'meu';
/** Foto que não é de recado: sai assim que deixa de ser usada. */
export const NO_DATE = Number.MAX_SAFE_INTEGER;

/**
 * As fotos, que só existem nos aparelhos: no banco fica o hash, dentro do texto cifrado.
 * Aqui também ficam cifradas, com a chave da conta: sem ela (saiu da conta), ninguém abre o que sobrou no aparelho.
 */
export class Photos {
  private me: Identity | null = null;
  private e2e!: Crypto;
  /** `lugar/hash` → foto. null: não está neste aparelho. Sem entrada: ainda não procurei. */
  private readonly kept = signal<Record<string, string | null>>({});
  /** Gravadas e lidas de volta. Antes disso, a cópia do banco não pode sair. */
  private readonly safe = new Set<string>();
  private readonly looking = new Map<string, Promise<string | null>>();
  private readonly shelf: Shelf;

  constructor(shelf: Shelf) {
    this.shelf = shelf;
  }

  start(me: Identity, e2e: Crypto): void {
    this.me = me;
    this.e2e = e2e;
  }

  stop(): void {
    this.me = null;
    this.kept.set({});
    this.safe.clear();
    this.looking.clear();
  }

  get(scope: string, hash: string): string | null | undefined {
    return this.kept()[`${scope}/${hash}`];
  }

  /** O nome no aparelho também é embaralhado. */
  private keyOf(me: Identity, scope: string, hash: string): string {
    return `${me.uid}/${scope}/${this.e2e.hiddenId(me, 'keptPhoto', `${scope}/${hash}`)}`;
  }

  private async read(me: Identity, scope: string, hash: string): Promise<string | null> {
    const key = this.keyOf(me, scope, hash);
    const entry = await this.shelf.get(key);
    if (!entry) return null;
    const { photo } = this.e2e.openMine<{ photo: string }>(me, 'keptPhoto', key, entry.sealed);
    return this.e2e.photoHash(photo) === hash ? photo : null;
  }

  look(scope: string, hash: string): Promise<string | null> {
    const me = this.me;
    const id = `${scope}/${hash}`;
    const known = this.kept()[id];
    if (!me || known !== undefined) return Promise.resolve(known ?? null);
    let work = this.looking.get(id);
    if (!work) {
      work = (async () => {
        const photo = await Promise.resolve().then(() => this.read(me, scope, hash)).catch((e) => {
          console.warn('[fotos] procurar', e);
          return null;
        });
        if (this.me !== me) return null;
        this.looking.delete(id);
        if (photo) this.safe.add(id);
        // Pode ter chegado enquanto eu procurava.
        this.kept.update((k) => (k[id] ? k : { ...k, [id]: photo }));
        return this.kept()[id];
      })();
      this.looking.set(id, work);
    }
    return work;
  }

  /** Guarda a foto. Na tela ela aparece na hora; `safe` diz se ficou mesmo gravada no aparelho. */
  async keep(scope: string, photo: string, at = NO_DATE): Promise<{ hash: string; safe: boolean }> {
    const me = this.me;
    const hash = this.e2e.photoHash(photo);
    const id = `${scope}/${hash}`;
    if (!me) return { hash, safe: false };
    if (!this.kept()[id]) this.kept.update((k) => ({ ...k, [id]: photo }));
    if (this.safe.has(id)) return { hash, safe: true };
    try {
      const key = this.keyOf(me, scope, hash);
      const before = await this.shelf.get(key);
      await this.shelf.put(key, { sealed: this.e2e.sealMine(me, 'keptPhoto', key, { photo }), at: Math.min(at, before?.at ?? at) });
      const safe = (await this.read(me, scope, hash)) === photo;
      if (safe && this.me === me) this.safe.add(id);
      return { hash, safe };
    } catch (e) {
      console.warn('[fotos] guardar', e);
      return { hash, safe: false };
    }
  }

  /** Tira o que não é mais usado e é de `since` pra cá. `used` é lido só na hora de apagar: pode ter chegado foto nesse meio tempo. */
  async prune(scope: string, used: () => ReadonlySet<string>, since = -Infinity): Promise<void> {
    const me = this.me;
    if (!me) return;
    const all = await this.shelf.list(`${me.uid}/${scope}/`);
    if (this.me !== me) return;
    const live = used();
    const keys = new Set([...live].map((hash) => this.keyOf(me, scope, hash)));
    const gone = (id: string) => id.startsWith(`${scope}/`) && !live.has(id.slice(scope.length + 1));
    [...this.safe].filter(gone).forEach((id) => this.safe.delete(id));
    this.kept.update((k) => (Object.keys(k).some(gone) ? Object.fromEntries(Object.entries(k).filter(([id]) => !gone(id))) : k));
    await this.shelf.remove(all.filter((e) => !keys.has(e.key) && e.at >= since).map((e) => e.key));
  }

  /** Conta excluída ou recomeçada do zero. */
  static async wipe(shelf: Shelf, uid: string): Promise<void> {
    await shelf.remove((await shelf.list(`${uid}/`)).map((e) => e.key));
  }
}
