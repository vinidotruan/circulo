/** Raiz dos dados do Círculo no banco compartilhado com o Moodômetro. Sem o SDK aqui: este arquivo entra no pacote inicial. */
export const RAIZ = 'apps/circulo';

/** O caminho curto de um documento do Círculo (sem `apps/circulo/`), o mesmo que o app monta à mão. */
export function rel(path: string): string {
  return path.startsWith(`${RAIZ}/`) ? path.slice(RAIZ.length + 1) : path;
}
