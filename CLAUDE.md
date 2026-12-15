# Video News

Notícias do YouTube com curadoria da família, para uma pessoa idosa assistir
na TV sem o algoritmo do YouTube. Quem cuida (a "curadoria") aprova canais,
bloqueia palavras e organiza temas. Quem assiste só vê o que passou pelos
filtros. Responda em português (pt-BR).

Sem build e sem dependências: HTML, CSS e JavaScript puros no navegador, e um
Worker da Cloudflare com banco D1. O `wrangler` roda por `npx wrangler@4`.

## Estrutura

| Caminho | O que é |
|---|---|
| `app/index.html` + `js/inicio.js` | Tela da TV: filtros (Últimas, Ao vivo, temas, Canais), grade de cartões, pareamento por código. |
| `app/curadoria.html` + `js/curadoria.js` | Curadoria (login): canais, palavras bloqueadas, temas, ajustes, vídeos avulsos, "O que está na TV", TVs, backup e senha. |
| `app/js/noticias.js` | **Regras do que aparece**: junta as regras e os vídeos coletados, filtra, dá o tema, ordena e formata datas. Roda no Node (testes). |
| `app/js/catalogo.js` | **Único** ponto de leitura e escrita das regras da curadoria (cópia no `localStorage`; formato no comentário do topo). |
| `app/js/nuvem.js` | Conversa com o servidor: sessão, envio das regras (com conflito de versão), notícias, coleta manual, pareamento. |
| `app/js/player.js` | Player sem algoritmo (ver regras). |
| `app/js/navegacao.js` | Controle remoto: setas, OK, Voltar, teclas de mídia. |
| `app/js/youtube.js` | ID de qualquer link, miniatura, título via oEmbed, link de canal. Roda no Node. |
| `app/js/canal.js` | Acha o canal pelo link (via `/api/youtube/`, com a chave do servidor). |
| `nuvem/worker.js` | Worker: serve `app/`, API `/api/*` e o `scheduled` (coleta agendada). |
| `nuvem/coleta.js` | Coleta dos vídeos novos dos canais aprovados (ver abaixo). |
| `nuvem/senha.js` | PBKDF2 (100 mil iterações, o máximo do Worker), tokens e código da TV. |
| `nuvem/migracoes/` | Tabelas do D1. Mudança de banco = arquivo novo, nunca editar um já aplicado. |
| `wrangler.jsonc` | Configuração da Cloudflare: D1 (`database_id` a preencher) e Cron Trigger de 30 min. |
| `tv-webos/` | App-casca da TV LG (webOS), a TV de destino. Modelo exato a informar. Endereço a preencher. |
| `tv-tizen/` | App-casca da TV Samsung (abre o site publicado). Endereço a preencher. |
| `testes/` | `npm run testes` (`node --test "testes/*.test.*"`). |

## Como os vídeos chegam à TV

1. **Coleta** (`nuvem/coleta.js`), a cada 30 min pelo Cron Trigger e no botão
   "Buscar vídeos novos agora" (no máximo uma por minuto por conta):
   - para cada canal aprovado, lê duas listas automáticas do YouTube:
     `UULF` + id (vídeos longos, **sem Shorts e sem lives**) e `UULV` + id
     (lives, no ar e gravadas). As duas não têm vídeo em comum (conferido
     em canais de notícia em 2026-12-14). Shorts (`UUSH`) nunca entram;
   - só consulta em detalhe (`videos.list`) os vídeos que ainda não estão
     no banco e as lives que estavam no ar;
   - live só agendada (`upcoming`) não é guardada; vídeo privado ou que não
     pode tocar fora do YouTube fica com `situacao = 'bloqueado'`;
   - guarda em `videos_canal`, compartilhada entre as contas (o mesmo canal é
     consultado uma vez só). Limpa o que passou de 35 dias e os canais que
     ninguém aprova mais.
2. **Leitura**: `GET /api/noticias` devolve os vídeos `ok` dos canais da conta
   nos últimos `ajustes.dias` (mais as lives no ar), com uma `marca`. A TV
   manda a marca que tem (`?marca=`) e, se nada mudou, recebe
   `{ igual: true }`.
3. **Filtros no aparelho** (`noticias.js`, testado): palavras bloqueadas
   (gerais e do canal, só no título), duração máxima, escondidos, liberados,
   tema por palavra. Ficam no aparelho para que uma regra nova valha na hora
   para tudo o que já foi coletado.

**Limites do plano grátis da Cloudflare** (por execução): 50 pedidos externos
e 50 consultas ao banco. Por isso cada coleta consulta no máximo 20 canais
(`LIMITE_CANAIS`, os consultados há mais tempo primeiro) e grava tudo com
poucas consultas (`json_each`). Não troque por um INSERT por vídeo.

## Regras técnicas (aprendidas com o projeto que deu origem a este)

- **Compatibilidade com TV:** TVs Tizen antigas rodam Chromium 56 a 69. Nada
  de módulos ES no app, `?.`, `??`, `aspect-ratio`, `:focus-visible`, `gap`
  em flex, `inset` nem CSS grid (Chromium 57+). Scripts em `<script>` comuns,
  cada um publica em `window.VN`.
- **TVs antigas não mandam cookie no `fetch` sem `credentials: 'same-origin'`**:
  sempre passe essa opção.
- **Sem algoritmo no player:** API oficial IFrame Player em
  `youtube-nocookie.com`, `controls=0`, `rel=0`, iframe com
  `pointer-events:none` e `tabindex=-1`. Pausa, carregamento, erro e fim são
  cobertos por tela própria; no fim, o player fecha e volta à lista. A faixa
  de cima cobre o título e a foto do canal que o YouTube mostra no começo.
- **Sem legenda automática:** com `hl=pt-BR` o YouTube liga sozinho uma
  legenda traduzida, e `cc_load_policy=0` não impede. `semLegenda()` em
  `player.js` desliga no onReady, no onApiChange e ao começar a tocar.
- **Áudio dublado em português não dá com o player oficial** (não há comando
  público de faixa de áudio). Não tente player não oficial.
- **Nenhum caminho para o YouTube:** nem link, nem botão "Ver no YouTube",
  nem `target=_blank`, nem na curadoria. O endereço `youtube.com/watch` só
  existe dentro de `youtube.js`, como parâmetro do oEmbed (há teste para isso).
- **Só a API oficial de incorporação.** Nada de baixar vídeo ou usar player
  não oficial: viola os termos do YouTube.
- **Tela cheia é do `#player-tela`, nunca do iframe**, senão as coberturas
  deixam de valer.
- **Página precisa de HTTP:** aberto como `file://`, o YouTube recusa o vídeo
  (erro 153). Teste sempre por `npm run local`.
- **Texto digitado por alguém** (título, tema, nome de canal, e-mail) sempre
  via `textContent`, nunca `innerHTML`, e com quebra de palavra longa
  (`word-break: break-word` para as TVs antigas e `overflow-wrap: anywhere`).
  Teste com "Teste" repetido 80 vezes, um tema longo e um e-mail longo, em
  1920, 1280 e 390px, comparando o `getBoundingClientRect()` de cada
  elemento com a largura da tela **e** o `scrollWidth` × `clientWidth` de
  cada um. Nunca esconda vazamento com `overflow:hidden` genérico.
- **Setas (`navegacao.js`):** só conta como destino quem está depois da borda
  do elemento atual (com folga de meia altura/largura), não só com o centro
  adiante. O cartão em foco cresce 3% e levanta: na grade de uma coluna
  (celular) não cresce, senão passa da tela.
- **Teclas de controle:** Voltar = Esc / 10009 (Tizen) / 461 (webOS). No
  Tizen, teclas de mídia precisam de `tvinputdevice.registerKey`.
- **Segurança do servidor:** tudo que muda dados exige o cabeçalho `X-VN: 1`
  e origem igual. Sessão em cookie `vn_sessao` HttpOnly, Secure,
  SameSite=Strict; o banco guarda só o SHA-256 do token. Freio contra
  tentativas na tabela `tentativas` (15 min).
- **Segredos** (`YOUTUBE_API_KEY`, `CODIGO_CADASTRO`) só por `wrangler secret
  put` (local: `.dev.vars`, no `.gitignore`). Nunca no repositório.

## Visual: "Broadcast & Editorial News System"

- Tokens em `:root` de `app/css/estilo.css`. Use os tokens, não hex soltos.
- Telejornal no cabeçalho (azul de estúdio, grade de pontos, faixa de LED),
  jornal nas listas (fundo branco, título serifado, linhas finas).
- **Para quem assiste de longe:** na TV o rem acompanha a largura da tela
  (24px em 1920); nada rola sozinho (sem marquee); só o ponto do AO VIVO
  pulsa, e para com "reduzir movimento".
- **Contraste AA:** ciano e rosa só em detalhes sobre fundo escuro; amarelo
  só no botão principal e no foco; texto escuro sobre amarelo.
- **Foco do controle remoto:** cartão azul-escuro com contorno amarelo;
  filtro amarelo com letra escura (o foco vence o "escolhido").
- **Fontes guardadas no projeto** (`app/fonts/`, licença OFL): Oswald
  (marca), Merriweather (títulos), Inter (texto). Nada de Google Fonts por
  link: rastreia e falha no app da TV.

## App da TV LG (webOS): a TV de destino

- `tv-webos/` é a mesma ideia da casca Samsung: `appinfo.json` (config do
  app), `index.html` (confere a internet e faz `location.replace` para o
  site), `icon.png` 80×80 e `largeIcon.png` 130×130. Passo a passo em
  `tv-webos/LEIA-ME.md`.
- `disableBackHistoryAPI: true` no `appinfo.json`: sem ele o Voltar (461)
  vira `history.back()` e não chega ao site. Na tela inicial, o site chama
  `PalmSystem.platformBack()` para voltar ao menu da TV.
- **O modelo exato ainda será informado.** O ano define o Chromium: webOS
  3.x (2016–2017) tem Chromium 38 e não roda o site (sem `fetch` nem
  variáveis CSS); webOS 4.x (2018–2019) tem Chromium 53, abaixo do mínimo
  testado (56). Do webOS 5 (2020) em diante, Chromium 68 ou mais.
- O modo de desenvolvedor da LG expira e, se não for renovado, a TV remove o
  app instalado por ele.

## App da TV Samsung (Tizen)

- `tv-tizen/` é uma casca: `index.html` confere a internet e faz
  `location.replace` para o site; `tizen:allow-navigation` mantém o site
  dentro do app. Publicar o site atualiza o app sem reinstalar.
- **Todo domínio aberto em iframe precisa estar no `tizen:allow-navigation`**
  (senão o player abre no navegador da TV, erro 153).
- **O `config.xml` precisa do `tizen:content-security-policy`**, senão o
  app fica na tela preta.
- **Suba o `version` do `config.xml` a cada reinstalação**: instalado como
  atualização, o app mantém o pareamento.
- O Tizen Studio está aposentado: use as ferramentas de linha de comando da
  Samsung. Na TV comercial não há log: diagnostique com
  `npx wrangler@4 tail videonews`.

## Pendências

- **TV de destino: LG (webOS). Modelo exato a informar**: anotar em
  `tv-webos/LEIA-ME.md` e, com ele, testar o app na TV real.
- Preencher `database_id` no `wrangler.jsonc` e o endereço em
  `tv-webos/index.html` (e em `tv-tizen/`, se usar Samsung) depois do
  primeiro `npm run publicar`.
