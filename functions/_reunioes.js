// Reuniões dos comitês: cadastro (painel), confirmação de presença, registro de presença por QR Code e quórum.
// Regras de voto: cada vaga de titular tem um voto. Vota o titular presente; o suplente vota só se o seu titular estiver ausente.
// Convidados registram presença, mas não votam nem contam para o quórum.
import { json, erro, texto, agora, novoId, registrar, limparHTML, COMITES, codigoVerificacao } from './_lib.js';
import { assinar, vinculosDo } from './_sala.js';
import { rotaAta, resumoAta } from './_atas.js';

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
  const [cads, pres, vinc] = await env.DB.batch([
    conjunta ? env.DB.prepare('SELECT id, comite, numero, vaga, segmento, instituicao FROM cadeiras')
      : env.DB.prepare('SELECT id, comite, numero, vaga, segmento, instituicao FROM cadeiras WHERE comite = ? ORDER BY numero, ordem').bind(r.comite),
    env.DB.prepare('SELECT * FROM presencas WHERE reuniao_id = ? ORDER BY checkin_em').bind(r.id),
    env.DB.prepare(`SELECT lower(r.email) email, c.id, c.vaga FROM representantes r JOIN cadeiras c ON c.id = r.cadeira_id
      WHERE r.email <> '' AND (?1 = 'cbhto' OR c.comite = ?1)`).bind(r.comite)
  ]);
  const respostas = pres.results.filter(p => p.resposta).map(p => ({ chave: p.chave, nome: p.nome, entidade: p.entidade, resposta: p.resposta, respondido_em: p.respondido_em, presente: !!p.checkin_em }));
  const porCadeira = {}; for (const c of cads.results) porCadeira[c.id] = c;
  // vale a composição de agora (aba Membros), não a da hora do check-in: mudou de suplente para titular, muda na hora
  const atualDe = {};
  for (const v of vinc.results) { const a = atualDe[v.email]; if (!a || (a.vaga !== 'Titular' && v.vaga === 'Titular')) atualDe[v.email] = v; }
  const presentes = pres.results.filter(p => p.checkin_em);
  const cadP = new Map(presentes.map(p => [p.chave, porCadeira[((p.email && atualDe[p.email.toLowerCase()]) || {}).id || p.cadeira_id] || null]));
  const elegiveis = presentes.filter(p => p.voto_manual !== 'nao');   // o presidente pode tirar o voto de alguém
  if (conjunta) {
    // Reunião do CBHTO (todos os comitês): conta cada comitê representado por ao menos um membro presente.
    const segs = {}, votantes = new Set();
    for (const k of COMITES) segs[k.toUpperCase()] = { total: 1, comVoto: 0 };
    for (const p of elegiveis) { const c = cadP.get(p.chave); if (c && !segs[c.comite.toUpperCase()].comVoto) { segs[c.comite.toUpperCase()].comVoto = 1; votantes.add(p.chave); } }
    const comVoto = Object.values(segs).filter(s => s.comVoto).length, total = COMITES.length, necessario = r.quorum || Math.floor(total / 2) + 1;
    const lista = presentes.map(p => { const c = cadP.get(p.chave);
      return { chave: p.chave, nome: p.nome, entidade: p.entidade, checkin_em: p.checkin_em, modo: p.checkin_modo, papel: c ? `${c.vaga} – ${c.comite.toUpperCase()}` : 'Convidado(a)',
        numero: c ? c.numero : null, instituicao: c ? c.instituicao : '', segmento: c ? c.segmento : '', vota: votantes.has(p.chave), manual: p.voto_manual || '', assento: c ? 'c:' + c.comite : null }; });
    return { conjunta: true, unidade: 'comitês representados', total, comVoto, necessario, atingido: comVoto >= necessario, segmentos: segs, presentes: lista,
      ausentes: Object.entries(segs).filter(([, s]) => !s.comVoto).map(([k]) => ({ numero: '', segmento: '', instituicao: k })), respostas, convidados: lista.filter(p => !p.numero).length };
  }
  // Cada vaga de titular é um voto; o suplente (do mesmo número, de preferência do mesmo segmento) vota na falta do seu titular.
  // Se o número só tem suplentes preenchidos, cada suplente ocupa a vaga.
  const grupos = new Map();
  for (const c of cads.results) {
    if (!c.instituicao) continue;
    const g = grupos.get(c.numero) || { t: [], s: [] }; grupos.set(c.numero, g);
    (c.vaga === 'Suplente' ? g.s : g.t).push(c);
  }
  const vagas = [], vagaDaCadeira = {};
  for (const [numero, g] of grupos) {
    const prim = g.t.length ? g.t : g.s, sup = g.t.length ? g.s.slice() : [];
    for (const t of prim) {
      let i = sup.findIndex(x => x.segmento === t.segmento); if (i < 0) i = 0;
      const su = sup.length ? sup.splice(i, 1)[0] : null, chave = 's:' + t.id;
      vagas.push({ chave, numero, segmento: t.segmento, titular: t, suplente: su });
      vagaDaCadeira[t.id] = chave; if (su) vagaDaCadeira[su.id] = chave;
    }
  }
  const naCadeira = id => elegiveis.filter(p => { const c = cadP.get(p.chave); return c && c.id === id; });
  const votantes = new Set(), assentoDe = {}, segs = {};
  let comVoto = 0; const ausentes = [];
  for (const a of vagas) {
    const s = segs[a.segmento] = segs[a.segmento] || { total: 0, comVoto: 0 }; s.total++;
    const quem = naCadeira(a.titular.id)[0] || (a.suplente && naCadeira(a.suplente.id)[0]);
    if (quem) { comVoto++; s.comVoto++; votantes.add(quem.chave); assentoDe[quem.chave] = a.chave; }
    else ausentes.push({ numero: a.numero, segmento: a.segmento, instituicao: a.titular.instituicao || (a.suplente && a.suplente.instituicao) || '' });
  }
  // voto liberado manualmente pelo presidente (ex.: composição desatualizada)
  for (const p of elegiveis) if (p.voto_manual === 'sim' && !votantes.has(p.chave)) {
    votantes.add(p.chave); assentoDe[p.chave] = 'p:' + p.chave; comVoto++;
    const c = cadP.get(p.chave); if (c && segs[c.segmento]) segs[c.segmento].comVoto++;
  }
  const total = vagas.length, necessario = r.quorum || Math.floor(total / 2) + 1;
  const lista = presentes.map(p => {
    const c = cadP.get(p.chave);
    return { chave: p.chave, nome: p.nome, entidade: p.entidade, checkin_em: p.checkin_em, modo: p.checkin_modo,
      papel: c ? c.vaga : 'Convidado(a)', numero: c ? c.numero : null, instituicao: c ? c.instituicao : '', segmento: c ? c.segmento : '', vota: votantes.has(p.chave), manual: p.voto_manual || '',
      assento: assentoDe[p.chave] || (c && vagaDaCadeira[c.id]) || (c || p.voto_manual === 'sim' ? 'p:' + p.chave : null) };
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

const votacaoAberta = (env, rid) => env.DB.prepare("SELECT id FROM votacoes WHERE reuniao_id = ? AND status = 'aberta'").bind(rid).first();
// quem sai da lista (ou perde o voto) tem o voto apagado da votação em andamento
const apagarVotoEmAndamento = (env, rid, chave) => env.DB.prepare("DELETE FROM votos WHERE chave = ? AND votacao_id IN (SELECT id FROM votacoes WHERE reuniao_id = ? AND status = 'aberta')").bind(chave, rid).run();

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
  if (sub === 'ata' || sub === 'documento') return rotaAta(partes.slice(1), m, request, env, u, r, admin);

  if (m === 'GET' && sub === 'painel') {
    const s = await situacao(env, r);
    const ev = await env.DB.prepare('SELECT tipo, quando, dados, autor FROM reuniao_eventos WHERE reuniao_id = ? ORDER BY quando').bind(r.id).all();
    const eventos = ev.results.map(e => Object.assign({ tipo: e.tipo, quando: e.quando }, JSON.parse(e.dados || '{}')));
    return json(Object.assign({ reuniao: r, eventos, espera: ESPERA_MIN, apelido: await gerarApelido(env, r), votacoes: await votacoesDa(env, r.id, s), ata: await resumoAta(env, r.id, s) }, s,
      r.status === 'aberta' ? await codigoAtual(env, r.id) : {}));
  }
  // Votações: o presidente coloca um ponto em votação; cada assento com voto (titular, ou suplente sem o titular) vota uma vez.
  if (m === 'POST' && sub === 'votacao') {
    if (r.status !== 'aberta') return erro('Abra a reunião para colocar pontos em votação.');
    const vid = partes[2], acao = partes[3];
    if (!vid) {
      const titulo = texto((await corpo(request)).titulo, 300);
      if (titulo.length < 3) return erro('Escreva o que será votado.');
      const ja = await env.DB.prepare("SELECT id FROM votacoes WHERE reuniao_id = ? AND status = 'aberta'").bind(r.id).first();
      if (ja) return erro('Já há uma votação aberta. Encerre-a antes de abrir outra.');
      const n = (await env.DB.prepare('SELECT COUNT(*) n FROM votacoes WHERE reuniao_id = ?').bind(r.id).first()).n + 1;
      const nid = novoId('v');
      await env.DB.prepare("INSERT INTO votacoes (id, reuniao_id, ordem, titulo, status, criado_em, autor) VALUES (?,?,?,?, 'aberta', ?, ?)").bind(nid, r.id, n, titulo, agora(), u.email).run();
      await registrar(env, u, 'abriu votação', 'reunião', r.id, `${titulo} – ${r.titulo}`);
      return json({ ok: true, id: nid });
    }
    const v = await env.DB.prepare('SELECT * FROM votacoes WHERE id = ? AND reuniao_id = ?').bind(vid, r.id).first();
    if (!v) return erro('Votação não encontrada.', 404);
    if (acao === 'encerrar') {
      if (v.status !== 'aberta') return erro('Esta votação já foi encerrada.');
      const s = await situacao(env, r), res = (await votacoesDa(env, r.id, s)).find(x => x.id === v.id);
      await env.DB.prepare("UPDATE votacoes SET status='encerrada', encerrada_em=?, resultado=?, codigo=? WHERE id=?")
        .bind(agora(), JSON.stringify({ favor: res.favor, contra: res.contra, abstencao: res.abstencao, aptos: res.aptos, resultado: res.resultado }), codigoVerificacao('VT'), v.id).run();
      await registrar(env, u, 'encerrou votação', 'reunião', r.id, `${v.titulo}: ${res.resultado}`);
      return json({ ok: true });
    }
    if (acao === 'voto') {   // voto declarado ao microfone (ou de quem não consegue usar o link), registrado pela mesa
      if (v.status !== 'aberta') return erro('Esta votação já foi encerrada.');
      const b = await corpo(request), s = await situacao(env, r), me = s.presentes.find(p => p.chave === texto(b.chave, 200));
      if (!me) return erro('Presença não encontrada.', 404);
      if (!me.vota) return erro(`${me.nome} está sem voto nesta reunião. Use "liberar voto" na lista de presentes, se for o caso.`);
      if (!b.voto) {
        await env.DB.prepare('DELETE FROM votos WHERE votacao_id = ? AND assento = ?').bind(v.id, me.assento).run();
        await registrar(env, u, 'apagou voto', 'reunião', r.id, `${me.nome} – ${v.titulo}`);
        return json({ ok: true });
      }
      if (!VOTOS[b.voto]) return erro('Voto inválido.');
      await env.DB.prepare(`INSERT INTO votos (votacao_id, assento, chave, nome, voto, quando, por, codigo) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(votacao_id, assento) DO UPDATE SET chave=excluded.chave, nome=excluded.nome, voto=excluded.voto, quando=excluded.quando, por=excluded.por, codigo=excluded.codigo`)
        .bind(v.id, me.assento, me.chave, me.nome, b.voto, agora(), u.email, codigoVerificacao('V')).run();
      await registrar(env, u, 'registrou voto pela mesa', 'reunião', r.id, `${me.nome}: ${VOTOS[b.voto]} – ${v.titulo}`);
      return json({ ok: true });
    }
    if (acao === 'cancelar') {
      await env.DB.batch([env.DB.prepare('DELETE FROM votos WHERE votacao_id = ?').bind(v.id), env.DB.prepare('DELETE FROM votacoes WHERE id = ?').bind(v.id)]);
      await registrar(env, u, 'cancelou votação', 'reunião', r.id, v.titulo);
      return json({ ok: true });
    }
    return erro('Operação não permitida.', 405);
  }
  // Verificação de quórum (regimento: até 3 chamadas, com 5 minutos de espera entre elas).
  // Depois da 3ª sem quórum, o presidente decide: continuar com os presentes ou encerrar por falta de quórum.
  if (m === 'POST' && ['verificar', 'continuar', 'sem-quorum'].includes(sub)) {
    if (r.status !== 'aberta') return erro('A reunião não está aberta.');
    if (sub === 'sem-quorum' && await votacaoAberta(env, r.id)) return erro('Há uma votação em andamento. Encerre ou cancele a votação antes.');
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
    // a verificação é opcional: o presidente pode decidir a qualquer momento
    if (sub === 'continuar') {
      if (decidido) return erro('A reunião já foi instalada.');
      if (s.atingido) await gravar('instalada', Object.assign({ n: 0 }, foto));
      else await gravar('continua_sem_quorum', Object.assign({ verificacoes: verif.length }, foto));
      await registrar(env, u, s.atingido ? 'instalou a reunião com quórum' : 'continuou a reunião sem quórum, com os presentes', 'reunião', r.id, r.titulo);
      return json({ ok: true, atingido: s.atingido });
    }
    if (s.atingido) return erro('Há quórum neste momento. Não é possível encerrar por falta de quórum.');
    await gravar('encerrada_sem_quorum', Object.assign({ verificacoes: verif.length }, foto));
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
    if ((sub === 'encerrar' || sub === 'cancelar') && await votacaoAberta(env, r.id)) return erro('Há uma votação em andamento. Encerre ou cancele a votação antes.');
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
  if (m === 'POST' && sub === 'voto') {   // a mesa corrige quem vota: 'sim' libera, 'nao' tira, '' volta à regra automática
    if (r.status === 'encerrada') return erro('Reabra a reunião para alterar quem vota.');
    const b = await corpo(request), chave = texto(b.chave, 200), voto = ['sim', 'nao'].includes(b.voto) ? b.voto : null;
    const p = await env.DB.prepare('SELECT nome FROM presencas WHERE reuniao_id = ? AND chave = ? AND checkin_em IS NOT NULL').bind(r.id, chave).first();
    if (!p) return erro('Presença não encontrada.', 404);
    await env.DB.prepare('UPDATE presencas SET voto_manual = ? WHERE reuniao_id = ? AND chave = ?').bind(voto, r.id, chave).run();
    if (voto === 'nao') await apagarVotoEmAndamento(env, r.id, chave);
    await registrar(env, u, voto === 'sim' ? 'liberou voto' : voto === 'nao' ? 'marcou sem voto' : 'voltou voto à regra automática', 'reunião', r.id, `${p.nome} – ${r.titulo}`);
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
    await apagarVotoEmAndamento(env, r.id, arg);
    await registrar(env, u, 'retirou presença', 'reunião', r.id, `${p.nome} – ${r.titulo}`);
    return json({ ok: true });
  }
  if (m === 'DELETE' && !sub) {
    // só o administrador exclui (ex.: reuniões de teste); apaga tudo o que pertence à reunião, inclusive o PDF da lista
    if (!admin) return erro('Apenas o administrador pode excluir reuniões. Use "Cancelar" se a reunião não vai acontecer.', 403);
    const ata = await env.DB.prepare('SELECT id, pdf FROM atas WHERE reuniao_id = ?').bind(r.id).first();
    if (ata && ata.pdf && env.ARQUIVOS) await env.ARQUIVOS.delete(ata.pdf);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM votos WHERE votacao_id IN (SELECT id FROM votacoes WHERE reuniao_id = ?)').bind(r.id),
      env.DB.prepare('DELETE FROM votacoes WHERE reuniao_id = ?').bind(r.id),
      env.DB.prepare('DELETE FROM assinaturas WHERE ata_id IN (SELECT id FROM atas WHERE reuniao_id = ?)').bind(r.id),
      env.DB.prepare('DELETE FROM atas WHERE reuniao_id = ?').bind(r.id),
      env.DB.prepare('DELETE FROM reuniao_eventos WHERE reuniao_id = ?').bind(r.id),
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
  const comites = [...new Set(v.map(x => x.comite).concat(String((cadastro && cadastro.comite) || '').split(',').filter(Boolean)))];   // pode ser membro de vários comitês
  if (comites.length) comites.push('cbhto');   // reuniões conjuntas do CBHTO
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
    .bind(r.id, s.email, s.email, cad.nome, (c && c.instituicao) || cad.entidade, c ? c.id : null, resposta, agora()).run();   // membro de vários comitês: a instituição da cadeira deste comitê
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
    .bind(r.id, s.email, s.email, cad.nome, (c && c.instituicao) || cad.entidade, c ? c.id : null, agora(), modo).run();
  return { reuniao: publica(r), cadeira: c };
}

// ---------- votações ----------
const VOTOS = { favor: 'A favor', contra: 'Contra', abstencao: 'Abstenção' };
function semVoto(me) {
  if (!me) return 'Registre a sua presença para votar.';
  if (me.vota) return '';
  if (me.manual === 'nao') return 'A mesa marcou a sua participação como sem voto.';
  if (!me.assento) return 'Convidados não votam.';
  return 'O titular desta cadeira está presente: o voto é dele. Se houver engano, peça à mesa para liberar o seu voto.';
}
function apurar(favor, contra) { return favor > contra ? 'Aprovado' : favor < contra ? 'Rejeitado' : 'Empate'; }

export async function votacoesDa(env, reuniaoId, s) {
  const [vs, vt, lv] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM votacoes WHERE reuniao_id = ? ORDER BY ordem').bind(reuniaoId),
    env.DB.prepare('SELECT v.votacao_id, v.voto, COUNT(*) n FROM votos v JOIN votacoes x ON x.id = v.votacao_id WHERE x.reuniao_id = ? GROUP BY v.votacao_id, v.voto').bind(reuniaoId),
    env.DB.prepare("SELECT v.votacao_id, v.assento, v.chave, v.voto, v.por FROM votos v JOIN votacoes x ON x.id = v.votacao_id WHERE x.reuniao_id = ? AND x.status = 'aberta'").bind(reuniaoId)
  ]);
  return vs.results.map(v => {
    if (v.status === 'encerrada' && v.resultado) return Object.assign({ id: v.id, ordem: v.ordem, titulo: v.titulo, status: v.status, encerrada_em: v.encerrada_em, codigo: v.codigo || '' }, JSON.parse(v.resultado));
    const c = k => (vt.results.find(x => x.votacao_id === v.id && x.voto === k) || { n: 0 }).n;
    const favor = c('favor'), contra = c('contra'), abstencao = c('abstencao');
    return { votos: lv.results.filter(x => x.votacao_id === v.id).map(x => ({ assento: x.assento, chave: x.chave, voto: x.voto, mesa: !!x.por })), id: v.id, ordem: v.ordem, titulo: v.titulo, status: v.status, favor, contra, abstencao, aptos: s ? s.comVoto : null, resultado: apurar(favor, contra) };
  });
}

// situação da votação para o participante (Sala de Reuniões)
export async function votacaoParaMim(env, idOuApelido, email) {
  const r = await buscar(env, idOuApelido);
  if (!r || r.status !== 'aberta') return { aberta: false };
  const s = await situacao(env, r), me = s.presentes.find(p => p.chave === email);
  const lista = await votacoesDa(env, r.id, s);
  const atual = lista.find(v => v.status === 'aberta'), ultima = lista.filter(v => v.status === 'encerrada').pop() || null;
  let meuVoto = '', meuCodigo = '';
  if (atual && me && me.assento) { const x = await env.DB.prepare('SELECT voto, chave, codigo FROM votos WHERE votacao_id = ? AND assento = ?').bind(atual.id, me.assento).first(); if (x) { meuVoto = x.chave === email ? x.voto : 'outro'; if (x.chave === email) meuCodigo = x.codigo || ''; } }
  const motivo = semVoto(me);
  return { aberta: true, reuniao: r.id, votacao: atual ? { id: atual.id, ordem: atual.ordem, titulo: atual.titulo } : null, podeVotar: !motivo, motivo, meuVoto, meuCodigo, ultima: ultima ? { titulo: ultima.titulo, favor: ultima.favor, contra: ultima.contra, abstencao: ultima.abstencao, resultado: ultima.resultado } : null };
}

export async function votar(env, s, votacaoId, voto) {
  if (!VOTOS[voto]) throw new Error('Voto inválido.');
  const v = await env.DB.prepare('SELECT * FROM votacoes WHERE id = ?').bind(String(votacaoId || '').slice(0, 40)).first();
  if (!v || v.status !== 'aberta') throw new Error('Esta votação já foi encerrada.');
  const r = await env.DB.prepare('SELECT * FROM reunioes WHERE id = ?').bind(v.reuniao_id).first();
  const sit = await situacao(env, r), me = sit.presentes.find(p => p.chave === s.email);
  const motivo = semVoto(me); if (motivo) throw new Error(motivo);
  await env.DB.prepare(`INSERT INTO votos (votacao_id, assento, chave, nome, voto, quando, codigo) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(votacao_id, assento) DO UPDATE SET chave=excluded.chave, nome=excluded.nome, voto=excluded.voto, quando=excluded.quando, por=NULL, codigo=excluded.codigo`)
    .bind(v.id, me.assento, s.email, me.nome, voto, agora(), codigoVerificacao('V')).run();
  return votacaoParaMim(env, r.id, s.email);
}
