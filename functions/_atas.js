// Fase 2 – ata da reunião: título (o texto continua no Word), assinatura da lista de presença pelos participantes,
// documento final (lista de presença + assinaturas + votações nominais) com código e QR Code, e validação pública.
// Fluxo: secretário cadastra o título → administrador aprova → participantes presentes assinam na Sala (conta Google)
// → com a reunião encerrada, o secretário encerra as assinaturas → o painel gera o PDF, que fica guardado com a sua
// "impressão digital" (SHA-256). Em /validar qualquer pessoa confere o código ou o próprio arquivo PDF.
import { json, erro, texto, agora, novoId, registrar, codigoVerificacao, sha256 } from './_lib.js';
import { cpfParcial } from './_sala.js';
import { situacao, votacoesDa } from './_reunioes.js';

const NOME_VOTO = { favor: 'A favor', contra: 'Contra', abstencao: 'Abstenção' };
const sigla = c => String(c || '').toUpperCase();
const LIMITE_PDF = 10 * 1024 * 1024;

async function corpo(request) { try { return await request.json(); } catch { return {}; } }
const ataDa = (env, rid) => env.DB.prepare('SELECT * FROM atas WHERE reuniao_id = ?').bind(rid).first();
const papelDe = p => p.numero ? `${p.papel} · cadeira ${p.numero}` : 'Convidado(a)';

// CPF de cada presente: o do cadastro na Sala (conta Google) ou, se não houver, o informado na aba Membros
async function cpfsDe(env, chaves) {
  const emails = chaves.filter(k => k.includes('@')), reps = chaves.filter(k => k.startsWith('rep:')).map(k => k.slice(4)), out = {};
  const q = async (sql, l) => {   // em partes de 90 (limite de parâmetros do D1)
    const r = [];
    for (let i = 0; i < l.length; i += 90) { const p = l.slice(i, i + 90); r.push(...(await env.DB.prepare(sql.replace('?L', p.map(() => '?').join(','))).bind(...p).all()).results); }
    return r;
  };
  for (const x of await q("SELECT id, lower(email) email, cpf FROM representantes WHERE cpf <> '' AND (id IN (?L))", reps)) out['rep:' + x.id] = x.cpf;
  for (const x of await q("SELECT lower(email) email, cpf FROM representantes WHERE cpf <> '' AND lower(email) IN (?L)", emails)) out[x.email] = x.cpf;
  for (const x of await q("SELECT email, cpf FROM cadastros WHERE cpf <> '' AND email IN (?L)", emails)) out[x.email] = x.cpf;
  return out;
}

// O registro de presença na reunião (pelo participante com a conta Google ou pela mesa) já é a assinatura da lista:
// cada presente recebe o seu código A-, com a data e a hora da presença. Quem teve a presença retirada perde a assinatura.
async function assinarPresentes(env, a, s) {
  if (!a || a.status === 'fechada') return;
  const ja = {}; for (const x of (await env.DB.prepare('SELECT chave, cpf FROM assinaturas WHERE ata_id = ?').bind(a.id).all()).results) ja[x.chave] = x;
  const presentes = {}; for (const p of s.presentes) presentes[p.chave] = 1;
  const cpfs = await cpfsDe(env, s.presentes.map(p => p.chave)), cpfDe = p => cpfParcial(cpfs[p.chave] || '');
  const novos = s.presentes.filter(p => !ja[p.chave]), sair = Object.keys(ja).filter(k => !presentes[k]);
  const mudou = s.presentes.filter(p => ja[p.chave] && (ja[p.chave].cpf || '') !== cpfDe(p));   // CPF informado depois na aba Membros
  if (!novos.length && !sair.length && !mudou.length) return;
  const emails = novos.filter(p => p.chave.includes('@')).map(p => p.chave);
  const cad = {};
  if (emails.length) for (const k of (await env.DB.prepare(`SELECT email, nome, entidade FROM cadastros WHERE email IN (${emails.map(() => '?').join(',')})`).bind(...emails).all()).results) cad[k.email] = k;
  const ops = novos.map(p => {
    const k = cad[p.chave] || {};
    return env.DB.prepare('INSERT OR IGNORE INTO assinaturas (ata_id, chave, email, nome, entidade, papel, cpf, codigo, quando) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(a.id, p.chave, p.chave.includes('@') ? p.chave : null, k.nome || p.nome, p.instituicao || k.entidade || p.entidade || '', papelDe(p) + (p.instituicao ? ' · ' + p.instituicao : ''),
        cpfDe(p), codigoVerificacao('A'), p.checkin_em || agora());
  });
  for (const p of mudou) ops.push(env.DB.prepare('UPDATE assinaturas SET cpf = ? WHERE ata_id = ? AND chave = ?').bind(cpfDe(p), a.id, p.chave));
  for (const k of sair) ops.push(env.DB.prepare('DELETE FROM assinaturas WHERE ata_id = ? AND chave = ?').bind(a.id, k));
  await env.DB.batch(ops);
}

// resumo para o painel da reunião
export async function resumoAta(env, rid, s) {
  const a = await ataDa(env, rid);
  const podem = s.presentes.length;
  if (!a) return { podem };
  await assinarPresentes(env, a, s);
  const ass = (await env.DB.prepare('SELECT chave, nome, papel, codigo, quando FROM assinaturas WHERE ata_id = ? ORDER BY quando').bind(a.id).all()).results;
  return { podem, id: a.id, titulo: a.titulo, status: a.status, codigo: a.codigo, criado_em: a.criado_em, aprovado_em: a.aprovado_em, fechada_em: a.fechada_em,
    pdf: a.pdf ? '/arquivos/' + a.pdf : '', pdf_hash: a.pdf_hash || '', assinaturas: ass };
}

// conteúdo do documento (lista de presença, assinaturas, instalação e votações nominais); também serve de prévia
export async function montarDocumento(env, r, ata) {
  const s = await situacao(env, r);
  const [ev, cads, vs, vt, ass] = await env.DB.batch([
    env.DB.prepare('SELECT tipo, quando, dados FROM reuniao_eventos WHERE reuniao_id = ? ORDER BY quando').bind(r.id),
    env.DB.prepare('SELECT k.email, k.cpf, k.entidade FROM cadastros k JOIN presencas p ON p.chave = k.email WHERE p.reuniao_id = ? AND p.checkin_em IS NOT NULL').bind(r.id),
    env.DB.prepare("SELECT * FROM votacoes WHERE reuniao_id = ? AND status = 'encerrada' ORDER BY ordem").bind(r.id),
    env.DB.prepare("SELECT v.* FROM votos v JOIN votacoes x ON x.id = v.votacao_id WHERE x.reuniao_id = ? AND x.status = 'encerrada'").bind(r.id),
    env.DB.prepare('SELECT chave, codigo, quando FROM assinaturas WHERE ata_id = ?').bind(ata ? ata.id : '')
  ]);
  const cad = {}; for (const k of cads.results) cad[k.email] = k;
  const cpfs = await cpfsDe(env, s.presentes.map(p => p.chave));
  const assin = {}; for (const a of ass.results) assin[a.chave] = a;
  const ordem = p => (p.numero ? 0 : 1);
  const participantes = s.presentes.slice().sort((a, b) => ordem(a) - ordem(b) || (a.numero || 0) - (b.numero || 0) || a.nome.localeCompare(b.nome)).map(p => {
    const k = cad[p.chave], a = assin[p.chave];
    return { nome: p.nome, entidade: p.instituicao || (k && k.entidade) || p.entidade || '', participacao: papelDe(p), instituicao: p.instituicao || '', segmento: p.segmento || '',
      cpf: cpfParcial(cpfs[p.chave] || ''), vota: !!p.vota, presenca_em: p.checkin_em,
      assinatura: a ? { codigo: a.codigo, quando: a.quando } : null };
  });
  // voto secreto no documento: só o resultado (quem votou e como fica só no painel da mesa e dos administradores)
  const votacoes = vs.results.map(v => {
    const res = v.resultado ? JSON.parse(v.resultado) : {};
    return { ordem: v.ordem, titulo: v.titulo, codigo: v.codigo || '', encerrada_em: v.encerrada_em, favor: res.favor || 0, contra: res.contra || 0, abstencao: res.abstencao || 0, resultado: res.resultado || '',
      votantes: vt.results.filter(x => x.votacao_id === v.id).length };
  });
  return {
    codigo: ata ? ata.codigo : '', titulo: ata ? ata.titulo : '',
    reuniao: { comite: r.comite, sigla: sigla(r.comite), titulo: r.titulo, tipo: r.tipo, data: r.data, hora: r.hora, local: r.local, status: r.status },
    quorum: { total: s.total, necessario: s.necessario, unidade: s.unidade, presentesComVoto: s.comVoto },
    eventos: ev.results.map(e => Object.assign({ tipo: e.tipo, quando: e.quando }, JSON.parse(e.dados || '{}'))),
    participantes, votacoes, gerado_em: agora()
  };
}

// /api/admin/reunioes/:id/ata[/acao]  e  /api/admin/reunioes/:id/documento (prévia)
export async function rotaAta(partes, m, request, env, u, r, admin) {
  const [rec, acao] = partes;
  if (rec === 'documento' && m === 'GET') return json(await montarDocumento(env, r, await ataDa(env, r.id)));
  const a = await ataDa(env, r.id);

  if (m === 'POST' && !acao) {   // cadastra ou corrige o título da ata
    const titulo = texto((await corpo(request)).titulo, 300);
    if (titulo.length < 5) return erro('Escreva o título da ata.');
    if (a) {
      if (a.status === 'fechada') return erro('As assinaturas desta ata já foram encerradas.');
      if (!admin && a.status !== 'pendente') return erro('O título já foi aprovado. Peça ao administrador para corrigir.');
      await env.DB.prepare('UPDATE atas SET titulo = ? WHERE id = ?').bind(titulo, a.id).run();
      await registrar(env, u, 'alterou título da ata', 'reunião', r.id, titulo);
      return json({ ok: true });
    }
    const ano = String(r.data || '').slice(0, 4) || new Date().getFullYear();
    const codigo = `${sigla(r.comite)}-${ano}-${codigoVerificacao('X', 6).slice(2)}`;
    const t = agora();
    await env.DB.prepare('INSERT INTO atas (id, reuniao_id, titulo, status, codigo, autor, criado_em, aprovado_por, aprovado_em) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(novoId('a'), r.id, titulo, admin ? 'assinatura' : 'pendente', codigo, u.email, t, admin ? u.email : null, admin ? t : null).run();
    await registrar(env, u, admin ? 'cadastrou ata (assinaturas abertas)' : 'cadastrou ata (aguarda aprovação)', 'reunião', r.id, titulo);
    return json({ ok: true, codigo });
  }
  if (!a) return erro('Cadastre primeiro o título da ata.', 404);

  if (m === 'GET' && acao === 'dados') return a.dados ? json(semVotoNominal(JSON.parse(a.dados))) : erro('As assinaturas ainda não foram encerradas.');
  if (m === 'POST' && acao === 'aprovar') {
    if (!admin) return erro('Apenas o administrador aprova o título da ata.', 403);
    if (a.status !== 'pendente') return erro('Esta ata já foi aprovada.');
    await env.DB.prepare("UPDATE atas SET status = 'assinatura', aprovado_por = ?, aprovado_em = ? WHERE id = ?").bind(u.email, agora(), a.id).run();
    await registrar(env, u, 'aprovou ata para assinatura', 'reunião', r.id, a.titulo);
    return json({ ok: true });
  }
  if (m === 'POST' && acao === 'fechar') {   // encerra as assinaturas e congela o documento
    if (a.status !== 'assinatura') return erro(a.status === 'pendente' ? 'O título da ata ainda aguarda a aprovação do administrador.' : 'As assinaturas já foram encerradas.');
    if (r.status !== 'encerrada') return erro('Encerre a reunião antes de fechar a lista de presença.');
    await assinarPresentes(env, a, await situacao(env, r));
    const dados = await montarDocumento(env, r, a), txt = JSON.stringify(dados);
    await env.DB.prepare("UPDATE atas SET status = 'fechada', fechada_em = ?, dados = ?, dados_hash = ? WHERE id = ?").bind(dados.gerado_em, txt, await sha256(txt), a.id).run();
    await registrar(env, u, 'encerrou assinaturas da ata', 'reunião', r.id, a.titulo);
    return json(dados);
  }
  if (m === 'POST' && acao === 'pdf') {   // guarda o PDF oficial gerado no painel e a sua impressão digital
    if (a.status !== 'fechada') return erro('Encerre as assinaturas antes de gerar o PDF oficial.');
    if (a.pdf && !admin) return erro('O PDF oficial já foi gerado. Apenas o administrador pode gerar de novo.');
    if (!env.ARQUIVOS) return erro('Armazenamento de arquivos não configurado.', 500);
    const buf = await request.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > LIMITE_PDF || new TextDecoder().decode(buf.slice(0, 5)) !== '%PDF-') return erro('Arquivo PDF inválido.');
    const chave = `atas/${a.codigo}.pdf`, hash = await sha256(buf);
    await env.ARQUIVOS.put(chave, buf, { metadata: { tipo: 'application/pdf', nome: `${a.codigo}.pdf`, enviadoPor: u.email } });
    await env.DB.prepare('UPDATE atas SET pdf = ?, pdf_hash = ? WHERE id = ?').bind(chave, hash, a.id).run();
    await registrar(env, u, 'gerou PDF da lista de presença', 'reunião', r.id, `${a.titulo} (${a.codigo})`);
    return json({ ok: true, url: '/arquivos/' + chave, hash });
  }
  if (m === 'POST' && acao === 'reabrir') {
    if (!admin) return erro('Apenas o administrador reabre as assinaturas.', 403);
    if (a.status !== 'fechada') return erro('As assinaturas não estão encerradas.');
    await env.DB.prepare("UPDATE atas SET status = 'assinatura', fechada_em = NULL, dados = NULL, dados_hash = NULL, pdf = NULL, pdf_hash = NULL WHERE id = ?").bind(a.id).run();
    await registrar(env, u, 'reabriu assinaturas da ata (PDF anterior deixa de valer)', 'reunião', r.id, a.titulo);
    return json({ ok: true });
  }
  if (m === 'DELETE' && !acao) {
    if (a.status === 'fechada') return erro('A lista desta ata já foi encerrada e não pode ser excluída.');
    await env.DB.batch([env.DB.prepare('DELETE FROM assinaturas WHERE ata_id = ?').bind(a.id), env.DB.prepare('DELETE FROM atas WHERE id = ?').bind(a.id)]);
    await registrar(env, u, 'excluiu ata', 'reunião', r.id, a.titulo);
    return json({ ok: true });
  }
  return erro('Operação não permitida.', 405);
}

// ---------- Sala de Reuniões: o participante assina ----------
export async function atasParaAssinar(env, email) {
  const r = await env.DB.prepare(`SELECT a.id, a.titulo, a.status, a.codigo, r.titulo reuniao, r.comite, r.data, r.apelido, s.codigo assinatura, s.quando
    FROM atas a JOIN reunioes r ON r.id = a.reuniao_id JOIN presencas p ON p.reuniao_id = r.id AND p.chave = ?1 AND p.checkin_em IS NOT NULL
    LEFT JOIN assinaturas s ON s.ata_id = a.id AND s.chave = ?1
    WHERE a.status IN ('assinatura', 'fechada') ORDER BY (a.status = 'fechada'), r.data DESC LIMIT 20`).bind(email).all();
  return r.results;
}
export async function assinarAta(env, s, ataId) {
  const a = await env.DB.prepare('SELECT * FROM atas WHERE id = ?').bind(String(ataId || '').slice(0, 40)).first();
  if (!a) throw new Error('Ata não encontrada.');
  if (a.status !== 'assinatura') throw new Error(a.status === 'fechada' ? 'As assinaturas desta ata já foram encerradas.' : 'Esta ata ainda não está aberta para assinatura.');
  const ja = await env.DB.prepare('SELECT codigo, quando FROM assinaturas WHERE ata_id = ? AND chave = ?').bind(a.id, s.email).first();
  if (ja) return ja;
  const r = await env.DB.prepare('SELECT * FROM reunioes WHERE id = ?').bind(a.reuniao_id).first();
  const me = (await situacao(env, r)).presentes.find(p => p.chave === s.email);
  if (!me) throw new Error('Só assina a lista quem teve a presença registrada nesta reunião.');
  const k = await env.DB.prepare('SELECT nome, entidade, cpf FROM cadastros WHERE email = ?').bind(s.email).first();
  if (!k) throw new Error('Complete o seu cadastro antes de assinar.');
  const codigo = codigoVerificacao('A'), quando = agora();
  await env.DB.prepare('INSERT INTO assinaturas (ata_id, chave, email, nome, entidade, papel, cpf, codigo, quando) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(a.id, s.email, s.email, k.nome, k.entidade, papelDe(me) + (me.instituicao ? ' · ' + me.instituicao : ''), cpfParcial(k.cpf), codigo, quando).run();
  return { codigo, quando };
}

// ---------- validação pública (/api/validar) ----------
// listas fechadas antes do voto secreto podem ter os votos nominais guardados: nunca saem na validação pública
function semVotoNominal(d) {
  for (const v of d.votacoes || []) { if (v.votos) { v.votantes = v.votos.length; delete v.votos; } }
  for (const p of d.participantes || []) delete p.modo;
  return d;
}
const publicaReuniao = r =>({ comite: r.comite, sigla: sigla(r.comite), titulo: r.titulo, tipo: r.tipo, data: r.data, hora: r.hora, local: r.local });
async function documento(env, a) {
  const r = await env.DB.prepare('SELECT * FROM reunioes WHERE id = ?').bind(a.reuniao_id).first();
  const base = { tipo: 'documento', codigo: a.codigo, titulo: a.titulo, situacao: a.status, reuniao: r ? publicaReuniao(r) : null };
  if (a.status === 'fechada') return Object.assign(base, { fechada_em: a.fechada_em, dados: semVotoNominal(JSON.parse(a.dados || '{}')), dados_hash: a.dados_hash, pdf: a.pdf ? '/arquivos/' + a.pdf : '', pdf_hash: a.pdf_hash || '' });
  const ass = (await env.DB.prepare('SELECT nome, entidade, papel, cpf, codigo, quando FROM assinaturas WHERE ata_id = ? ORDER BY quando').bind(a.id).all()).results;
  return Object.assign(base, { assinaturas: ass });
}
export async function validar(env, c, h) {
  if (h) {
    if (!/^[0-9a-f]{64}$/.test(h)) return null;
    const a = await env.DB.prepare('SELECT * FROM atas WHERE pdf_hash = ?').bind(h).first();
    return a ? Object.assign(await documento(env, a), { arquivoConfere: true }) : null;
  }
  c = String(c || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 40);
  if (/^A-[A-Z0-9]{8}$/.test(c)) {
    const s = await env.DB.prepare('SELECT s.nome, s.entidade, s.papel, s.cpf, s.codigo, s.quando, a.titulo, a.codigo doc, a.status, a.reuniao_id FROM assinaturas s JOIN atas a ON a.id = s.ata_id WHERE s.codigo = ?').bind(c).first();
    if (!s) return null;
    const r = await env.DB.prepare('SELECT * FROM reunioes WHERE id = ?').bind(s.reuniao_id).first();
    return { tipo: 'assinatura', codigo: s.codigo, nome: s.nome, entidade: s.entidade, papel: s.papel, cpf: s.cpf, quando: s.quando, ata: { titulo: s.titulo, codigo: s.doc, situacao: s.status }, reuniao: r ? publicaReuniao(r) : null };
  }
  if (/^V-[A-Z0-9]{8}$/.test(c)) {
    // voto secreto: confirma só que o voto foi registrado e contado, sem dizer de quem nem qual
    const v = await env.DB.prepare('SELECT v.quando, v.codigo, x.titulo, x.status, x.resultado, x.codigo vcod, x.reuniao_id FROM votos v JOIN votacoes x ON x.id = v.votacao_id WHERE v.codigo = ?').bind(c).first();
    if (!v) return null;
    const r = await env.DB.prepare('SELECT * FROM reunioes WHERE id = ?').bind(v.reuniao_id).first();
    return { tipo: 'voto', codigo: v.codigo, quando: v.quando,
      votacao: { titulo: v.titulo, situacao: v.status, codigo: v.vcod || '', resultado: v.resultado ? JSON.parse(v.resultado).resultado : '' }, reuniao: r ? publicaReuniao(r) : null };
  }
  if (/^VT-[A-Z0-9]{8}$/.test(c)) {
    const x = await env.DB.prepare('SELECT * FROM votacoes WHERE codigo = ?').bind(c).first();
    if (!x) return null;
    const r = await env.DB.prepare('SELECT * FROM reunioes WHERE id = ?').bind(x.reuniao_id).first();
    const lista = (await votacoesDa(env, x.reuniao_id, null)).find(v => v.id === x.id) || {};
    const n = (await env.DB.prepare('SELECT COUNT(*) n FROM votos WHERE votacao_id = ?').bind(x.id).first()).n;
    return { tipo: 'votacao', codigo: x.codigo, titulo: x.titulo, encerrada_em: x.encerrada_em, favor: lista.favor, contra: lista.contra, abstencao: lista.abstencao, resultado: lista.resultado, votantes: n, reuniao: r ? publicaReuniao(r) : null };
  }
  const a = await env.DB.prepare('SELECT * FROM atas WHERE codigo = ?').bind(c).first();
  return a && a.status !== 'pendente' ? await documento(env, a) : null;
}
