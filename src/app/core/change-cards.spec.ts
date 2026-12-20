import { changeCards, Person } from './data.service';

const person = (theirFacts: Record<string, string>, changed: string[]) =>
  ({ id: 'lu', relation: 'namoro', theirWants: {}, theirFacts, changes: [{ kind: 'coisinhas', at: '2026-12-17T00:00:00Z', changed }] }) as unknown as Person;
const text = (p: Person) => changeCards(p).map((c) => c.item.text);

it('o aviso da música não mostra o endereço do Spotify, e texto comum continua igual', () => {
  const url = 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC';
  expect(text(person({ musica: url }, ['musica']))).toEqual(['Música: uma no Spotify, abre pra ouvir']);
  expect(text(person({ musica: 'Evidências' }, ['musica']))).toEqual(['Música: Evidências']);
  expect(text(person({ musica: url, serie: 'Dark' }, ['musica', 'serie']))).toEqual(['Série, Música']);
});
