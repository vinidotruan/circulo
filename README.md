# Círculo

Hábitos em poucos toques, sozinho ou em dupla. PWA em Angular 22, Firebase (Firestore) e cifra de ponta a ponta (libsodium): o servidor só guarda dado cifrado.

> Fase 1 (20/12/2026): só roda no emulador local `demo-circulo`. O build falha se o projeto não for `demo-` ou se o emulador estiver desligado (`scripts/build-seguro.sh` e `onlyEmulator()` em `src/app/core/config.ts`). Nada publicado.

## Rodar no emulador
```sh
npm install
npm run emulators          # Auth 9199, Firestore 8181 (projeto demo-circulo)
npm run seed:emulators     # contas demo: mari.demo, ana.demo, pedro.demo, caio.demo
npm run start:emulators -- --port 4310
```

## Testes
```sh
npm test -- --watch=false  # unidade
npm run test:rules         # regras do Firestore (emulador)
npm run build              # build com trava (demo-circulo, sem nada de outro projeto)
```

## Pastas
- `src/app/pages`: Hábitos, Pessoas, Adicionar, Perfil, entrar, chave, convite, excluir conta.
- `firestore.rules` e `tests/`: regras e testes delas.
- `landing/`: página estática de apresentação (sem script).
