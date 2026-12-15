/*
 * Video News — coleta dos vídeos novos dos canais aprovados.
 *
 * Roda sozinha pelo agendamento da Cloudflare (Cron Trigger, ver
 * wrangler.jsonc) e também quando a curadoria clica em "Atualizar agora".
 *
 * Para cada canal, lê duas listas automáticas do YouTube:
 *   UULF + id → vídeos longos (sem Shorts e sem lives)
 *   UULV + id → transmissões ao vivo (as que estão no ar e as que já passaram)
 * As duas não têm vídeo em comum (conferido em canais de notícia em
 * 2026-12-14). Shorts (UUSH) nunca entram.
 *
 * Só os vídeos que ainda não estão no banco, e as lives que estavam no ar,
 * são consultados em detalhe (videos.list). Custo de cota por canal e por
 * coleta: 2 unidades, mais 1 a cada 50 vídeos novos (cota grátis: 10.000/dia).
 *
 * Limites do plano grátis da Cloudflare (por execução): 50 pedidos externos
 * e 50 consultas ao banco. Por isso cada coleta consulta até LIMITE_CANAIS
 * canais (os consultados há mais tempo primeiro) e grava tudo com poucas
 * consultas (json_each).
 */

export const LIMITE_CANAIS = 20;
export const MAX_DIAS = 30;               /* nada mais velho que isso é guardado */
const POR_LISTA = { longos: 25, aoVivo: 10 };
const ID_CANAL = /^UC[A-Za-z0-9_-]{22}$/;
const ID_VIDEO = /^[A-Za-z0-9_-]{11}$/;

const agora = () => Math.floor(Date.now() / 1000);

/* "PT1H2M3S" → 3723 segundos (mesma regra de app/js/youtube.js). */
export function duracaoEmSegundos(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || '');
  if (!m) return 0;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

function segundos(dataIso) {
  const t = Date.parse(dataIso || '');
  return isNaN(t) ? 0 : Math.floor(t / 1000);
}

/* Canais aprovados nos catálogos (de uma família ou de todas). */
export function canaisDosCatalogos(linhas) {
  const ids = new Set();
  for (const l of linhas) {
    let dados;
    try { dados = JSON.parse(l.dados); } catch (e) { continue; }
    for (const c of (dados && Array.isArray(dados.canais) ? dados.canais : [])) {
      if (c && ID_CANAL.test(c.canalId || '')) ids.add(c.canalId);
    }
  }
  return [...ids];
}

/*
 * Transforma um item de videos.list numa linha do banco, ou null para não
 * guardar (live só agendada: volta a ser consultada na próxima coleta).
 */
export function linhaDoVideo(v, canalId, quando) {
  const sn = v.snippet || {};
  const st = v.status || {};
  const vivo = v.liveStreamingDetails || {};
  if (sn.liveBroadcastContent === 'upcoming') return null;
  const publico = !st.privacyStatus || st.privacyStatus === 'public' || st.privacyStatus === 'unlisted';
  return {
    id: v.id,
    canal: sn.channelId || canalId,
    canalTitulo: String(sn.channelTitle || '').slice(0, 200),
    titulo: String(sn.title || 'Vídeo sem título').slice(0, 300),
    /* Live: vale a hora em que começou, não a do agendamento. */
    publicado: segundos(vivo.actualStartTime) || segundos(sn.publishedAt) || quando,
    duracao: duracaoEmSegundos(v.contentDetails && v.contentDetails.duration),
    aoVivo: sn.liveBroadcastContent === 'live' ? 1 : 0,
    situacao: publico && st.embeddable !== false ? 'ok' : 'bloqueado',
    quando
  };
}

class ErroYoutube extends Error {
  constructor(status, motivo) {
    super('YouTube respondeu ' + status + (motivo ? ' (' + motivo + ')' : ''));
    this.status = status;
    this.motivo = motivo || '';
  }
}

async function chamarYoutube(env, recurso, parametros) {
  const url = new URL(recurso, env.YOUTUBE_BASE || 'https://www.googleapis.com/youtube/v3/');
  for (const [k, v] of Object.entries(parametros)) url.searchParams.set(k, v);
  url.searchParams.set('key', env.YOUTUBE_API_KEY);
  const r = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) {
    const erro = corpo.error || {};
    const motivo = ((erro.errors || [])[0] || {}).reason || '';
    throw new ErroYoutube(r.status, motivo);
  }
  return corpo;
}

/* IDs (com a data) de uma lista automática do canal. Lista inexistente → []. */
async function idsDaLista(env, listaId, quantos, limite) {
  try {
    const r = await chamarYoutube(env, 'playlistItems', {
      part: 'contentDetails', playlistId: listaId, maxResults: String(quantos)
    });
    return (r.items || [])
      .map((i) => i.contentDetails || {})
      .filter((d) => ID_VIDEO.test(d.videoId || '') && segundos(d.videoPublishedAt) >= limite)
      .map((d) => d.videoId);
  } catch (e) {
    if (e.status === 404) return [];
    throw e;
  }
}

/*
 * Coleta. familiaId: só os canais dessa família (botão "Atualizar agora");
 * sem ela, todas as famílias (agendamento) e limpeza do que saiu.
 * Devolve um resumo: { canais, consultados, novos, atualizados, erro }.
 */
export async function coletar(env, opcoes = {}) {
  const resumo = { canais: 0, consultados: 0, novos: 0, atualizados: 0, removidos: 0, erro: '' };
  if (!env.YOUTUBE_API_KEY) {
    resumo.erro = 'O servidor ainda não tem a chave do YouTube (YOUTUBE_API_KEY).';
    return resumo;
  }
  const t = agora();
  const limite = t - MAX_DIAS * 86400;

  const catalogos = opcoes.familiaId
    ? await env.DB.prepare('SELECT dados FROM catalogos WHERE familia_id = ?').bind(opcoes.familiaId).all()
    : await env.DB.prepare('SELECT dados FROM catalogos').all();
  const todos = canaisDosCatalogos(catalogos.results);
  resumo.canais = todos.length;

  if (todos.length) {
    /* Os consultados há mais tempo primeiro (nunca consultados = 0). */
    const r = await env.DB.prepare(
      'SELECT canal_id, coletado_em FROM canais_coleta WHERE canal_id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(todos)).all();
    const ultima = new Map(r.results.map((x) => [x.canal_id, x.coletado_em]));
    const fila = todos.slice().sort((a, b) => (ultima.get(a) || 0) - (ultima.get(b) || 0))
      .slice(0, opcoes.limiteCanais || LIMITE_CANAIS);

    /* 1. Listas dos canais */
    const doCanal = new Map();      /* youtubeId → canalId */
    const consultados = [];
    try {
      for (const canalId of fila) {
        const resto = canalId.slice(2);
        const [longos, vivos] = await Promise.all([
          idsDaLista(env, 'UULF' + resto, POR_LISTA.longos, limite),
          idsDaLista(env, 'UULV' + resto, POR_LISTA.aoVivo, limite)
        ]);
        for (const id of longos.concat(vivos)) doCanal.set(id, canalId);
        consultados.push(canalId);
      }
    } catch (e) {
      /* Cota acabou ou chave com problema: grava o que já veio e avisa. */
      resumo.erro = e.message;
    }
    resumo.consultados = consultados.length;

    if (consultados.length) {
      /* 2. O que já está no banco, e as lives que estavam no ar */
      const ids = [...doCanal.keys()];
      const conhecidos = await env.DB.prepare(
        'SELECT youtube_id, canal_id, ao_vivo FROM videos_canal WHERE youtube_id IN (SELECT value FROM json_each(?1)) ' +
        'OR (ao_vivo = 1 AND canal_id IN (SELECT value FROM json_each(?2)))')
        .bind(JSON.stringify(ids), JSON.stringify(consultados)).all();
      const jaTem = new Map(conhecidos.results.map((x) => [x.youtube_id, x]));
      const consultar = ids.filter((id) => !jaTem.has(id));
      for (const x of conhecidos.results) {
        if (x.ao_vivo === 1) {
          consultar.push(x.youtube_id);
          if (!doCanal.has(x.youtube_id)) doCanal.set(x.youtube_id, x.canal_id);
        }
      }

      /* 3. Detalhes, em lotes de 50 */
      const linhas = [];
      const respondidos = new Set();
      try {
        for (let i = 0; i < consultar.length; i += 50) {
          const lote = consultar.slice(i, i + 50);
          const r = await chamarYoutube(env, 'videos', {
            part: 'snippet,contentDetails,status,liveStreamingDetails', id: lote.join(','), maxResults: '50'
          });
          for (const v of r.items || []) {
            respondidos.add(v.id);
            const linha = linhaDoVideo(v, doCanal.get(v.id), t);
            if (linha && ID_CANAL.test(linha.canal)) linhas.push(linha);
          }
        }
      } catch (e) {
        resumo.erro = resumo.erro || e.message;
      }
      for (const l of linhas) {
        if (jaTem.has(l.id)) resumo.atualizados++;
        else resumo.novos++;
      }
      /* Live que estava no ar e sumiu (apagada ou ficou privada): sai do banco. */
      const sumiram = conhecidos.results
        .filter((x) => x.ao_vivo === 1 && !respondidos.has(x.youtube_id) && !resumo.erro)
        .map((x) => x.youtube_id);
      resumo.removidos = sumiram.length;

      const gravar = [];
      if (linhas.length) {
        gravar.push(env.DB.prepare(
          'INSERT INTO videos_canal (youtube_id, canal_id, canal_titulo, titulo, publicado_em, duracao, ao_vivo, situacao, coletado_em) ' +
          "SELECT json_extract(value, '$.id'), json_extract(value, '$.canal'), json_extract(value, '$.canalTitulo'), " +
          "json_extract(value, '$.titulo'), json_extract(value, '$.publicado'), json_extract(value, '$.duracao'), " +
          "json_extract(value, '$.aoVivo'), json_extract(value, '$.situacao'), json_extract(value, '$.quando') " +
          'FROM json_each(?) WHERE true ' +
          'ON CONFLICT(youtube_id) DO UPDATE SET canal_titulo = excluded.canal_titulo, titulo = excluded.titulo, ' +
          'publicado_em = excluded.publicado_em, duracao = excluded.duracao, ao_vivo = excluded.ao_vivo, ' +
          'situacao = excluded.situacao, coletado_em = excluded.coletado_em')
          .bind(JSON.stringify(linhas)));
      }
      if (sumiram.length) {
        gravar.push(env.DB.prepare('DELETE FROM videos_canal WHERE youtube_id IN (SELECT value FROM json_each(?))')
          .bind(JSON.stringify(sumiram)));
      }
      gravar.push(env.DB.prepare(
        'INSERT INTO canais_coleta (canal_id, coletado_em) SELECT value, ? FROM json_each(?) WHERE true ' +
        'ON CONFLICT(canal_id) DO UPDATE SET coletado_em = excluded.coletado_em')
        .bind(t, JSON.stringify(consultados)));
      await env.DB.batch(gravar);
    }
  }

  /* Limpeza (só na coleta geral): vídeos velhos e canais que ninguém aprova mais. */
  if (!opcoes.familiaId) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM videos_canal WHERE publicado_em < ? AND ao_vivo = 0').bind(limite - 5 * 86400),
      env.DB.prepare('DELETE FROM videos_canal WHERE canal_id NOT IN (SELECT value FROM json_each(?))')
        .bind(JSON.stringify(todos)),
      env.DB.prepare('DELETE FROM canais_coleta WHERE canal_id NOT IN (SELECT value FROM json_each(?))')
        .bind(JSON.stringify(todos))
    ]);
  }
  return resumo;
}
