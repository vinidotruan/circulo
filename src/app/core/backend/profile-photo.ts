import type * as FS from 'firebase/firestore';
import { storage } from '../storage';
import { isMuralPhoto, PROFILE_PHOTO_MAX_CHARS } from './types';

/**
 * Onde mora a foto de perfil. Este é o ÚNICO arquivo que grava e lê essa foto: pra trocar o que fica guardado
 * (por exemplo, só o hash, com a foto passando de um aparelho pro outro), basta mudar aqui.
 *
 * Fica em `users/{uid}/moodPhotos/perfil`, um documento à parte do perfil. Na mesma coleção das fotos de humor
 * porque o app que já está instalado (alpha4) apaga essa coleção inteira ao excluir a conta, e assim leva a foto junto.
 */
const DOC = 'perfil';
const SEEN_KEY = 'mm.fotos-perfil';

type Docs = readonly { id: string; data(): Record<string, unknown> }[];
const photoIn = (data: Record<string, unknown> | undefined) => (isProfilePhoto(data?.['photo']) ? data!['photo'] as string : null);

export const isProfilePhoto = (p: unknown): p is string => isMuralPhoto(p) && p.length <= PROFILE_PHOTO_MAX_CHARS;
/** A foto de perfil não é um humor: sai da lista das minhas fotos de humor. */
export const isProfileDoc = (id: string) => id === DOC;

export class ProfilePhotos {
  /** Hora do perfil de cada pessoa na última vez que busquei a foto dela: enquanto for a mesma, vale a cópia deste aparelho. */
  private seen: Record<string, string>;

  constructor(private readonly sdk: typeof FS, private readonly db: FS.Firestore, private readonly uid: string) {
    this.seen = storage.get<Record<string, string>>(`${SEEN_KEY}.${uid}`, {});
  }

  private ref(uid: string): FS.DocumentReference {
    return this.sdk.doc(this.db, 'users', uid, 'moodPhotos', DOC);
  }

  /** A minha, que já vem junto com as minhas fotos de humor. */
  mine(docs: Docs): string | null {
    return photoIn(docs.find((d) => isProfileDoc(d.id))?.data());
  }

  /** Grava ou apaga (null) a minha. A hora do perfil muda junto: é ela que avisa os outros, sem mandar a foto de novo à toa. */
  async save(photo: string | null): Promise<void> {
    const { doc, writeBatch, serverTimestamp } = this.sdk;
    const batch = writeBatch(this.db);
    if (photo) batch.set(this.ref(this.uid), { photo, updatedAt: serverTimestamp() });
    else batch.delete(this.ref(this.uid));
    batch.update(doc(this.db, 'users', this.uid), { updatedAt: serverTimestamp() });
    await batch.commit();
  }

  /** A de alguém conectado comigo. `version`: a hora do perfil dela. Só vai ao servidor quando a hora mudou. */
  async load(uid: string, version: string): Promise<string | null> {
    const { getDoc, getDocFromCache } = this.sdk;
    if (this.seen[uid] === version) {
      try {
        return photoIn((await getDocFromCache(this.ref(uid))).data());
      } catch {
        // O aparelho já descartou a cópia.
      }
    }
    const s = await getDoc(this.ref(uid));
    if (!s.metadata.fromCache) {
      this.seen = { ...this.seen, [uid]: version };
      storage.set(`${SEEN_KEY}.${this.uid}`, this.seen);
    }
    return photoIn(s.data());
  }

  /** A que está no banco agora, pra cópia da denúncia. null: não tem, ou eu não vejo. */
  async current(uid: string): Promise<string | null> {
    return this.sdk.getDoc(this.ref(uid)).then((s) => photoIn(s.data()), () => null);
  }

  forget(): void {
    storage.remove(`${SEEN_KEY}.${this.uid}`);
  }
}
