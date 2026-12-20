import { startEasterEgg } from './easter-egg';

it('F11 mostra o GitHub do autor uma vez só e não atrapalha a tela cheia', () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  startEasterEgg();
  expect(log.mock.calls[0][0]).toContain('https://github.com/vinidotruan');

  const f11 = () => new KeyboardEvent('keydown', { key: 'F11', cancelable: true });
  const first = f11();
  document.dispatchEvent(first);
  document.dispatchEvent(f11());
  expect(first.defaultPrevented).toBe(false);
  expect(document.querySelectorAll('#mm-ovo a[href="https://github.com/vinidotruan"]').length).toBe(1);
  document.getElementById('mm-ovo')?.remove();
  log.mockRestore();
});
