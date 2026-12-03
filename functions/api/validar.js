// /api/validar?c=<código> ou ?h=<SHA-256 do PDF> – validação pública (sem login) de listas de presença,
// assinaturas, votos e votações. Não devolve e-mails; o CPF sai sempre parcial.
import { json, erro, preparar } from '../_lib.js';
import { validar } from '../_atas.js';

export async function onRequestGet({ request, env }) {
  try {
    await preparar(env);
    const q = new URL(request.url).searchParams;
    const c = q.get('c') || '', h = (q.get('h') || '').toLowerCase();
    if (!c && !h) return erro('Informe o código ou o arquivo.');
    const r = await validar(env, c, h);
    return r ? json(r, 200, { 'cache-control': 'no-store' }) : json({ encontrado: false }, 404, { 'cache-control': 'no-store' });
  } catch (e) {
    return erro('Erro no servidor: ' + (e && e.message ? e.message : e), 500);
  }
}
