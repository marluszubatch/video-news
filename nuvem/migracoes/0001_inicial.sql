-- Video News: contas de quem faz a curadoria, catálogo por família, TVs
-- pareadas e os vídeos coletados dos canais aprovados.
-- Datas em segundos desde 1970 (UTC).

-- Uma família tem quem faz a curadoria, o catálogo e as TVs.
CREATE TABLE familias (
  id         TEXT PRIMARY KEY,
  criada_em  INTEGER NOT NULL
);

-- senha: "pbkdf2-sha256$iteracoes$sal$hash" (nunca a senha em si)
CREATE TABLE usuarios (
  id          TEXT PRIMARY KEY,
  familia_id  TEXT NOT NULL REFERENCES familias(id),
  email       TEXT NOT NULL UNIQUE,
  senha       TEXT NOT NULL,
  criado_em   INTEGER NOT NULL
);

-- Guarda só o hash do token do cookie.
CREATE TABLE sessoes (
  token_hash  TEXT PRIMARY KEY,
  usuario_id  TEXT NOT NULL REFERENCES usuarios(id),
  criada_em   INTEGER NOT NULL,
  expira_em   INTEGER NOT NULL
);
CREATE INDEX sessoes_usuario ON sessoes(usuario_id);

-- As regras da curadoria em JSON (canais, temas, palavras bloqueadas,
-- vídeos avulsos, ajustes), o mesmo formato do backup.
-- versao sobe a cada gravação: quem grava sobre uma versão velha recebe 409.
CREATE TABLE catalogos (
  familia_id     TEXT PRIMARY KEY REFERENCES familias(id),
  dados          TEXT NOT NULL,
  versao         INTEGER NOT NULL,
  atualizado_em  INTEGER NOT NULL
);

-- TV pareada: só lê. Guarda só o hash do token.
CREATE TABLE tvs (
  id             TEXT PRIMARY KEY,
  familia_id     TEXT NOT NULL REFERENCES familias(id),
  nome           TEXT NOT NULL,
  token_hash     TEXT NOT NULL UNIQUE,
  criada_em      INTEGER NOT NULL,
  ultimo_acesso  INTEGER
);
CREATE INDEX tvs_familia ON tvs(familia_id);

-- Código mostrado na TV enquanto ela espera alguém digitar na curadoria.
CREATE TABLE pareamentos (
  codigo        TEXT PRIMARY KEY,
  segredo_hash  TEXT NOT NULL UNIQUE,
  ip            TEXT,
  criado_em     INTEGER NOT NULL,
  expira_em     INTEGER NOT NULL,
  familia_id    TEXT,
  nome          TEXT
);
CREATE INDEX pareamentos_ip ON pareamentos(ip, criado_em);

-- Tentativas que falharam (senha errada, código errado...) e coletas pedidas
-- à mão, para frear abusos. chave: "email:...", "ip:...", "parear:...", "coleta:...".
CREATE TABLE tentativas (
  chave   TEXT NOT NULL,
  quando  INTEGER NOT NULL
);
CREATE INDEX tentativas_chave ON tentativas(chave, quando);

-- Vídeos recentes dos canais aprovados, trazidos pela coleta agendada
-- (nuvem/coleta.js). Um vídeo vale para todas as famílias que aprovaram o
-- canal. situacao: 'ok' ou 'bloqueado' (privado ou o dono não deixa passar
-- fora do YouTube: guardado só para não ser consultado de novo).
-- ao_vivo = 1 enquanto a transmissão está no ar.
CREATE TABLE videos_canal (
  youtube_id    TEXT PRIMARY KEY,
  canal_id      TEXT NOT NULL,
  canal_titulo  TEXT NOT NULL DEFAULT '',
  titulo        TEXT NOT NULL,
  publicado_em  INTEGER NOT NULL,
  duracao       INTEGER NOT NULL DEFAULT 0,
  ao_vivo       INTEGER NOT NULL DEFAULT 0,
  situacao      TEXT NOT NULL DEFAULT 'ok',
  coletado_em   INTEGER NOT NULL
);
CREATE INDEX videos_canal_canal ON videos_canal(canal_id, publicado_em);

-- Quando cada canal foi consultado pela última vez. Com mais canais do que
-- cabem numa coleta, os consultados há mais tempo vão primeiro.
CREATE TABLE canais_coleta (
  canal_id     TEXT PRIMARY KEY,
  coletado_em  INTEGER NOT NULL
);
