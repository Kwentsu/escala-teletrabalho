# Escala TTT no Fabric: notas para assistentes de IA

Leia antes: [README.md](README.md) (instalação, permissões, publicação) e [AGENTS.md](AGENTS.md)
(regras do template Rayfin: packs, validação, deploy).

## Ferramentas

- O projeto usa **bun**: `bun install`, `bun run <script>`, `bunx rayfin <comando>`. Onde o
  AGENTS.md ou as skills em `.agents/` mandarem usar `npm run`/`npx`, use `bun run`/`bunx`.
- `bun run pack:add -- <pack>` instala dependências com npm por dentro: rode com `--no-install`
  e depois `bun install`.
- Node.js 22.13+ também é necessário: o CLI do Rayfin roda no Node.

## Arquitetura

- `packages/data/src/entidades.ts`: as tabelas. Ids são UUID e datas são texto `AAAA-MM-DD`.
  `id_antigo` e `ordem` vêm da primeira versão do app (Postgres) e ficam vazios em instalações novas;
  `ordem` ainda desempata eventos sobrepostos. No SQL, as tabelas se chamam `Servidors`,
  `TipoEventos`, `Eventos`, `Alocacaos`, `Configuracaos`, `PropostaEscalas` e `PropostaAlocacaos`.
- `packages/frontend/src/legado/`: `api.js` tem as regras de negócio no formato das rotas
  `/api/...` da primeira versão (Next.js), rodando no navegador; `calculador.js` calcula a grade e
  a proposta; `semestres.js` e `diretorias.js` tratam as configurações. As páginas
  (`src/paginas/*.jsx`) chamam `apiFetch('/api/...')`.
- `packages/frontend/src/lib/banco-rayfin.ts` liga tudo às tabelas do Fabric, com paginação.
  **A lista `CAMPOS` tem de ter exatamente os campos de `entidades.ts`**, e o teste
  `banco-rayfin.spec.ts` confere isso. Ao criar uma coluna, atualize os dois e o tipo em
  `packages/shared/src/index.ts`.
- Os testes (`bun run test`) rodam sobre um banco em memória (`src/legado/banco-memoria.js`). A ordem
  de nomes segue a collation "C" do Postgres antigo (`compararTexto`): não troque por `localeCompare`.

## Configuração inicial e administradores

- Enquanto a configuração `configurado_em` não existe, `App.tsx` mostra `PrimeiroAcesso.jsx`.
  `POST /api/setup` cria os 12 tipos de evento padrão, grava `limite_ttt`, `diretorias` e
  `semestre_inicio` e cadastra quem configurou com `papel = 'admin'`. Ela pode ser refeita se
  falhar no meio e marca `configurado_em` por último.
- Administrador nas telas: coluna `papel = 'admin'` no cadastro **ou** email em
  `packages/shared/src/admins.ts`. A API não deixa ficar sem administrador ativo.
- Regras do servidor (`entidades.ts`): com `ADMIN_EMAILS` vazia, gravar é liberado para quem entra
  no app; com a lista preenchida, só esses emails gravam (eventos e alocações também pelo dono da
  linha). O teste `regras-acesso.spec.ts` confere os dois modos.
- **Limitação conhecida:** chamando a API direto, um usuário comum consegue gravar a própria
  alocação TTT já como "confirmado". A tela sempre grava como pendente. Fechar isso exige dynamic
  claims ou functions, ainda em preview.

## Fluxo de trabalho

1. `bun install`.
2. `bun run typecheck`, depois `bun run test`, depois `bun run build`, em série.
3. Para publicar: `bunx rayfin up --dry-run`, confirmação de quem administra o app, `bunx rayfin up`.
   Nunca use `--force` ou `--allow-takeover` sem a pessoa pedir. Mudança de esquema só via
   `entidades.ts` + `rayfin up`.
4. O banco SQL do item serve para leitura e conferência. Gravações passam pelo app, para as regras
   de acesso valerem.
