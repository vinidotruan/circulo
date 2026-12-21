import * as sdk from 'firebase/firestore';

/**
 * O Firestore do Círculo, dentro do projeto do Moodômetro (conta única, banco compartilhado).
 * Todo caminho do Círculo fica embaixo de `apps/circulo`: `doc(db, 'users', uid)` vira `apps/circulo/users/{uid}`.
 * O resto do app continua escrevendo caminhos curtos (`users/{uid}`), que também entram na cifra como contexto;
 * por isso `ref.path` passa sempre por `rel()` antes de virar contexto ou chave.
 * Consulta de grupo (`collectionGroup`) atravessaria os dois apps: aqui ela não existe.
 */
export * from 'firebase/firestore';

import { RAIZ } from './caminho';
export { RAIZ, rel } from './caminho';

// Também aceita a instância "compat" dos testes de regras (o SDK novo usa a de dentro, `_delegate`).
const isDb = (x: unknown): x is sdk.Firestore => {
  const inner = (x as { _delegate?: unknown } | null)?._delegate ?? x;
  return (inner as { type?: string } | null)?.type === 'firestore';
};

export const doc = ((parent: unknown, ...path: string[]) =>
  isDb(parent) ? sdk.doc(parent, RAIZ, ...path) : (sdk.doc as (p: unknown, ...s: string[]) => sdk.DocumentReference)(parent, ...path)) as typeof sdk.doc;

export const collection = ((parent: unknown, ...path: string[]) =>
  isDb(parent)
    ? sdk.collection(parent, RAIZ, ...path)
    : (sdk.collection as (p: unknown, ...s: string[]) => sdk.CollectionReference)(parent, ...path)) as typeof sdk.collection;

export const collectionGroup = ((): never => {
  throw new Error('collectionGroup atravessa o Círculo e o Moodômetro: use uma coleção do Círculo.');
}) as unknown as typeof sdk.collectionGroup;

