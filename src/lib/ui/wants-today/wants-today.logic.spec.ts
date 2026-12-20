import { dito, montarCartao, quandoMudou, ultimaMudanca, WantItem } from './wants-today.logic';

const NAMORO: WantItem[] = [
  { id: 'carinho', label: 'Carinho', low: 'Menos', high: 'Mais' },
  { id: 'atencao', label: 'Atenção / conversa', low: 'Quero espaço', high: 'Quero grude' },
  { id: 'comida', label: 'Comida', low: 'Menos', high: 'Mais' },
  { id: 'sexo', label: 'Sexo', low: 'Menos', high: 'Mais', intimate: true },
  { id: 'intensidade', label: 'Intensidade', low: 'Mais suave', high: 'Mais intenso', intimate: true },
];
const [carinho, atencao] = NAMORO;
const texto = (c: ReturnType<typeof montarCartao>) => c.frase?.map((p) => p.texto).join('');

describe('frases do cartão', () => {
  it('faixas: até 20 e 80+ "bem"; 21-44 e 56-79 "um pouco"; 45-55 no meio', () => {
    expect([20, 80].map((v) => dito(carinho, v).forca)).toEqual([2, 2]);
    expect([21, 44, 56, 79].map((v) => dito(carinho, v).forca)).toEqual([1, 1, 1, 1]);
    expect([45, 50, 55].map((v) => dito(carinho, v).curto)).toEqual(['No meio', 'No meio', 'No meio']);
    expect(dito(carinho, 80).curto).toBe('Bem mais');
    expect(dito(carinho, 30).curto).toBe('Um pouco menos');
  });

  it('cada ponta com nome tem a sua frase', () => {
    expect(dito(atencao, 90).obj).toBe('bastante grude');
    expect(dito(atencao, 70).obj).toBe('um pouco de grude');
    expect(dito(atencao, 10).obj).toBe('bastante espaço');
    expect(dito(atencao, 30).obj).toBe('um pouco de espaço');
    const intensidade = NAMORO[4];
    expect(dito(intensidade, 90).obj).toBe('bem mais intenso');
    expect(dito(intensidade, 10).obj).toBe('bem mais suave');
    expect(dito({ id: 'p', label: 'Presente / mimo', low: 'Nada', high: 'Me mima' }, 10).obj).toBe('sem vontade de presente');
    expect(dito({ id: 'r', label: 'Rolê / comida', low: 'Ficar em casa', high: 'Bora sair' }, 90).obj).toBe('bem a fim de sair');
    expect(dito({ id: 'c', label: 'Carinho / apoio', low: 'Menos', high: 'Mais' }, 10).obj).toBe('bem menos carinho e apoio');
  });

  it('um destaque: o mais longe do meio, o resto na lista', () => {
    const c = montarCartao('Dany', NAMORO, { carinho: 90, atencao: 75, comida: 50 }, false);
    expect(texto(c)).toBe('Dany tá querendo bem mais carinho hoje.');
    expect(c.frase?.filter((p) => p.forte).map((p) => p.texto)).toEqual(['bem mais carinho']);
    expect(c.rotulo).toBe('O mais forte de hoje');
    expect(c.lista.map((l) => l.curto)).toEqual(['Um pouco de grude', 'No meio']);
    expect(c.aviso).toBe(false);
  });

  it('empate de 2: os dois na frase, na ordem da lista, e fora da lista', () => {
    const c = montarCartao('Dany', NAMORO, { carinho: 90, atencao: 10, comida: 50 }, false);
    expect(texto(c)).toBe('Dany tá querendo bem mais carinho e bastante espaço hoje.');
    expect(c.lista.map((l) => l.id)).toEqual(['comida']);
    expect(c.aviso).toBe(true);
  });

  it('empate de 3: sem item na frase, sem rótulo, todos na lista', () => {
    const c = montarCartao('Dany', NAMORO, { carinho: 80, atencao: 80, comida: 80 }, false);
    expect(texto(c)).toBe('Dany marcou várias coisas por igual hoje.');
    expect(c.rotulo).toBeNull();
    expect(c.lista).toHaveLength(3);
    expect(c.aviso).toBe(false);
  });

  it('item íntimo mais forte fica fora do destaque, sem aviso', () => {
    const c = montarCartao('Dany', NAMORO, { carinho: 60, sexo: 95, intensidade: 10 }, true);
    expect(texto(c)).toBe('Dany tá querendo um pouco mais de carinho hoje.');
    expect(c.intimas.map((l) => l.id)).toEqual(['sexo', 'intensidade']);
    expect(c.lista.map((l) => l.id)).toEqual([]);
  });

  it('parte íntima fechada pra quem não pode ver: não sai nada dela', () => {
    const c = montarCartao('Dany', NAMORO, { carinho: 60, sexo: 95 }, false);
    expect(c.intimas).toEqual([]);
  });

  it('o que falta vira uma linha só', () => {
    const c = montarCartao('Dany', NAMORO, { carinho: 90, comida: 50 }, false);
    expect(c.faltam).toBe('Sem marcar hoje: Atenção / conversa.');
    expect(c.lista.map((l) => l.id)).toEqual(['comida']);
    expect(montarCartao('Dany', NAMORO, { carinho: 90 }, false).faltam).toBe('Sem marcar hoje: Atenção / conversa, Comida.');
  });

  it('tudo marcado e tudo no meio', () => {
    const c = montarCartao('Dany', NAMORO, { carinho: 50, atencao: 45, comida: 55 }, false);
    expect(texto(c)).toBe('Dany deixou tudo no meio hoje.');
    expect(c.rotulo).toBeNull();
    expect(c.semPedido).toBe('Carinho, Atenção / conversa, Comida: nada pedindo mais nem menos.');
    expect(c.lista).toEqual([]);
  });

  it('parte marcada e no meio', () => {
    const c = montarCartao('Dany', NAMORO, { carinho: 50 }, false);
    expect(texto(c)).toBe('O que Dany marcou hoje ficou no meio.');
    expect(c.faltam).toBe('Sem marcar hoje: Atenção / conversa, Comida.');
  });

  it('para menos: avisa que vale pra hoje', () => {
    const c = montarCartao('Dany', NAMORO, { carinho: 10 }, false);
    expect(texto(c)).toBe('Dany tá preferindo bem menos carinho hoje.');
    expect(c.aviso).toBe(true);
  });

  it('última mudança de outro dia: sem "hoje" na frase, rótulo curto e sem aviso', () => {
    const c = montarCartao('Dany', NAMORO, { carinho: 10 }, false, false);
    expect(texto(c)).toBe('Dany tá preferindo bem menos carinho.');
    expect(c.rotulo).toBe('O mais forte');
    expect(c.aviso).toBe(false);
    expect(texto(montarCartao('Dany', NAMORO, { carinho: 50 }, false, false))).toBe('O que Dany marcou ficou no meio.');
    expect(texto(montarCartao('Dany', NAMORO, { carinho: 80, atencao: 80, comida: 80 }, false, false))).toBe('Dany marcou várias coisas por igual.');
  });

  it('nada salvo: vazio; só íntimo fechado também', () => {
    expect(montarCartao('Dany', NAMORO, {}, true).vazio).toBe(true);
    expect(montarCartao('Dany', NAMORO, { sexo: 90 }, false).vazio).toBe(true);
    const so = montarCartao('Dany', NAMORO, { sexo: 90 }, true);
    expect(so.vazio).toBe(false);
    expect(so.frase).toBeNull();
  });
});

describe('quando mudou', () => {
  const agora = new Date(2026, 11, 17, 12, 0);
  const em = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).toISOString();

  it('hoje, ontem e data curta', () => {
    expect(quandoMudou(em(17, 10, 12), agora)).toEqual({ texto: 'hoje, 10:12', hoje: true });
    expect(quandoMudou(em(16, 21, 40), agora)).toEqual({ texto: 'ontem, 21:40', hoje: false });
    expect(quandoMudou(em(12, 9, 5), agora)).toEqual({ texto: '12/12, 09:05', hoje: false });
  });

  it('pega a mais recente entre quero e, só com a parte íntima aberta, intimo', () => {
    const ch = [{ kind: 'quero', at: em(17, 9, 0) }, { kind: 'intimo', at: em(17, 10, 0) }, { kind: 'coisinhas', at: em(17, 11, 0) }];
    expect(ultimaMudanca(ch, true)).toBe(em(17, 10, 0));
    expect(ultimaMudanca(ch, false)).toBe(em(17, 9, 0));
  });

  it('sem hora, sem linha', () => {
    expect(ultimaMudanca([{ kind: 'quero', at: null }], true)).toBeNull();
    expect(ultimaMudanca([], true)).toBeNull();
  });
});
