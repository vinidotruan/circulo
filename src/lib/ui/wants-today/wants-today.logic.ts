/** Frases do cartão "O que {nome} quer hoje". Só lógica: sem Angular, sem relógio (quem chama passa o "agora"). */

/** Uma barrinha (a mesma forma de WANTS, sem depender do app). */
export interface WantItem {
  id: string;
  label: string;
  low: string;
  high: string;
  intimate?: boolean;
}

/** Só o que o cartão precisa de Person.changes. */
export interface ChangeStamp {
  kind: string;
  at: string | null;
}

/** Trecho da frase; `forte` sai em peso maior. */
export interface Parte {
  texto: string;
  forte?: boolean;
}

export interface Dito {
  verbo: string;
  obj: string;
  /** Forma curta da lista: "Bem mais", "Um pouco de grude". */
  curto: string;
  /** 0 no meio, 1 um pouco, 2 bem. */
  forca: 0 | 1 | 2;
  lado: -1 | 0 | 1;
}

export interface Linha {
  id: string;
  label: string;
  curto: string;
  forca: 0 | 1 | 2;
}

export interface Cartao {
  /** Nada visível salvo: mostra o aviso de vazio. */
  vazio: boolean;
  /** Frase do destaque; `null` quando nenhuma barrinha comum foi marcada. */
  frase: Parte[] | null;
  /** "O mais forte de hoje" / "O mais forte"; `null` sem destaque (tudo no meio ou empate de 3+). */
  rotulo: string | null;
  aviso: boolean;
  lista: Linha[];
  /** Quando marcou mas nada pede mais nem menos: "Carinho, Comida: nada pedindo mais nem menos." */
  semPedido: string | null;
  faltam: string | null;
  intimas: Linha[];
}

// Polo com nome próprio: [verbo, um pouco, bem]. Sem gênero e sempre com o nome da pessoa.
const DITO: Record<string, [string, string, string]> = {
  'Quero espaço': ['tá querendo', 'um pouco de espaço', 'bastante espaço'],
  'Quero grude': ['tá querendo', 'um pouco de grude', 'bastante grude'],
  'Bora conversar': ['tá', 'um pouco a fim de conversar', 'bem a fim de conversar'],
  'Nada': ['tá', 'sem muita vontade de presente', 'sem vontade de presente'],
  'Me mima': ['tá querendo', 'um miminho', 'muito um mimo'],
  'Ficar em casa': ['tá', 'mais a fim de ficar em casa', 'bem a fim de ficar em casa'],
  'Bora sair': ['tá', 'um pouco a fim de sair', 'bem a fim de sair'],
  'Mais suave': ['tá querendo', 'um pouco mais suave', 'bem mais suave'],
  'Mais intenso': ['tá querendo', 'um pouco mais intenso', 'bem mais intenso'],
};

const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Faixas do leitor de tela: até 20 e 80+ "bem"; 21-44 e 56-79 "um pouco"; 45-55 no meio. */
export function dito(w: WantItem, v: number): Dito {
  const lado = v > 55 ? 1 : v < 45 ? -1 : 0;
  if (!lado) return { verbo: '', obj: '', curto: 'No meio', forca: 0, lado };
  const forca = v >= 80 || v <= 20 ? 2 : 1;
  const polo = lado > 0 ? w.high : w.low;
  const nomeado = DITO[polo];
  if (nomeado) {
    const [verbo, pouco, bem] = nomeado;
    const obj = forca === 2 ? bem : pouco;
    return { verbo, obj, curto: maiuscula(obj), forca, lado };
  }
  const coisa = w.label.toLowerCase().replace(' / ', ' e ');
  const m = lado > 0 ? 'mais' : 'menos';
  return {
    verbo: lado > 0 ? 'tá querendo' : 'tá preferindo',
    obj: forca === 2 ? `bem ${m} ${coisa}` : `um pouco ${m} de ${coisa}`,
    curto: forca === 2 ? `Bem ${m}` : `Um pouco ${m}`,
    forca,
    lado,
  };
}

/** A mudança mais recente entre `quero` e, só com a parte íntima aberta, `intimo`. Sem hora, não conta. */
export function ultimaMudanca(changes: readonly ChangeStamp[], intimaAberta: boolean): string | null {
  let best: string | null = null;
  for (const c of changes) {
    if (!c.at || Number.isNaN(Date.parse(c.at))) continue;
    if (c.kind !== 'quero' && !(c.kind === 'intimo' && intimaAberta)) continue;
    if (!best || Date.parse(c.at) > Date.parse(best)) best = c.at;
  }
  return best;
}

const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const dois = (n: number) => String(n).padStart(2, '0');

/** "hoje, 10:12", "ontem, 21:40" ou "12/12, 21:40" (hora local). */
export function quandoMudou(at: string, agora: Date): { texto: string; hoje: boolean } {
  const d = new Date(at);
  const hora = `${dois(d.getHours())}:${dois(d.getMinutes())}`;
  const dias = Math.round((dia(agora) - dia(d)) / 86_400_000);
  if (dias <= 0) return { texto: `hoje, ${hora}`, hoje: true };
  if (dias === 1) return { texto: `ontem, ${hora}`, hoje: false };
  return { texto: `${dois(d.getDate())}/${dois(d.getMonth() + 1)}, ${hora}`, hoje: false };
}

const sufixo = (hoje: boolean) => (hoje ? ' hoje' : '');

function fraseDestaque(nome: string, tops: { w: WantItem; d: Dito }[], marcouTudo: boolean, hoje: boolean): Parte[] {
  const h = sufixo(hoje);
  if (!tops.length) return [{ texto: marcouTudo ? `${nome} deixou tudo no meio${h}.` : `O que ${nome} marcou${h} ficou no meio.` }];
  if (tops.length > 2) return [{ texto: `${nome} marcou várias coisas por igual${h}.` }];
  const [a, b] = tops.map((t) => t.d);
  const partes: Parte[] = [{ texto: `${nome} ${a.verbo} ` }, { texto: a.obj, forte: true }];
  if (b) partes.push({ texto: ` e ${b.verbo === a.verbo ? '' : b.verbo + ' '}` }, { texto: b.obj, forte: true });
  partes.push({ texto: `${h}.` });
  return partes;
}

/**
 * Monta o cartão. `valores` é o que a pessoa salvou (id → 0..100; id ausente = não marcou).
 * A parte íntima só entra com `intimaAberta`, e nunca no destaque. `hoje`: a última mudança é de hoje.
 */
export function montarCartao(nome: string, wants: readonly WantItem[], valores: Record<string, number>, intimaAberta: boolean, hoje = true): Cartao {
  const marcado = (w: WantItem) => valores[w.id] !== undefined;
  const basicos = wants.filter((w) => !w.intimate);
  const marcados = basicos.filter(marcado);
  const faltando = basicos.filter((w) => !marcado(w));
  const intimas = intimaAberta
    ? wants.filter((w) => w.intimate && marcado(w)).map((w) => linha(w, valores[w.id]))
    : [];
  const base = { vazio: false, frase: null, rotulo: null, aviso: false, lista: [], semPedido: null, intimas, faltam: faltando.length ? `Sem marcar hoje: ${faltando.map((w) => w.label).join(', ')}.` : null };
  if (!marcados.length) return { ...base, vazio: !intimas.length, faltam: intimas.length ? base.faltam : null };

  const fora = marcados.map((w) => ({ w, d: dito(w, valores[w.id]) })).filter((x) => x.d.lado !== 0);
  const maior = Math.max(0, ...fora.map((x) => Math.abs(valores[x.w.id] - 50)));
  const todos = fora.filter((x) => Math.abs(valores[x.w.id] - 50) === maior);
  // Empate de 3 ou mais: a frase não cita item e todos ficam na lista.
  const tops = todos.length > 2 ? [] : todos;
  const resto = marcados.filter((w) => !tops.some((t) => t.w === w));
  return {
    ...base,
    frase: fraseDestaque(nome, todos, !faltando.length, hoje),
    rotulo: tops.length ? (hoje ? 'O mais forte de hoje' : 'O mais forte') : null,
    aviso: hoje && tops.some((t) => valores[t.w.id] < 50),
    lista: todos.length ? resto.map((w) => linha(w, valores[w.id])) : [],
    semPedido: todos.length ? null : `${marcados.map((w) => w.label).join(', ')}: nada pedindo mais nem menos.`,
  };
}

function linha(w: WantItem, v: number): Linha {
  const d = dito(w, v);
  return { id: w.id, label: w.label, curto: d.curto, forca: d.forca };
}
