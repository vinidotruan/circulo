/** Marcas que duas partes do app dividem no armazenamento deste aparelho, uma por conta. */

/** Nome escolhido no cadastro, até o perfil cifrado existir. */
export const pendingNameKey = (uid: string) => `mm.nome.${uid}`;
/**
 * A pessoa perdeu o código e começou do zero: o que a chave antiga trancou não abre mais e precisa sair.
 * Guarda a chave pública nova: se a troca não chegou a valer, nada pode ser apagado.
 */
export const restartKey = (uid: string) => `mm.recomeco.${uid}`;
