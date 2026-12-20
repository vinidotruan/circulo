// Monta landing/privacidade.html com o <head>, o cabeçalho e o rodapé da landing (mesmo CSS, mesmo tema).
// Rode de novo sempre que o Design mudar a landing: node scripts/gerar-privacidade.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const base = readFileSync('landing/index.html', 'utf8');
const corpo = readFileSync('landing/privacidade.conteudo.html', 'utf8');
const head = base.slice(0, base.indexOf('</style>'))
  .replace(/<title>[^<]*<\/title>/, '<title>Privacidade · Círculo</title>')
  .replace(/<meta name="description"[^>]*>/, '<meta name="description" content="O que o Círculo guarda, o que fica cifrado e como excluir a conta.">');
const extra = `
/* Página de privacidade (classe própria: a landing já usa .priv na seção de privacidade) */
.doc-priv{max-width:720px;padding-top:24px;padding-bottom:64px}
.doc-priv h1{font-size:clamp(1.9rem,5vw,2.6rem);margin-bottom:12px}
.doc-priv h2{font-size:1.25rem;margin:40px 0 12px}
.doc-priv .lead{font-size:1.125rem;color:var(--text)}
.doc-priv .nota{margin-top:8px;color:var(--muted);font-size:.875rem}
.doc-priv p,.doc-priv li{color:var(--muted)}
.doc-priv ul{margin:0;padding-left:1.2em;display:grid;gap:8px}
`;
const start = base.indexOf('</style>');
const header = base.slice(base.indexOf('<body>'), base.indexOf('</header>') + '</header>'.length);
const footer = base.slice(base.indexOf('<footer>'));
writeFileSync('landing/privacidade.html', head + extra + base.slice(start, base.indexOf('<body>')) + header + '\n\n' + corpo + '\n' + footer);
console.log('ok: landing/privacidade.html');
