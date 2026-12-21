import * as sdk from 'firebase/firestore';

/**
 * O Firestore do Círculo, dentro do projeto do Moodômetro (conta única, banco compartilhado).
 * Todo caminho do Círculo fica embaixo de `apps/circulo`: `doc(db, 'users', uid)` vira `apps/circulo/users/{uid}`.
 * O resto do app continua escrevendo caminhos curtos (`users/{uid}`), que também entram na cifra como contexto;
 * por isso `ref.path` passa sempre por `rel()` antes de virar contexto ou chave.
 * `mural`, `passing` e `asks` ganham outro nome no banco (ver caminho.ts).
 * Consulta de grupo (`collectionGroup`) atravessaria os dois apps: aqui ela não existe.
 */
export * from 'firebase/firestore';

import { RAIZ, noBanco } from './caminho';
export { RAIZ, rel } from './caminho';

// Também aceita a instância "compat" dos testes de regras (o SDK novo usa a de dentro, `_delegate`).
const isDb = (x: unknown): x is sdk.Firestore => {
  const inner = (x as { _delegate?: unknown } | null)?._delegate ?? x;
  return (inner as { type?: string } | null)?.type === 'firestore';
};

// Filho de uma referência do Círculo (`collection(docRef, 'mural')`): troca o nome também. Fora do Círculo, nada muda.
const troca = (parent: unknown, path: string[]): string[] => {
  const base = (parent as { path?: unknown } | null)?.path;
  if (typeof base !== 'string' || !base.startsWith(`${RAIZ}/`) || !path.length) return path;
  const depth = base.split('/').length; // par = doc (próximo segmento é coleção), ímpar = coleção
  return path.join('/').split('/').map((s, i) => ((depth + i) % 2 === 0 ? noBanco(s) : s));
};

export const doc = ((parent: unknown, ...path: string[]) =>
  isDb(parent) ? sdk.doc(parent, `${RAIZ}/${noBanco(path.join('/'))}`) : (sdk.doc as (p: unknown, ...s: string[]) => sdk.DocumentReference)(parent, ...troca(parent, path))) as typeof sdk.doc;

export const collection = ((parent: unknown, ...path: string[]) =>
  isDb(parent)
    ? sdk.collection(parent, `${RAIZ}/${noBanco(path.join('/'))}`)
    : (sdk.collection as (p: unknown, ...s: string[]) => sdk.CollectionReference)(parent, ...troca(parent, path))) as typeof sdk.collection;

export const collectionGroup = ((): never => {
  throw new Error('collectionGroup atravessa o Círculo e o Moodômetro: use uma coleção do Círculo.');
}) as unknown as typeof sdk.collectionGroup;

