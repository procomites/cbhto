// Composição dos comitês: cadeiras (titular/suplente) e seus representantes.
// Edição: administrador (qualquer comitê) e presidente (só o próprio). Secretário consulta.
// As alterações vão direto para o site (página do comitê, aba Membros).
import { json, erro, texto, agora, novoId, registrar, COMITES } from './_lib.js';
import { cpfParcial, cpfFormatado, cpfValido } from './_sala.js';

const VAGAS = ['Titular', 'Suplente'];
const SEGMENTOS = ['Poder Público', 'Sociedade Civil', 'Usuários de Água'];
async function corpo(request) { try { return await request.json(); } catch { return {}; } }

function normSegmento(s) {
  const t = String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (t.includes('poder')) return 'Poder Público';
  if (t.includes('socied')) return 'Sociedade Civil';
  if (t.includes('usuar')) return 'Usuários de Água';
  return '';
}
const normVaga = v => /supl/i.test(String(v || '')) ? 'Suplente' : 'Titular';
const emailOk = e => !e || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

// "Fulano (Presidente) / Beltrano" -> [{nome:'Fulano', funcao:'Presidente'}, {nome:'Beltrano', funcao:''}]
export function separarRepresentantes(txt) {
  // "Fulano (Titular) Beltrano (Suplente)": parêntese seguido de outro nome também separa
  return String(txt || '').replace(/\)\s+(?=[A-ZÀ-Ú])/g, ') / ').split(/\s*\/\s*/).map(p => {
    let nome = p.replace(/\s+/g, ' ').trim(), funcao = '';
    const par = nome.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    if (par) { nome = par[1].trim(); funcao = par[2].trim(); }
    const pre = nome.match(/^([A-Za-zÀ-ÿ.\s]{3,30}):\s*(.+)$/);
    if (pre) { funcao = funcao || pre[1].trim(); nome = pre[2].trim(); }
    return { nome: nome.slice(0, 120), funcao: funcao.slice(0, 80) };
  }).filter(r => r.nome && !/^vaga$/i.test(r.nome) && r.nome.length > 1);
}

async function listar(env, comite) {
  const [c, r] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM cadeiras WHERE comite = ? ORDER BY numero, (vaga = \'Suplente\'), ordem').bind(comite),
    env.DB.prepare(`SELECT r.*, (k.email IS NOT NULL) cadastrado FROM representantes r JOIN cadeiras c ON c.id = r.cadeira_id
      LEFT JOIN cadastros k ON k.email = lower(r.email) AND r.email <> '' WHERE c.comite = ? ORDER BY r.ordem, r.criado_em`).bind(comite)
  ]);
  const porCad = {};
  // o CPF completo nunca sai do servidor: o painel recebe só a forma parcial
  for (const x of r.results) (porCad[x.cadeira_id] = porCad[x.cadeira_id] || []).push(Object.assign(x, { cpf: cpfParcial(x.cpf || '') }));
  return c.results.map(x => ({ ...x, representantes: porCad[x.id] || [] }));
}

// Versão pública (sem e-mails), no formato que o site já usa: {cadeira, vaga, segmento, instituicao, representante}
export async function composicaoPublicada(env) {
  const [c, r, h] = await env.DB.batch([
    env.DB.prepare("SELECT id, comite, numero, vaga, segmento, instituicao FROM cadeiras ORDER BY comite, numero, (vaga = 'Suplente'), ordem"),
    env.DB.prepare('SELECT cadeira_id, nome, funcao FROM representantes ORDER BY ordem, criado_em'),
    env.DB.prepare("SELECT item_id comite, MAX(quando) quando FROM historico WHERE tipo = 'membros' GROUP BY item_id")
  ]);
  const atualizada = {};
  for (const x of h.results) atualizada[x.comite] = x.quando;
  const porCad = {};
  for (const x of r.results) (porCad[x.cadeira_id] = porCad[x.cadeira_id] || []).push(x.funcao ? `${x.nome} (${x.funcao})` : x.nome);
  const saida = {};
  for (const x of c.results) {
    (saida[x.comite] = saida[x.comite] || []).push({ cadeira: String(x.numero), vaga: x.vaga, segmento: x.segmento || '', instituicao: x.instituicao || '', representante: (porCad[x.id] || []).join(' / ') });
  }
  return { composicao: saida, atualizada };
}

// /api/admin/membros[/cadeira|/representante|/importar][/id]
export async function rotaMembros(id, m, request, env, u) {
  const admin = u.perfil === 'admin';
  const [tipo, rid] = String(id || '').split('/');
  const podeEditar = comite => admin || (u.perfil === 'presidente' && u.comite === comite);

  const podeVincular = comite => admin || u.comite === comite;   // presidente ou secretário do comitê

  if (m === 'GET' && !tipo) {
    const comite = new URL(request.url).searchParams.get('comite') || u.comite;
    if (!COMITES.includes(comite)) return erro('Escolha o comitê.');
    if (!admin && comite !== u.comite) return erro('Você só consulta o seu comitê.', 403);
    return json({ comite, podeEditar: podeEditar(comite), podeVincular: podeVincular(comite), cadeiras: await listar(env, comite) });
  }

  // pessoas que se cadastraram na Sala de Reuniões indicando este comitê
  if (m === 'GET' && tipo === 'cadastros') {
    const comite = new URL(request.url).searchParams.get('comite') || u.comite;
    if (!COMITES.includes(comite) || !podeVincular(comite)) return erro('Sem acesso aos cadastros deste comitê.', 403);
    const r = await env.DB.prepare(`SELECT k.email, k.nome, k.entidade, k.cpf, k.nascimento, k.telefone, k.criado_em,
      (SELECT COUNT(*) FROM representantes r JOIN cadeiras c ON c.id = r.cadeira_id WHERE lower(r.email) = k.email AND c.comite = ?) vinculos
      FROM cadastros k WHERE (',' || COALESCE(k.comite, '') || ',') LIKE ('%,' || ? || ',%') ORDER BY vinculos, k.nome`).bind(comite, comite).all();
    return json(r.results.map(k => ({
      email: k.email, nome: k.nome, entidade: k.entidade, telefone: admin ? k.telefone : '', criado_em: k.criado_em, vinculado: k.vinculos > 0,
      cpf: admin ? cpfFormatado(k.cpf) : cpfParcial(k.cpf), nascimento: admin ? k.nascimento : ''
    })));
  }

  // a mesa retira o comitê do cadastro de quem o marcou sem ter cadeira (titular ou suplente) nele; a pessoa segue como convidada
  if (m === 'POST' && tipo === 'nao-membro') {
    const b = await corpo(request), email = texto(b.email, 200).toLowerCase(), comite = texto(b.comite, 20);
    if (!COMITES.includes(comite) || !podeVincular(comite)) return erro('Apenas o presidente, o secretário do comitê ou o administrador fazem esta alteração.', 403);
    const k = await env.DB.prepare('SELECT nome, comite FROM cadastros WHERE email = ?').bind(email).first();
    if (!k) return erro('Cadastro não encontrado.', 404);
    const lig = await env.DB.prepare('SELECT r.nome FROM representantes r JOIN cadeiras c ON c.id = r.cadeira_id WHERE lower(r.email) = ? AND c.comite = ?').bind(email, comite).first();
    if (lig) return erro(`${k.nome} está ligado(a) a uma cadeira deste comitê. Retire-o(a) da cadeira na composição antes.`);
    const resto = String(k.comite || '').split(',').filter(x => x && x !== comite).join(',');
    await env.DB.prepare('UPDATE cadastros SET comite = ? WHERE email = ?').bind(resto, email).run();
    await registrar(env, u, 'retirou comitê do cadastro (não é membro)', 'membros', comite, k.nome);
    return json({ ok: true });
  }

  // liga um cadastro a uma cadeira: a um representante que já está na lista, ou como nova pessoa na cadeira
  if (m === 'POST' && tipo === 'vincular') {
    const b = await corpo(request), email = texto(b.email, 200).toLowerCase();
    const k = await env.DB.prepare('SELECT * FROM cadastros WHERE email = ?').bind(email).first();
    if (!k) return erro('Cadastro não encontrado.', 404);
    let cad, rep = null;
    if (b.representante_id) {
      rep = await env.DB.prepare('SELECT * FROM representantes WHERE id = ?').bind(texto(b.representante_id, 40)).first();
      if (!rep) return erro('Representante não encontrado.', 404);
      cad = await env.DB.prepare('SELECT * FROM cadeiras WHERE id = ?').bind(rep.cadeira_id).first();
    } else cad = await env.DB.prepare('SELECT * FROM cadeiras WHERE id = ?').bind(texto(b.cadeira_id, 40)).first();
    if (!cad) return erro('Cadeira não encontrada.', 404);
    if (!podeVincular(cad.comite)) return erro('Apenas o presidente, o secretário do comitê ou o administrador vinculam.', 403);
    if (!cad.instituicao) return erro('Esta vaga está em aberto. Preencha a instituição antes de vincular.');
    const rotulo = `Cadeira ${cad.numero} – ${cad.vaga}`;
    if (rep) {
      if (rep.email && rep.email.toLowerCase() !== email) return erro(`${rep.nome} já está ligado(a) a outro e-mail (${rep.email}). Altere o representante antes.`);
      await env.DB.prepare('UPDATE representantes SET email = ?, autor = ? WHERE id = ?').bind(email, u.email, rep.id).run();
      await registrar(env, u, 'vinculou cadastro a representante', 'membros', cad.comite, `${k.nome} → ${rep.nome} (${rotulo})`);
    } else {
      await env.DB.prepare('INSERT INTO representantes (id, cadeira_id, nome, funcao, email, ordem, autor, criado_em) VALUES (?,?,?,?,?,?,?,?)')
        .bind(novoId('rp'), cad.id, k.nome, '', email, 99, u.email, agora()).run();
      await registrar(env, u, 'vinculou cadastro como novo representante', 'membros', cad.comite, `${k.nome} (${rotulo})`);
    }
    return json({ ok: true });
  }

  // carga inicial a partir da planilha de composição 2026 (só quando o comitê ainda não tem cadeiras)
  if (m === 'POST' && tipo === 'importar') {
    const b = await corpo(request), comite = texto(b.comite, 20);
    if (!COMITES.includes(comite)) return erro('Comitê inválido.');
    if (!podeEditar(comite)) return erro('Apenas o presidente do comitê ou o administrador.', 403);
    const ja = await env.DB.prepare('SELECT COUNT(*) n FROM cadeiras WHERE comite = ?').bind(comite).first();
    if (ja.n) return erro('Este comitê já tem cadeiras cadastradas.');
    const lista = Array.isArray(b.membros) ? b.membros.slice(0, 200) : [];
    if (!lista.length) return erro('A planilha não tem membros para este comitê.');
    const t = agora(), cmds = [], segPorNum = {};
    lista.forEach(x => { const s = normSegmento(x.segmento); if (s && !segPorNum[x.cadeira]) segPorNum[x.cadeira] = s; });
    let ordem = 0, ultimoNum = 0;
    for (const x of lista) {
      let num = parseInt(x.cadeira, 10); if (!(num > 0)) num = ultimoNum; ultimoNum = num;
      const cid = novoId('cd');
      cmds.push(env.DB.prepare('INSERT INTO cadeiras (id, comite, numero, vaga, segmento, instituicao, ordem, autor, atualizado_em) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(cid, comite, num, normVaga(x.vaga), normSegmento(x.segmento) || segPorNum[x.cadeira] || '', texto(x.instituicao, 300), ordem++, u.email, t));
      separarRepresentantes(x.representante).forEach((r, i) => cmds.push(
        env.DB.prepare('INSERT INTO representantes (id, cadeira_id, nome, funcao, email, ordem, autor, criado_em) VALUES (?,?,?,?,?,?,?,?)')
          .bind(novoId('rp'), cid, r.nome, r.funcao, '', i, u.email, t)));
    }
    for (let i = 0; i < cmds.length; i += 90) await env.DB.batch(cmds.slice(i, i + 90));
    await registrar(env, u, 'carregou a composição da planilha', 'membros', comite, `${lista.length} vagas`);
    return json({ ok: true, vagas: lista.length });
  }

  if (tipo === 'cadeira') {
    const atual = rid ? await env.DB.prepare('SELECT * FROM cadeiras WHERE id = ?').bind(rid).first() : null;
    if (rid && !atual) return erro('Cadeira não encontrada.', 404);
    const b = m === 'DELETE' ? {} : await corpo(request);
    const comite = atual ? atual.comite : texto(b.comite, 20);
    if (!COMITES.includes(comite)) return erro('Comitê inválido.');
    if (!podeEditar(comite)) return erro('Apenas o presidente do comitê ou o administrador alteram a composição.', 403);
    if (m === 'DELETE') {
      await env.DB.batch([env.DB.prepare('DELETE FROM representantes WHERE cadeira_id = ?').bind(rid), env.DB.prepare('DELETE FROM cadeiras WHERE id = ?').bind(rid)]);
      await registrar(env, u, 'excluiu vaga', 'membros', comite, `Cadeira ${atual.numero} – ${atual.vaga}`);
      return json({ ok: true });
    }
    const numero = parseInt(b.numero, 10);
    if (!(numero > 0 && numero < 1000)) return erro('Informe o número da cadeira.');
    const vaga = VAGAS.includes(b.vaga) ? b.vaga : null; if (!vaga) return erro('Escolha titular ou suplente.');
    const segmento = SEGMENTOS.includes(b.segmento) ? b.segmento : ''; if (!segmento) return erro('Escolha o segmento.');
    const instituicao = texto(b.instituicao, 300);
    if (m === 'POST' && !rid) {
      const cid = novoId('cd');
      await env.DB.prepare('INSERT INTO cadeiras (id, comite, numero, vaga, segmento, instituicao, ordem, autor, atualizado_em) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(cid, comite, numero, vaga, segmento, instituicao, 999, u.email, agora()).run();
      await registrar(env, u, 'criou vaga', 'membros', comite, `Cadeira ${numero} – ${vaga}: ${instituicao || 'vaga em aberto'}`);
      return json({ ok: true, id: cid });
    }
    if (m === 'PUT' && rid) {
      await env.DB.prepare('UPDATE cadeiras SET numero=?, vaga=?, segmento=?, instituicao=?, autor=?, atualizado_em=? WHERE id=?')
        .bind(numero, vaga, segmento, instituicao, u.email, agora(), rid).run();
      await registrar(env, u, 'alterou vaga', 'membros', comite, `Cadeira ${numero} – ${vaga}: ${instituicao || 'vaga em aberto'}`);
      return json({ ok: true });
    }
  }

  if (tipo === 'representante') {
    const atual = rid ? await env.DB.prepare('SELECT r.*, c.comite, c.numero, c.vaga FROM representantes r JOIN cadeiras c ON c.id = r.cadeira_id WHERE r.id = ?').bind(rid).first() : null;
    if (rid && !atual) return erro('Representante não encontrado.', 404);
    const b = m === 'DELETE' ? {} : await corpo(request);
    const cad = atual ? atual : await env.DB.prepare('SELECT * FROM cadeiras WHERE id = ?').bind(texto(b.cadeira_id, 40)).first();
    if (!cad) return erro('Cadeira não encontrada.', 404);
    if (!podeEditar(cad.comite)) return erro('Apenas o presidente do comitê ou o administrador alteram a composição.', 403);
    const rotulo = `Cadeira ${cad.numero} – ${cad.vaga}`;
    if (m === 'DELETE') {
      await env.DB.prepare('DELETE FROM representantes WHERE id = ?').bind(rid).run();
      await registrar(env, u, 'excluiu representante', 'membros', cad.comite, `${atual.nome} (${rotulo})`);
      return json({ ok: true });
    }
    const nome = texto(b.nome, 120); if (nome.length < 3) return erro('Informe o nome completo do representante.');
    const funcao = texto(b.funcao, 80), email = texto(b.email, 200).toLowerCase();
    if (!emailOk(email)) return erro('E-mail inválido.');
    // CPF opcional (vai para a lista de presença, sempre parcial): vazio mantém o atual; "remover" apaga
    const cpfIn = String(b.cpf || '').replace(/\D/g, '');
    if (cpfIn && !cpfValido(cpfIn)) return erro('CPF inválido. Confira os números.');
    const cpf = b.removerCpf ? '' : cpfIn || (atual && atual.cpf) || '';
    if (m === 'POST' && !rid) {
      await env.DB.prepare('INSERT INTO representantes (id, cadeira_id, nome, funcao, email, cpf, ordem, autor, criado_em) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(novoId('rp'), cad.id, nome, funcao, email, cpf, 99, u.email, agora()).run();
      await registrar(env, u, 'incluiu representante', 'membros', cad.comite, `${nome} (${rotulo})`);
      return json({ ok: true });
    }
    if (m === 'PUT' && rid) {
      await env.DB.prepare('UPDATE representantes SET nome=?, funcao=?, email=?, cpf=?, autor=? WHERE id=?').bind(nome, funcao, email, cpf, u.email, rid).run();
      await registrar(env, u, 'alterou representante', 'membros', cad.comite, `${nome} (${rotulo})`);
      return json({ ok: true });
    }
  }
  return erro('Operação não permitida.', 405);
}
