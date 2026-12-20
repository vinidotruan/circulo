import { Capacitor } from '@capacitor/core';

const GITHUB = 'https://github.com/vinidotruan';
const SHOW_MS = 10_000;

/**
 * Easter egg pra quem é dev: um recado no console (F12) e um aviso ao apertar F11, os dois com o GitHub do autor.
 * O F11 continua fazendo tela cheia. A página em site/ tem o mesmo, em ovo.js: mudou aqui, muda lá.
 */
export function startEasterEgg(doc: Document = document): void {
  if (Capacitor.isNativePlatform()) return;
  console.log(
    `%c  ●   ●\n  ╰───╯  %cOi, dev! Achou o Círculo por dentro.\n%cMe acha no GitHub: ${GITHUB}`,
    'color:#2f5bd3;font:700 20px/1.2 monospace',
    'color:#2f5bd3;font:700 16px sans-serif',
    'font:14px sans-serif',
  );
  doc.addEventListener('keydown', (e) => {
    if (e.key === 'F11' && !e.repeat) showEgg(doc);
  });
}

function showEgg(doc: Document): void {
  if (doc.getElementById('mm-ovo')) return;
  const box = doc.createElement('div');
  box.id = 'mm-ovo';
  box.setAttribute('role', 'status');
  box.style.cssText =
    'position:fixed;z-index:30;left:50%;top:calc(16px + env(safe-area-inset-top));transform:translateX(-50%);' +
    'width:max-content;max-width:calc(100vw - 32px);box-sizing:border-box;padding:12px 20px;border-radius:22px;' +
    'background:var(--mm-text);color:var(--mm-bg);font:700 14px/1.5 var(--mm-font-body);text-align:center';
  const link = doc.createElement('a');
  link.href = GITHUB;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = 'github.com/vinidotruan';
  link.style.color = 'inherit';
  box.append('Oi, dev! Achou o easter egg. Me acha no GitHub: ', link);
  doc.body.append(box);
  setTimeout(() => box.remove(), SHOW_MS);
}
