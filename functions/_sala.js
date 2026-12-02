// Sala de Reuniões: sessão do participante (login com Google) e cadastro.
// A sessão é um cookie assinado (HMAC-SHA256) com o e-mail e a validade; a chave fica no banco (config) ou em SALA_SEGREDO.
import { agora } from './_lib.js';

const COOKIE = 'cbhto_sala';
const DIAS = 30;
const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return atob(s); };

let chaveCache = null;
async function chave(env) {
  if (chaveCache) return chaveCache;
  let seg = env.SALA_SEGREDO;
  if (!seg) {
    const r = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'sala_segredo'").first();
    if (r) seg = r.valor;
    else {
      seg = b64u(crypto.getRandomValues(new Uint8Array(32)));
      await env.DB.prepare("INSERT OR IGNORE INTO config (chave, valor) VALUES ('sala_segredo', ?)").bind(seg).run();
      seg = (await env.DB.prepare("SELECT valor FROM config WHERE chave = 'sala_segredo'").first()).valor;
    }
  }
  chaveCache = await crypto.subtle.importKey('raw', enc.encode(seg), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  return chaveCache;
}

// assinatura curta (HMAC) para códigos de presença e tíquetes
export async function assinar(env, txt) { return b64u(await crypto.subtle.sign('HMAC', await chave(env), enc.encode(txt))); }

export async function criarSessao(env, email, nome) {
  const carga = b64u(enc.encode(JSON.stringify({ e: email, n: nome, x: Math.floor(Date.now() / 1000) + DIAS * 86400 })));
  const ass = b64u(await crypto.subtle.sign('HMAC', await chave(env), enc.encode(carga)));
  return `${COOKIE}=${carga}.${ass}; Path=/; Max-Age=${DIAS * 86400}; HttpOnly; Secure; SameSite=Lax`;
}
export const sairSessao = () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

export async function lerSessao(request, env) {
  // Somente para testes no computador (wrangler pages dev com DEV_EMAIL). Nunca é usado no site publicado.
  const h = new URL(request.url).hostname;
  if (env.DEV_EMAIL && (h === 'localhost' || h === '127.0.0.1') && !/cbhto_sala_dev=0/.test(request.headers.get('cookie') || ''))
    return { email: String(env.DEV_EMAIL).toLowerCase(), nomeGoogle: 'Teste Local' };
  const m = (request.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([\\w-]+)\\.([\\w-]+)'));
  if (!m) return null;
  try {
    const sig = Uint8Array.from(deB64u(m[2]), c => c.charCodeAt(0));
    if (!await crypto.subtle.verify('HMAC', await chave(env), sig, enc.encode(m[1]))) return null;
    const p = JSON.parse(new TextDecoder().decode(Uint8Array.from(deB64u(m[1]), c => c.charCodeAt(0))));
    if (!p.e || !p.x || p.x < Date.now() / 1000) return null;
    return { email: p.e, nomeGoogle: p.n || '' };
  } catch { return null; }
}

// ---------- CPF ----------
export function cpfValido(v) {
  const d = String(v || '').replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dig = n => { let s = 0; for (let i = 0; i < n; i++) s += +d[i] * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dig(9) === +d[9] && dig(10) === +d[10];
}
export const cpfParcial = d => d && d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : '';
export const cpfFormatado = d => d && d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : '';

// cadeiras às quais o e-mail está ligado (pelo campo e-mail do representante, na aba Membros)
export async function vinculosDo(env, email) {
  const r = await env.DB.prepare(`SELECT c.comite, c.numero, c.vaga, c.segmento, c.instituicao, r.id representante_id, r.nome
    FROM representantes r JOIN cadeiras c ON c.id = r.cadeira_id WHERE lower(r.email) = ? ORDER BY c.comite, c.numero`).bind(String(email).toLowerCase()).all();
  return r.results;
}

export async function registrarUsoGoogle(env, email) {
  await env.DB.prepare('INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor')
    .bind('google_ultimo_login', JSON.stringify({ quando: agora(), email })).run();
}
