/*
 * Video News — navegação pelo controle remoto (setas, OK, Voltar).
 * Move o foco entre os elementos marcados com data-foco, escolhendo o mais
 * próximo na direção da seta. Enquanto o player está aberto, as teclas vão
 * para ele (capturar).
 *
 * Teclas: setas 37-40, OK/Enter 13, Voltar: Esc 27, Tizen 10009, webOS 461.
 * Mídia: Tizen 10252 (play/pause), 415 play, 19 pause, 412 voltar, 417 avançar;
 * Android TV 179 (play/pause). Tela cheia no computador: F (70).
 */
(function () {
  'use strict';

  var TECLAS = {
    37: 'esquerda', 38: 'cima', 39: 'direita', 40: 'baixo',
    13: 'ok',
    27: 'voltar', 10009: 'voltar', 461: 'voltar',
    10252: 'playpause', 179: 'playpause', 415: 'play', 19: 'pause',
    412: 'recuar', 417: 'avancar',
    70: 'telacheia' /* tecla F no computador */
  };

  var capturador = null;
  var funcaoVoltar = null;

  /* No Tizen, as teclas de mídia só chegam ao app se forem registradas. */
  if (window.tizen && window.tizen.tvinputdevice) {
    ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaRewind', 'MediaFastForward']
      .forEach(function (nome) {
        try { window.tizen.tvinputdevice.registerKey(nome); } catch (e) { /* TV sem a tecla */ }
      });
  }

  function focaveis() {
    return Array.prototype.filter.call(document.querySelectorAll('[data-foco]'), function (el) {
      return el.offsetParent !== null && !el.disabled;
    });
  }

  function centro(r) {
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function focar(el) {
    if (!el) return;
    el.focus();
    if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function mover(direcao) {
    var lista = focaveis();
    var atual = document.activeElement;
    if (lista.indexOf(atual) < 0) {
      focar(lista[0]);
      return;
    }

    var ra = atual.getBoundingClientRect();
    var ca = centro(ra);
    var melhor = null;
    var melhorPontos = Infinity;

    lista.forEach(function (el) {
      if (el === atual) return;
      var r = el.getBoundingClientRect();
      var c = centro(r);
      var dx = c.x - ca.x;
      var dy = c.y - ca.y;
      var principal;
      var lateral;
      /* Só vale quem está DEPOIS da borda do atual, não só com o centro um
         pouco adiante: o elemento focado levanta alguns pixels e os chips
         são girados, e pela conta só do centro o vizinho da mesma linha
         virava "abaixo" (▼ no filtro ia para o filtro ao lado e voltava,
         visto na TV em 2026-12-12). A folga de meia altura/largura absorve
         o giro e o levantar. */
      var folgaV = Math.min(ra.height, r.height) / 2;
      var folgaH = Math.min(ra.width, r.width) / 2;
      var depois;
      if (direcao === 'direita') { principal = dx; lateral = Math.abs(dy); depois = r.left >= ra.right - folgaH; }
      else if (direcao === 'esquerda') { principal = -dx; lateral = Math.abs(dy); depois = r.right <= ra.left + folgaH; }
      else if (direcao === 'baixo') { principal = dy; lateral = Math.abs(dx); depois = r.top >= ra.bottom - folgaV; }
      else { principal = -dy; lateral = Math.abs(dx); depois = r.bottom <= ra.top + folgaV; }
      if (principal <= 1 || !depois) return;
      var pontos = principal + lateral * 3;
      if (pontos < melhorPontos) {
        melhorPontos = pontos;
        melhor = el;
      }
    });

    if (melhor) focar(melhor);
  }

  document.addEventListener('keydown', function (ev) {
    var acao = TECLAS[ev.keyCode];
    if (!acao || ev.ctrlKey || ev.altKey || ev.metaKey) return;

    var alvo = ev.target;
    var digitando = alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' ||
      alvo.tagName === 'SELECT' || alvo.isContentEditable);
    if (digitando) {
      /* Campo do controle remoto (busca da tela da TV): ▲ ▼ saem do campo;
         ◀ ▶ só saem quando o cursor já está na ponta do texto. */
      if (capturador || !alvo.hasAttribute('data-foco')) return;
      var ini = alvo.selectionStart;
      var fim = alvo.selectionEnd;
      var sai = acao === 'cima' || acao === 'baixo' ||
        (acao === 'esquerda' && ini === 0 && fim === 0) ||
        (acao === 'direita' && ini === alvo.value.length && fim === alvo.value.length);
      if (sai) {
        ev.preventDefault();
        mover(acao);
      }
      return;
    }

    if (capturador) {
      ev.preventDefault();
      capturador(acao);
      return;
    }

    if (acao === 'voltar') {
      if (funcaoVoltar) {
        ev.preventDefault();
        funcaoVoltar();
      }
      return;
    }

    /* Página sem itens de controle remoto (curadoria): setas rolam normalmente. */
    if (!focaveis().length) return;

    if (acao === 'esquerda' || acao === 'direita' || acao === 'cima' || acao === 'baixo') {
      ev.preventDefault();
      mover(acao);
    }
    /* 'ok': botões e links já disparam o clique com Enter. */
  });

  window.VN = window.VN || {};
  window.VN.navegacao = {
    focar: focar,
    primeiro: function () { focar(focaveis()[0]); },
    /* fn(acao) recebe todas as teclas; null devolve o controle à navegação. */
    capturar: function (fn) { capturador = fn; },
    aoVoltar: function (fn) { funcaoVoltar = fn; }
  };
})();
