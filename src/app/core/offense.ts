import { errorText, UserError } from './backend/types';
/**
 * Filtro de ofensas, exigido pelas lojas pra app em que uma pessoa escreve pra outra. Roda no aparelho,
 * antes de enviar: o texto não vai pra nenhum serviço, e continua valendo com a criptografia de ponta a ponta.
 *
 * Barra só ódio, ameaça, incentivo a se machucar e abuso de menores. Palavrão comum passa: a conversa é
 * entre duas pessoas que se escolheram. Foto e desenho não passam por aqui; pra eles há Denunciar e Bloquear.
 */
const TERMS = [
  // Racismo e xenofobia
  'crioul[oa] (fedid|imund|nojent)[oa]', '(pret|negr)[oa]s? (imund|fedid|nojent|safad)[oa]s?', 'seu macaco', 'sua macaca',
  'volta (pra|para a?) (senzala|jaula)', 'nigg(er|a)s?', 'kikes?', 'chinks?', 'heil hitler', 'sieg heil',
  // Contra pessoas LGBT e com deficiência
  'travecos?', '(viado|bicha|sapatao|gay|lesbica) (imund|nojent|fedid)[oa]', 'fagg?ots?', 'trann(y|ies)', 'retardad[oa]s?( mental)?', 'mongoloides?',
  // Ameaça
  'vou te (matar|espancar|estuprar|esfaquear)(?! de\\b)', 'vou (matar|estuprar) (voce|vc)(?! de\\b)', 'vou acabar com (a )?(sua|tua) vida',
  'i ?(will|ll|m going to|m gonna) (kill|rape) (you|u)',
  // Incentivo a se machucar
  '(vai )?se mata( logo)?', 'vai se matar', 'devia (se matar|morrer)', 'kill (yourself|urself)', 'kys',
  // Abuso de menores
  'pedofilia', 'porn[oô]? infantil', 'pornografia infantil', 'child porn', 'nudes? de (crianca|menor|menina|menino)s?',
];
const BLOCKED = new RegExp(`(?<![a-z])(?:${TERMS.join('|')})(?![a-z])`);

const LOOKALIKE: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's' };

/** Minúsculas, sem acento, com número no lugar de letra desfeito ("m4c4co") e pontuação virando espaço. */
function plain(text: string): string {
  return text
    .normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[013457@$](?=[a-z])|(?<=[a-z])[013457@$]/g, (c) => LOOKALIKE[c])
    .replace(/[^a-z0-9]+/g, ' ')
    // "k y s", "k.y.s": letras soltas em sequência viram uma palavra.
    .replace(/(?<![a-z])(?:[a-z] ){2,}[a-z](?![a-z])/g, (s) => s.replaceAll(' ', ''))
    .replace(/([a-z])\1{2,}/g, '$1');
}

export const isOffensive = (text: string): boolean => BLOCKED.test(plain(text));

/** O texto foi recusado pelo filtro. A mensagem já serve pra mostrar na tela. */
export class OffenseError extends UserError {
  constructor() {
    super('Isso parece ofensa ou ameaça, e o app não envia. Muda o texto?');
  }
}

export function refuseOffense(...texts: string[]): void {
  if (texts.some(isOffensive)) throw new OffenseError();
}

/** O que dizer quando o envio falha: o motivo, se já for uma frase pra tela (filtro, falta da chave da pessoa), ou a frase da tela. */
export const sendProblem = errorText;
