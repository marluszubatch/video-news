/*
 * Video News — player sem algoritmo.
 *
 * Usa a API oficial de incorporação do YouTube (IFrame Player API) no domínio
 * youtube-nocookie.com, com o controle nas nossas mãos:
 * - controls=0 e o iframe sem clique: quem assiste não alcança links, logo nem
 *   sugestões do YouTube;
 * - na pausa, no carregamento e no fim, uma tela nossa cobre o vídeo, então
 *   o painel "Mais vídeos" e a tela final de sugestões nunca aparecem;
 * - quando o vídeo acaba, o player fecha e volta para a lista aprovada;
 * - a tela cheia é do player do Video News inteiro, não do iframe: as
 *   coberturas acima continuam valendo em tela cheia;
 * - nenhum botão ou link leva ao site ou ao app do YouTube.
 *
 * O player monta a própria tela (montar), então basta incluir este arquivo
 * e navegacao.js para usá-lo em qualquer página.
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var ESTADO = { ACABOU: 0, TOCANDO: 1, PAUSADO: 2, CARREGANDO: 3, PRONTO: 5 };

  /*
   * Códigos de erro do YouTube. O 150 vem tanto de vídeo bloqueado pelo dono
   * quanto de vídeo inexistente, então a TV mostra uma mensagem simples;
   * a causa detalhada aparece na curadoria.
   */
  var ERRO_PADRAO = 'Este vídeo não está disponível agora.';
  var ERROS = {
    5: 'Esta TV não conseguiu tocar este vídeo.',
    153: 'O YouTube não deixou o vídeo tocar nesta TV.'
  };

  var promessaApi = null;
  var player = null;
  var relogio = null;
  var timerHud = null;
  var timerInicio = null;
  var timerFim = null;
  var depoisDeFechar = null;
  var avisoAtual = null;

  /* Só marcação fixa: título e textos entram depois via textContent. */
  var MARCACAO =
    '<div id="player-alvo" class="player-alvo"></div>' +
    '<div id="player-cobertura" class="player-cobertura"></div>' +
    '<div id="player-aviso" class="player-aviso" hidden>' +
    '  <p id="player-aviso-texto" class="player-aviso-texto"></p>' +
    '  <p id="player-aviso-dica" class="player-aviso-dica"></p>' +
    '</div>' +
    '<div id="player-hud" class="player-hud">' +
    '  <p class="player-chapeu"><span id="player-ao-vivo" class="selo-ao-vivo" hidden>Ao vivo</span>' +
    '<span id="player-canal" class="player-canal"></span></p>' +
    '  <p id="player-titulo" class="player-titulo"></p>' +
    '  <div class="barra"><div id="player-progresso" class="barra-progresso"></div></div>' +
    '  <p class="player-linha">' +
    '    <span id="player-tempo">0:00 / 0:00</span>' +
    '    <span class="player-dica">OK pausa · ◀ ▶ volta ou avança 10 segundos · Voltar sai do vídeo</span>' +
    '  </p>' +
    '</div>' +
    '<div class="player-botoes">' +
    '  <button id="player-fechar" class="player-botao" type="button">✕ Voltar</button>' +
    '  <button id="player-tela-cheia" class="player-botao" type="button">Tela cheia</button>' +
    '</div>';

  function montar() {
    if ($('player-tela')) return;
    var tela = document.createElement('div');
    tela.id = 'player-tela';
    tela.className = 'player-tela';
    tela.hidden = true;
    tela.innerHTML = MARCACAO;
    document.body.appendChild(tela);

    /* Mouse e toque: clicar na tela pausa/continua; os botões fecham e ampliam. */
    function clicarTela() {
      if (avisoAtual === 'erro') fechar();
      else alternar();
    }
    $('player-cobertura').addEventListener('click', clicarTela);
    $('player-cobertura').addEventListener('mousemove', function () {
      mostrarHud(estado() !== ESTADO.TOCANDO);
    });
    $('player-aviso').addEventListener('click', clicarTela);
    $('player-fechar').addEventListener('click', fechar);
    $('player-tela-cheia').addEventListener('click', alternarTelaCheia);
    $('player-tela-cheia').hidden = !podeTelaCheia();
    document.addEventListener('fullscreenchange', atualizarBotaoTelaCheia);
    document.addEventListener('webkitfullscreenchange', atualizarBotaoTelaCheia);
  }

  /* ---------- Tela cheia (com prefixo webkit para TVs antigas) ---------- */

  function podeTelaCheia() {
    return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  }

  function emTelaCheia() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function ignorarRecusa(promessa) {
    if (promessa && promessa.catch) promessa.catch(function () { /* navegador recusou */ });
  }

  function entrarTelaCheia() {
    var tela = $('player-tela');
    if (tela.requestFullscreen) ignorarRecusa(tela.requestFullscreen());
    else if (tela.webkitRequestFullscreen) tela.webkitRequestFullscreen();
  }

  function sairTelaCheia() {
    if (!emTelaCheia()) return;
    if (document.exitFullscreen) ignorarRecusa(document.exitFullscreen());
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  }

  function alternarTelaCheia() {
    if (emTelaCheia()) sairTelaCheia();
    else entrarTelaCheia();
  }

  function atualizarBotaoTelaCheia() {
    var botao = $('player-tela-cheia');
    if (botao) botao.textContent = emTelaCheia() ? 'Sair da tela cheia' : 'Tela cheia';
  }

  function carregarApi() {
    if (promessaApi) return promessaApi;
    promessaApi = new Promise(function (resolve, reject) {
      if (window.YT && window.YT.Player) {
        resolve(window.YT);
        return;
      }
      var anterior = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = function () {
        if (anterior) anterior();
        resolve(window.YT);
      };
      var script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.onerror = function () {
        promessaApi = null;
        reject(new Error('Sem conexão com o YouTube. Confira a internet.'));
      };
      document.head.appendChild(script);
    });
    return promessaApi;
  }

  function formatar(segundos) {
    segundos = Math.max(0, Math.floor(segundos || 0));
    var h = Math.floor(segundos / 3600);
    var m = Math.floor((segundos % 3600) / 60);
    var s = segundos % 60;
    var ss = (s < 10 ? '0' : '') + s;
    if (h) return h + ':' + (m < 10 ? '0' : '') + m + ':' + ss;
    return m + ':' + ss;
  }

  /* tipo: 'carregando' | 'pausa' | 'erro' | 'fim' | null */
  function mostrarAviso(tipo, texto, dica) {
    avisoAtual = tipo;
    /* Com o vídeo coberto, a faixa escura dos botões não precisa esconder nada */
    $('player-tela').classList.toggle('coberta', !!tipo);
    $('player-tela').classList.toggle('com-erro', tipo === 'erro');
    var aviso = $('player-aviso');
    if (!tipo) {
      aviso.hidden = true;
      return;
    }
    aviso.className = 'player-aviso aviso-' + tipo;
    $('player-aviso-texto').textContent = texto;
    $('player-aviso-dica').textContent = dica || '';
    aviso.hidden = false;
  }

  /* Mostra os controles (faixa de cima e barra de baixo); somem após 4 s tocando. */
  function mostrarHud(fixo) {
    var tela = $('player-tela');
    tela.classList.add('controles');
    clearTimeout(timerHud);
    if (!fixo) {
      timerHud = setTimeout(function () {
        if (avisoAtual === null) tela.classList.remove('controles');
      }, 4000);
    }
  }

  function atualizarBarra() {
    if (!player || !player.getDuration) return;
    var total = player.getDuration() || 0;
    var atual = player.getCurrentTime() || 0;
    $('player-progresso').style.width = total ? (atual / total * 100) + '%' : '0';
    $('player-tempo').textContent = formatar(atual) + ' / ' + formatar(total);
  }

  function estado() {
    return player && player.getPlayerState ? player.getPlayerState() : -1;
  }

  function alternar() {
    if (!player || !player.playVideo) return;
    if (estado() === ESTADO.TOCANDO) player.pauseVideo();
    else player.playVideo();
  }

  function pular(segundos) {
    if (!player || !player.seekTo) return;
    var total = player.getDuration() || 0;
    var destino = Math.max(0, (player.getCurrentTime() || 0) + segundos);
    if (total) destino = Math.min(destino, total - 1);
    player.seekTo(destino, true);
    atualizarBarra();
    mostrarHud(estado() !== ESTADO.TOCANDO);
  }

  /* Sem legenda. Com hl=pt-BR o YouTube liga sozinho uma legenda traduzida
     automaticamente para o português (visto em 2026-12-12); cc_load_policy=0
     não impede. "Trilha vazia" é o comando público que desliga. O módulo de
     legendas carrega depois do onReady, então repetimos no onApiChange e ao
     começar a tocar. */
  function semLegenda() {
    try { if (player && player.setOption) player.setOption('captions', 'track', {}); } catch (e) { /* sem legendas neste vídeo */ }
  }

  function aoMudarEstado(ev) {
    clearTimeout(timerInicio);
    if (ev.data === ESTADO.TOCANDO) {
      semLegenda();
      mostrarAviso(null);
      mostrarHud(false);
    } else if (ev.data === ESTADO.PAUSADO) {
      mostrarAviso('pausa', 'Pausado', 'Aperte OK para continuar · Voltar para sair');
      mostrarHud(true);
    } else if (ev.data === ESTADO.ACABOU) {
      mostrarAviso('fim', 'Fim do vídeo', 'Voltando para a lista…');
      atualizarBarra();
      timerFim = setTimeout(fechar, 2500);
    }
  }

  function aoErrar(ev) {
    clearTimeout(timerInicio);
    mostrarAviso('erro', ERROS[ev.data] || ERRO_PADRAO,
      'Aperte OK para escolher outro vídeo.');
  }

  function aoFicarPronto() {
    var iframe = player.getIframe();
    iframe.setAttribute('tabindex', '-1');
    semLegenda();
    player.playVideo();
    relogio = setInterval(atualizarBarra, 500);
    /* Se o navegador bloquear o autoplay, pede um OK para começar. */
    timerInicio = setTimeout(function () {
      if (estado() !== ESTADO.TOCANDO && avisoAtual === 'carregando') {
        mostrarAviso('pausa', 'Pronto!', 'Aperte OK para assistir');
      }
    }, 2500);
  }

  function teclas(acao) {
    if (avisoAtual === 'erro') {
      if (acao === 'ok' || acao === 'voltar') fechar();
      return;
    }
    if (acao === 'voltar') fechar();
    else if (acao === 'telacheia') alternarTelaCheia();
    else if (acao === 'ok' || acao === 'playpause') alternar();
    else if (acao === 'play' && player) player.playVideo();
    else if (acao === 'pause' && player) player.pauseVideo();
    else if (acao === 'esquerda' || acao === 'recuar') pular(-10);
    else if (acao === 'direita' || acao === 'avancar') pular(10);
    else mostrarHud(estado() !== ESTADO.TOCANDO);
  }

  function abrir(video, aoFechar) {
    montar();
    depoisDeFechar = aoFechar || null;
    $('player-titulo').textContent = video.titulo;
    $('player-canal').textContent = video.canal || '';
    $('player-ao-vivo').hidden = !video.aoVivo;
    /* Live no ar: sem barra de tempo (a duração muda o tempo todo). */
    $('player-tela').classList.toggle('ao-vivo', !!video.aoVivo);
    $('player-progresso').style.width = '0';
    $('player-tempo').textContent = '0:00 / 0:00';
    mostrarAviso('carregando', 'Carregando…', '');
    mostrarHud(true);
    $('player-tela').hidden = false;
    document.body.classList.add('assistindo');
    VN.navegacao.capturar(teclas);

    carregarApi().then(function (YT) {
      if ($('player-tela').hidden) return; /* fechou antes de carregar */
      var alvo = $('player-alvo');
      alvo.textContent = '';
      var lugar = document.createElement('div');
      alvo.appendChild(lugar);

      var opcoes = {
        autoplay: 1, controls: 0, disablekb: 1, fs: 0, rel: 0,
        iv_load_policy: 3, playsinline: 1, cc_load_policy: 0, hl: 'pt-BR'
      };
      if (location.protocol.indexOf('http') === 0) opcoes.origin = location.origin;

      player = new YT.Player(lugar, {
        host: 'https://www.youtube-nocookie.com',
        videoId: video.youtubeId,
        width: '100%',
        height: '100%',
        playerVars: opcoes,
        events: {
          onReady: aoFicarPronto,
          onStateChange: aoMudarEstado,
          onApiChange: semLegenda,
          onError: aoErrar
        }
      });
    }, function (erro) {
      mostrarAviso('erro', erro.message, 'Aperte OK ou Voltar para sair');
    });
  }

  function fechar() {
    clearInterval(relogio);
    clearTimeout(timerHud);
    clearTimeout(timerInicio);
    clearTimeout(timerFim);
    var estavaEmTelaCheia = emTelaCheia();
    sairTelaCheia();
    if (player && player.destroy) {
      try { player.destroy(); } catch (e) { /* já destruído */ }
    }
    player = null;
    $('player-alvo').textContent = '';
    $('player-tela').hidden = true;
    $('player-tela').classList.remove('controles');
    mostrarAviso(null);
    document.body.classList.remove('assistindo');
    VN.navegacao.capturar(null);
    var callback = depoisDeFechar;
    depoisDeFechar = null;
    if (!callback) return;
    /* A saída da tela cheia termina depois e descarta o foco: espera por ela. */
    if (estavaEmTelaCheia) depoisDeSairDaTelaCheia(callback);
    else callback();
  }

  function depoisDeSairDaTelaCheia(fn) {
    var feito = false;
    function uma() {
      if (feito) return;
      feito = true;
      document.removeEventListener('fullscreenchange', uma);
      document.removeEventListener('webkitfullscreenchange', uma);
      fn();
    }
    document.addEventListener('fullscreenchange', uma);
    document.addEventListener('webkitfullscreenchange', uma);
    setTimeout(uma, 1000); /* garantia, se o evento não vier */
  }

  document.addEventListener('DOMContentLoaded', montar);

  window.VN = window.VN || {};
  window.VN.player = { abrir: abrir, fechar: fechar };
})();
