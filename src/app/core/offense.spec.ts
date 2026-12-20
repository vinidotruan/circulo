import { isOffensive, OffenseError, refuseOffense, sendProblem } from './offense';

describe('filtro de ofensas', () => {
  it.each([
    'vou te matar', 'Vou te MATAR!!!', 'vai se matar', 'se mata', 'seu macaco', 's3u m4c4co', 'seu macaaaaco', 'traveco',
    'k.y.s', 'kill yourself', "I'll kill you", 'nigger', 'pornografia infantil', 'preta imunda', 'viado nojento',
  ])('barra "%s"', (t) => expect(isOffensive(t)).toBe(true));

  it.each([
    '', 'te amo', 'vou te matar de saudade', 'vou te matar de rir', 'porra, que saudade', 'que merda de dia', 'minha preta linda',
    'vi um macaco no zoológico', 'ele se matava de rir', 'se matar de trabalhar', 'meu viado favorito', 'saí às 17h30', 'nota 10 pra você',
    'a b c', 'quero conversar sobre a viagem', 'minha nega', 'kysses', 'comprei 3 pães e 1 café', 'Niger é um país',
  ])('deixa passar "%s"', (t) => expect(isOffensive(t)).toBe(false));

  it('recusa quando qualquer um dos textos ofende, com frase pronta pra tela', () => {
    expect(() => refuseOffense('oi', 'tudo bem')).not.toThrow();
    expect(() => refuseOffense('oi', 'vai se matar')).toThrow(OffenseError);
    expect(sendProblem(new OffenseError(), 'Falhou')).toContain('ofensa');
    expect(sendProblem(new Error('x'), 'Falhou')).toBe('Falhou');
  });
});
