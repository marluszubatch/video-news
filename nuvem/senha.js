/*
 * Video News (nuvem) — hash de senha e tokens, só com Web Crypto
 * (funciona no Worker da Cloudflare e no Node, para os testes).
 *
 * PBKDF2-SHA256 com 100.000 iterações: é o máximo que o Worker aceita.
 */

export const ITERACOES = 100000;

const codificador = new TextEncoder();

function paraBase64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function deBase64(texto) {
  const s = atob(texto);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

async function derivar(senha, sal, iteracoes) {
  const chave = await crypto.subtle.importKey('raw', codificador.encode(senha), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteracoes }, chave, 256);
  return new Uint8Array(bits);
}

/* Comparação que leva o mesmo tempo acerte ou erre. */
function iguais(a, b) {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a[i] ^ b[i];
  return dif === 0;
}

export async function gerarHashSenha(senha) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivar(senha, sal, ITERACOES);
  return 'pbkdf2-sha256$' + ITERACOES + '$' + paraBase64(sal) + '$' + paraBase64(hash);
}

export async function conferirSenha(senha, guardado) {
  const partes = String(guardado || '').split('$');
  if (partes.length !== 4 || partes[0] !== 'pbkdf2-sha256') return false;
  const iteracoes = Number(partes[1]);
  if (!(iteracoes > 0 && iteracoes <= ITERACOES)) return false;
  const hash = await derivar(senha, deBase64(partes[2]), iteracoes);
  return iguais(hash, deBase64(partes[3]));
}

/* Texto aleatório seguro para tokens (base64 de URL, sem "=" no fim). */
export function tokenAleatorio(bytes = 32) {
  return paraBase64(crypto.getRandomValues(new Uint8Array(bytes)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/* O banco guarda só o SHA-256 dos tokens: vazar o banco não entrega sessões. */
export async function hashToken(token) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', codificador.encode(String(token))));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function textosIguais(a, b) {
  return iguais(codificador.encode(String(a)), codificador.encode(String(b)));
}

/* Código da TV: 6 letras e números sem os que se confundem na tela (0/O, 1/I). */
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function codigoDeTv() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => ALFABETO[b % ALFABETO.length]).join('');
}
