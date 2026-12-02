// /api/sala/... – Sala de Reuniões (participantes entram com a conta Google).
//   POST entrar {credential} · GET eu · POST cadastro {...} · POST sair
import { json, erro, preparar, texto, agora, COMITES } from '../../_lib.js';
import { verificarGoogle } from '../../_google.js';
import { criarSessao, sairSessao, lerSessao, cpfValido, cpfParcial, vinculosDo, registrarUsoGoogle } from '../../_sala.js';

async function corpo(request) { try { return await request.json(); } catch { return {}; } }

async function estado(env, s) {
  const c = await env.DB.prepare('SELECT * FROM cadastros WHERE email = ?').bind(s.email).first();
  return {
    logado: true, email: s.email, nomeGoogle: s.nomeGoogle,
    cadastro: c ? { nome: c.nome, entidade: c.entidade, comite: c.comite || '', cpf: cpfParcial(c.cpf), nascimento: c.nascimento, telefone: c.telefone || '', atualizado_em: c.atualizado_em } : null,
    vinculos: await vinculosDo(env, s.email)
  };
}

export async function onRequest({ request, env, params }) {
  try {
    const m = request.method, rota = (params.rota || []).join('/');
    if (m !== 'GET') {
      const origem = request.headers.get('origin');
      if (request.headers.get('x-cbhto-sala') !== '1' || (origem && origem !== new URL(request.url).origin)) return erro('Requisição recusada.', 403);
    }
    await preparar(env);

    if (rota === 'entrar' && m === 'POST') {
      const g = await verificarGoogle((await corpo(request)).credential, env);
      if (!g) return erro('Não foi possível confirmar o login com o Google. Tente de novo.', 401);
      await registrarUsoGoogle(env, g.email);
      const s = { email: g.email, nomeGoogle: g.nome };
      return json(await estado(env, s), 200, { 'set-cookie': await criarSessao(env, g.email, g.nome) });
    }
    if (rota === 'sair' && m === 'POST') return json({ ok: true }, 200, { 'set-cookie': sairSessao() });

    const s = await lerSessao(request, env);
    if (rota === 'eu' && m === 'GET') return json(s ? await estado(env, s) : { logado: false });
    if (!s) return erro('Entre com a sua conta Google.', 401);

    if (rota === 'cadastro' && m === 'POST') {
      const b = await corpo(request);
      const nome = texto(b.nome, 120), entidade = texto(b.entidade, 200), comite = texto(b.comite, 20);
      const cpf = String(b.cpf || '').replace(/\D/g, '').slice(0, 11), nasc = texto(b.nascimento, 10), tel = texto(b.telefone, 20).replace(/[^\d()+\s-]/g, '');
      if (nome.split(' ').filter(Boolean).length < 2) return erro('Escreva o nome completo.');
      if (entidade.length < 2) return erro('Informe a entidade que você representa.');
      if (comite && !COMITES.includes(comite)) return erro('Comitê inválido.');
      const ja = await env.DB.prepare('SELECT cpf FROM cadastros WHERE email = ?').bind(s.email).first();
      const cpfFinal = cpf || (ja && b.manterCpf ? ja.cpf : '');
      if (!cpfValido(cpfFinal)) return erro('CPF inválido. Confira os números.');
      const outro = await env.DB.prepare('SELECT email FROM cadastros WHERE cpf = ? AND email <> ?').bind(cpfFinal, s.email).first();
      if (outro) return erro('Este CPF já está cadastrado com outra conta Google. Fale com o secretário do comitê.');
      const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(nasc), ano = d ? +d[1] : 0, anoAtual = new Date().getFullYear();
      if (!d || ano < anoAtual - 110 || ano > anoAtual - 14) return erro('Informe a data de nascimento.');
      if (!b.aceite) return erro('É preciso concordar com a Política de Privacidade.');
      const t = agora();
      await env.DB.prepare(`INSERT INTO cadastros (email, nome, nome_google, entidade, comite, cpf, nascimento, telefone, aceite_em, criado_em, atualizado_em)
        VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET nome=excluded.nome, nome_google=excluded.nome_google, entidade=excluded.entidade,
        comite=excluded.comite, cpf=excluded.cpf, nascimento=excluded.nascimento, telefone=excluded.telefone, aceite_em=excluded.aceite_em, atualizado_em=excluded.atualizado_em`)
        .bind(s.email, nome, s.nomeGoogle, entidade, comite, cpfFinal, nasc, tel, t, t, t).run();
      return json(await estado(env, s));
    }
    return erro('Rota não encontrada.', 404);
  } catch (e) {
    return erro('Erro no servidor: ' + (e && e.message ? e.message : e), 500);
  }
}
