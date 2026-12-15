# App da TV LG (webOS)

A TV de destino é uma **LG**. O **modelo exato ainda não foi informado**:
preencha a tabela abaixo assim que souber.

| Item | Valor |
|---|---|
| Marca | LG (webOS) |
| Modelo exato | **A INFORMAR** (etiqueta atrás da TV ou Configurações → Geral → Sobre esta TV) |
| Ano do modelo | A INFORMAR |
| Versão do webOS | A INFORMAR (na mesma tela de "Sobre esta TV") |

## Por que o modelo importa

O app roda no navegador embutido da TV, e a versão dele depende do ano:

| Ano da TV | webOS | Navegador (Chromium) | Situação |
|---|---|---|---|
| 2016–2017 | 3.x | 38 | **Não roda o site** sem adaptação (sem `fetch` nem variáveis CSS). |
| 2018–2019 | 4.x | 53 | Deve funcionar, mas está abaixo do mínimo testado (56): testar na TV. |
| 2020 em diante | 5.x, 6.x, 22, 23, 24… | 68 ou mais | Compatível. |

Pistas no nome do modelo: em TVs LED, a letra logo depois do "U" indica o
ano (UK = 2018, UM = 2019, UN = 2020, UP = 2021, UQ = 2022, UR = 2023,
UT = 2024). Em OLED, o número ou a letra final (C8 = 2018, C9 = 2019,
CX = 2020, C1 = 2021, C2 = 2022…).

## O que tem nesta pasta

- `appinfo.json`: a configuração do app (nome, ícones, resolução).
  `disableBackHistoryAPI: true` faz a tecla Voltar chegar ao site como
  tecla 461, que o site já trata (fecha o player, sai do canal, e na tela
  inicial volta para o menu da TV).
- `index.html`: a casca. Confere a internet e abre o site publicado, igual
  à casca da Samsung em `tv-tizen/`. Mudanças no site chegam sozinhas, sem
  reinstalar o app.
- `icon.png` (80×80) e `largeIcon.png` (130×130).

## Antes de empacotar

1. Troque `SEU-ENDERECO.workers.dev` no `index.html` pelo endereço do
   Worker publicado.
2. Se quiser, troque o `id` do `appinfo.json` (`com.videonews.tv`) por um
   seu, em letras minúsculas. Não pode começar com `com.lge`, `com.webos` nem
   `com.palm`.
3. Suba o `version` a cada reinstalação.

## Instalar na TV (modo de desenvolvedor)

1. Instale as ferramentas de linha de comando da LG: `npm install -g @webos-tools/cli`.
2. Na TV: entre com uma conta LG, instale o app **Developer Mode** pela loja
   da LG, ligue o modo de desenvolvedor e o **Key Server**. A TV reinicia.
3. No computador, na mesma rede:
   ```
   ares-setup-device                         # cadastre a TV (IP que aparece no Developer Mode)
   ares-novacom --device tv --getkey         # digite a passphrase mostrada na TV
   ares-package tv-webos                     # gera com.videonews.tv_1.0.0_all.ipk
   ares-install --device tv com.videonews.tv_1.0.0_all.ipk
   ares-launch --device tv com.videonews.tv
   ```
4. Na primeira abertura aparece o código de pareamento: digite-o na
   curadoria, em **TVs conectadas**.

**Atenção:** a sessão do modo de desenvolvedor da LG **expira** e precisa ser
renovada no app Developer Mode (botão de estender). Se expirar, a TV remove
os apps instalados por esse caminho. Confira o prazo atual na documentação
da LG. Para uma TV que fica com outra pessoa, considere também a
alternativa sem instalação: abrir o endereço do site no navegador da LG.
