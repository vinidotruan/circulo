import { computed, signal } from '@angular/core';
import { storage } from '../storage';
import type { Identity, Pair, PairKind, Place } from './e2e';
import type { Crypto } from './load';
import { hasShape } from './shapes';

/** O que eu sei de uma pessoa, guardado cifrado em `users/{eu}/keys/{ela}`. */
export interface Contact {
  key: string;
  /** Nome que veio no convite ou no pedido, até o dela chegar pela conexão. */
  name?: string;
  /** Chaves anteriores, só enquanto o que eu já tinha mandado não foi cifrado de novo pra atual. */
  old?: string[];
}

/** Quantas chaves anteriores cabem no contato. */
const OLD_MAX = 5;

/**
 *   ok        a chave publicada é a que eu já conhecia: posso ler e escrever
 *   waiting   a pessoa ainda não tem chave (app antigo): não escrevo nada pra ela, pra não ir aberto
 *   changed   a chave mudou. Pode ser aparelho novo sem o código, ou alguém se passando por ela: só com o meu ok
 */
export type Trust = 'ok' | 'waiting' | 'changed';

const pinsKey = (uid: string) => `mm.pins.${uid}`;

/**
 * As chaves das outras pessoas e a leitura do que é cifrado entre nós dois.
 * A primeira chave que aparece fica fixada; daí em diante só vale ela, até eu aceitar outra.
 */
export class Contacts {
  private me: Identity | null = null;
  private e2e!: Crypto;
  private readonly pairs = new Map<string, Pair | null>();
  private readonly opened = new Map<string, { sealed: string; pair: Pair; value: unknown }>();

  /** Guardadas no banco, cifradas. null: ainda não chegaram. */
  readonly pins = signal<Record<string, Contact> | null>(null);
  /** Cópia deste aparelho: se a do banco sumir, a troca de chave ainda aparece. */
  private readonly local = signal<Record<string, string>>({});
  /** Chave publicada por cada pessoa. null: não tem. Sem entrada: ainda não sei. */
  readonly published = signal<Record<string, string | null>>({});

  private readonly known = computed<Record<string, string>>(() => ({
    ...this.local(),
    ...Object.fromEntries(Object.entries(this.pins() ?? {}).map(([uid, c]) => [uid, c.key])),
  }));

  start(me: Identity, e2e: Crypto): void {
    this.me = me;
    this.e2e = e2e;
    this.local.set(storage.get(pinsKey(me.uid), {}));
  }

  stop(): void {
    this.me = null;
    this.pairs.clear();
    this.opened.clear();
    this.pins.set(null);
    this.local.set({});
    this.published.set({});
  }

  static forget(uid: string): void {
    storage.remove(pinsKey(uid));
  }

  key(uid: string): string | undefined {
    return this.known()[uid];
  }

  trust(uid: string): Trust {
    const pinned = this.known()[uid];
    const published = this.published()[uid];
    if (!pinned) return 'waiting';
    return published && published !== pinned ? 'changed' : 'ok';
  }

  /** Chave que falta guardar no banco: a primeira desta pessoa, ou a que só este aparelho lembra. */
  toPin(uid: string): string | undefined {
    const pins = this.pins();
    if (!pins || pins[uid]) return undefined;
    return this.local()[uid] ?? this.published()[uid] ?? undefined;
  }

  /** O que está guardado no banco, que pode ter vindo de outro aparelho meu. Este aparelho passa a lembrar também. */
  load(pins: Record<string, Contact>): void {
    this.pins.set(pins);
    const next = { ...this.local(), ...Object.fromEntries(Object.entries(pins).map(([uid, c]) => [uid, c.key])) };
    if (Object.entries(next).some(([uid, key]) => this.local()[uid] !== key)) this.saveLocal(next);
  }

  /** O contato com a chave nova, lembrando da anterior até tudo ser cifrado de novo. */
  withNewKey(uid: string, key: string): Contact {
    const { name, old = [] } = this.pins()?.[uid] ?? {};
    const before = [this.key(uid), ...old].filter((k): k is string => !!k && k !== key);
    return { key, ...(name ? { name } : {}), ...(before.length ? { old: [...new Set(before)].slice(0, OLD_MAX) } : {}) };
  }

  pin(uid: string, contact: Contact): void {
    this.pins.update((p) => ({ ...p, [uid]: contact }));
    this.saveLocal({ ...this.local(), [uid]: contact.key });
  }

  unpin(uid: string): void {
    const without = <T>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== uid));
    this.pins.update((p) => (p ? without(p) : p));
    this.saveLocal(without(this.local()));
  }

  private saveLocal(next: Record<string, string>): void {
    this.local.set(next);
    if (this.me) storage.set(pinsKey(this.me.uid), next);
  }

  /** Com a chave fixada. Serve pra ler; pra escrever, use `writable`. */
  pair(uid: string): Pair | null {
    const key = this.known()[uid];
    return key ? this.pairWith(uid, key) : null;
  }

  writable(uid: string): Pair | null {
    return this.trust(uid) === 'ok' ? this.pair(uid) : null;
  }

  pairWith(uid: string, key: string): Pair | null {
    const id = `${uid}/${key}`;
    if (!this.pairs.has(id)) {
      let pair: Pair | null = null;
      try {
        if (this.me) pair = new this.e2e.Pair(this.me, uid, this.e2e.importPublicKey(key));
      } catch (e) {
        console.warn('[cifra] chave recusada', e);
      }
      this.pairs.set(id, pair);
    }
    return this.pairs.get(id)!;
  }

  private oldPairs(uid: string): Pair[] {
    return (this.pins()?.[uid]?.old ?? []).flatMap((key) => this.pairWith(uid, key) ?? []);
  }

  /** O que eu mandei com uma chave anterior dela. undefined: não é o caso. */
  openOld<T>(uid: string, kind: PairKind, path: string, sealed: string, commit?: string): T | undefined {
    for (const pair of this.oldPairs(uid)) {
      try {
        return this.read<T>(pair, kind, { path, author: this.me?.uid ?? '' }, sealed, commit);
      } catch {
        // Não é desta chave.
      }
    }
    return undefined;
  }

  private read<T>(pair: Pair, kind: PairKind, place: Place, sealed: string, commit?: string): T {
    const value = (kind === 'mood' || kind === 'mural' || kind === 'face') ? pair.openReportable<T>(kind, place, { sealed, commit: commit ?? '' }).value : pair.open<T>(kind, place, sealed);
    if (!hasShape(kind, value)) throw new Error('formato inesperado');
    return value;
  }

  /** Só com esta chave, sem tentar as anteriores, sem aviso e sem lembrar: serve pro que chega e logo sai do banco. */
  openOnce<T>(pair: Pair | null, kind: PairKind, place: Place, sealed: string): T | undefined {
    try {
      return pair ? this.read<T>(pair, kind, place, sealed) : undefined;
    } catch {
      return undefined;
    }
  }

  /** Abre o que veio de uma conexão. undefined: não abre (chave antiga, ou mexeram no texto). Lembra o resultado. */
  open<T>(pair: Pair | null, kind: PairKind, place: Place, sealed: string, commit?: string): T | undefined {
    if (!pair) return undefined;
    const id = `${kind}:${place.author}:${place.path}`;
    const seen = this.opened.get(id);
    if (seen && seen.sealed === sealed && seen.pair === pair) return seen.value as T | undefined;
    let value: T | undefined;
    try {
      value = this.read<T>(pair, kind, place, sealed, commit);
    } catch (e) {
      // O que eu mandei antes de ela trocar de chave continua aparecendo pra mim enquanto não é cifrado de novo.
      if (place.author === this.me?.uid) value = this.openOld<T>(pair.otherUid, kind, place.path, sealed, commit);
      if (value === undefined) console.warn(`[cifra] não abriu: ${kind}`, e);
    }
    this.opened.set(id, { sealed, pair, value });
    return value;
  }
}
