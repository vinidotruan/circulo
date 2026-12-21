// Caminhos do Círculo dentro do banco do Moodômetro. Sem SDK: pode ir no pacote inicial.
export const RAIZ = 'apps/circulo';

/**
 * Coleções com nome trocado no banco. O app do Moodômetro (inclusive versões antigas nos celulares) busca
 * `mural`, `passing` e `asks` por grupo em qualquer lugar do banco e apagaria os do Círculo. Com outro nome,
 * essas buscas não acham nada daqui. O app continua usando o nome antigo (que também é o contexto da cifra);
 * a troca acontece só na hora de montar a referência (fs.ts) e volta em `rel()`.
 */
const NO_BANCO: Readonly<Record<string, string>> = { mural: 'recados', passing: 'fotosACaminho', asks: 'pedidosFoto' };
const NO_APP: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(NO_BANCO).map(([a, b]) => [b, a]));

// Só os nomes de coleção (posições pares do caminho), nunca ids de documento.
const trocar = (path: string, nomes: Readonly<Record<string, string>>): string =>
  path.split('/').map((s, i) => (i % 2 === 0 ? (nomes[s] ?? s) : s)).join('/');

/** Caminho curto do app → caminho curto como fica no banco (sem a raiz). */
export const noBanco = (path: string): string => trocar(path, NO_BANCO);

/** Caminho do banco (com ou sem a raiz) → caminho curto do app, o mesmo que entra na cifra. */
export function rel(path: string): string {
  return trocar(path.startsWith(`${RAIZ}/`) ? path.slice(RAIZ.length + 1) : path, NO_APP);
}
