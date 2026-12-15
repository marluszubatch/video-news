/*
 * Video News — tela da TV: só as notícias que passaram pela curadoria.
 *
 * Filtros: "Últimas" (tudo, lives no ar primeiro e depois do mais novo para
 * o mais antigo), "Ao vivo" (só aparece com live no ar), os temas que têm
 * vídeo e "Canais" (logo e nome de cada canal; escolher um abre os vídeos dele).
 *
 * A TV pergunta ao servidor a cada minuto se as regras mudaram e a cada
 * 3 minutos se chegaram notícias novas. Com um vídeo tocando, a lista só é
 * redesenhada quando ele fecha.
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var ULTIMAS = { tipo: 'ultimas', valor: '' };
  var filtro = ULTIMAS;
  var canalAberto = null;
  var espera = null;

  var DIAS_SEMANA = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro',
    'outubro', 'novembro', 'dezembro'];

  function termo() {
    return $('busca').value;
  }

  function mesmoFiltro(a, b) {
    return a.tipo === b.tipo && a.valor === b.valor;
  }

  function plural(n, um, varios) {
    return n + ' ' + (n === 1 ? um : varios);
  }

  /* ---------------- Relógio do cabeçalho ---------------- */

  function atualizarRelogio() {
    var d = new Date();
    $('hoje').textContent = DIAS_SEMANA[d.getDay()] + ', ' + d.getDate() + ' de ' + MESES[d.getMonth()];
    $('relogio').textContent = d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
  }

  /* ---------------- Peças da tela ---------------- */

  function criarChip(rotulo, f, classe) {
    var chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip' + (classe ? ' ' + classe : '');
    chip.setAttribute('data-foco', '');
    chip.setAttribute('data-filtro', f.tipo + ':' + f.valor);
    chip.setAttribute('aria-pressed', String(mesmoFiltro(f, filtro) && !VN.noticias.temTermo(termo())));
    if (f.tipo === 'aovivo') {
      var ponto = document.createElement('span');
      ponto.className = 'ponto-ao-vivo';
      ponto.setAttribute('aria-hidden', 'true');
      chip.appendChild(ponto);
    }
    chip.appendChild(document.createTextNode(rotulo));
    chip.addEventListener('click', function () {
      $('busca').value = '';
      filtro = f;
      canalAberto = null;
      desenhar();
      VN.navegacao.focar(chipDe(f));
    });
    return chip;
  }

  function chipDe(f) {
    return document.querySelector('.chip[data-filtro="' + CSS.escape(f.tipo + ':' + f.valor) + '"]');
  }

  function texto(tag, classe, conteudo) {
    var el = document.createElement(tag);
    el.className = classe;
    el.textContent = conteudo;
    return el;
  }

  function criarCartao(video, agora) {
    var cartao = document.createElement('button');
    cartao.type = 'button';
    cartao.className = 'cartao' + (video.aoVivo ? ' cartao-ao-vivo' : '');
    cartao.setAttribute('data-foco', '');
    cartao.setAttribute('data-id', video.youtubeId);

    var capa = document.createElement('span');
    capa.className = 'capa';
    var img = document.createElement('img');
    img.src = VN.youtube.miniatura(video.youtubeId);
    img.alt = '';
    capa.appendChild(img);
    if (video.aoVivo) capa.appendChild(texto('span', 'selo-ao-vivo selo-capa', 'Ao vivo'));
    else if (video.duracao) capa.appendChild(texto('span', 'duracao', VN.noticias.duracaoTexto(video.duracao)));
    cartao.appendChild(capa);

    var corpo = document.createElement('span');
    corpo.className = 'cartao-corpo';
    var chapeu = [video.tema, video.canal].filter(Boolean).join(' · ');
    if (chapeu) corpo.appendChild(texto('span', 'chapeu', chapeu));
    corpo.appendChild(texto('span', 'cartao-titulo', video.titulo));
    var quando = video.aoVivo ? 'Transmitindo agora'
      : (video.origem === 'avulso' ? 'Escolhido para você' : VN.noticias.dataRelativa(video.quando, agora));
    corpo.appendChild(texto('span', 'cartao-meta', quando));
    cartao.appendChild(corpo);

    cartao.addEventListener('click', function () {
      VN.player.abrir(video, function () {
        var volta = document.querySelector('.cartao[data-id="' + video.youtubeId + '"]');
        VN.navegacao.focar(volta || cartao);
        if (mudancaGuardada) redesenharSeMudou(false);
      });
    });
    return cartao;
  }

  function logoDoCanal(canal, classe) {
    var caixa = document.createElement('span');
    caixa.className = 'logo-canal ' + (classe || '');
    function inicial() {
      caixa.textContent = '';
      caixa.classList.add('logo-inicial');
      caixa.appendChild(document.createTextNode(String(canal.titulo || '?').trim().charAt(0).toUpperCase() || '?'));
    }
    if (canal.logo) {
      var img = document.createElement('img');
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.src = canal.logo;
      img.onerror = inicial;
      caixa.appendChild(img);
    } else {
      inicial();
    }
    return caixa;
  }

  function criarCartaoCanal(canal) {
    var cartao = document.createElement('button');
    cartao.type = 'button';
    cartao.className = 'cartao cartao-canal';
    cartao.setAttribute('data-foco', '');
    cartao.setAttribute('data-canal', canal.canalId);
    var palco = document.createElement('span');
    palco.className = 'canal-palco';
    palco.appendChild(logoDoCanal(canal, 'logo-grande'));
    cartao.appendChild(palco);
    var corpo = document.createElement('span');
    corpo.className = 'cartao-corpo';
    corpo.appendChild(texto('span', 'cartao-titulo', canal.titulo));
    corpo.appendChild(texto('span', 'cartao-meta', plural(canal.total, 'vídeo', 'vídeos')));
    cartao.appendChild(corpo);
    cartao.addEventListener('click', function () { abrirCanal(canal.canalId); });
    return cartao;
  }

  /* ---------------- Canais ---------------- */

  function abrirCanal(canalId) {
    canalAberto = canalId;
    desenhar();
    VN.navegacao.focar(document.querySelector('.cartao') || $('voltar-canais'));
  }

  function fecharCanal() {
    var era = canalAberto;
    canalAberto = null;
    desenhar();
    VN.navegacao.focar(document.querySelector('.cartao-canal[data-canal="' + era + '"]') ||
      chipDe({ tipo: 'canais', valor: '' }));
  }

  /* ---------------- Desenho ---------------- */

  function desenhar() {
    var agora = Date.now();
    var catalogo = VN.catalogo.ler();
    var videos = VN.noticias.montar(catalogo, VN.nuvem.noticiasGuardadas().videos, agora).visiveis;
    var temas = VN.noticias.temasComVideo(videos, catalogo);
    var canais = VN.noticias.canaisComVideo(videos, catalogo.canais);
    var temAoVivo = videos.some(function (v) { return v.aoVivo; });

    /* O filtro escolhido pode ter sumido (a live acabou, o tema ficou vazio). */
    var existe = filtro.tipo === 'ultimas' ||
      (filtro.tipo === 'aovivo' && temAoVivo) ||
      (filtro.tipo === 'tema' && temas.indexOf(filtro.valor) >= 0) ||
      (filtro.tipo === 'canais' && canais.length);
    if (!existe) filtro = ULTIMAS;
    if (canalAberto && (filtro.tipo !== 'canais' ||
        !canais.some(function (c) { return c.canalId === canalAberto; }))) canalAberto = null;

    var nav = $('filtros');
    nav.textContent = '';
    if (videos.length) {
      nav.appendChild(criarChip('Últimas', ULTIMAS));
      if (temAoVivo) nav.appendChild(criarChip('Ao vivo', { tipo: 'aovivo', valor: '' }, 'chip-ao-vivo'));
      temas.forEach(function (t) { nav.appendChild(criarChip(t, { tipo: 'tema', valor: t })); });
      if (canais.length) nav.appendChild(criarChip('Canais', { tipo: 'canais', valor: '' }));
    }

    var grade = $('grade');
    grade.textContent = '';
    grade.className = 'grade';
    var resumo = '';
    var canal = null;
    var t = termo().trim();
    var lista;

    if (VN.noticias.temTermo(t)) {
      lista = VN.noticias.buscar(videos, t);
      resumo = lista.length
        ? 'Achei ' + plural(lista.length, 'notícia', 'notícias') + ' com "' + t + '".'
        : 'Nenhuma notícia com "' + t + '". Tente outra palavra.';
    } else if (filtro.tipo === 'canais' && !canalAberto) {
      grade.className = 'grade grade-canais';
      canais.forEach(function (c) { grade.appendChild(criarCartaoCanal(c)); });
      lista = null;
    } else if (canalAberto) {
      canal = canais.filter(function (c) { return c.canalId === canalAberto; })[0];
      lista = VN.noticias.filtrar(videos, { tipo: 'canal', valor: canalAberto });
    } else {
      lista = VN.noticias.filtrar(videos, filtro);
    }

    if (lista) {
      var mostrar = lista.slice(0, VN.noticias.MAXIMO_NA_TELA);
      mostrar.forEach(function (v) { grade.appendChild(criarCartao(v, agora)); });
      if (lista.length > mostrar.length) {
        resumo = (resumo ? resumo + ' ' : '') + 'Mostrando as ' + mostrar.length + ' mais recentes de ' + lista.length + '.';
      }
    }

    $('canal-topo').hidden = !canal;
    if (canal) {
      var lugar = $('canal-topo-logo');
      lugar.textContent = '';
      lugar.appendChild(logoDoCanal(canal, 'logo-media'));
      $('canal-topo-nome').textContent = canal.titulo;
    }

    $('resumo').textContent = resumo;
    $('resumo').hidden = !resumo;
    $('busca-form').hidden = videos.length === 0;
    $('busca-limpar').hidden = !termo();
    $('vazio').hidden = videos.length > 0;
  }

  /* Redesenha guardando o foco no mesmo cartão ou filtro, se ele continuar lá. */
  function redesenharMantendoFoco() {
    var ativo = document.activeElement;
    var id = ativo && ativo.getAttribute && ativo.getAttribute('data-id');
    var chip = ativo && ativo.getAttribute && ativo.getAttribute('data-filtro');
    var canal = ativo && ativo.getAttribute && ativo.getAttribute('data-canal');
    desenhar();
    var alvo = (id && document.querySelector('.cartao[data-id="' + id + '"]')) ||
      (chip && document.querySelector('.chip[data-filtro="' + CSS.escape(chip) + '"]')) ||
      (canal && document.querySelector('.cartao-canal[data-canal="' + canal + '"]'));
    if (alvo) VN.navegacao.focar(alvo);
    else if (!document.activeElement || document.activeElement === document.body) focarNoComeco();
  }

  /* ---------------- Busca ---------------- */

  function aoDigitar() {
    clearTimeout(espera);
    espera = setTimeout(function () {
      if (VN.noticias.temTermo(termo())) {
        filtro = ULTIMAS;
        canalAberto = null;
      }
      desenhar();
    }, 200);
  }

  function limparBusca() {
    clearTimeout(espera);
    $('busca').value = '';
    desenhar();
    VN.navegacao.focar($('busca'));
  }

  function ligarBusca() {
    var campo = $('busca');
    campo.addEventListener('input', aoDigitar);
    $('busca-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      clearTimeout(espera);
      desenhar();
      VN.navegacao.focar(document.querySelector('.cartao') || campo);
    });
    campo.addEventListener('keydown', function (ev) {
      if (ev.keyCode !== 27 && ev.keyCode !== 10009 && ev.keyCode !== 461) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (campo.value) limparBusca();
      else VN.navegacao.focar(document.querySelector('.chip') || document.querySelector('.cartao'));
    });
    $('busca-limpar').addEventListener('click', limparBusca);
  }

  /* Voltar: dentro de um canal, volta à lista de canais. Na tela inicial, no
     app da TV, fecha o app; no navegador, não faz nada. */
  VN.navegacao.aoVoltar(function () {
    if (canalAberto) {
      fecharCanal();
      return;
    }
    if (window.tizen && window.tizen.application) {
      window.tizen.application.getCurrentApplication().exit();
    } else if (window.PalmSystem && window.PalmSystem.platformBack) {
      /* LG webOS: volta para a tela inicial da TV, como o Voltar de qualquer app. */
      window.PalmSystem.platformBack();
    }
  });

  function focarNoComeco() {
    var primeiro = document.querySelector('.cartao');
    if (primeiro) VN.navegacao.focar(primeiro);
    else VN.navegacao.primeiro();
  }

  /* ---------------- Servidor ---------------- */

  var REGRAS_A_CADA = 60000;          /* a curadoria mudou alguma regra? */
  var NOTICIAS_A_CADA = 3 * 60000;    /* chegaram vídeos novos? */
  var DATAS_A_CADA = 5 * 60000;       /* "Hoje" vira "Ontem", vídeos vencem */
  var mudancaGuardada = false;        /* mudou com um vídeo tocando: redesenha depois */

  function redesenharSeMudou(mudou) {
    if (mudou) mudancaGuardada = true;
    if (!mudancaGuardada || !$('player-tela') || !$('player-tela').hidden) return;
    mudancaGuardada = false;
    redesenharMantendoFoco();
  }

  function aoFalhar(e) {
    /* A curadoria desconectou esta TV: volta a mostrar o código. */
    if (e && e.desconectado) location.reload();
  }

  function buscarRegras() {
    return VN.nuvem.carregar().then(redesenharSeMudou, aoFalhar);
  }

  function buscarNoticias() {
    return VN.nuvem.carregarNoticias().then(redesenharSeMudou, aoFalhar);
  }

  /* TV ainda não conectada: mostra o código e espera a curadoria digitar. */
  function parear() {
    document.querySelector('.masthead').classList.add('masthead-sozinho');
    $('principal').hidden = true;
    $('pareamento').hidden = false;
    $('pareamento-endereco').textContent = location.host + '/curadoria.html';
    VN.navegacao.focar(document.querySelector('#pareamento [data-foco]'));

    var segredo = null;
    var venceEm = 0;
    function novoCodigo() {
      return VN.nuvem.novoCodigoTv().then(function (r) {
        segredo = r.segredo;
        venceEm = Date.now() + r.expiraEmSegundos * 1000;
        $('pareamento-codigo').textContent = r.codigo.slice(0, 3) + '-' + r.codigo.slice(3);
        $('pareamento-msg').textContent = 'O código muda a cada 10 minutos.';
      });
    }
    function esperar() {
      var proxima = !segredo || Date.now() > venceEm ? novoCodigo() : VN.nuvem.aguardarTv(segredo).then(function (r) {
        if (r.estado === 'pareada') {
          $('pareamento-msg').textContent = 'Conectada! Carregando as notícias…';
          location.reload();
          return 'fim';
        }
        if (r.estado === 'expirado') segredo = null;
      });
      proxima.then(function (fim) {
        if (fim !== 'fim') setTimeout(esperar, segredo ? 3000 : 0);
      }, function (e) {
        $('pareamento-msg').textContent = e.message + ' Tentando de novo…';
        setTimeout(esperar, 10000);
      });
    }
    esperar();
  }

  document.addEventListener('DOMContentLoaded', function () {
    atualizarRelogio();
    setInterval(atualizarRelogio, 20000);
    ligarBusca();
    $('voltar-canais').addEventListener('click', fecharCanal);
    VN.nuvem.pronto.then(function (estado) {
      if (estado.modo !== 'nuvem') {
        $('vazio-titulo').textContent = 'O servidor do Video News não respondeu.';
        $('vazio-texto').textContent = 'Para testar no computador, rode "npm run local" na pasta do projeto ' +
          'e abra o endereço que ele mostrar.';
        desenhar();
        return;
      }
      if (!estado.offline && !estado.usuario && !estado.tv) return parear();
      /* Desenha na hora com o que está guardado; depois confere o servidor. */
      desenhar();
      focarNoComeco();
      /* Na primeira abertura (logo depois de parear) ainda não há cartões e o
         foco cai no link do rodapé: quando a lista chega, vai para o primeiro
         cartão, se a pessoa ainda não mexeu no controle. */
      var mexeu = false;
      document.addEventListener('keydown', function () { mexeu = true; }, true);
      Promise.all([buscarRegras(), buscarNoticias()]).then(function () {
        if (!mexeu && $('player-tela') && $('player-tela').hidden) focarNoComeco();
      });
      setInterval(buscarRegras, REGRAS_A_CADA);
      setInterval(buscarNoticias, NOTICIAS_A_CADA);
      setInterval(function () { redesenharSeMudou(true); }, DATAS_A_CADA);
    });
  });
})();
