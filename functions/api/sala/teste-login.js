// Teste periódico do login Google. O Google apaga o ID do cliente após 6 meses sem uso;
// cada teste é um login real e fica registrado aqui (data e e-mail de quem testou).
import { json, erro, preparar, agora } from '../../_lib.js';
import { verificarGoogle } from '../../_google.js';

const CHAVE = 'google_ultimo_login';

export async function onRequestGet({ env }) {
  await preparar(env);
  const r = await env.DB.prepare('SELECT valor FROM config WHERE chave = ?').bind(CHAVE).first();
  let quando = null;
  try { quando = r ? JSON.parse(r.valor).quando : null; } catch { quando = null; }
  return json({ quando });
}

export async function onRequestPost({ request, env }) {
  const origem = request.headers.get('origin');
  if (origem && origem !== new URL(request.url).origin) return erro('Origem não permitida.', 403);
  await preparar(env);
  let corpo;
  try { corpo = await request.json(); } catch { return erro('Pedido inválido.'); }
  const g = await verificarGoogle(corpo && corpo.credential, env);
  if (!g) return erro('Não foi possível confirmar o login com o Google.', 401);
  const quando = agora();
  await env.DB.prepare('INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor')
    .bind(CHAVE, JSON.stringify({ quando, email: g.email })).run();
  return json({ ok: true, quando, nome: g.nome });
}
