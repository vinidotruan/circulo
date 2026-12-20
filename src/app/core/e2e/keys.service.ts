import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { pendingNameKey, restartKey } from '../account-storage';
import { AuthUser } from '../auth/auth.types';
import { isFirebaseMode, testRecoveryCode } from '../config';
import { firestore } from '../firebase';
import { storage } from '../storage';
import { deviceKeys } from './device-keys';
import type { Identity } from './e2e';
import { loadCrypto } from './load';

/**
 *   checking     ainda vendo se este aparelho tem a chave
 *   new          a conta ainda não tem chave: cria uma e mostra o código de recuperação
 *   locked       a conta tem chave, mas não neste aparelho: pede o código
 *   ready        pode usar
 *   unreachable  sem internet pra saber
 */
export type KeysState = 'checking' | 'new' | 'locked' | 'ready' | 'unreachable';

/** Chave nova que ainda não vale: só passa a valer quando a pessoa prova que guardou o código. */
export interface FreshKey {
  code: string;
  /** Guarda a chave no aparelho e a cópia trancada no banco. */
  confirm(): Promise<void>;
}

/** A chave da conta: criar, destrancar com o código, trocar o código e esquecer. */
@Injectable({ providedIn: 'root' })
export class KeysService {
  private readonly auth = inject(AuthService);
  readonly state = signal<KeysState>('checking');
  /** Só existe com `ready`. No modo demo não há cifragem: fica null. */
  readonly identity = signal<Identity | null>(null);
  /** Este aparelho tem uma chave, mas a que vale agora é outra: a conta recomeçou do zero em outro lugar. */
  readonly replaced = signal(false);
  private loading: Promise<void> = Promise.resolve();
  private uid = '';

  constructor() {
    effect(() => {
      const user = this.auth.user();
      untracked(() => void this.load(user));
    });
  }

  /** Pro guard: resolve quando já dá pra saber se este aparelho abre a conta. */
  async whenReady(): Promise<KeysState> {
    await this.load(this.auth.user());
    return this.state();
  }

  retry(): Promise<void> {
    this.uid = '';
    return this.load(this.auth.user());
  }

  private load(user: AuthUser | null): Promise<void> {
    const uid = user?.uid ?? '';
    if (uid === this.uid) return this.loading;
    this.uid = uid;
    this.identity.set(null);
    this.replaced.set(false);
    this.state.set(isFirebaseMode || !uid ? 'checking' : 'ready');
    this.loading = uid && isFirebaseMode ? this.open(uid) : Promise.resolve();
    return this.loading;
  }

  private async open(uid: string): Promise<void> {
    try {
      const [root, e2e] = await Promise.all([deviceKeys.get(uid), loadCrypto()]);
      if (root) {
        this.use(uid, e2e.importRoot(uid, root));
        return;
      }
      const { doc, getDocFromServer } = await import('firebase/firestore');
      const locked = await getDocFromServer(doc(await firestore(), 'lockedKeys', uid));
      if (this.uid === uid) this.state.set(locked.exists() ? 'locked' : 'new');
    } catch (e) {
      console.warn('[chave] abrir', e);
      if (this.uid === uid) this.state.set('unreachable');
    }
  }

  private use(uid: string, id: Identity): void {
    if (this.uid !== uid) return;
    this.identity.set(id);
    this.replaced.set(false);
    this.state.set('ready');
  }

  /**
   * O banco mostrou outra chave publicada no lugar da minha (quem percebe é o FirestoreBackend, que fica escutando).
   * Se recomeçou do zero em outro aparelho, a chave daqui não abre mais nada, e o que ela gravasse ninguém leria.
   * A chave continua guardada no aparelho: um erro do servidor não pode apagar a única cópia.
   */
  async checkPublished(): Promise<void> {
    const uid = this.uid;
    const [{ exportPublicKey }, { doc, getDocFromServer }, db] = await Promise.all([loadCrypto(), import('firebase/firestore'), firestore()]);
    const mine = this.identity();
    const published = await getDocFromServer(doc(db, 'publicKeys', uid));
    if (!mine || this.identity() !== mine) return;
    if (published.data()?.['key'] === exportPublicKey(mine)) return;
    this.identity.set(null);
    this.replaced.set(true);
    this.state.set('locked');
  }

  /**
   * Sorteia chave e código. Nada é gravado até `confirm()`.
   * `restartAs`: recomeço do zero, por quem perdeu o código. Leva o nome de novo, porque o antigo não abre mais.
   */
  async create(restartAs?: string): Promise<FreshKey> {
    const uid = this.uid;
    const e2e = await loadCrypto();
    const id = e2e.newIdentity(uid);
    // Staging: o mesmo código de teste pra toda conta, pra tela do código passar sozinha.
    const code = testRecoveryCode() ?? e2e.newRecoveryCode();
    return {
      code,
      confirm: async () => {
        const { doc, runTransaction, serverTimestamp } = await import('firebase/firestore');
        const db = await firestore();
        const first = restartAs === undefined;
        // Antes da troca: se o app fechar no meio, a limpeza do que era da chave antiga ainda acontece.
        if (!first) {
          storage.set(pendingNameKey(uid), restartAs);
          storage.set(restartKey(uid), e2e.exportPublicKey(id));
        }
        await runTransaction(db, async (tx) => {
          // Dois aparelhos criando ao mesmo tempo: o primeiro ganha, o segundo pede o código.
          const now = first ? (await tx.get(doc(db, 'lockedKeys', uid))).data() : undefined;
          if (now) {
            // A resposta da tentativa anterior se perdeu no caminho: se este código abre, a chave de lá já é esta.
            if (opens(() => e2e.unlockIdentity(uid, now['locked'], code))) return;
            throw new KeyExists();
          }
          tx.set(doc(db, 'lockedKeys', uid), { locked: e2e.lockIdentity(id, code), updatedAt: serverTimestamp() });
          tx.set(doc(db, 'publicKeys', uid), { key: e2e.exportPublicKey(id), updatedAt: serverTimestamp() });
        }).catch((e) => {
          if (!(e instanceof KeyExists)) throw e;
          this.state.set('locked');
          throw new Error('Outro aparelho seu já criou a chave. Usa o código que apareceu lá.');
        });
        await deviceKeys.set(uid, e2e.exportRoot(id));
        this.use(uid, id);
      },
    };
  }

  /** Troca só o código: a chave e os dados continuam os mesmos, e o código antigo para de funcionar. */
  async newCode(): Promise<FreshKey> {
    const id = this.identity();
    if (!id) throw new Error('Entre na sua conta primeiro.');
    const e2e = await loadCrypto();
    const code = e2e.newRecoveryCode();
    return {
      code,
      confirm: async () => {
        const { doc, runTransaction, serverTimestamp } = await import('firebase/firestore');
        const db = await firestore();
        // Transação: sem internet falha em segundos, em vez de ficar na fila e valer depois que a pessoa desistiu do código.
        await runTransaction(db, async (tx) => {
          const published = (await tx.get(doc(db, 'publicKeys', id.uid))).data()?.['key'];
          if (published !== e2e.exportPublicKey(id)) throw new Error('A chave desta conta mudou em outro aparelho. Usa o código que apareceu lá.');
          tx.set(doc(db, 'lockedKeys', id.uid), { locked: e2e.lockIdentity(id, code), updatedAt: serverTimestamp() });
        });
      },
    };
  }

  /** Aparelho novo. Devolve false se o código não é o desta conta. */
  async unlock(code: string): Promise<boolean> {
    const uid = this.uid;
    const e2e = await loadCrypto();
    const { doc, getDocFromServer, setDoc, serverTimestamp } = await import('firebase/firestore');
    const db = await firestore();
    const [locked, published] = await Promise.all([getDocFromServer(doc(db, 'lockedKeys', uid)), getDocFromServer(doc(db, 'publicKeys', uid))]);
    let id: Identity;
    try {
      id = e2e.unlockIdentity(uid, (locked.data()?.['locked'] as string | undefined) ?? '', code);
    } catch (e) {
      if (e instanceof e2e.E2eError) return false;
      throw e;
    }
    // O código abriu: esta é a chave certa. Se a parte pública sumiu ou foi trocada, volta a certa.
    const key = e2e.exportPublicKey(id);
    if (published.data()?.['key'] !== key) await setDoc(doc(db, 'publicKeys', uid), { key, updatedAt: serverTimestamp() });
    await deviceKeys.set(uid, e2e.exportRoot(id));
    this.use(uid, id);
    return true;
  }

  /** Ao sair ou excluir a conta. */
  async forget(uid: string): Promise<void> {
    await deviceKeys.remove(uid);
    if (this.uid !== uid) return;
    this.identity.set(null);
    this.state.set('checking');
  }
}

class KeyExists extends Error {}

const opens = (read: () => unknown): boolean => {
  try {
    read();
    return true;
  } catch {
    return false;
  }
};
