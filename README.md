# Video News

Notícias do YouTube escolhidas pela família, para assistir na TV **sem o
algoritmo do YouTube**: sem sugestões, sem "próximo vídeo", sem busca no
YouTube inteiro. Quem cuida (a filha, por exemplo) aprova os canais e define
filtros. Quem assiste (a mãe) só vê o que passou por eles, com letra grande
e navegação pelo controle remoto.

## Como funciona

- **Curadoria** (`/curadoria.html`, no celular ou no computador): entrar com
  e-mail e senha, aprovar canais, bloquear palavras, criar temas, ajustar
  prazos, adicionar vídeos avulsos e conferir o que está na TV.
- **Coleta automática**: a cada 30 minutos o servidor confere os canais
  aprovados e traz os vídeos novos (inclusive as lives, no ar e gravadas).
  Shorts nunca entram.
- **TV** (`/`): mostra as notícias dos últimos dias, as lives no ar primeiro.
  Filtros grandes: **Últimas**, **Ao vivo** (só quando há live), um por tema
  e **Canais**. O vídeo toca num player próprio, sem nenhum caminho para o
  YouTube; no fim, volta para a lista.

Tudo roda grátis na Cloudflare (Workers + banco D1), dentro dos limites do
plano gratuito, e usa a cota gratuita da YouTube Data API.

## O que é preciso

- **Node.js** 20 ou mais novo (https://nodejs.org).
- **Conta grátis na Cloudflare** (https://dash.cloudflare.com/sign-up).
- **Chave grátis da YouTube Data API v3**, criada numa conta Google:
  1. Entre em https://console.cloud.google.com/ e crie um projeto (qualquer nome).
  2. Em **APIs e serviços › Biblioteca**, ative **YouTube Data API v3**.
  3. Em **APIs e serviços › Credenciais**, clique em **Criar credenciais ›
     Chave de API**.
  4. Edite a chave: em **Restrições de API**, deixe só a **YouTube Data API
     v3**. **Não** use restrição de sites: o pedido sai do servidor, não do
     navegador.

O projeto não tem dependências: o `wrangler` (ferramenta da Cloudflare) roda
por `npx`, sem `npm install`.

## Rodar no computador

```
cp .dev.vars.exemplo .dev.vars
```

Preencha o `.dev.vars` (ele nunca vai para o git):

```
YOUTUBE_API_KEY=sua-chave
CODIGO_CADASTRO=um-codigo-qualquer-para-criar-a-conta
```

Depois:

```
npm run local
```

Abra o endereço que aparecer (http://localhost:8790):

1. Em `/curadoria.html`, clique em **Criar conta** e use o código do
   `.dev.vars`.
2. Em **Canais aprovados**, cole o link de um canal
   (`https://www.youtube.com/@nomedocanal`), escolha um tema padrão se
   quiser e clique em **Aprovar canal**. Os vídeos mais recentes chegam na
   hora.
3. Abra `/` em outra janela anônima: aparece um código. Digite o código em
   **TVs conectadas**, na curadoria.

No computador, as setas, o Enter e o Esc fazem o papel do controle remoto, e
a tecla F põe o vídeo em tela cheia.

Para rodar a coleta agendada na hora (no modo local ela não dispara sozinha):

```
curl "http://localhost:8790/__scheduled?cron=*/30+*+*+*+*"
```

Testes automáticos:

```
npm run testes
```

## Publicar na Cloudflare

Uma vez só:

```
npx wrangler@4 login
npx wrangler@4 d1 create videonews
```

O segundo comando mostra um `database_id`. Cole esse id no `wrangler.jsonc`,
no lugar de `00000000-0000-0000-0000-000000000000`. Depois:

```
npm run banco
npx wrangler@4 secret put YOUTUBE_API_KEY
npx wrangler@4 secret put CODIGO_CADASTRO
npm run publicar
```

O `publicar` mostra o endereço do site (algo como
`https://videonews.SEU-USUARIO.workers.dev`). Abra `/curadoria.html` nesse
endereço e crie a conta com o código de cadastro. Sem o `CODIGO_CADASTRO`,
ninguém consegue criar conta.

A cada mudança no código: `npm run publicar` (e `npm run banco` antes, se
houver um arquivo novo em `nuvem/migracoes/`). A coleta a cada 30 minutos
liga sozinha depois do primeiro `publicar` (Cron Trigger, no
`wrangler.jsonc`).

## Na TV

**A TV é uma LG (webOS). O modelo exato ainda será informado**: anote-o
em `tv-webos/LEIA-ME.md`, porque o ano do modelo define a versão do
navegador da TV (LGs de 2016–2017 não rodam o site sem adaptação).

- **LG (webOS):** a pasta `tv-webos/` é o app-casca, já preparado
  (`appinfo.json`, `index.html` e ícones). Troque `SEU-ENDERECO.workers.dev`
  no `index.html`, empacote com `ares-package` e instale com a TV em modo de
  desenvolvedor. Passo a passo e cuidados em `tv-webos/LEIA-ME.md`.

Outras opções, se a TV mudar:

- **Qualquer smart TV com navegador:** abra o endereço publicado no
  navegador da TV, anote o código e digite na curadoria. É o jeito mais
  rápido de começar. Em algumas TVs o navegador mostra barras e o vídeo não
  ocupa a tela toda.
- **Samsung (Tizen):** a pasta `tv-tizen/` é um app-casca que abre o site
  publicado dentro de um app de verdade (Voltar e as teclas de mídia
  funcionam). Antes de empacotar, troque `SEU-ENDERECO.workers.dev` no
  `config.xml` (dois lugares) e no `index.html`. Para instalar, use as
  ferramentas de linha de comando da Samsung (o Tizen Studio foi
  aposentado), com a TV em modo de desenvolvedor e um certificado Samsung
  com o DUID da TV. A instalação é feita uma vez: mudanças no site chegam
  sozinhas ao app.
- **Android TV / Google TV:** ainda não feito. O caminho é o mesmo: um
  app-casca (uma WebView simples) que abre o site publicado.

## Curadoria em detalhe

- **Canais aprovados**: os vídeos longos e as lives dos últimos dias entram
  sozinhos. Cada canal pode ter um **tema padrão** e **palavras bloqueadas só
  dele**. **Buscar vídeos novos agora** não espera os 30 minutos.
- **Palavras bloqueadas**: valem para o título de todos os vídeos. Maiúsculas
  e acentos não contam, e a palavra vale para o começo de outras
  (`assassin` pega `assassinato`). Expressões com espaço também valem.
- **Temas**: cada tema vira um botão na TV. O vídeo entra no **primeiro**
  tema, de cima para baixo, que tiver uma palavra no título; se nenhum tiver,
  fica no tema padrão do canal. **Usar temas sugeridos** traz Política,
  Economia, Saúde, Mundo, Tempo e Esporte, para ajustar.
- **Ajustes**: quantos dias um vídeo fica na TV (padrão 7, até 30) e a
  duração máxima (padrão 180 minutos; 0 = sem limite). Lives no ar não têm
  duração e nunca são barradas por isso.
- **Vídeo avulso**: qualquer vídeo, por link, com título e tema escolhidos.
  Não vence: fica até ser removido.
- **O que está na TV**: tudo o que aparece hoje, com **Esconder** para tirar
  um vídeo. Em **Escondidos pelo filtro** aparece o que foi barrado e por quê,
  com **Liberar mesmo assim** ou **Mostrar de novo**.
- **Backup**: exporta e importa as regras num arquivo JSON.

## Limites e custos

- **Cota do YouTube** (10.000 unidades por dia, grátis): cada canal custa 2
  unidades por coleta, mais 1 a cada 50 vídeos novos. Com 15 canais e coleta
  a cada 30 minutos, são cerca de 1.500 unidades por dia.
- **Plano grátis da Cloudflare**: cada coleta consulta até 20 canais. Com
  mais canais, os consultados há mais tempo vão primeiro e cada um é
  atualizado com menos frequência. O limite é de 100 canais por conta.
- Vídeos cujo dono proíbe a exibição fora do YouTube não entram.

## Privacidade

- O site não usa Google Fonts nem rastreadores: as fontes estão em
  `app/fonts/`.
- O player usa `youtube-nocookie.com`. Nenhum botão ou link leva ao YouTube.
- A senha fica guardada só como hash (PBKDF2). A chave do YouTube fica só no
  servidor.

## Licença

Código sob a licença MIT (arquivo `LICENSE`): pode usar, copiar, adaptar e
redistribuir, mantendo o aviso de copyright. As fontes em `app/fonts/` têm
licença própria (SIL Open Font License), descrita em `app/fonts/LICENCAS.txt`.
