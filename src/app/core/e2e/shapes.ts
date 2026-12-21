import { isDrawing } from '../../../lib/ui/drawing/drawing';
import { isMuralEmoji, isMuralPhoto, PROFILE_PHOTO_MAX_CHARS } from '../backend/types';
import type { PairKind } from './e2e';
import { BAD_UNIT_CHARS, MAX_UNIT } from '../habits/habit-amount';

/**
 * O que vem de outra pessoa abre com a chave certa, mas pode ter sido feito por um app alterado, e as regras do banco
 * não enxergam o que está cifrado. Só passa o que tem o formato que o app espera: o resto vale como "não abriu".
 * Sem isto, um nome que não é texto derrubaria a lista inteira de quem recebe, e uma foto poderia ser um endereço na internet.
 */
const isText = (max: number) => (v: unknown): v is string => typeof v === 'string' && v.length <= max;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isList = (v: unknown, max: number, ok: (x: unknown) => boolean) => Array.isArray(v) && v.length <= max && v.every(ok);
const isPart = (v: unknown, ok: (x: unknown) => boolean) =>
  isRecord(v) && isRecord(v['values']) && Object.values(v['values']).every(ok) && (v['changed'] === undefined || isList(v['changed'], 60, isText(40)));

/** Hash de foto (e2e.photoHash). */
const isPic = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);
/** A foto não vai dentro do conteúdo: aqui só entra o hash, e a foto passa à parte. */
const hasPic = (v: Record<string, unknown>) => v['photo'] === undefined && (v['pic'] === undefined || isPic(v['pic']));
/** Quantas fotos cabem num pedido de reenvio: bem mais do que aparece na tela. */
export const ASK_MAX = 60;

const isName = (v: unknown) => isText(90)(v) && v.trim() !== '';
const isLevel = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 100;

const SHAPES: Record<PairKind, (v: unknown) => boolean> = {
  name: isName,
  mood: (v) => isRecord(v) && isText(40)(v['mood']) && isText(400)(v['note']) && isList(v['topics'], 20, isText(120)) && hasPic(v),
  wants: (v) => isPart(v, isLevel),
  intimate: (v) => isPart(v, isLevel),
  facts: (v) => isPart(v, isText(600)),
  mural: (v) => isRecord(v) && isText(600)(v['text']) && hasPic(v) && (v['emoji'] === undefined || isMuralEmoji(v['emoji']))
    // O desenho vem sozinho.
    && (v['drawing'] === undefined || (isDrawing(v['drawing']) && v['text'] === '' && v['pic'] === undefined && v['emoji'] === undefined)),
  reaction: isMuralEmoji,
  photo: (v) => isRecord(v) && isMuralPhoto(v['photo']),
  asks: (v) => isList(v, ASK_MAX, isPic),
  // A foto de perfil vai inteira, cifrada pra cada pessoa: é pequena, e assim não depende de passar de aparelho em aparelho.
  face: (v) => isRecord(v) && isMuralPhoto(v['photo']) && (v['photo'] as string).length <= PROFILE_PHOTO_MAX_CHARS,
  // Aba Hábitos: 7 bits por dupla; os pontos da semana; a lista de duplas com a outra pessoa.
  habitDay: (v) => isRecord(v) && Object.keys(v).length <= 16 && Object.entries(v).every(([k, b]) => isId(k) && typeof b === 'string' && /^[01]{7}$/.test(b)),
  points: (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1000,
  habitAsk: (v) => isList(v, 16, isDuoEntry),
};

/** Id ao acaso de 22 letras (habits/habit-types randomId). */
const isId = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_-]{22}$/.test(v);
const isDay = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isWeekId = (v: unknown) => typeof v === 'string' && /^(\d{4}-W\d{2})?$/.test(v);
const isCount = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100_000;
function isDuoEntry(v: unknown): boolean {
  return isRecord(v) && isId(v['duoId']) && isText(16)(v['emoji']) && isName(v['name']) && isText(24)(v['name'])
    && (v['unit'] === 'min' || v['unit'] === 'vezes') && isDay(v['since'])
    // Unidade de quantidade (21/12): campo à parte, para o app antigo continuar aceitando a lista (ele só olha `unit`).
    && (v['u'] === undefined || (isText(MAX_UNIT)(v['u']) && (v['u'] as string).trim() !== '' && !BAD_UNIT_CHARS.test(v['u'] as string)))
    && (v['state'] === 'pedido' || v['state'] === 'aceito' || v['state'] === 'recusado')
    && (v['mark'] === undefined || (isRecord(v['mark']) && isWeekId(v['mark']['until']) && isCount(v['mark']['total'])));
}

export const hasShape = (kind: PairKind, value: unknown): boolean => SHAPES[kind](value);
/** Convite: o nome e a chave de quem mandou o link. */
export const isInviteContact = (v: unknown): v is { name: string; key: string } => isRecord(v) && isName(v['name']) && isText(60)(v['key']);
