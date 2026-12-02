# Escala de Teletrabalho Total (TTT) no Microsoft Fabric

App para organizar a escala semanal de teletrabalho total de uma unidade. Ele roda como
**Fabric App**: fica publicado no workspace da sua unidade, e as pessoas entram com a conta
Microsoft do órgão, sem senha própria.

O repositório vem sem nenhum dado: não tem servidores, escala nem endereços de outra unidade.
Na primeira vez que o app é aberto, ele pede uma **configuração inicial**, e quem a faz vira
administrador da escala.

## O que o app faz

- **Escala**: grade por semestre com a situação de cada servidor em cada semana (TTT, parcial,
  substituição, afastamentos) e as vagas de TTT usadas em cada semana.
- **Intenções de TTT**: cada servidor marca as semanas em que quer TTT. A marcação entra como
  pendente, e um administrador confirma ou nega com motivo, com sugestão de quem tem prioridade.
- **Proposta de escala**: distribui as vagas de um período pelo % de TTT acumulado de cada um,
  respeitando exceções, afastamentos e prioridades. A proposta aplicada pode ser desfeita.
- **Eventos**: férias, licenças, recesso, portarias e outros afastamentos, lançados pelo
  administrador ou pelo próprio servidor.
- **Configurações**: diretorias da unidade, vagas de TTT por semana, % mínimo para prioritários,
  calendário de semestres e tipos de evento.

## Antes de começar

| Você precisa de | Para quê |
| --- | --- |
| Um **workspace no Microsoft Fabric** com capacidade (paga ou de avaliação), em que você seja **Administrador** ou **Colaborador** | É onde o app é publicado. Se não tiver, peça à área de TI ou ao administrador do Fabric do órgão |
| [**Node.js 22.13** ou mais novo](https://nodejs.org/) | O CLI do Fabric (Rayfin) roda no Node |
| [**Bun 1.3** ou mais novo](https://bun.sh/) | Instala as dependências e roda os scripts do projeto |
| [**Git**](https://git-scm.com/) | Para clonar o repositório |

Para conferir as versões instaladas: `node --version`, `bun --version` e `git --version`.

## Instalação, passo a passo

### 1. Baixe o projeto e instale as dependências

```bash
git clone https://github.com/Kwentsu/escala-teletrabalho.git
cd escala-teletrabalho
bun install
```

### 2. Entre com a sua conta Microsoft

```bash
bunx rayfin login
```

O navegador abre para você escolher a conta do órgão, a mesma que você usa no Fabric.

### 3. Publique o app no Fabric

```bash
bunx rayfin up
```

Na primeira vez, o CLI pergunta onde publicar. Escolha **Select existing workspace** e depois o
workspace da sua unidade. O workspace precisa ter capacidade do Fabric; se não tiver, a publicação
para com um aviso (veja [Problemas comuns](#problemas-comuns)).

Ao final, aparecem o **endereço do app** (algo como `https://…webapp.fabricapps.net`) e o link do
item no portal do Fabric. Guarde os dois. O app também aparece no workspace como um item
chamado `teletrabalho`. Para outro nome, publique com `bunx rayfin up --item-name escala-ttt`.

> O CLI anota em `rayfin/.deployments.json` onde o app foi publicado. Esse arquivo fica fora do
> git, e as próximas publicações vão para o mesmo lugar.

### 4. Faça a configuração inicial e vire administrador

Abra o endereço do app **antes de compartilhá-lo com a equipe** (se aparecer o botão
**Entrar com a conta Microsoft**, clique nele). Aparece a tela **Configuração inicial da escala**,
onde você informa:

- seu nome;
- as **diretorias da unidade**, separadas por vírgula (por exemplo `GAB, D1, D2, D3`), em siglas de
  até 10 caracteres;
- a sua diretoria;
- quantas **vagas de TTT** a unidade tem por semana;
- se você também participa do rodízio.

Ao concluir, o app cria os tipos de evento padrão, guarda essas configurações e cadastra você
como **administrador**.

### 5. Cadastre os servidores da unidade

Em **Servidores**, cadastre cada pessoa com nome, diretoria e **o email da conta Microsoft dela**.
É pelo email que o app reconhece quem entrou, então ele precisa ser exatamente o da conta.

Depois, em **Editar**, ajuste o que for preciso: título, quem fica fora do rodízio (estágio
probatório, função gerencial etc.), exceções (FC, mãe/pai de recém-nascido) e prioridades.
Para ter mais administradores, marque **Administrador da escala** na edição da pessoa.

### 6. Confira as configurações

Em **Configurações**, confira o calendário de semestres (ele já vem com o padrão de 2026 e 2027,
e o botão "Adicionar" acrescenta os anos seguintes), o % mínimo de TTT dos prioritários e a data
a partir da qual o % de TTT é contado (vem preenchida com o início do semestre atual).

### 7. Compartilhe com a equipe

No portal do Fabric, abra o item do app, clique em **Compartilhar** e dê às pessoas a permissão
**Run and interact** (executar). Os membros do workspace já têm essa permissão. Mande o endereço
do app para a equipe.

Quem entrar sem estar cadastrado vê o aviso "Você ainda não está na escala". É só cadastrar a
pessoa em Servidores com o email da conta dela.

## Quem pode fazer o quê

Só entra no app quem tem acesso ao item no Fabric (passo 7). Dentro do app:

- **Todos** veem a escala, marcam as próprias intenções de TTT e lançam os próprios eventos.
- **Administradores** cadastram servidores, confirmam ou negam intenções, geram e aplicam
  propostas e mudam as configurações. A escala sempre fica com pelo menos um administrador ativo:
  o app não deixa tirar o último.

### Reforço opcional: administradores garantidos pelo servidor

No modo padrão, quem é administrador é controlado pelas telas do app. Alguém com conhecimento
técnico e acesso ao app conseguiria gravar dados chamando a API do Fabric diretamente. Para a
maioria das unidades, em que só a equipe tem acesso, isso basta.

Se quiser que o próprio Fabric recuse gravações de quem não é administrador:

1. Edite `packages/shared/src/admins.ts` e coloque os emails dos administradores, em minúsculas:

   ```ts
   export const ADMIN_EMAILS: readonly string[] = ['nome.sobrenome@orgao.gov.br'];
   ```

2. Publique de novo com `bunx rayfin up`.

A partir daí, só esses emails gravam servidores, configurações, tipos de evento e propostas.
Os demais gravam apenas os próprios eventos e alocações. Mantenha a lista igual às pessoas
marcadas como administradoras em Servidores. Quem estiver marcado como administrador nas telas
e não estiver na lista recebe erro ao salvar.

Há uma limitação conhecida, nos dois modos: chamando a API diretamente, um servidor consegue
gravar a própria intenção de TTT já como confirmada. A tela sempre grava como pendente.

## Publicar mudanças depois

```bash
bun run typecheck
bun run test
bun run build
bunx rayfin up --dry-run   # mostra o que vai mudar, sem publicar
bunx rayfin up
```

Os dados ficam no banco SQL do item no Fabric e não se perdem ao publicar uma nova versão. Mudanças
nas tabelas são feitas em `packages/data/src/entidades.ts` e aplicadas pelo `rayfin up`.

Para desenvolver com o app aberto no seu computador, use `bun run dev`, que abre em
`http://localhost:5173`. Ele usa um backend no Fabric (cria um ou reaproveita um existente).
Confira qual na saída do comando antes de gravar dados de teste.

## Problemas comuns

| Sintoma | O que fazer |
| --- | --- |
| `rayfin up` reclama de permissão | Você precisa ser Administrador ou Colaborador do workspace |
| `rayfin up` pede capacidade | O workspace não tem capacidade do Fabric. Aceite a de avaliação ou peça uma à TI |
| "Você ainda não está na escala" | O email cadastrado em Servidores é diferente do email da conta Microsoft da pessoa |
| Um colega não consegue abrir o app | Compartilhe o item com ele com a permissão Run and interact |
| Outra pessoa fez a configuração inicial antes de você | Ela já é administradora: peça para marcar você como administrador em Servidores |
| Ninguém mais consegue administrar | Coloque o seu email em `admins.ts` (reforço opcional, acima) e publique de novo. Você volta a ser administrador e pode marcar outras pessoas |

## Estrutura do projeto

```text
packages/
  data/src/entidades.ts     tabelas e regras de acesso no Fabric
  shared/src/admins.ts      lista opcional de administradores (reforço no servidor)
  frontend/src/
    paginas/                telas: Escala, Servidores, Eventos, Configurações, Perfil, Primeiro acesso
    legado/api.js           regras de negócio, no formato das rotas /api/... da primeira versão do app
    legado/calculador.js    cálculo da grade, do % de TTT e da proposta de escala
rayfin/rayfin.yml           serviços do Fabric App (login, banco, hospedagem)
```

`AGENTS.md` e `.agents/skills/` vêm do template do Rayfin, da Microsoft, e orientam assistentes
de IA a estender o app. Neste projeto, onde eles mandam usar `npm`, use `bun`.

## Licença

O projeto foi criado a partir do template de Fabric Apps da Microsoft, distribuído sob a licença MIT
(arquivo `LICENSE`).
