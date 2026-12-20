/** Contas com chave pros testes das regras que abrem o app de verdade. */
import { doc, setDoc, Timestamp, type Firestore } from 'firebase/firestore';
import { exportPublicKey, importPublicKey, newIdentity, openReport, Pair, ready, type Identity } from '../src/app/core/e2e/e2e';
import type { Shelf, ShelfEntry } from '../src/app/core/photo-shelf';

const ids = new Map<string, Identity>();

/** Uma chave por pessoa, a mesma no teste inteiro. */
export async function account(uid: string): Promise<Identity> {
  await ready();
  if (!ids.has(uid)) ids.set(uid, newIdentity(uid));
  return ids.get(uid)!;
}

/** Publica a chave de cada pessoa, como se o app dela já estivesse atualizado. */
export async function publishKeys(admin: Firestore, uids: readonly string[]): Promise<void> {
  for (const uid of uids) await setDoc(doc(admin, 'publicKeys', uid), { key: exportPublicKey(await account(uid)), updatedAt: Timestamp.now() });
}

/** O que `reader` vê do que `author` gravou entre os dois. */
export async function between(reader: string, author: string): Promise<Pair> {
  return new Pair(await account(reader), author, importPublicKey(exportPublicKey(await account(author))));
}

/** Chave de moderação de mentira. */
export const moderationKey = async (): Promise<string> => exportPublicKey(await account('moderacao'));
export async function readReport(sealed: string, commit = '') {
  return openReport(await account('moderacao'), sealed, commit);
}

/** As fotos de um aparelho, na memória: o Node não tem IndexedDB. `broken`: o aparelho não deixa gravar. */
export class MemoryShelf implements Shelf {
  readonly all = new Map<string, ShelfEntry>();
  broken = false;
  get = async (key: string) => this.all.get(key);
  put = async (key: string, entry: ShelfEntry) => {
    if (this.broken) throw new Error('sem espaço');
    this.all.set(key, entry);
  };
  list = async (prefix: string) => [...this.all].filter(([k]) => k.startsWith(prefix)).map(([key, { at }]) => ({ key, at }));
  remove = async (keys: readonly string[]) => keys.forEach((k) => this.all.delete(k));
}
