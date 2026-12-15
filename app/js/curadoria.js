/*
 * Video News — curadoria: quem cuida da lista escolhe canais, palavras
 * bloqueadas, temas, ajustes e vídeos avulsos, e confere o que está na TV.
 * Conta com e-mail e senha no servidor (nuvem.js).
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  /* tipo: true = erro, 'info' = em andamento, nada = deu certo */
  function aviso(id, texto, tipo) {
    var el = $(id);
    el.textContent = texto || '';
    el.classList.toggle('msg-erro', tipo === true);
    el.classList.toggle('msg-info', tipo === 'info');
  }

  function plural(n, um, varios) {
    return n + ' ' + (n === 1 ? um : varios);
  }

  function criarBotao(texto, classe, aoClicar) {
    var botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'botao ' + classe;
    botao.textContent = texto;
    if (aoClicar) botao.addEventListener('click', aoClicar);
    return botao;
  }

  function criarTexto(tag, classe, conteudo) {
    var el = document.createElement(tag);
    if (classe) el.className = classe;
    el.textContent = conteudo;
    return el;
  }

  function criarCampo(rotulo, valor, limite, tipo) {
    var label = document.createElement('label');
    label.appendChild(document.createTextNode(rotulo));
    var input = document.createElement(tipo === 'textarea' ? 'textarea' : 'input');
    if (tipo === 'textarea') { input.rows = 4; input.spellcheck = false; }
    else { input.type = 'text'; input.maxLength = limite; }
    input.value = valor || '';
    label.appendChild(input);
    return { label: label, input: input };
  }

  /* Formulário de edição em linha: campos, Salvar, Cancelar e mensagem. */
  function formEdicao(campos, aoSalvar, aoCancelar) {
    var form = document.createElement('form');
    form.className = 'item-edicao';
    form.setAttribute('autocomplete', 'off');
    campos.forEach(function (c) { form.appendChild(c.label); });
    var acoes = document.createElement('div');
    acoes.className = 'linha-botoes';
    var salvar = criarBotao('Salvar', 'botao-primario');
    salvar.type = 'submit';
    acoes.appendChild(salvar);
    acoes.appendChild(criarBotao('Cancelar', 'botao-contorno', aoCancelar));
    form.appendChild(acoes);
    var msg = criarTexto('p', 'msg msg-erro', '');
    msg.setAttribute('role', 'status');
    form.appendChild(msg);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      try {
        aoSalvar();
      } catch (e) {
        msg.textContent = e.message;
      }
    });
    form.addEventListener('keydown', function (ev) {
      if (ev.keyCode === 27) { ev.preventDefault(); aoCancelar(); }
    });
    return form;
  }

  function dataCurta(segundos) {
    if (!segundos) return '';
    var d = new Date(segundos * 1000);
    function dois(n) { return (n < 10 ? '0' : '') + n; }
    return dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' +
      dois(d.getHours()) + ':' + dois(d.getMinutes());
  }

  function haQuanto(segundos) {
    if (!segundos) return '';
    var min = Math.round((Date.now() / 1000 - segundos) / 60);
    if (min < 1) return 'agora há pouco';
    if (min < 60) return 'há ' + plural(min, 'minuto', 'minutos');
    var h = Math.round(min / 60);
    if (h < 24) return 'há ' + plural(h, 'hora', 'horas');
    return 'em ' + dataCurta(segundos);
  }

  function logoDoCanal(canal) {
    var caixa = document.createElement('span');
    caixa.className = 'logo-canal logo-pequena';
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

  /* ---------------- Conta ---------------- */

  function mostrarFormConta(qual) {
    $('bloqueio').hidden = false;
    $('form-entrar').hidden = qual !== 'entrar';
    $('form-conta').hidden = qual !== 'conta';
    $(qual === 'conta' ? 'conta-email' : 'entrar-email').focus();
  }

  /* Trava o botão enquanto o servidor responde (senha leva um instante). */
  function enviarForm(form, msgId, acao) {
    var botao = form.querySelector('button[type=submit]');
    botao.disabled = true;
    aviso(msgId, 'Conferindo…', 'info');
    return acao().then(function (r) {
      aviso(msgId, '');
      botao.disabled = false;
      return r;
    }, function (e) {
      aviso(msgId, e.message, true);
      botao.disabled = false;
      throw e;
    });
  }

  function aoEntrar() {
    $('bloqueio').hidden = true;
    $('form-entrar').reset();
    $('form-conta').reset();
    abrirPainel();
  }

  function ligarConta() {
    $('ir-criar-conta').addEventListener('click', function () { aviso('entrar-msg', ''); mostrarFormConta('conta'); });
    $('ir-entrar').addEventListener('click', function () { aviso('conta-msg', ''); mostrarFormConta('entrar'); });
    $('tentar-de-novo').addEventListener('click', function () { location.reload(); });

    $('form-entrar').addEventListener('submit', function (ev) {
      ev.preventDefault();
      enviarForm($('form-entrar'), 'entrar-msg', function () {
        return VN.nuvem.entrar($('entrar-email').value, $('entrar-senha').value);
      }).then(aoEntrar, function () { $('entrar-senha').value = ''; });
    });

    $('form-conta').addEventListener('submit', function (ev) {
      ev.preventDefault();
      if ($('conta-senha').value !== $('conta-senha2').value) {
        return aviso('conta-msg', 'As duas senhas não são iguais.', true);
      }
      enviarForm($('form-conta'), 'conta-msg', function () {
        return VN.nuvem.criarConta($('conta-email').value, $('conta-senha').value, $('conta-codigo').value);
      }).then(aoEntrar, function () {});
    });

    $('form-senha').addEventListener('submit', function (ev) {
      ev.preventDefault();
      enviarForm($('form-senha'), 'senha-msg', function () {
        return VN.nuvem.trocarSenha($('senha-atual').value, $('senha-nova').value);
      }).then(function () {
        $('form-senha').reset();
        aviso('senha-msg', 'Senha trocada. Os outros aparelhos onde você tinha entrado vão pedir a senha nova.');
      }, function () {});
    });

    $('sair').addEventListener('click', function () {
      VN.nuvem.sair().then(function () { location.reload(); });
    });
  }

  /* Situação do envio ao servidor, no alto da tela. */
  var esconderSincronia = null;

  function mostrarSincronia(situacao, texto) {
    var el = $('sincronia');
    clearTimeout(esconderSincronia);
    el.hidden = false;
    el.classList.toggle('msg-erro', situacao === 'erro' || situacao === 'sessao' || situacao === 'conflito');
    el.classList.toggle('msg-info', situacao === 'salvando');
    el.textContent = situacao === 'salvando' ? 'Salvando…' : situacao === 'salvo' ? 'Salvo ✓' : texto;
    if (situacao === 'salvo') esconderSincronia = setTimeout(function () { el.hidden = true; }, 2500);
    if (situacao === 'conflito') redesenharTudo();
  }

  /* ---------------- Canais ---------------- */

  var canalEncontrado = null;
  var canalEditando = null;

  function buscarCanal(ev) {
    ev.preventDefault();
    var botao = $('canal-buscar');
    botao.disabled = true;
    $('canal-previa').hidden = true;
    canalEncontrado = null;
    aviso('canal-msg', 'Procurando o canal…', 'info');
    VN.canal.buscarCanal($('canal-link').value).then(function (canal) {
      botao.disabled = false;
      var ja = VN.catalogo.canais().some(function (c) { return c.canalId === canal.canalId; });
      if (ja) return aviso('canal-msg', 'O canal "' + canal.titulo + '" já está aprovado.', true);
      canalEncontrado = canal;
      aviso('canal-msg', '');
      var lugar = $('canal-previa-logo');
      lugar.textContent = '';
      lugar.appendChild(logoDoCanal(canal));
      $('canal-previa-nome').textContent = canal.titulo;
      $('canal-tema').value = '';
      $('canal-previa').hidden = false;
      $('canal-tema').focus();
    }, function (e) {
      botao.disabled = false;
      aviso('canal-msg', e.message, true);
    });
  }

  function aprovarCanal(ev) {
    ev.preventDefault();
    if (!canalEncontrado) return;
    try {
      VN.catalogo.adicionarCanal(canalEncontrado, $('canal-tema').value);
    } catch (e) {
      return aviso('canal-msg', e.message, true);
    }
    var nome = canalEncontrado.titulo;
    canalEncontrado = null;
    $('canal-previa').hidden = true;
    $('form-canal').reset();
    desenharCanais();
    desenharDatalist();
    aviso('canal-msg', '"' + nome + '" aprovado. Buscando os vídeos mais recentes…', 'info');
    /* Espera o servidor receber as regras novas antes de pedir a coleta. */
    esperarSalvar().then(function () { return coletar(true); }).then(function (r) {
      if (r) aviso('canal-msg', '"' + nome + '" aprovado. ' + resumoDaColeta(r));
    });
  }

  /* Resolve quando a última alteração chegou ao servidor (ou falhou). */
  function esperarSalvar() {
    return new Promise(function (resolve) {
      var tentativas = 0;
      (function conferir() {
        var el = $('sincronia');
        var salvando = !el.hidden && el.classList.contains('msg-info');
        if (!salvando || tentativas++ > 40) resolve();
        else setTimeout(conferir, 250);
      })();
    });
  }

  function resumoDaColeta(r) {
    var partes = [];
    if (r.novos) partes.push(plural(r.novos, 'vídeo novo', 'vídeos novos'));
    else partes.push('Nenhum vídeo novo');
    if (r.erro) partes.push('aviso do YouTube: ' + r.erro);
    return partes.join('; ') + '.';
  }

  var coletando = false;

  /* Pede ao servidor para buscar os vídeos novos agora. calado: sem mensagem
     de sucesso na linha da coleta (quem chamou mostra a sua). */
  function coletar(calado) {
    if (coletando) return Promise.resolve(null);
    coletando = true;
    $('coletar').disabled = true;
    if (!calado) aviso('coleta-info', 'Buscando vídeos novos nos canais…', 'info');
    return VN.nuvem.coletarAgora().then(function (r) {
      return VN.nuvem.carregarNoticias().then(function () { return r; }, function () { return r; });
    }).then(function (r) {
      coletando = false;
      $('coletar').disabled = false;
      desenharColeta();
      if (!calado) aviso('coleta-info', resumoDaColeta(r) + ' ' + textoDaColeta(), r.erro ? true : undefined);
      desenharListaTv();
      return r;
    }, function (e) {
      coletando = false;
      $('coletar').disabled = false;
      aviso(calado ? 'canal-msg' : 'coleta-info', e.message, true);
      return null;
    });
  }

  function textoDaColeta() {
    var ultima = VN.nuvem.noticiasGuardadas().ultimaColeta;
    return ultima ? 'Última busca: ' + haQuanto(ultima) + '.' : 'Ainda não houve busca de vídeos.';
  }

  function desenharColeta() {
    if (coletando) return;
    aviso('coleta-info', VN.catalogo.canais().length ? textoDaColeta() : '');
    $('coletar').hidden = !VN.catalogo.canais().length;
  }

  function desenharCanais() {
    var canais = VN.catalogo.canais();
    if (canalEditando && !canais.some(function (c) { return c.canalId === canalEditando; })) canalEditando = null;
    $('canais-vazia').hidden = canais.length > 0;
    var lista = $('canais');
    lista.textContent = '';
    canais.forEach(function (c) {
      var item = document.createElement('li');
      item.className = 'item item-canal';
      item.setAttribute('data-canal', c.canalId);
      item.appendChild(logoDoCanal(c));
      var dados = document.createElement('div');
      dados.className = 'item-dados';
      dados.appendChild(criarTexto('strong', 'item-titulo', c.titulo));
      dados.appendChild(criarTexto('span', 'item-meta', 'Tema padrão: ' + (c.tema || 'nenhum')));
      if (c.bloquear.length) {
        dados.appendChild(criarTexto('span', 'item-meta', 'Bloqueadas só neste canal: ' + c.bloquear.join(', ')));
      }
      item.appendChild(dados);

      if (c.canalId === canalEditando) {
        item.classList.add('item-editando');
        var tema = criarCampo('Tema padrão (opcional)', c.tema, 60);
        tema.input.setAttribute('list', 'lista-temas');
        var bloquear = criarCampo('Palavras bloqueadas só neste canal (uma por linha)', c.bloquear.join('\n'), 0, 'textarea');
        var fechar = function () {
          canalEditando = null;
          desenharCanais();
          focarEm('#canais [data-canal="' + c.canalId + '"] .botao-editar');
        };
        item.appendChild(formEdicao([tema, bloquear], function () {
          VN.catalogo.atualizarCanal(c.canalId, {
            tema: tema.input.value,
            bloquear: VN.noticias.lerListaDePalavras(bloquear.input.value)
          });
          fechar();
          desenharDatalist();
          desenharListaTv();
        }, fechar));
      } else {
        var acoes = document.createElement('div');
        acoes.className = 'item-acoes';
        acoes.appendChild(criarBotao('Editar', 'botao-contorno botao-editar', function () {
          canalEditando = c.canalId;
          desenharCanais();
          focarEm('#canais .item-editando input');
        }));
        acoes.appendChild(criarBotao('Remover', 'botao-perigo', function () {
          if (!confirm('Remover o canal "' + c.titulo + '"? Os vídeos dele saem da TV.')) return;
          VN.catalogo.removerCanal(c.canalId);
          desenharCanais();
          desenharListaTv();
          aviso('canal-msg', '"' + c.titulo + '" removido.');
        }));
        item.appendChild(acoes);
      }
      lista.appendChild(item);
    });
    desenharColeta();
  }

  function focarEm(seletor) {
    var el = document.querySelector(seletor);
    if (el) el.focus();
  }

  /* ---------------- Palavras bloqueadas ---------------- */

  function desenharBloqueio() {
    $('palavras-bloqueadas').value = VN.catalogo.ler().bloquear.join('\n');
  }

  function salvarBloqueio(ev) {
    ev.preventDefault();
    var lista = VN.catalogo.definirBloqueio(VN.noticias.lerListaDePalavras($('palavras-bloqueadas').value));
    desenharBloqueio();
    desenharListaTv();
    aviso('bloqueio-msg', lista.length
      ? plural(lista.length, 'palavra bloqueada', 'palavras bloqueadas') + '. Confira em "Escondidos pelo filtro".'
      : 'Nenhuma palavra bloqueada.');
  }

  /* ---------------- Temas ---------------- */

  var temaEditando = null; /* índice, -1 = novo, null = nenhum */

  function desenharTemas() {
    var temas = VN.catalogo.temas();
    $('temas-vazia').hidden = temas.length > 0 || temaEditando === -1;
    var lista = $('temas');
    lista.textContent = '';
    var linhas = temas.map(function (t, i) { return { tema: t, indice: i }; });
    if (temaEditando === -1) linhas.push({ tema: { nome: '', palavras: [] }, indice: -1 });
    linhas.forEach(function (l) {
      var t = l.tema;
      var i = l.indice;
      var item = document.createElement('li');
      item.className = 'item item-tema';
      item.setAttribute('data-indice', String(i));
      if (i === temaEditando) {
        item.classList.add('item-editando');
        var nome = criarCampo('Nome do tema', t.nome, 60);
        var palavras = criarCampo('Palavras do título que levam a este tema (uma por linha)', t.palavras.join('\n'), 0, 'textarea');
        var fechar = function () {
          temaEditando = null;
          desenharTemas();
        };
        item.appendChild(formEdicao([nome, palavras], function () {
          var salvo = VN.catalogo.salvarTema(i, nome.input.value, VN.noticias.lerListaDePalavras(palavras.input.value));
          temaEditando = null;
          desenharTemas();
          desenharCanais();
          desenharDatalist();
          desenharListaTv();
          aviso('temas-msg', 'Tema "' + salvo.nome + '" salvo.');
        }, fechar));
        lista.appendChild(item);
        return;
      }
      var dados = document.createElement('div');
      dados.className = 'item-dados';
      dados.appendChild(criarTexto('strong', 'item-titulo', (i + 1) + '. ' + t.nome));
      dados.appendChild(criarTexto('span', 'item-meta', t.palavras.length
        ? t.palavras.join(', ') : 'Sem palavras: só recebe vídeos de canais com este tema padrão.'));
      item.appendChild(dados);
      var acoes = document.createElement('div');
      acoes.className = 'item-acoes';
      var subir = criarBotao('▲', 'botao-contorno botao-icone', function () {
        VN.catalogo.moverTema(i, -1);
        desenharTemas();
        desenharListaTv();
        focarEm('#temas [data-indice="' + (i - 1) + '"] .botao-icone');
      });
      subir.setAttribute('aria-label', 'Subir "' + t.nome + '"');
      subir.disabled = i === 0;
      var descer = criarBotao('▼', 'botao-contorno botao-icone', function () {
        VN.catalogo.moverTema(i, 1);
        desenharTemas();
        desenharListaTv();
        focarEm('#temas [data-indice="' + (i + 1) + '"] .botao-icone + .botao-icone');
      });
      descer.setAttribute('aria-label', 'Descer "' + t.nome + '"');
      descer.disabled = i === temas.length - 1;
      acoes.appendChild(subir);
      acoes.appendChild(descer);
      acoes.appendChild(criarBotao('Editar', 'botao-contorno', function () {
        temaEditando = i;
        aviso('temas-msg', '');
        desenharTemas();
        focarEm('#temas .item-editando input');
      }));
      acoes.appendChild(criarBotao('Excluir', 'botao-perigo', function () {
        if (!confirm('Excluir o tema "' + t.nome + '"? Os vídeos continuam na TV.')) return;
        VN.catalogo.removerTema(i);
        desenharTemas();
        desenharListaTv();
        aviso('temas-msg', 'Tema "' + t.nome + '" excluído.');
      }));
      item.appendChild(acoes);
      lista.appendChild(item);
    });
  }

  /* ---------------- Ajustes ---------------- */

  function desenharAjustes() {
    var a = VN.catalogo.ajustes();
    $('ajuste-dias').value = a.dias;
    $('ajuste-duracao').value = a.duracaoMaxMin;
  }

  function salvarAjustes(ev) {
    ev.preventDefault();
    try {
      var a = VN.catalogo.definirAjustes({ dias: $('ajuste-dias').value, duracaoMaxMin: $('ajuste-duracao').value });
      aviso('ajustes-msg', 'Salvo: vídeos ficam ' + plural(a.dias, 'dia', 'dias') + ' na TV, ' +
        (a.duracaoMaxMin ? 'até ' + a.duracaoMaxMin + ' minutos.' : 'sem limite de duração.'));
      desenharListaTv();
    } catch (e) {
      aviso('ajustes-msg', e.message, true);
    }
  }

  /* ---------------- Vídeo avulso ---------------- */

  var info = { id: null, canal: '', tituloAuto: '', bloqueio: '' };
  var espera = null;
  var avulsoEditando = null;

  function analisarLink() {
    var id = VN.youtube.extrairId($('video-link').value);
    if (id && id === info.id) return;
    var campoTitulo = $('video-titulo');
    if (info.tituloAuto && campoTitulo.value === info.tituloAuto) campoTitulo.value = '';
    info = { id: id, canal: '', tituloAuto: '', bloqueio: '' };
    if (!id) {
      $('previa').hidden = true;
      aviso('video-msg', $('video-link').value.trim() ? 'Não reconheci esse link do YouTube.' : '', true);
      return;
    }
    aviso('video-msg', '');
    $('previa').hidden = false;
    $('previa-img').src = VN.youtube.miniatura(id);
    $('previa-canal').textContent = 'Buscando informações…';
    VN.youtube.buscarInfo(id).then(function (dados) {
      if (info.id !== id) return;
      info.canal = dados.canal;
      $('previa-canal').textContent = dados.canal ? 'Canal: ' + dados.canal : '';
      if (!campoTitulo.value.trim()) {
        campoTitulo.value = dados.titulo;
        info.tituloAuto = dados.titulo;
      }
    }, function (erro) {
      if (info.id !== id) return;
      $('previa-canal').textContent = '';
      if (erro.status === 401 || erro.status === 403) {
        info.bloqueio = 'O dono deste vídeo não permite que ele passe fora do YouTube, então ele não tocaria no Video News.';
      } else if (erro.status === 400 || erro.status === 404) {
        info.bloqueio = 'Vídeo não encontrado: pode ter sido removido ou ser privado.';
      } else {
        aviso('video-msg', 'Não consegui buscar o título agora. Digite um título para continuar.');
        return;
      }
      aviso('video-msg', info.bloqueio, true);
    });
  }

  function adicionarVideo(ev) {
    ev.preventDefault();
    clearTimeout(espera);
    var id = VN.youtube.extrairId($('video-link').value);
    if (!id) return aviso('video-msg', 'Não reconheci esse link do YouTube.', true);
    if (info.id === id && info.bloqueio) return aviso('video-msg', info.bloqueio, true);
    try {
      VN.catalogo.adicionarVideo({
        youtubeId: id,
        titulo: $('video-titulo').value,
        canal: info.id === id ? info.canal : '',
        tema: $('video-tema').value
      });
    } catch (e) {
      return aviso('video-msg', e.message, true);
    }
    $('form-video').reset();
    $('previa').hidden = true;
    info = { id: null, canal: '', tituloAuto: '', bloqueio: '' };
    aviso('video-msg', 'Vídeo adicionado à TV.');
    desenharAvulsos();
    desenharDatalist();
    desenharListaTv();
    $('video-link').focus();
  }

  function desenharAvulsos() {
    var videos = VN.catalogo.ler().videos;
    if (avulsoEditando && !videos.some(function (v) { return v.youtubeId === avulsoEditando; })) avulsoEditando = null;
    $('avulsos-titulo').hidden = !videos.length;
    $('avulsos-total').textContent = videos.length;
    var lista = $('avulsos');
    lista.textContent = '';
    videos.forEach(function (v) {
      var item = document.createElement('li');
      item.className = 'item';
      item.setAttribute('data-id', v.youtubeId);
      var img = document.createElement('img');
      img.src = VN.youtube.miniatura(v.youtubeId);
      img.alt = '';
      img.loading = 'lazy';
      item.appendChild(img);
      if (v.youtubeId === avulsoEditando) {
        item.classList.add('item-editando');
        var titulo = criarCampo('Título que vai aparecer na TV', v.titulo, 300);
        titulo.input.required = true;
        var tema = criarCampo('Tema (opcional)', v.tema, 60);
        tema.input.setAttribute('list', 'lista-temas');
        var fechar = function () {
          avulsoEditando = null;
          desenharAvulsos();
          focarEm('#avulsos [data-id="' + v.youtubeId + '"] .botao-editar');
        };
        item.appendChild(formEdicao([titulo, tema], function () {
          VN.catalogo.atualizarVideo(v.youtubeId, { titulo: titulo.input.value, tema: tema.input.value });
          fechar();
          desenharDatalist();
          desenharListaTv();
          aviso('avulsos-msg', 'Alterações salvas.');
        }, fechar));
      } else {
        var dados = document.createElement('div');
        dados.className = 'item-dados';
        dados.appendChild(criarTexto('strong', 'item-titulo', v.titulo));
        dados.appendChild(criarTexto('span', 'item-meta', [v.canal, v.tema || 'Sem tema'].filter(Boolean).join(' · ')));
        item.appendChild(dados);
        var acoes = document.createElement('div');
        acoes.className = 'item-acoes';
        var assistir = criarBotao('Assistir', 'botao-primario', function () {
          VN.player.abrir(v, function () { assistir.focus(); });
        });
        acoes.appendChild(assistir);
        acoes.appendChild(criarBotao('Editar', 'botao-contorno botao-editar', function () {
          avulsoEditando = v.youtubeId;
          desenharAvulsos();
          focarEm('#avulsos .item-editando input');
        }));
        acoes.appendChild(criarBotao('Remover', 'botao-perigo', function () {
          if (!confirm('Remover "' + v.titulo + '" da TV?')) return;
          VN.catalogo.removerVideo(v.youtubeId);
          desenharAvulsos();
          desenharListaTv();
          aviso('avulsos-msg', 'Vídeo removido.');
        }));
        item.appendChild(acoes);
      }
      lista.appendChild(item);
    });
  }

  /* ---------------- O que está na TV ---------------- */

  var aba = 'visiveis';
  var POR_PAGINA = 20;
  var pagina = 1;

  function escolherAba(qual) {
    aba = qual;
    $('aba-visiveis').setAttribute('aria-selected', String(qual === 'visiveis'));
    $('aba-escondidos').setAttribute('aria-selected', String(qual === 'escondidos'));
    desenharListaTv(1);
  }

  /* Números a mostrar: primeira, última e uma janela de 5 páginas em volta da
     atual (3 no celular); o resto vira "…". */
  function numerosDaPaginacao(atual, total) {
    var largura = window.innerWidth < 600 ? 3 : 5;
    var de = Math.max(1, Math.min(atual - Math.floor(largura / 2), total - largura + 1));
    var ate = Math.min(total, de + largura - 1);
    var numeros = [];
    for (var n = 1; n <= total; n++) {
      if (n === 1 || n === total || (n >= de && n <= ate)) numeros.push(n);
      else if (numeros[numeros.length - 1] !== '…') numeros.push('…');
    }
    return numeros;
  }

  function irParaPagina(n, deOnde, chave) {
    pagina = n;
    desenharListaTv();
    if (deOnde === 'baixo') {
      var primeiro = document.querySelector('#lista .item button');
      if (primeiro) primeiro.focus();
      var titulo = $('tv-topo');
      if (titulo && titulo.scrollIntoView) titulo.scrollIntoView();
      return;
    }
    var alvo = document.querySelector('#paginacao-topo [data-chave="' + chave + '"]');
    if (!alvo || alvo.disabled) alvo = document.querySelector('#paginacao-topo [aria-current="page"]');
    if (alvo) alvo.focus();
  }

  function desenharPaginacao(nav, totalPaginas, deOnde) {
    nav.textContent = '';
    nav.hidden = totalPaginas <= 1;
    if (totalPaginas <= 1) return;
    function botao(texto, chave, destino, classe, rotulo) {
      var b = criarBotao(texto, 'botao-contorno ' + classe, function () { irParaPagina(destino, deOnde, chave); });
      b.setAttribute('data-chave', chave);
      if (rotulo) b.setAttribute('aria-label', rotulo);
      return b;
    }
    var anterior = botao('◀ Anterior', 'anterior', pagina - 1, 'pagina-passo', 'Página anterior');
    anterior.disabled = pagina === 1;
    nav.appendChild(anterior);
    var numeros = document.createElement('span');
    numeros.className = 'pagina-numeros';
    numerosDaPaginacao(pagina, totalPaginas).forEach(function (n) {
      if (n === '…') {
        var pulo = criarTexto('span', 'pagina-pulo', '…');
        pulo.setAttribute('aria-hidden', 'true');
        numeros.appendChild(pulo);
        return;
      }
      var b = botao(String(n), 'n' + n, n, 'pagina-numero', 'Página ' + n);
      if (n === pagina) {
        b.className = 'botao pagina-numero pagina-atual';
        b.setAttribute('aria-current', 'page');
      }
      numeros.appendChild(b);
    });
    nav.appendChild(numeros);
    var proxima = botao('Próxima ▶', 'proxima', pagina + 1, 'pagina-passo', 'Próxima página');
    proxima.disabled = pagina === totalPaginas;
    nav.appendChild(proxima);
  }

  /* Depois de esconder/liberar, o foco vai para o vizinho que tomou o lugar. */
  function focarVizinho(posicao) {
    var itens = document.querySelectorAll('#lista .item');
    var vizinho = itens[Math.min(posicao, itens.length - 1)];
    var alvo = vizinho ? vizinho.querySelector('.item-acoes .botao:last-child') : $('lista-busca');
    if (alvo) alvo.focus();
  }

  function acaoDoItem(v, item) {
    var posicao = function () { return [].indexOf.call(item.parentNode.children, item); };
    if (aba === 'escondidos') {
      if (v.motivo.tipo === 'oculto') {
        return criarBotao('Mostrar de novo', 'botao-primario', function () {
          var p = posicao();
          VN.catalogo.mostrar(v.youtubeId);
          desenharListaTv();
          aviso('lista-msg', '"' + v.titulo + '" voltou para a TV (se nenhum filtro barrar).');
          focarVizinho(p);
        });
      }
      return criarBotao('Liberar mesmo assim', 'botao-primario', function () {
        var p = posicao();
        VN.catalogo.liberar(v.youtubeId, true);
        desenharListaTv();
        aviso('lista-msg', '"' + v.titulo + '" liberado: aparece na TV mesmo com o filtro.');
        focarVizinho(p);
      });
    }
    if (v.origem === 'avulso') return criarTexto('span', 'etiqueta', 'Avulso');
    return criarBotao('Esconder', 'botao-perigo', function () {
      var p = posicao();
      VN.catalogo.esconder(v.youtubeId);
      desenharListaTv();
      aviso('lista-msg', '"' + v.titulo + '" escondido. Ele fica em "Escondidos pelo filtro".');
      focarVizinho(p);
    });
  }

  function desenharListaTv(paginaNova) {
    if (typeof paginaNova === 'number') pagina = paginaNova;
    var agora = Date.now();
    var catalogo = VN.catalogo.ler();
    var r = VN.noticias.montar(catalogo, VN.nuvem.noticiasGuardadas().videos, agora);
    $('total-visiveis').textContent = r.visiveis.length;
    $('total-escondidos').textContent = r.escondidos.length;
    var todos = aba === 'visiveis' ? r.visiveis : r.escondidos;
    var termo = $('lista-busca').value.trim();
    var buscando = VN.noticias.temTermo(termo);
    var videos = buscando ? VN.noticias.buscar(todos, termo) : todos;

    var totalPaginas = Math.max(1, Math.ceil(videos.length / POR_PAGINA));
    if (pagina > totalPaginas) pagina = totalPaginas;
    if (pagina < 1) pagina = 1;
    var inicio = (pagina - 1) * POR_PAGINA;
    var daPagina = videos.slice(inicio, inicio + POR_PAGINA);

    $('lista-vazia').textContent = todos.length ? '' : (aba === 'visiveis'
      ? (catalogo.canais.length || catalogo.videos.length
        ? 'Nada na TV por enquanto. Se você acabou de aprovar um canal, clique em "Buscar vídeos novos agora".'
        : 'Nada na TV ainda. Comece aprovando um canal lá em cima.')
      : 'Nenhum vídeo escondido.');
    $('lista-vazia').hidden = !!todos.length;
    var faixa = totalPaginas > 1
      ? ' Mostrando ' + (inicio + 1) + '–' + (inicio + daPagina.length) + ' (página ' + pagina + ' de ' + totalPaginas + ').'
      : '';
    $('lista-contagem').textContent = !buscando ? faixa.trim()
      : (videos.length
        ? (videos.length === 1 ? '1 vídeo encontrado' : videos.length + ' vídeos encontrados') + ' de ' + todos.length + '.' + faixa
        : 'Nenhum vídeo com "' + termo + '".');

    desenharPaginacao($('paginacao-topo'), totalPaginas, 'cima');
    desenharPaginacao($('paginacao'), totalPaginas, 'baixo');

    var lista = $('lista');
    lista.textContent = '';
    daPagina.forEach(function (v) {
      var item = document.createElement('li');
      item.className = 'item';
      item.setAttribute('data-id', v.youtubeId);
      var img = document.createElement('img');
      img.src = VN.youtube.miniatura(v.youtubeId);
      img.alt = '';
      img.loading = 'lazy';
      item.appendChild(img);

      var dados = document.createElement('div');
      dados.className = 'item-dados';
      dados.appendChild(criarTexto('strong', 'item-titulo', v.titulo));
      var meta = [v.canal, v.tema || 'Sem tema',
        v.aoVivo ? 'AO VIVO agora' : (v.origem === 'avulso' ? 'Avulso' : VN.noticias.dataRelativa(v.quando, agora)),
        VN.noticias.duracaoTexto(v.duracao)].filter(Boolean).join(' · ');
      dados.appendChild(criarTexto('span', 'item-meta', meta));
      if (v.motivo) dados.appendChild(criarTexto('span', 'item-motivo', VN.noticias.motivoTexto(v.motivo)));
      else if (catalogo.liberados.indexOf(v.youtubeId) >= 0) {
        var lib = criarTexto('span', 'item-motivo item-liberado', 'Liberado por você, mesmo com o filtro. ');
        lib.appendChild(criarBotao('Desfazer', 'botao-link', function () {
          VN.catalogo.liberar(v.youtubeId, false);
          desenharListaTv();
          aviso('lista-msg', 'O filtro volta a valer para "' + v.titulo + '".');
        }));
        dados.appendChild(lib);
      }
      item.appendChild(dados);

      var acoes = document.createElement('div');
      acoes.className = 'item-acoes';
      /* Assiste no player do próprio Video News: nada de abrir o YouTube. */
      var assistir = criarBotao('Assistir', 'botao-contorno', function () {
        VN.player.abrir(v, function () { assistir.focus(); });
      });
      acoes.appendChild(assistir);
      acoes.appendChild(acaoDoItem(v, item));
      item.appendChild(acoes);
      lista.appendChild(item);
    });
  }

  /* ---------------- Temas sugeridos nos campos ---------------- */

  function desenharDatalist() {
    var dl = $('lista-temas');
    dl.textContent = '';
    VN.catalogo.nomesDeTemas().forEach(function (n) {
      var o = document.createElement('option');
      o.value = n;
      dl.appendChild(o);
    });
  }

  /* ---------------- TVs ---------------- */

  function desenharTvs() {
    return VN.nuvem.listarTvs().then(function (tvs) {
      var lista = $('tvs');
      lista.textContent = '';
      $('tvs-vazia').hidden = tvs.length > 0;
      tvs.forEach(function (tv) {
        var item = document.createElement('li');
        item.className = 'item item-tv';
        var dados = document.createElement('div');
        dados.className = 'item-dados';
        dados.appendChild(criarTexto('strong', 'item-titulo', tv.nome));
        dados.appendChild(criarTexto('span', 'item-meta', 'Conectada em ' + dataCurta(tv.criadaEm) +
          (tv.ultimoAcesso ? ' · último acesso ' + dataCurta(tv.ultimoAcesso) : '')));
        var acoes = document.createElement('div');
        acoes.className = 'item-acoes';
        acoes.appendChild(criarBotao('Desconectar', 'botao-perigo', function () {
          if (!confirm('Desconectar "' + tv.nome + '"? Ela volta a mostrar um código e para de receber as notícias.')) return;
          VN.nuvem.desconectarTv(tv.id).then(function () {
            aviso('tv-msg', '"' + tv.nome + '" foi desconectada.');
            desenharTvs();
          }, function (e) { aviso('tv-msg', e.message, true); });
        }));
        item.appendChild(dados);
        item.appendChild(acoes);
        lista.appendChild(item);
      });
    }, function (e) {
      aviso('tv-msg', e.message, true);
    });
  }

  function conectarTv(ev) {
    ev.preventDefault();
    enviarForm($('form-tv'), 'tv-msg', function () {
      return VN.nuvem.parearTv($('tv-codigo').value, $('tv-nome').value);
    }).then(function (r) {
      $('form-tv').reset();
      aviso('tv-msg', '"' + r.nome + '" conectada! Em alguns segundos as notícias aparecem nela.');
      setTimeout(desenharTvs, 5000);
    }, function () {});
  }

  /* ---------------- Backup ---------------- */

  function exportar() {
    var hoje = new Date();
    var data = hoje.getFullYear() + '-' + ('0' + (hoje.getMonth() + 1)).slice(-2) + '-' + ('0' + hoje.getDate()).slice(-2);
    var blob = new Blob([VN.catalogo.exportar()], { type: 'application/json' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'video-news-backup-' + data + '.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
    aviso('backup-msg', 'Backup baixado.');
  }

  function importar(ev) {
    var arquivo = ev.target.files[0];
    ev.target.value = '';
    if (!arquivo) return;
    if (!confirm('O backup vai substituir todas as regras atuais (canais, temas, palavras e vídeos avulsos). Continuar?')) return;
    var leitor = new FileReader();
    leitor.onload = function () {
      try {
        var r = VN.catalogo.importar(leitor.result);
        aviso('backup-msg', 'Backup importado: ' + plural(r.canais, 'canal', 'canais') + ', ' +
          plural(r.temas, 'tema', 'temas') + ' e ' + plural(r.videos, 'vídeo avulso', 'vídeos avulsos') + '.');
        redesenharTudo();
      } catch (e) {
        aviso('backup-msg', e.message, true);
      }
    };
    leitor.readAsText(arquivo);
  }

  /* ---------------- Início ---------------- */

  function redesenharTudo() {
    desenharCanais();
    desenharBloqueio();
    desenharTemas();
    desenharAjustes();
    desenharAvulsos();
    desenharDatalist();
    desenharListaTv();
  }

  function abrirPainel() {
    $('painel').hidden = false;
    $('painel-acoes').hidden = false;
    $('conta-info').textContent = 'Conta: ' + VN.nuvem.estado().usuario.email;
    desenharTvs();
    redesenharTudo();
    VN.nuvem.carregarNoticias().then(function () {
      desenharListaTv();
      desenharColeta();
    }, function (e) {
      aviso('lista-msg', 'Não consegui buscar as notícias no servidor: ' + e.message, true);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    ligarConta();
    $('form-canal').addEventListener('submit', buscarCanal);
    $('canal-previa').addEventListener('submit', aprovarCanal);
    $('canal-cancelar').addEventListener('click', function () {
      canalEncontrado = null;
      $('canal-previa').hidden = true;
      $('canal-link').focus();
    });
    $('coletar').addEventListener('click', function () { coletar(false); });
    $('form-bloqueio').addEventListener('submit', salvarBloqueio);
    $('tema-novo').addEventListener('click', function () {
      temaEditando = -1;
      aviso('temas-msg', '');
      desenharTemas();
      focarEm('#temas .item-editando input');
    });
    $('temas-sugeridos').addEventListener('click', function () {
      var n = VN.catalogo.usarTemasSugeridos();
      desenharTemas();
      desenharDatalist();
      desenharListaTv();
      aviso('temas-msg', n ? plural(n, 'tema sugerido entrou', 'temas sugeridos entraram') +
        ' no fim da lista. Edite as palavras como quiser.' : 'Os temas sugeridos já estão na lista.');
    });
    $('form-ajustes').addEventListener('submit', salvarAjustes);
    $('video-link').addEventListener('input', function () {
      clearTimeout(espera);
      espera = setTimeout(analisarLink, 350);
    });
    $('form-video').addEventListener('submit', adicionarVideo);
    $('aba-visiveis').addEventListener('click', function () { escolherAba('visiveis'); });
    $('aba-escondidos').addEventListener('click', function () { escolherAba('escondidos'); });
    var esperaBusca = null;
    $('lista-busca').addEventListener('input', function () {
      clearTimeout(esperaBusca);
      esperaBusca = setTimeout(function () { desenharListaTv(1); }, 150);
    });
    $('lista-busca').addEventListener('keydown', function (ev) {
      if (ev.keyCode === 13) ev.preventDefault();
    });
    $('form-tv').addEventListener('submit', conectarTv);
    $('exportar').addEventListener('click', exportar);
    $('importar').addEventListener('change', importar);
    VN.nuvem.aoMudarSincronia(mostrarSincronia);

    VN.nuvem.pronto.then(function (estado) {
      if (estado.modo !== 'nuvem') {
        $('bloqueio').hidden = false;
        $('sem-servidor').hidden = false;
        return;
      }
      if (estado.offline) {
        $('bloqueio').hidden = false;
        $('sem-rede').hidden = false;
        $('tentar-de-novo').focus();
        return;
      }
      if (!estado.usuario) return mostrarFormConta('entrar');
      VN.nuvem.carregar().then(abrirPainel, function (e) {
        if (e.desconectado) return mostrarFormConta('entrar');
        abrirPainel();
        mostrarSincronia('erro', 'Não consegui buscar as regras no servidor: ' + e.message);
      });
    });
  });
})();
