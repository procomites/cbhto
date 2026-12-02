// Reuniões dos comitês: cadastro (painel), confirmação de presença, registro de presença por QR Code e quórum.
// Regras de voto: cada número de cadeira tem um voto. Vota o titular presente; o suplente vota só se o titular da mesma cadeira estiver ausente.
// Convidados registram presença, mas não votam nem contam para o quórum.
import { json, erro, texto, agora, novoId, registrar, limparHTML, COMITES } from './_lib.js';
import { assinar, vinculosDo } from './_sala.js';

const TIPOS = ['Ordinária', 'Extraordinária', 'Câmara técnica', 'Outra'];
const JANELA = 30;            // segundos de validade de cada código do QR Code
const TIQUETE_MIN = 30;       // minutos para concluir o login depois de ler o QR Code
const ESPERA_MIN = 5;         // minutos de espera entre as verificações de quórum
const dataOk = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const horaOk = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
const linkOk = s => /^https:\/\/[^\s"'<>`\\]+$/i.test(s || '');
export const hojePalmas = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
async function corpo(request) { try { return await request.json(); } catch { return {}; } }

// pauta em texto rico (editor do painel), limpa pelo mesmo filtro das notícias
async function limparPauta(p) {
  const html = await limparHTML(String(p || '').slice(0, 60000));
  return html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim() ? html : '';
}
// versão em texto simples (para a descrição na agenda do site)
const pautaTexto = h => String(h || '').replace(/<\/(p|li|div|h\d)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, 600);

async function limpar(b) {
  const hora = texto(b.hora, 5), link = texto(b.link, 600), q = parseInt(b.quorum, 10);
  return {
    titulo: texto(b.titulo, 160), tipo: TIPOS.includes(b.tipo) ? b.tipo : 'Ordinária', data: texto(b.data, 10), hora: horaOk(hora) ? hora : '',
    local: texto(b.local, 200), link: linkOk(link) ? link : '', pauta: await limparPauta(b.pauta), convocacao: b.convocacao === '2' ? '2' : '1',
    quorum: q > 0 && q < 200 ? q : null
  };
}

// ---------- código do QR Code (muda a cada 30 s) ----------
const janela = () => Math.floor(Date.now() / 1000 / JANELA);
async function codigo(env, id, j) { return (await assinar(env, `presenca:${id}:${j}`)).slice(0, 12); }
export async function codigoAtual(env, id) { const j = janela(); return { codigo: await codigo(env, id, j), expira: (j + 1) * JANELA * 1000 }; }
async function codigoValido(env, id, c) {
  const j = janela();
  for (const k of [j, j - 1, j - 2, j - 3]) if (c === await codigo(env, id, k)) return true;   // tolera até ~2 minutos
  return false;
}
// link de presença fixo (para o chat da reunião on-line); só funciona enquanto a reunião estiver aberta
export async function codigoLink(env, id) { return (await assinar(env, `link:${id}`)).slice(0, 8); }
export async function gerarTiquete(env, lido) {
  const [id, c] = String(lido || '').split('.');
  if (!id || !c || !/^[\w-]{1,40}$/.test(id)) return null;
  let modo = '';
  if (c.length === 8 && c === await codigoLink(env, id)) modo = 'link';
  else if (await codigoValido(env, id, c)) modo = 'qr';
  if (!modo) return null;
  const x = Math.floor(Date.now() / 1000) + TIQUETE_MIN * 60;
  return `${id}.${x}.${modo}.${(await assinar(env, `tiquete:${id}:${x}:${modo}`)).slice(0, 16)}`;
}
async function lerTiquete(env, t) {
  const [id, x, modo, s] = String(t || '').split('.');
  if (!id || !x || !modo || !s || +x < Date.now() / 1000) return null;
  return s === (await assinar(env, `tiquete:${id}:${x}:${modo}`)).slice(0, 16) ? { id, modo } : null;
}

// ---------- quórum ----------
export async function situacao(env, r) {
  const conjunta = r.comite === 'cbhto';
  const [cads, pres] = await env.DB.batch([
    conjunta ? env.DB.prepare('SELECT id, comite, numero, vaga, segmento, instituicao FROM cadeiras')
      : env.DB.prepare('SELECT id, comite, numero, vaga, segmento, instituicao FROM cadeiras WHERE comite = ? ORDER BY numero, ordem').bind(r.comite),
    env.DB.prepare('SELECT * FROM presencas WHERE reuniao_id = ? ORDER BY checkin_em').bind(r.id)
  ]);
  const respostas = pres.results.filter(p => p.resposta).map(p => ({ chave: p.chave, nome: p.nome, entidade: p.entidade, resposta: p.resposta, respondido_em: p.respondido_em, presente: !!p.checkin_em }));
  if (conjunta) {
    // Reunião do CBHTO (todos os comitês): conta cada comitê representado por ao menos um membro presente.
    const porCad = {}; for (const c of cads.results) porCad[c.id] = c;
    const presentes = pres.results.filter(p => p.checkin_em), segs = {}, votantes = new Set();
    for (const k of COMITES) segs[k.toUpperCase()] = { total: 1, comVoto: 0 };
    for (const p of presentes) { const c = porCad[p.cadeira_id]; if (c && !segs[c.comite.toUpperCase()].comVoto) { segs[c.comite.toUpperCase()].comVoto = 1; votantes.add(p.chave); } }
    const comVoto = Object.values(segs).filter(s => s.comVoto).length, total = COMITES.length, necessario = r.quorum || Math.floor(total / 2) + 1;
    const lista = presentes.map(p => { const c = porCad[p.cadeira_id];
      return { chave: p.chave, nome: p.nome, entidade: p.entidade, checkin_em: p.checkin_em, modo: p.checkin_modo, papel: c ? `${c.vaga} – ${c.comite.toUpperCase()}` : 'Convidado(a)',
        numero: c ? c.numero : null, instituicao: c ? c.instituicao : '', segmento: c ? c.segmento : '', vota: votantes.has(p.chave) }; });
    return { conjunta: true, unidade: 'comitês representados', total, comVoto, necessario, atingido: comVoto >= necessario, segmentos: segs, presentes: lista,
      ausentes: Object.entries(segs).filter(([, s]) => !s.comVoto).map(([k]) => ({ numero: '', segmento: '', instituicao: k })), respostas, convidados: lista.filter(p => !p.numero).length };
  }
  const assentos = new Map(), porCadeira = {};
  for (const c of cads.results) {
    porCadeira[c.id] = c;
    if (!assentos.has(c.numero)) assentos.set(c.numero, { numero: c.numero, segmento: c.segmento, titular: null, suplente: null });
    assentos.get(c.numero)[c.vaga === 'Suplente' ? 'suplente' : 'titular'] = c;
  }
  const validos = [...assentos.values()].filter(a => (a.titular && a.titular.instituicao) || (a.suplente && a.suplente.instituicao));
  const presentes = pres.results.filter(p => p.checkin_em);
  const naCadeira = id => presentes.filter(p => p.cadeira_id === id);
  const votantes = new Set(), segs = {};
  let comVoto = 0; const ausentes = [];
  for (const a of validos) {
    const s = segs[a.segmento] = segs[a.segmento] || { total: 0, comVoto: 0 }; s.total++;
    const t = a.titular ? naCadeira(a.titular.id) : [], su = a.suplente ? naCadeira(a.suplente.id) : [];
    const quem = t[0] || su[0];
    if (quem) { comVoto++; s.comVoto++; votantes.add(quem.chave); }
    else ausentes.push({ numero: a.numero, segmento: a.segmento, instituicao: (a.titular && a.titular.instituicao) || (a.suplente && a.suplente.instituicao) || '' });
  }
  const total = validos.length, necessario = r.quorum || Math.floor(total / 2) + 1;
  const lista = presentes.map(p => {
    const c = porCadeira[p.cadeira_id];
    return { chave: p.chave, nome: p.nome, entidade: p.entidade, checkin_em: p.checkin_em, modo: p.checkin_modo,
      papel: c ? c.vaga : 'Convidado(a)', numero: c ? c.numero : null, instituicao: c ? c.instituicao : '', segmento: c ? c.segmento : '', vota: votantes.has(p.chave) };
  });
  return {
    unidade: 'cadeiras com voto', total, comVoto, necessario, atingido: total > 0 && comVoto >= necessario,
    segmentos: segs, presentes: lista, ausentes, respostas,
    convidados: lista.filter(p => !p.numero).length
  };
}

// cadeira do participante neste comitê (prefere a de titular); na reunião do CBHTO vale a cadeira de qualquer comitê
async function cadeiraDe(env, email, comite) {
  const v = (await vinculosDo(env, email)).filter(x => comite === 'cbhto' || x.comite === comite);
  if (!v.length) return null;
  const t = v.find(x => x.vaga === 'Titular') || v[0];
  const c = await env.DB.prepare('SELECT c.id FROM cadeiras c JOIN representantes r ON r.cadeira_id = c.id WHERE r.id = ?').bind(t.representante_id).first();
  return c ? { id: c.id, ...t } : null;
}

// ---------- /api/admin/reunioes ----------
export async function rotaReunioes(id, m, request, env, u) {
  const admin = u.perfil === 'admin';
  // presidente ou secretário do comitê; reuniões do CBHTO (conjuntas) só o administrador
  const pode = comite => admin || (comite !== 'cbhto' && u.comite === comite);
  const partes = id ? id.split('/') : [];
  const rid = partes[0], sub = partes[1];

  if (m === 'GET' && !rid) {
    const comite = new URL(request.url).searchParams.get('comite') || u.comite;
    const todos = comite === 'todos' && admin;
    if (!todos && (!(COMITES.includes(comite) || comite === 'cbhto') || !pode(comite))) return erro('Sem acesso às reuniões deste comitê.', 403);
    const r = await env.DB.prepare(`SELECT r.*, (SELECT COUNT(*) FROM presencas p WHERE p.reuniao_id = r.id AND p.resposta = 'sim') confirmados,
      (SELECT COUNT(*) FROM presencas p WHERE p.reuniao_id = r.id AND p.checkin_em IS NOT NULL) presentes
      FROM reunioes r ${todos ? '' : 'WHERE r.comite = ?'} ORDER BY r.data DESC, r.hora DESC LIMIT 300`).bind(...(todos ? [] : [comite])).all();
    for (const x of r.results) if (!x.apelido) await gerarApelido(env, x);   // reuniões criadas antes do endereço curto
    return json({ comite, reunioes: r.results });
  }

  if (m === 'POST' && !rid) {
    const b = await corpo(request), d = await limpar(b);
    const comite = admin ? texto(b.comite, 20) : u.comite;
    if (!(COMITES.includes(comite) || comite === 'cbhto') || !pode(comite)) return erro('Escolha o comitê.');
    if (!d.titulo) return erro('Escreva o nome da reunião.');
    if (!dataOk(d.data)) return erro('Informe a data.');
    const nid = novoId('r'), t = agora();
    let agendaId = null;
    if (b.publicarAgenda) {
      agendaId = novoId('e');
      await env.DB.prepare('INSERT INTO agenda (id, comite, titulo, data, hora, local, descricao, link, status, autor, criado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .bind(agendaId, comite === 'cbhto' ? 'geral' : comite, d.titulo, d.data, d.hora, d.local, pautaTexto(d.pauta), d.link, admin ? 'publicado' : 'pendente', u.email, t).run();
    }
    await env.DB.prepare(`INSERT INTO reunioes (id, comite, titulo, tipo, data, hora, local, link, pauta, convocacao, quorum, status, agenda_id, autor, criado_em)
      VALUES (?,?,?,?,?,?,?,?,?,?,?, 'agendada', ?,?,?)`).bind(nid, comite, d.titulo, d.tipo, d.data, d.hora, d.local, d.link, d.pauta, d.convocacao, d.quorum, agendaId, u.email, t).run();
    await registrar(env, u, 'criou reunião', 'reunião', nid, d.titulo);
    return json({ ok: true, id: nid, apelido: await gerarApelido(env, { id: nid, comite, data: d.data }) });
  }

  const r = rid ? await env.DB.prepare('SELECT * FROM reunioes WHERE id = ?').bind(rid).first() : null;
  if (!r) return erro('Reunião não encontrada.', 404);
  if (!pode(r.comite)) return erro('Sem acesso a esta reunião.', 403);

  if (m === 'GET' && sub === 'painel') {
    const s = await situacao(env, r);
    const ev = await env.DB.prepare('SELECT tipo, quando, dados, autor FROM reuniao_eventos WHERE reuniao_id = ? ORDER BY quando').bind(r.id).all();
    const eventos = ev.results.map(e => Object.assign({ tipo: e.tipo, quando: e.quando }, JSON.parse(e.dados || '{}')));
    return json(Object.assign({ reuniao: r, eventos, espera: ESPERA_MIN, apelido: await gerarApelido(env, r) }, s,
      r.status === 'aberta' ? await codigoAtual(env, r.id) : {}));
  }
  // Verificação de quórum (regimento: até 3 chamadas, com 5 minutos de espera entre elas).
  // Depois da 3ª sem quórum, o presidente decide: continuar com os presentes ou encerrar por falta de quórum.
  if (m === 'POST' && ['verificar', 'continuar', 'sem-quorum'].includes(sub)) {
    if (r.status !== 'aberta') return erro('A reunião não está aberta.');
    const ev = (await env.DB.prepare('SELECT tipo, quando, dados FROM reuniao_eventos WHERE reuniao_id = ? ORDER BY quando').bind(r.id).all()).results;
    const verif = ev.filter(e => e.tipo === 'verificacao').map(e => JSON.parse(e.dados));
    const decidido = ev.some(e => ['instalada', 'continua_sem_quorum'].includes(e.tipo));
    const s = await situacao(env, r), t = agora();
    const gravar = (tipo, dados) => env.DB.prepare('INSERT INTO reuniao_eventos (reuniao_id, tipo, quando, dados, autor) VALUES (?,?,?,?,?)').bind(r.id, tipo, t, JSON.stringify(dados), u.email).run();
    const foto = { comVoto: s.comVoto, total: s.total, necessario: s.necessario, presentes: s.presentes.length };
    if (sub === 'verificar') {
      if (decidido) return erro('A reunião já foi instalada.');
      if (verif.length >= 3) return erro('Já foram feitas as três verificações. Decida se a reunião continua com os presentes ou se é encerrada por falta de quórum.');
      const ultima = ev.filter(e => e.tipo === 'verificacao').pop();
      const falta = ultima ? new Date(ultima.quando).getTime() + ESPERA_MIN * 60000 - Date.now() : 0;
      if (falta > 0) return erro(`Aguarde ${Math.ceil(falta / 60000)} minuto(s) para a próxima verificação (intervalo de ${ESPERA_MIN} minutos).`);
      const n = verif.length + 1;
      await gravar('verificacao', Object.assign({ n, atingido: s.atingido }, foto));
      if (s.atingido) await gravar('instalada', Object.assign({ n }, foto));
      await registrar(env, u, `fez a ${n}ª verificação de quórum (${s.atingido ? 'com' : 'sem'} quórum)`, 'reunião', r.id, r.titulo);
      return json({ ok: true, n, atingido: s.atingido });
    }
    if (verif.length < 3 || verif.some(v => v.atingido)) return erro('Esta decisão só é possível depois da 3ª verificação sem quórum.');
    if (sub === 'continuar') {
      if (decidido) return erro('A reunião já foi instalada.');
      await gravar('continua_sem_quorum', foto);
      await registrar(env, u, 'continuou a reunião sem quórum, com os presentes', 'reunião', r.id, r.titulo);
      return json({ ok: true });
    }
    await gravar('encerrada_sem_quorum', foto);
    await env.DB.prepare("UPDATE reunioes SET status='encerrada', encerrada_em=? WHERE id=?").bind(t, r.id).run();
    await registrar(env, u, 'encerrou a reunião por falta de quórum', 'reunião', r.id, r.titulo);
    return json({ ok: true });
  }
  if (m === 'PUT' && !sub) {
    const d = await limpar(await corpo(request));
    if (!d.titulo) return erro('Escreva o nome da reunião.');
    if (!dataOk(d.data)) return erro('Informe a data.');
    await env.DB.prepare('UPDATE reunioes SET titulo=?, tipo=?, data=?, hora=?, local=?, link=?, pauta=?, convocacao=?, quorum=? WHERE id=?')
      .bind(d.titulo, d.tipo, d.data, d.hora, d.local, d.link, d.pauta, d.convocacao, d.quorum, r.id).run();
    if (d.data !== r.data && r.status === 'agendada') {   // mudou a data: o endereço curto acompanha
      await env.DB.prepare('UPDATE reunioes SET apelido = NULL WHERE id = ?').bind(r.id).run();
      await gerarApelido(env, { id: r.id, comite: r.comite, data: d.data });
    }
    if (r.agenda_id) await env.DB.prepare(`UPDATE agenda SET titulo=?, data=?, hora=?, local=?, descricao=?, link=?${admin ? '' : ", status='pendente'"} WHERE id=?`)
      .bind(d.titulo, d.data, d.hora, d.local, pautaTexto(d.pauta), d.link, r.agenda_id).run();
    await registrar(env, u, 'editou reunião', 'reunião', r.id, d.titulo);
    return json({ ok: true });
  }
  if (m === 'POST' && ['abrir', 'encerrar', 'reabrir', 'cancelar'].includes(sub)) {
    const st = { abrir: 'aberta', reabrir: 'aberta', encerrar: 'encerrada', cancelar: 'cancelada' }[sub];
    if (sub === 'abrir' && r.status !== 'agendada') return erro('A reunião já foi aberta.');
    const col = { abrir: 'aberta_em', encerrar: 'encerrada_em' }[sub];
    if (col) await env.DB.prepare(`UPDATE reunioes SET status=?, ${col}=? WHERE id=?`).bind(st, agora(), r.id).run();
    else await env.DB.prepare('UPDATE reunioes SET status=? WHERE id=?').bind(st, r.id).run();
    await registrar(env, u, { abrir: 'abriu a presença da reunião', reabrir: 'reabriu a reunião', encerrar: 'encerrou a reunião', cancelar: 'cancelou a reunião' }[sub], 'reunião', r.id, r.titulo);
    return json({ ok: true, status: st });
  }
  if (m === 'POST' && sub === 'presenca') {   // registro manual pelo secretário (quem está sem celular ou on-line)
    if (r.status !== 'aberta') return erro('Abra a reunião para registrar presenças.');
    const b = await corpo(request), t = agora();
    if (b.representante_id) {
      const rep = await env.DB.prepare('SELECT r.*, c.comite, c.instituicao FROM representantes r JOIN cadeiras c ON c.id = r.cadeira_id WHERE r.id = ?').bind(texto(b.representante_id, 40)).first();
      if (!rep || (r.comite !== 'cbhto' && rep.comite !== r.comite)) return erro('Representante não encontrado neste comitê.');
      const email = (rep.email || '').toLowerCase(), chave = email || 'rep:' + rep.id;
      const cad = email ? await env.DB.prepare('SELECT nome, entidade FROM cadastros WHERE email = ?').bind(email).first() : null;
      await env.DB.prepare(`INSERT INTO presencas (reuniao_id, chave, email, nome, entidade, cadeira_id, checkin_em, checkin_modo, checkin_por) VALUES (?,?,?,?,?,?,?, 'manual', ?)
        ON CONFLICT(reuniao_id, chave) DO UPDATE SET cadeira_id=excluded.cadeira_id, checkin_em=COALESCE(presencas.checkin_em, excluded.checkin_em), checkin_modo=COALESCE(presencas.checkin_modo, 'manual'), checkin_por=COALESCE(presencas.checkin_por, excluded.checkin_por)`)
        .bind(r.id, chave, email || null, (cad && cad.nome) || rep.nome, (cad && cad.entidade) || rep.instituicao, rep.cadeira_id, t, u.email).run();
      return json({ ok: true });
    }
    const nome = texto(b.nome, 120), entidade = texto(b.entidade, 200);
    if (nome.length < 3) return erro('Escreva o nome do convidado.');
    await env.DB.prepare(`INSERT INTO presencas (reuniao_id, chave, nome, entidade, checkin_em, checkin_modo, checkin_por) VALUES (?,?,?,?,?, 'manual', ?)`)
      .bind(r.id, 'conv:' + novoId(''), nome, entidade, t, u.email).run();
    return json({ ok: true });
  }
  if (m === 'DELETE' && sub === 'presenca') {
    const arg = texto(new URL(request.url).searchParams.get('chave'), 200);
    if (!arg) return erro('Informe a presença.');
    if (r.status === 'encerrada') return erro('Reabra a reunião para alterar a lista de presença.');
    const p = await env.DB.prepare('SELECT * FROM presencas WHERE reuniao_id = ? AND chave = ?').bind(r.id, arg).first();
    if (!p) return erro('Presença não encontrada.', 404);
    if (p.resposta) await env.DB.prepare('UPDATE presencas SET checkin_em=NULL, checkin_modo=NULL, checkin_por=NULL WHERE reuniao_id=? AND chave=?').bind(r.id, arg).run();
    else await env.DB.prepare('DELETE FROM presencas WHERE reuniao_id=? AND chave=?').bind(r.id, arg).run();
    await registrar(env, u, 'retirou presença', 'reunião', r.id, `${p.nome} – ${r.titulo}`);
    return json({ ok: true });
  }
  if (m === 'DELETE' && !sub) {
    const n = await env.DB.prepare('SELECT COUNT(*) n FROM presencas WHERE reuniao_id = ? AND checkin_em IS NOT NULL').bind(r.id).first();
    if (n.n) return erro('Esta reunião já tem presenças registradas. Use "Cancelar reunião" em vez de excluir.');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM presencas WHERE reuniao_id = ?').bind(r.id),
      env.DB.prepare('DELETE FROM reunioes WHERE id = ?').bind(r.id),
      ...(r.agenda_id ? [env.DB.prepare('DELETE FROM agenda WHERE id = ?').bind(r.agenda_id)] : [])
    ]);
    await registrar(env, u, 'excluiu reunião', 'reunião', r.id, r.titulo);
    return json({ ok: true });
  }
  return erro('Operação não permitida.', 405);
}

// ---------- Sala de Reuniões (participante) ----------
const publica = r => ({ id: r.id, apelido: r.apelido || r.id, comite: r.comite, titulo: r.titulo, tipo: r.tipo, data: r.data, hora: r.hora, local: r.local, link: r.link, pauta: r.pauta, status: r.status });

export async function reunioesDoParticipante(env, email, cadastro) {
  const v = await vinculosDo(env, email);
  const comites = [...new Set(v.map(x => x.comite).concat(cadastro && cadastro.comite ? [cadastro.comite] : []))]; if (comites.length) comites.push('cbhto');   // reuniões conjuntas do CBHTO
  const ph = comites.map(() => '?').join(',') || "''";
  const r = await env.DB.prepare(`SELECT r.*, p.resposta, p.checkin_em FROM reunioes r LEFT JOIN presencas p ON p.reuniao_id = r.id AND p.chave = ?
    WHERE (r.comite IN (${ph}) OR p.chave IS NOT NULL) AND r.status IN ('agendada','aberta') AND (r.data >= ? OR r.status = 'aberta')
    ORDER BY r.data, r.hora LIMIT 30`).bind(email, ...comites, hojePalmas()).all();
  return r.results.map(x => Object.assign(publica(x), { resposta: x.resposta || '', presente: !!x.checkin_em }));
}

// endereço curto e fácil de copiar: sigla-dd-mm-aa (ex.: cbhrp-02-12-26); se repetir no mesmo dia, -2, -3…
export async function gerarApelido(env, r) {
  if (r.apelido) return r.apelido;
  const [a, m, d] = String(r.data || '').split('-'), base = `${r.comite}-${d}-${m}-${String(a).slice(2)}`;
  for (let k = 1; k < 30; k++) {
    const ap = k === 1 ? base : `${base}-${k}`;
    const ja = await env.DB.prepare('SELECT id FROM reunioes WHERE apelido = ? AND id <> ?').bind(ap, r.id).first();
    if (!ja) { await env.DB.prepare('UPDATE reunioes SET apelido = ? WHERE id = ?').bind(ap, r.id).run(); r.apelido = ap; return ap; }
  }
  return r.id;
}
const buscar = (env, id) => env.DB.prepare('SELECT * FROM reunioes WHERE id = ?1 OR apelido = ?1').bind(String(id || '').trim().slice(0, 60).toLowerCase()).first();

export async function umaReuniao(env, id, email) {
  const r = await buscar(env, id);
  if (!r) return null;
  const p = email ? await env.DB.prepare('SELECT resposta, checkin_em FROM presencas WHERE reuniao_id = ? AND chave = ?').bind(r.id, email).first() : null;
  return Object.assign(publica(r), { resposta: (p && p.resposta) || '', presente: !!(p && p.checkin_em) });
}

export async function responder(env, s, cad, id, resposta) {
  const r = await buscar(env, id);
  if (!r || !['agendada', 'aberta'].includes(r.status)) throw new Error('Esta reunião não está aberta para confirmação.');
  if (!['sim', 'nao'].includes(resposta)) throw new Error('Resposta inválida.');
  const c = await cadeiraDe(env, s.email, r.comite);
  await env.DB.prepare(`INSERT INTO presencas (reuniao_id, chave, email, nome, entidade, cadeira_id, resposta, respondido_em) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(reuniao_id, chave) DO UPDATE SET resposta=excluded.resposta, respondido_em=excluded.respondido_em, nome=excluded.nome, entidade=excluded.entidade,
    cadeira_id=COALESCE(presencas.cadeira_id, excluded.cadeira_id)`)
    .bind(r.id, s.email, s.email, cad.nome, cad.entidade, c ? c.id : null, resposta, agora()).run();
}

// presença pelo QR Code (tíquete) ou pelo link da reunião (endereço curto), sempre com a reunião aberta
export async function registrarPresenca(env, s, cad, tiquete, reuniao) {
  let id, modo;
  if (tiquete) {
    const tq = await lerTiquete(env, tiquete);
    if (!tq) throw new Error('O código lido expirou. Leia de novo o QR Code projetado na reunião.');
    id = tq.id; modo = tq.modo === 'link' ? 'link' : 'qr';
  } else { id = reuniao; modo = 'link'; }
  const r = await buscar(env, id);
  if (!r || r.status !== 'aberta') throw new Error('O registro de presença desta reunião não está aberto.');
  const c = await cadeiraDe(env, s.email, r.comite);
  await env.DB.prepare(`INSERT INTO presencas (reuniao_id, chave, email, nome, entidade, cadeira_id, checkin_em, checkin_modo) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(reuniao_id, chave) DO UPDATE SET nome=excluded.nome, entidade=excluded.entidade, cadeira_id=COALESCE(excluded.cadeira_id, presencas.cadeira_id),
    checkin_em=COALESCE(presencas.checkin_em, excluded.checkin_em), checkin_modo=COALESCE(presencas.checkin_modo, excluded.checkin_modo)`)
    .bind(r.id, s.email, s.email, cad.nome, cad.entidade, c ? c.id : null, agora(), modo).run();
  return { reuniao: publica(r), cadeira: c };
}
