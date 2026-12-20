/** Uma foto guardada. `sealed`: cifrada com a chave da conta. `at`: de quando é o recado dela. */
export interface ShelfEntry {
  sealed: string;
  at: number;
}

/** Onde as fotos moram no aparelho. A chave é `conta/lugar/nome embaralhado`. */
export interface Shelf {
  get(key: string): Promise<ShelfEntry | undefined>;
  put(key: string, entry: ShelfEntry): Promise<void>;
  list(prefix: string): Promise<{ key: string; at: number }[]>;
  remove(keys: readonly string[]): Promise<void>;
}

const DB = 'circulo-fotos';
const STORE = 'fotos';
/** Se o navegador não responder, a tela segue sem a foto. */
const WAIT_MS = 4000;

/** IndexedDB: cabe bem mais que o localStorage, e existe no site, no Android e no iPhone. */
export class IdbShelf implements Shelf {
  private opening: Promise<IDBDatabase> | undefined;
  private asked = false;

  private open(): Promise<IDBDatabase> {
    this.opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        // Outra aba vai atualizar ou apagar o banco: solta, e abre de novo na próxima vez.
        db.onversionchange = () => {
          db.close();
          this.opening = undefined;
        };
        db.onclose = () => (this.opening = undefined);
        resolve(db);
      };
    }).catch((e) => {
      this.opening = undefined;
      throw e;
    });
    return this.opening;
  }

  /** Só termina quando a gravação terminou de verdade, e não quando o pedido foi aceito. */
  private async run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
    const done = this.open().then((db) => new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result as T);
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('não deu pra guardar'));
    }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('o navegador não respondeu')), WAIT_MS)));
    return Promise.race([done, late]).finally(() => clearTimeout(timer));
  }

  get(key: string): Promise<ShelfEntry | undefined> {
    return this.run('readonly', (s) => s.get(key) as IDBRequest<ShelfEntry | undefined>);
  }

  async put(key: string, entry: ShelfEntry): Promise<void> {
    await this.run('readwrite', (s) => void s.put(entry, key));
    // Pede pro navegador não apagar quando faltar espaço. O Firefox abriria uma pergunta na tela: lá não pede.
    if (!this.asked && !/Firefox/.test(navigator.userAgent)) void navigator.storage?.persist?.().catch(() => false);
    this.asked = true;
  }

  async list(prefix: string): Promise<{ key: string; at: number }[]> {
    const found: { key: string; at: number }[] = [];
    await this.run('readonly', (s) => {
      const req = s.openCursor(IDBKeyRange.bound(prefix, `${prefix}￿`));
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return;
        found.push({ key: String(c.key), at: (c.value as ShelfEntry).at });
        c.continue();
      };
    });
    return found;
  }

  remove(keys: readonly string[]): Promise<void> {
    return keys.length ? this.run('readwrite', (s) => keys.forEach((k) => void s.delete(k))) : Promise.resolve();
  }
}
