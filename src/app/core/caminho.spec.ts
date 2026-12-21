import { describe, expect, it } from 'vitest';
import { noBanco, rel } from './caminho';

describe('caminho', () => {
  it('troca mural, passing e asks no banco e volta no rel', () => {
    expect(noBanco('connections/a_b/mural/p1')).toBe('connections/a_b/recados/p1');
    expect(noBanco('connections/a_b/friendship/wall/mural/p1')).toBe('connections/a_b/friendship/wall/recados/p1');
    expect(noBanco('connections/a_b/passing/x')).toBe('connections/a_b/fotosACaminho/x');
    expect(noBanco('connections/a_b/asks/d')).toBe('connections/a_b/pedidosFoto/d');
    expect(rel('apps/circulo/connections/a_b/recados/p1')).toBe('connections/a_b/mural/p1');
    expect(rel('apps/circulo/connections/a_b/pedidosFoto/d')).toBe('connections/a_b/asks/d');
  });
  it('não troca id de documento nem o resto', () => {
    expect(noBanco('users/mural/habits/asks')).toBe('users/mural/habits/asks');
    expect(rel('apps/circulo/users/u1')).toBe('users/u1');
  });
});
