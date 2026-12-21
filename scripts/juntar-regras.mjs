// Junta as regras do Moodômetro (sem mudar nada delas) com o bloco do Círculo (firestore.circulo.rules).
// Uso: node scripts/juntar-regras.mjs <firestore.rules do Moodômetro> [saída=firestore.rules] [--conferir]
// --conferir: falha se a saída já gravada não for igual ao que sairia agora.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const args = process.argv.slice(2);
const check = args.includes('--conferir');
const [mmPath, outPath = 'firestore.rules'] = args.filter((a) => a !== '--conferir');
if (!mmPath) {
  console.error('uso: node scripts/juntar-regras.mjs <firestore.rules do Moodômetro> [saída] [--conferir]');
  process.exit(1);
}
const mm = readFileSync(mmPath, 'utf8');
const block = readFileSync('firestore.circulo.rules', 'utf8');
if (mm.includes('match /apps/circulo')) throw new Error('as regras do Moodômetro já têm o bloco do Círculo');
if (!/rules_version = '2';/.test(mm)) throw new Error('regras do Moodômetro sem rules_version 2');
// O bloco entra antes das 2 últimas chaves (fim de "documents" e de "service").
const end = mm.trimEnd();
const close = end.lastIndexOf('\n  }\n}');
if (close < 0 || end.slice(close) !== '\n  }\n}') throw new Error('fim das regras do Moodômetro fora do formato esperado');
const sha = createHash('sha256').update(mm).digest('hex').slice(0, 12);
const out =
  `${end.slice(0, close)}\n\n    // ===== Círculo (gerado por scripts/juntar-regras.mjs; Moodômetro sha256 ${sha}) =====\n` +
  `${block.trimEnd()}\n    // ===== fim do Círculo =====\n  }\n}\n`;
// O que é do Moodômetro sai igual, byte a byte.
if (!out.startsWith(end.slice(0, close))) throw new Error('parte do Moodômetro mudou');
if (check) {
  const now = readFileSync(outPath, 'utf8');
  if (now !== out) {
    console.error(`FALHOU: ${outPath} está desatualizado (rode sem --conferir)`);
    process.exit(1);
  }
  console.log(`OK: ${outPath} em dia (Moodômetro ${sha})`);
} else {
  writeFileSync(outPath, out);
  console.log(`OK: ${outPath} (Moodômetro ${sha} + Círculo)`);
}
