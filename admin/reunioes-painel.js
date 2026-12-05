/* ==========================================================================
   Painel – reuniões dos comitês: agendar, convidar, abrir a presença por QR Code,
   acompanhar o quórum ao vivo e registrar presenças manualmente.
   Administrador: todos os comitês. Presidente e secretário: o próprio comitê.
   ========================================================================== */
(function () {
  'use strict';
  const P = () => window.PAINEL;
  const TIPOS = ['Ordinária', 'Extraordinária', 'Câmara técnica', 'Outra'];
  const ST = { agendada: ['Agendada', 'antigo'], aberta: ['Presença aberta', 'publicado'], encerrada: ['Encerrada', 'removido'], cancelada: ['Cancelada', 'recusado'] };
  const fmt = d => d ? d.split('-').reverse().join('/') : '';
  const hora = iso => iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  let COMITE = null, TIMER = null;
  const parar = () => { clearTimeout(TIMER); TIMER = null; };
  const siglaDe = id => id === 'cbhto' ? 'CBHTO' : (P().porId[id] || {}).sigla || '';

  async function telaReunioes() {
    parar();
    const { $, esc, admin, EU, COMITES, porId } = P(), tela = $('#tela');
    const m = /^#reunioes\/painel\/([\w-]+)$/.exec(location.hash);   // página atualizada com o painel aberto: volta a ele
    if (m) return telaPainel(m[1]);
    history.replaceState(null, '', '#reunioes');
    if (!COMITE) { try { COMITE = sessionStorage.getItem('cbhto_rn_comite'); } catch { } }
    if (!COMITE || (!admin() && COMITE !== EU.comite)) COMITE = admin() ? 'todos' : EU.comite;
    const op = (v, t) => `<option value="${v}" ${v === COMITE ? 'selected' : ''}>${t}</option>`;
    tela.innerHTML = `<h1>Reuniões</h1>
      <p class="sub">Agende as reuniões, envie o link para os membros confirmarem presença e, no dia, projete o QR Code para registrar quem chegou. O quórum é calculado na hora.</p>
      <div class="barra">${admin() ? `<select id="rn-comite" aria-label="Comitê">${op('todos', 'Todos os comitês')}${op('cbhto', 'CBHTO – reunião conjunta dos comitês')}<optgroup label="Comitês">${COMITES.map(c => op(c.id, `${c.sigla} – ${esc(c.curto || c.nome)}`)).join('')}</optgroup></select>` : `<b>${esc((porId[COMITE] || {}).sigla || '')}</b>`}
        <span class="espaco"></span><button class="btn" id="rn-nova">+ Nova reunião</button></div>
      <div id="rn-lista"><div class="cartao"><div class="vazio">Carregando…</div></div></div>`;
    if ($('#rn-comite')) $('#rn-comite').onchange = e => { COMITE = e.target.value; try { sessionStorage.setItem('cbhto_rn_comite', COMITE); } catch { } carregar(); };
    $('#rn-nova').onclick = () => formReuniao(null);
    carregar();
  }

  async function carregar() {
    const { $, api, esc } = P();
    try {
      const d = await api('reunioes?comite=' + encodeURIComponent(COMITE));
      const l = d.reunioes;
      $('#rn-lista').innerHTML = !l.length ? '<div class="cartao"><div class="vazio">Nenhuma reunião cadastrada. Use “+ Nova reunião”.</div></div>' :
        `<div class="cartao"><table class="responsiva"><thead><tr><th>Data</th><th>Reunião</th><th>Situação</th><th>Confirmaram</th><th>Presentes</th><th></th></tr></thead><tbody>
        ${l.map(r => `<tr data-id="${esc(r.id)}"><td><b>${fmt(r.data)}</b><div class="meta">${esc(r.hora || '')}</div></td>
          <td>${COMITE === 'todos' ? P().chip(r.comite) + ' ' : ''}<b>${esc(r.titulo)}</b><div class="meta">${esc(r.tipo || '')}${r.local ? ' · ' + esc(r.local) : ''}</div>${r.apelido ? `<div class="link-curto">${esc(location.host)}/sala?r=${esc(r.apelido)}</div>` : ''}</td>
          <td><span class="selo ${ST[r.status][1]}">${ST[r.status][0]}</span></td><td><span class="so-cel">Confirmaram: </span>${r.confirmados}</td><td><span class="so-cel">Presentes: </span>${r.presentes}</td>
          <td class="acoes">${r.status === 'cancelada' ? '' : `<button class="btn peq ${r.status === 'agendada' ? 'linha' : 'verde'}" data-a="painel">${r.status === 'agendada' ? 'Dia da reunião' : r.status === 'encerrada' ? 'Lista de presença e ata' : 'Presença e quórum'}</button>`}
            <button class="btn peq linha" data-a="link">Copiar convite</button><button class="btn peq linha" data-a="editar">Editar</button>
            ${r.status !== 'cancelada' && r.status !== 'encerrada' ? '<button class="btn peq linha" data-a="cancelar">Cancelar</button>' : ''}
            ${P().admin() ? '<button class="btn peq linha perigo" data-a="excluir">Excluir</button>' : ''}</td></tr>`).join('')}</tbody></table></div>`;
      $('#rn-lista').querySelectorAll('button[data-a]').forEach(b => b.onclick = () => acao(b.dataset.a, l.find(r => r.id === b.closest('tr').dataset.id)));
    } catch (e) { $('#rn-lista').innerHTML = `<div class="cartao"><div class="vazio">${esc(e.message)}</div></div>`; }
  }

  // convite no formato de convocação formal (o *texto* sai em negrito no WhatsApp)
  const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const horaBR = h => { const m = /^(\d{2}):(\d{2})$/.exec(h || ''); return m ? `${+m[1]}h${m[2] === '00' ? '' : m[2]}` : ''; };
  function convite(r) {
    const s = siglaDe(r.comite);
    const nome = r.comite === 'cbhto' ? 'Comitês de Bacias Hidrográficas do Tocantins – reunião conjunta' : ((P().porId[r.comite] || {}).nome || s);
    const dia = r.data ? DIAS[new Date(r.data + 'T12:00:00').getDay()] : '';
    const tipo = r.tipo === 'Câmara técnica' ? 'Reunião de câmara técnica' : r.tipo && r.tipo !== 'Outra' ? `Reunião ${r.tipo}` : '';
    const linhas = [
      `*CONVOCAÇÃO – ${s}*`, nome, '',
      `*${r.titulo}*`,
      tipo ? `Tipo: ${tipo}${r.convocacao === '2' ? ' (segunda convocação)' : ''}` : null,
      r.data ? `Data: ${fmt(r.data)} (${dia})` : null,
      r.hora ? `Horário: ${horaBR(r.hora)}` : null,
      r.local ? `Local: ${r.local}` : null,
      r.link ? `Reunião on-line: ${r.link}` : null,
      '', 'Confirme a sua presença na Sala de Reuniões:',
      `https://cbhto.org/sala?r=${r.apelido || r.id}`
    ];
    return linhas.filter(x => x !== null).join('\n');
  }
  async function acao(a, r) {
    const { api, aviso } = P();
    if (a === 'editar') return formReuniao(r);
    if (a === 'painel') return telaPainel(r.id);
    if (a === 'link') {
      try { await navigator.clipboard.writeText(convite(r)); aviso('Convite copiado. Cole no WhatsApp ou no e-mail dos membros.'); }
      catch { prompt('Copie o convite:', convite(r)); }
      return;
    }
    if (a === 'excluir' && !confirm(`Excluir definitivamente a reunião "${r.titulo}"?\n\nSerão apagados também: confirmações, ${r.presentes} presença(s), votações, a lista de presença e o PDF oficial, se houver. Os códigos de validação deixam de funcionar. Não é possível desfazer.`)) return;
    if (a === 'cancelar' && !confirm(`Cancelar a reunião "${r.titulo}"? A lista de presença é mantida.`)) return;
    try { a === 'excluir' ? await api('reunioes/' + r.id, { method: 'DELETE' }) : await api('reunioes/' + r.id + '/cancelar', { method: 'POST', body: {} }); aviso(a === 'excluir' ? 'Reunião excluída.' : 'Reunião cancelada.'); carregar(); }
    catch (e) { aviso(e.message, true); }
  }

  function formReuniao(r) {
    const { $, esc, api, aviso, fecharModal } = P(), novo = !r; r = r || { tipo: 'Ordinária', convocacao: '1' };
    document.body.style.overflow = 'hidden';
    const fundo = document.createElement('div'); fundo.className = 'fundo-modal';
    const escolher = novo && COMITE === 'todos';
    fundo.innerHTML = `<div class="modal"><h2>${novo ? 'Nova reunião' : 'Editar reunião'}${!escolher ? ' – ' + esc(siglaDe(novo ? COMITE : r.comite)) : ''}</h2>
      ${escolher ? `<div class="campo"><label for="rn-com">Comitê</label><select id="rn-com"><option value="">Escolha…</option><option value="cbhto">CBHTO – reunião conjunta dos comitês</option>${P().COMITES.map(c => `<option value="${c.id}">${c.sigla} – ${esc(c.curto || c.nome)}</option>`).join('')}</select></div>` : ''}
      ${(novo ? COMITE : r.comite) === 'cbhto' ? '<div class="aviso-box">Reunião conjunta: os membros de todos os comitês podem confirmar e registrar presença. O quórum conta os comitês representados (ao menos um membro presente).</div>' : ''}
      <div class="campo"><label for="rn-titulo">Nome da reunião</label><input type="text" id="rn-titulo" maxlength="160" value="${esc(r.titulo || '')}" placeholder="Ex.: 4ª Reunião Ordinária de 2026"></div>
      <div class="linha2"><div class="campo"><label for="rn-tipo">Tipo</label><select id="rn-tipo">${TIPOS.map(t => `<option ${r.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="campo"><label for="rn-conv">Convocação</label><select id="rn-conv"><option value="1" ${r.convocacao !== '2' ? 'selected' : ''}>Primeira convocação</option><option value="2" ${r.convocacao === '2' ? 'selected' : ''}>Segunda convocação</option></select></div></div>
      <div class="linha2"><div class="campo"><label for="rn-data">Data</label><input type="date" id="rn-data" value="${esc(r.data || '')}"></div>
        <div class="campo"><label for="rn-hora">Horário</label><input type="time" id="rn-hora" value="${esc(r.hora || '')}"></div></div>
      <div class="campo"><label for="rn-local">Local</label><input type="text" id="rn-local" maxlength="200" value="${esc(r.local || '')}" placeholder="Ex.: Auditório da Prefeitura de Porto Nacional"></div>
      <div class="campo"><label for="rn-link">Link da reunião on-line (opcional)</label><input type="url" id="rn-link" maxlength="600" value="${esc(r.link || '')}" placeholder="https://meet.google.com/…"></div>
      <div class="campo"><label for="rn-pauta">Pauta</label><textarea id="rn-pauta"></textarea><div class="ajuda">Pode colar a pauta direto do Word: a formatação é limpa.</div></div>
      <div class="campo"><label for="rn-quorum">Quórum mínimo</label><input type="number" id="rn-quorum" min="1" max="199" value="${esc(r.quorum || '')}" placeholder="Em branco: maioria absoluta">
        <div class="ajuda">Número de cadeiras com voto (ou de comitês, na reunião conjunta). Em branco, vale a maioria absoluta: metade mais um. Informe outro número se o regimento ou a segunda convocação pedir.</div></div>
      ${novo ? `<label class="marcar"><input type="checkbox" id="rn-agenda" checked> Publicar também na agenda do site${P().admin() ? '' : ' (passa pela aprovação do administrador)'}</label>` : ''}</div>`;
    const rod = document.createElement('div'); rod.className = 'rodape-modal';
    rod.innerHTML = '<button class="btn linha" id="rn-cancelar">Cancelar</button><button class="btn" id="rn-salvar">Salvar</button>';
    document.body.append(fundo, rod);
    // pauta em texto rico (mesmo editor das notícias); pautas antigas em texto simples viram parágrafos
    const pautaHtml = !r.pauta ? '' : /<[a-z][\s\S]*>/i.test(r.pauta) ? r.pauta : esc(r.pauta).split(/\n{2,}/).map(p => '<p>' + p.replace(/\n/g, '<br>') + '</p>').join('');
    let ed = P().criarEditor($('#rn-pauta'), pautaHtml);
    const fechar = () => { if (ed) { try { ed.destruct(); } catch { } ed = null; } fecharModal(); };
    $('#rn-cancelar').onclick = fechar;
    $('#rn-salvar').onclick = async () => {
      const v = id => $('#' + id).value.trim();
      const b = { comite: escolher ? v('rn-com') : COMITE, titulo: v('rn-titulo'), tipo: v('rn-tipo'), convocacao: v('rn-conv'), data: v('rn-data'), hora: v('rn-hora'), local: v('rn-local'), link: v('rn-link'), pauta: ed ? ed.value : $('#rn-pauta').value, quorum: v('rn-quorum'), publicarAgenda: novo && $('#rn-agenda').checked };
      if (!b.comite) return aviso('Escolha o comitê.', true);
      if (b.link && !/^https:\/\//i.test(b.link)) return aviso('O link precisa começar com https://', true);
      try { novo ? await api('reunioes', { method: 'POST', body: b }) : await api('reunioes/' + r.id, { method: 'PUT', body: b }); fechar(); aviso('Reunião salva.'); carregar(); }
      catch (e) { aviso(e.message, true); }
    };
    setTimeout(() => $('#rn-titulo').focus(), 50);
  }

  // ---------- dia da reunião: presença e quórum ao vivo ----------
  let MEMBROS = null;
  async function telaPainel(id) {
    parar();
    const { $, api, esc } = P();
    $('#tela').innerHTML = `<p><button class="btn peq linha" id="rn-voltar">← Voltar às reuniões</button></p><div id="rn-painel"><div class="cartao"><div class="vazio">Carregando…</div></div></div>`;
    history.replaceState(null, '', '#reunioes/painel/' + id);
    $('#rn-voltar').onclick = () => { history.replaceState(null, '', '#reunioes'); telaReunioes(); };
    MEMBROS = null;
    const atualizar = async () => {
      if (!document.getElementById('rn-painel')) return parar();
      try { desenharPainel(await api('reunioes/' + id + '/painel')); }
      catch (e) { $('#rn-painel').innerHTML = `<div class="cartao"><div class="vazio">${esc(e.message)}</div></div>`; }
      TIMER = setTimeout(atualizar, 3000);
    };
    atualizar();
  }

  function desenharPainel(d) {
    const { $, esc, api, aviso, porId } = P(), r = d.reuniao, el = $('#rn-painel'); if (!el) return;
    const aberta = r.status === 'aberta';
    const pct = d.total ? Math.min(100, Math.round(d.comVoto / d.total * 100)) : 0, marca = d.total ? Math.round(d.necessario / d.total * 100) : 0;
    const chaveAtual = JSON.stringify([r.status, d.presentes.map(p => p.chave + p.vota + p.manual + p.papel + p.numero), d.respostas.map(p => p.chave + p.resposta), d.eventos.length, d.atingido, d.votacoes, d.ata]);
    if (el.dataset.chave === chaveAtual) return atualizarEspera();   // nada mudou: só o relógio da espera (evita piscar)
    el.dataset.chave = chaveAtual;
    const Q = estadoQuorum(d);
    const linhaP = p => `<tr data-chave="${esc(p.chave)}"><td><b>${esc(p.nome)}</b><div class="meta">${esc(p.entidade || '')}</div></td>
      <td>${p.numero ? `${esc(p.papel)} · cadeira ${p.numero}<div class="meta">${esc(p.instituicao)}</div>` : 'Convidado(a)'}</td>
      <td>${p.vota ? '<span class="selo publicado">Vota</span>' : p.numero ? '<span class="selo removido">Sem voto</span>' : '<span class="selo antigo">Convidado</span>'}${p.manual ? '<div class="meta">definido pela mesa</div>' : ''}
        ${r.status !== 'encerrada' && !d.conjunta ? `<div><button class="link-voto" data-voto="${p.manual ? '' : p.vota ? 'nao' : 'sim'}">${p.manual ? 'voltar à regra' : p.vota ? 'tirar o voto' : 'liberar voto'}</button></div>` : ''}</td>
      <td>${hora(p.checkin_em)}<div class="meta">${({ qr: 'QR Code', link: 'link' })[p.modo] || 'manual'}</div></td>
      <td class="acoes">${r.status !== 'encerrada' ? '<button class="btn peq linha" data-a="tirar">Retirar</button>' : ''}</td></tr>`;
    const sim = d.respostas.filter(x => x.resposta === 'sim'), nao = d.respostas.filter(x => x.resposta === 'nao');
    el.innerHTML = `<h1>${esc(r.titulo)}</h1>
      <p class="sub">${esc(siglaDe(r.comite))} · ${fmt(r.data)}${r.hora ? ' às ' + esc(r.hora) : ''}${r.local ? ' · ' + esc(r.local) : ''} · <span class="selo ${ST[r.status][1]}">${ST[r.status][0]}</span></p>
      <div class="barra">
        ${r.status === 'agendada' ? '<button class="btn verde" data-b="abrir">Abrir registro de presença</button>' : ''}
        ${aberta ? `<a class="btn verde" href="presenca.html?r=${encodeURIComponent(r.id)}" target="_blank" rel="noopener">Projetar QR Code</a><button class="btn verde" data-b="link">Copiar link de presença</button><button class="btn linha" data-b="manual">Registrar presença manual</button><button class="btn linha" data-b="convidado">Adicionar convidado</button><button class="btn vermelho" data-b="encerrar">Encerrar reunião</button>` : ''}
        ${r.status === 'encerrada' ? '<button class="btn linha" data-b="reabrir">Reabrir</button>' : ''}</div>
      <div class="quorum-box ${d.atingido ? 'ok' : ''}">
        <div class="q-num"><b>${d.comVoto}</b><span>de ${d.total} ${esc(d.unidade)}</span></div>
        <div class="q-barra"><div class="q-cheio" style="width:${pct}%"></div><div class="q-marca" style="left:${marca}%" title="Quórum"></div></div>
        <div class="q-st">${d.atingido ? '✔ Quórum atingido' : `Faltam ${Math.max(0, d.necessario - d.comVoto)} para o quórum (${d.necessario})`}</div>
        <div class="q-seg">${Object.entries(d.segmentos).map(([s, v]) => `<span><b>${d.conjunta ? (v.comVoto ? "✔" : "–") : v.comVoto + "/" + v.total}</b> ${esc(s)}</span>`).join('')}<span><b>${d.convidados}</b> convidado(s)</span></div>
      </div>
      ${aberta || Q.verifs.length || Q.decidido ? `<div class="verif-box"><h2 class="sec" style="margin-top:0">Instalação da reunião <span class="leve">(verificação de quórum opcional)</span></h2>
        ${Q.verifs.length ? `<ol class="verifs">${Q.verifs.map(v => `<li><b>${v.n}ª verificação</b> às ${hora(v.quando)}: ${v.atingido ? '<span class="ok">com quórum</span>' : '<span class="nao">sem quórum</span>'} (${v.comVoto} de ${v.total}; necessário ${v.necessario})</li>`).join('')}</ol>` : (Q.decidido ? '' : '<p class="meta">Se quiser, registre a verificação de quórum (até três, com 5 minutos de intervalo). Ou decida direto: continuar com os presentes ou encerrar por falta de quórum.</p>')}
        <p class="q-decisao">${esc(Q.texto)}</p>
        ${aberta && Q.podeDecidir ? `<div class="barra" style="margin:10px 0 0">
          ${Q.podeVerificar ? `<button class="btn linha" data-b="verificar">Fazer a ${Q.verifs.length + 1}ª verificação de quórum</button>` : ''}
          <button class="btn verde" data-b="continuar">${d.atingido ? 'Instalar a reunião (há quórum)' : 'Continuar com os presentes'}</button>
          ${d.atingido ? '' : '<button class="btn vermelho" data-b="sem-quorum">Encerrar por falta de quórum</button>'}
          <span class="meta" id="rn-espera" data-ate="${Q.liberaEm}"></span></div>` : ''}
      </div>` : ''}
      ${aberta || (d.votacoes || []).length ? blocoVotacoes(d, aberta) : ''}
      ${r.status !== 'agendada' && r.status !== 'cancelada' ? blocoAta(d) : ''}
      <h2 class="sec">Presentes <span class="leve">(${d.presentes.length})</span></h2>
      <div class="cartao">${d.presentes.length ? `<table class="responsiva"><thead><tr><th>Nome</th><th>Cadeira</th><th>Voto</th><th>Chegada</th><th></th></tr></thead><tbody>${d.presentes.map(linhaP).join('')}</tbody></table>` : `<div class="vazio">${aberta ? 'Ninguém registrou presença ainda. Projete o QR Code para os participantes lerem com o celular.' : 'O registro de presença ainda não foi aberto.'}</div>`}</div>
      <div class="linha2" style="margin-top:18px">
        <div><h2 class="sec">Confirmaram presença <span class="leve">(${sim.length})</span></h2><div class="cartao lista-curta">${sim.length ? sim.map(x => `<div>${x.presente ? '✔ ' : ''}<b>${esc(x.nome)}</b> <span class="meta">${esc(x.entidade || '')}</span></div>`).join('') : '<div class="vazio">Ninguém ainda.</div>'}${nao.length ? `<div class="meta" style="margin-top:8px">Não poderão participar: ${nao.map(x => esc(x.nome)).join(', ')}</div>` : ''}</div></div>
        <div><h2 class="sec">${d.conjunta ? "Comitês sem representante presente" : "Cadeiras sem ninguém presente"} <span class="leve">(${d.ausentes.length})</span></h2><div class="cartao lista-curta">${d.ausentes.length ? d.ausentes.map(a => `<div><b>${a.numero}</b> ${esc(a.instituicao)} <span class="meta">${esc(a.segmento)}</span></div>`).join('') : '<div class="vazio">Todas as cadeiras estão representadas.</div>'}</div></div>
      </div>`;
    const post = async (rota, body, msg) => { try { await api('reunioes/' + r.id + '/' + rota, { method: 'POST', body: body || {} }); if (msg) aviso(msg); el.dataset.chave = ''; desenharPainel(await api('reunioes/' + r.id + '/painel')); } catch (e) { aviso(e.message, true); } };
    el.querySelectorAll('[data-b]').forEach(b => b.onclick = () => {
      const a = b.dataset.b;
      if (a === 'abrir') return post('abrir', null, 'Registro de presença aberto. Projete o QR Code.');
      if (a === 'reabrir') return post('reabrir', null, 'Reunião reaberta.');
      if (a === 'encerrar') { if (confirm('Encerrar a reunião? Ninguém mais consegue registrar presença pelo QR Code.')) post('encerrar', null, 'Reunião encerrada.'); return; }
      if (a === 'link') {
        const t = `Registro de presença – ${siglaDe(r.comite)} – ${r.titulo}\nRegistre a sua presença (entre com a conta Google):\n${location.origin}/sala?r=${d.apelido}\nA votação será feita no mesmo endereço.`;
        navigator.clipboard.writeText(t).then(() => aviso('Link copiado. Cole no chat do Google Meet.'), () => prompt('Copie o link:', t));
        return;
      }
      if (a === 'verificar') return post('verificar', null, null).then(atualizarEspera);
      if (a === 'continuar') { if (confirm(d.atingido ? 'Instalar a reunião com quórum?' : 'Confirmar a continuação da reunião com os presentes, sem quórum? A decisão fica registrada para a ata.')) post('continuar', null, d.atingido ? 'Reunião instalada.' : 'Continuação registrada.'); return; }
      if (a === 'votar') return formVotacao(r, post);
      if (a === 'fim-votacao') { if (confirm('Encerrar a votação e registrar o resultado?')) post('votacao/' + b.dataset.v + '/encerrar', null, 'Votação encerrada.'); return; }
      if (a === 'anular-votacao') { if (confirm('Cancelar esta votação? Os votos dados serão apagados.')) post('votacao/' + b.dataset.v + '/cancelar', null, 'Votação cancelada.'); return; }
      if (a === 'sem-quorum') { if (confirm('Encerrar a reunião por falta de quórum? A decisão fica registrada para a ata.')) post('sem-quorum', null, 'Reunião encerrada por falta de quórum.'); return; }
      if (a === 'manual') return formManual(r, d, post);
      if (a === 'ata-titulo') return formAta(r, d, post);
      if (a === 'ata-aprovar') return post('ata/aprovar', null, 'Título aprovado. Os participantes já podem assinar a lista na Sala de Reuniões.');
      if (a === 'ata-link') {
        const t = `${siglaDe(r.comite)} – ${d.ata.titulo}\nAssine a lista de presença (entre com a sua conta Google):\n${location.origin}/sala?r=${d.apelido}`;
        navigator.clipboard.writeText(t).then(() => aviso('Link copiado. Envie para os participantes.'), () => prompt('Copie o link:', t));
        return;
      }
      if (a === 'previa') return previaPdf(r, b);
      if (a === 'ata-fechar') {
        if (!confirm(`Gerar o PDF oficial da lista de presença?\n\n${d.ata.assinaturas.length} presente(s) assinam a lista. Depois disso a lista fica congelada com o código ${d.ata.codigo}.`)) return;
        return (async () => { b.disabled = true; try { const dados = await api('reunioes/' + r.id + '/ata/fechar', { method: 'POST', body: {} }); await pdfOficial(r, dados); } catch (e) { aviso(e.message, true); } el.dataset.chave = ''; })();
      }
      if (a === 'ata-pdf') return (async () => { b.disabled = true; try { await pdfOficial(r, await api('reunioes/' + r.id + '/ata/dados')); } catch (e) { aviso(e.message, true); b.disabled = false; } el.dataset.chave = ''; })();
      if (a === 'ata-reabrir') { if (confirm('Reabrir as assinaturas? O PDF oficial atual deixa de valer na validação e será preciso gerar outro.')) post('ata/reabrir', null, 'Assinaturas reabertas.'); return; }
      if (a === 'convidado') return formConvidado(post);
    });
    const det = el.querySelector('details.votantes'); if (det) det.ontoggle = () => { DET_VOTO = det.open; };
    el.querySelectorAll('button[data-votar]').forEach(b => b.onclick = () => {
      const ch = b.closest('.vt-linha').dataset.chave, p = d.presentes.find(x => x.chave === ch);
      const desfaz = b.classList.contains('marcado'), voto = desfaz ? '' : b.dataset.votar;
      el.querySelectorAll('button[data-votar]').forEach(x => x.disabled = true);
      post('votacao/' + b.dataset.v + '/voto', { chave: ch, voto }, desfaz ? `Voto de ${p.nome} apagado.` : `Voto de ${p.nome}: ${b.textContent}.`);
    });
    el.querySelectorAll('button[data-voto]').forEach(b => b.onclick = () => {
      const ch = b.closest('tr').dataset.chave, p = d.presentes.find(x => x.chave === ch), v = b.dataset.voto;
      const msg = v === 'sim' ? `Liberar o voto de ${p.nome}?` : v === 'nao' ? `Tirar o voto de ${p.nome}? A vaga passa para o suplente presente, se houver.` : `Voltar ${p.nome} à regra automática (titular vota; suplente só na falta do titular)?`;
      if (confirm(msg)) post('voto', { chave: ch, voto: v }, 'Voto atualizado.');
    });
    el.querySelectorAll('button[data-a=tirar]').forEach(b => b.onclick = async () => {
      const ch = b.closest('tr').dataset.chave, p = d.presentes.find(x => x.chave === ch);
      if (!confirm(`Retirar ${p.nome} da lista de presença?`)) return;
      try { await api('reunioes/' + r.id + '/presenca?chave=' + encodeURIComponent(ch), { method: 'DELETE' }); el.dataset.chave = ''; aviso('Presença retirada.'); }
      catch (e) { aviso(e.message, true); }
    });
    atualizarEspera();
  }

  // ---------- votações ----------
  function barraVotos(v) {
    const tot = v.favor + v.contra + v.abstencao, p = n => tot ? Math.round(n / tot * 100) : 0;
    return `<div class="votos-res"><div><span class="vf">A favor</span><b>${v.favor}</b><i style="width:${p(v.favor)}%" class="bf"></i></div>
      <div><span class="vc">Contra</span><b>${v.contra}</b><i style="width:${p(v.contra)}%" class="bc"></i></div>
      <div><span class="va">Abstenção</span><b>${v.abstencao}</b><i style="width:${p(v.abstencao)}%" class="ba"></i></div></div>`;
  }
  function blocoVotacoes(d, aberta) {
    const { esc } = P(), l = d.votacoes || [], atual = l.find(v => v.status === 'aberta'), feitas = l.filter(v => v.status === 'encerrada');
    return `<div class="verif-box"><h2 class="sec" style="margin-top:0">Votações</h2>
      ${atual ? `<div class="votacao-atual"><span class="meta">Em votação · item ${atual.ordem}</span><h3>${esc(atual.titulo)}</h3>${barraVotos(atual)}
        <p class="meta">${atual.favor + atual.contra + atual.abstencao} de ${atual.aptos} cadeira(s) com voto já votaram. Os membros votam no mesmo link da reunião.</p>
        ${listaVoto(d, atual)}
        <div class="barra" style="margin:8px 0 0"><button class="btn vermelho" data-b="fim-votacao" data-v="${esc(atual.id)}">Encerrar votação</button><button class="btn linha peq" data-b="anular-votacao" data-v="${esc(atual.id)}">Cancelar votação</button></div></div>`
        : aberta ? '<button class="btn" data-b="votar">Colocar um ponto em votação</button>' : ''}
      ${feitas.length ? `<ol class="verifs" style="margin-top:12px">${feitas.map(v => `<li><b>${esc(v.titulo)}</b>: <span class="${v.resultado === 'Aprovado' ? 'ok' : 'nao'}">${esc(v.resultado)}</span> – ${v.favor} a favor, ${v.contra} contra, ${v.abstencao} abstenção(ões)</li>`).join('')}</ol>` : ''}
    </div>`;
  }
  // quem tem voto e como votou; a mesa registra o voto de quem fala ao microfone ou não consegue usar o link
  function listaVoto(d, v) {
    const { esc } = P(), porAssento = {}; (v.votos || []).forEach(x => porAssento[x.assento] = x);
    const quem = d.presentes.filter(p => p.vota).sort((a, b) => !!porAssento[a.assento] - !!porAssento[b.assento] || a.nome.localeCompare(b.nome));
    if (!quem.length) return '';
    const R = { favor: 'A favor', contra: 'Contra', abstencao: 'Abstenção' };
    return `<details class="votantes" ${DET_VOTO ? 'open' : ''}><summary>Registrar voto pela mesa <span class="meta">(${quem.filter(p => !porAssento[p.assento]).length} ainda sem voto)</span></summary>
      <p class="meta">Para quem declara o voto ao microfone ou não consegue votar pelo link. Clique no voto ao lado do nome; clique de novo para desfazer.</p>
      <div class="vt-lista">${quem.map(p => { const x = porAssento[p.assento];
        return `<div class="vt-linha" data-chave="${esc(p.chave)}"><div><b>${esc(p.nome)}</b><div class="meta">${esc(p.instituicao || p.entidade || '')}${x ? ` · ${x.mesa ? 'registrado pela mesa' : 'votou pelo link'}` : ''}</div></div>
          <div class="vt-bts">${Object.entries(R).map(([k, t]) => `<button class="vt-b ${k}${x && x.voto === k ? ' marcado' : ''}" data-votar="${k}" data-v="${esc(v.id)}">${t}</button>`).join('')}</div></div>`; }).join('')}</div></details>`;
  }
  let DET_VOTO = true;

  // ---------- Fase 2: ata e lista de presença com assinaturas ----------
  function blocoAta(d) {
    const { esc, admin } = P(), r = d.reuniao, a = d.ata || {}, enc = r.status === 'encerrada';
    const ST_ATA = { pendente: ['Aguardando aprovação do administrador', 'antigo'], assinatura: ['Lista em aberto', 'publicado'], fechada: ['Lista encerrada', 'removido'] };
    let corpo;
    if (!a.status) corpo = `<p class="meta">Cadastre o título da ata (o texto continua no Word). ${admin() ? 'Como administrador, as assinaturas abrem na hora.' : 'O administrador aprova o título.'} O registro de presença na reunião já vale como assinatura da lista: cada presente recebe o seu código. Ao final, o sistema gera o PDF da lista de presença, com as assinaturas, a instalação e o resultado das votações, e um código para validação pública.</p>
      <div class="barra"><button class="btn" data-b="ata-titulo">Cadastrar título da ata</button><button class="btn linha" data-b="previa">Lista de presença (prévia em PDF)</button></div>`;
    else {
      const n = a.assinaturas.length;
      corpo = `<p style="margin:0 0 4px"><b>${esc(a.titulo)}</b> <span class="selo ${ST_ATA[a.status][1]}">${ST_ATA[a.status][0]}</span></p>
        <p class="meta">Código do documento: <b>${esc(a.codigo)}</b> · ${n} presente(s) com a lista assinada</p>
        ${a.status !== 'fechada' ? '<p class="meta">Cada presença registrada na reunião (pelo QR Code, pelo link ou pela mesa) já assina a lista, com a data e a hora da presença. Se retirar alguém da lista de presentes, a assinatura sai junto.</p>' : ''}
        ${n ? `<details class="votantes"><summary>Assinaturas (${n})</summary><div class="lista-curta" style="margin-top:8px">${a.assinaturas.map(x => `<div><b>${esc(x.nome)}</b> <span class="meta">${esc(x.papel || '')} · ${hora(x.quando)} · ${esc(x.codigo)}</span></div>`).join('')}</div></details>` : ''}
        <div class="barra" style="margin:10px 0 0">
          ${a.status === 'pendente' && admin() ? '<button class="btn verde" data-b="ata-aprovar">Aprovar título e abrir assinaturas</button>' : ''}
          ${a.status !== 'fechada' && (a.status === 'pendente' || admin()) ? '<button class="btn linha" data-b="ata-titulo">Corrigir título</button>' : ''}
          ${a.status === 'assinatura' ? `<button class="btn verde" data-b="ata-fechar" ${enc ? '' : 'disabled'}>Gerar PDF oficial da lista de presença</button>` : ''}
          ${a.status === 'fechada' ? (a.pdf ? `<a class="btn verde" href="${esc(a.pdf)}" target="_blank" rel="noopener">Baixar PDF oficial</a>` : '<button class="btn verde" data-b="ata-pdf">Gerar PDF oficial</button>')
            + `<a class="btn linha" href="/validar?c=${encodeURIComponent(a.codigo)}" target="_blank" rel="noopener">Ver na página de validação</a>`
            + (admin() ? `${a.pdf ? '<button class="btn linha peq" data-b="ata-pdf">Gerar o PDF de novo</button>' : ''}<button class="btn linha peq" data-b="ata-reabrir">Reabrir assinaturas</button>` : '')
            : '<button class="btn linha" data-b="previa">Prévia da lista (PDF)</button>'}
        </div>
        ${a.status === 'assinatura' && !enc ? '<p class="meta">O PDF oficial é gerado depois de encerrar a reunião: assim a lista de presença fica completa. Pode cadastrar o título antes ou depois.</p>' : ''}`;
    }
    return `<div class="verif-box"><h2 class="sec" style="margin-top:0">Ata e lista de presença</h2>${corpo}</div>`;
  }
  function formAta(r, d, post) {
    const { $, esc, aviso, fecharModal } = P(), atual = (d.ata && d.ata.titulo) || `Ata da ${r.titulo} – ${siglaDe(r.comite)}`;
    modalSimples(d.ata && d.ata.titulo ? 'Corrigir título da ata' : 'Cadastrar título da ata', `<p class="meta" style="margin-top:-6px">Use o mesmo título da ata escrita no Word. Ele aparece no PDF da lista de presença e na página de validação.</p>
      <div class="campo"><label for="at-tit">Título da ata</label><input type="text" id="at-tit" maxlength="300" value="${esc(atual)}"></div>`,
      () => { const t = $('#at-tit').value.trim(); if (t.length < 5) return aviso('Escreva o título da ata.', true); fecharModal(); post('ata', { titulo: t }, P().admin() ? 'Título salvo. As assinaturas estão abertas.' : 'Título enviado para aprovação do administrador.'); }, 'Salvar');
  }
  function baixar(blob, nome) {
    const u = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = u; a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000);
  }
  async function previaPdf(r, b) {
    const { api, aviso } = P();
    b.disabled = true;
    try { const dados = await api('reunioes/' + r.id + '/documento'); baixar(await window.ATA_PDF.gerar(dados, false), `lista-presenca-previa-${r.apelido || r.id}.pdf`); aviso('Prévia gerada (sem validade oficial).'); }
    catch (e) { aviso('Não foi possível gerar o PDF: ' + e.message, true); }
    b.disabled = false;
  }
  async function pdfOficial(r, dados) {
    const { aviso } = P();
    const blob = await window.ATA_PDF.gerar(dados, true);
    const resp = await fetch('/api/admin/reunioes/' + encodeURIComponent(r.id) + '/ata/pdf', { method: 'POST', credentials: 'same-origin', headers: { 'x-cbhto-painel': '1', 'content-type': 'application/pdf' }, body: blob });
    const j = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(j.erro || 'Erro ao guardar o PDF.');
    baixar(blob, `${dados.codigo}.pdf`);
    aviso('PDF oficial gerado e guardado. Anexe ao final da ata do Word.');
  }
  function formVotacao(r, post) {
    const { $, aviso, fecharModal } = P();
    modalSimples('Colocar em votação', `<p class="meta" style="margin-top:-6px">Os membros com direito a voto votam pelo celular, no link da reunião: A favor, Contra ou Abstenção. O resultado aparece ao vivo na tela projetada.</p>
      <div class="campo"><label for="vt-tit">O que será votado</label><input type="text" id="vt-tit" maxlength="300" placeholder="Ex.: Aprovação da ata da 3ª Reunião Ordinária de 2026"></div>`,
      () => { const t = $('#vt-tit').value.trim(); if (t.length < 3) return aviso('Escreva o que será votado.', true); fecharModal(); post('votacao', { titulo: t }, 'Votação aberta.'); }, 'Abrir votação');
  }

  // situação das verificações de quórum (também usada na tela projetada)
  function estadoQuorum(d) {
    const ev = d.eventos || [], verifs = ev.filter(e => e.tipo === 'verificacao');
    const inst = ev.find(e => e.tipo === 'instalada'), cont = ev.find(e => e.tipo === 'continua_sem_quorum'), fim = ev.find(e => e.tipo === 'encerrada_sem_quorum');
    const ult = verifs[verifs.length - 1];
    const liberaEm = ult && !ult.atingido ? new Date(ult.quando).getTime() + (d.espera || 5) * 60000 : 0;
    let texto = '';
    if (inst) texto = `✔ Reunião instalada com quórum${inst.n ? ` na ${inst.n}ª verificação` : ''}, às ${hora(inst.quando)}.`;
    else if (cont) texto = `Reunião continua com os presentes, sem quórum${cont.verificacoes ? `, após ${cont.verificacoes} verificação(ões)` : ''} (decisão às ${hora(cont.quando)}).`;
    else if (fim) texto = `Reunião encerrada por falta de quórum às ${hora(fim.quando)}.`;
    else if (verifs.length >= 3) texto = 'Três verificações sem quórum. Conforme o regimento, o presidente decide: continuar com os presentes ou encerrar por falta de quórum.';
    const livre = !inst && !cont && !fim;
    return { verifs, texto, liberaEm, podeVerificar: livre && verifs.length < 3, podeDecidir: livre, decidido: !livre };
  }
  function atualizarEspera() {
    const s = document.getElementById('rn-espera'), b = document.querySelector('[data-b=verificar]'); if (!s || !b) return;
    const falta = +s.dataset.ate - Date.now();
    b.disabled = falta > 0;
    s.textContent = falta > 0 ? `Aguarde ${Math.floor(falta / 60000)}:${String(Math.floor(falta / 1000) % 60).padStart(2, '0')} para a próxima verificação` : '';
  }
  setInterval(atualizarEspera, 1000);

  function modalSimples(titulo, corpo, aoSalvar, rotulo) {
    const { $, fecharModal } = P();
    document.body.style.overflow = 'hidden';
    const fundo = document.createElement('div'); fundo.className = 'fundo-modal';
    fundo.innerHTML = `<div class="modal"><h2>${titulo}</h2>${corpo}</div>`;
    const rod = document.createElement('div'); rod.className = 'rodape-modal';
    rod.innerHTML = '<button class="btn linha" id="rm-cancelar">Cancelar</button><button class="btn" id="rm-salvar">' + (rotulo || 'Registrar') + '</button>';
    document.body.append(fundo, rod);
    $('#rm-cancelar').onclick = fecharModal;
    $('#rm-salvar').onclick = aoSalvar;
    setTimeout(() => { const i = fundo.querySelector('input,select'); if (i) i.focus(); }, 50);
  }
  async function formManual(r, d, post) {
    const { $, esc, api, aviso, fecharModal } = P();
    if (!MEMBROS) { try { MEMBROS = r.comite === 'cbhto' ? (await Promise.all(P().COMITES.map(c => api('membros?comite=' + c.id).then(x => x.cadeiras.map(k => Object.assign(k, { vaga: c.sigla + ' · ' + k.vaga })))))).flat() : (await api('membros?comite=' + encodeURIComponent(r.comite))).cadeiras; } catch (e) { return aviso(e.message, true); } }
    const ja = new Set(d.presentes.map(p => p.chave));
    const opts = MEMBROS.filter(c => c.instituicao).map(c => c.representantes.map(p => {
      const ch = p.email ? p.email.toLowerCase() : 'rep:' + p.id;
      return `<option value="${esc(p.id)}" ${ja.has(ch) ? 'disabled' : ''}>${c.numero} ${esc(c.vaga)} – ${esc(p.nome)} (${esc(c.instituicao)})${ja.has(ch) ? ' – já presente' : ''}</option>`;
    }).join('')).join('');
    modalSimples('Registrar presença de membro', `<p class="meta" style="margin-top:-6px">Para quem está sem celular ou participa on-line. Fica registrado que a presença foi marcada por você.</p>
      <div class="campo"><label for="rm-rep">Representante</label><select id="rm-rep"><option value="">Escolha…</option>${opts}</select></div>`,
      async () => { const v = $('#rm-rep').value; if (!v) return aviso('Escolha o representante.', true); fecharModal(); post('presenca', { representante_id: v }, 'Presença registrada.'); });
  }
  function formConvidado(post) {
    const { $, aviso, fecharModal } = P();
    modalSimples('Adicionar convidado', `<p class="meta" style="margin-top:-6px">Convidados constam na lista de presença, mas não votam nem contam para o quórum.</p>
      <div class="campo"><label for="rm-nome">Nome completo</label><input type="text" id="rm-nome" maxlength="120"></div>
      <div class="campo"><label for="rm-ent">Entidade</label><input type="text" id="rm-ent" maxlength="200"></div>`,
      async () => { const n = $('#rm-nome').value.trim(); if (n.length < 3) return aviso('Escreva o nome.', true); fecharModal(); post('presenca', { nome: n, entidade: $('#rm-ent').value.trim() }, 'Convidado registrado.'); });
  }

  window.PAINEL_TELAS = Object.assign(window.PAINEL_TELAS || {}, { reunioes: telaReunioes });
})();
