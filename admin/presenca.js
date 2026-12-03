// Tela para projetar na reunião: QR Code (muda a cada 30 s), link da reunião, quórum, votação ao vivo
// e controles do presidente (verificação de quórum, instalação, votações). Atualiza a cada 3 s.
(function () {
  'use strict';
  const id = new URLSearchParams(location.search).get('r') || '';
  const $ = s => document.getElementById(s);
  const porId = {}; (window.COMITES || []).forEach(c => porId[c.id] = c);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const hm = iso => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  let ULTIMO = '', D = null, CTL = '', TIMER = null;

  async function api(rota, corpo) {
    const r = await fetch('/api/admin/reunioes/' + encodeURIComponent(id) + rota, Object.assign({ credentials: 'same-origin', headers: { 'x-cbhto-painel': '1', 'content-type': 'application/json' } },
      corpo ? { method: 'POST', body: JSON.stringify(corpo) } : {}));
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.erro || 'Erro ' + r.status);
    return d;
  }
  function desenharQR(texto) {
    const q = qrcode(0, 'M'); q.addData(texto); q.make();
    $('pj-qr').innerHTML = q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
  }

  function estado(d) {
    const ev = d.eventos || [], vs = ev.filter(e => e.tipo === 'verificacao'), uv = vs[vs.length - 1];
    const inst = ev.find(e => e.tipo === 'instalada'), cont = ev.find(e => e.tipo === 'continua_sem_quorum'), fim = ev.find(e => e.tipo === 'encerrada_sem_quorum');
    const falta = uv && !uv.atingido ? new Date(uv.quando).getTime() + (d.espera || 5) * 60000 - Date.now() : 0;
    let fase = '';
    if (inst) fase = `Reunião instalada com quórum${inst.n ? ` (${inst.n}ª verificação)` : ''} às ${hm(inst.quando)}`;
    else if (cont) fase = 'Reunião continua com os presentes, sem quórum';
    else if (fim) fase = 'Reunião encerrada por falta de quórum';
    else if (uv) fase = `${uv.n}ª verificação às ${hm(uv.quando)}: sem quórum.` + (vs.length < 3 ? (falta > 0 ? ` Nova verificação em ${Math.floor(falta / 60000)}:${String(Math.floor(falta / 1000) % 60).padStart(2, '0')}` : ' Nova verificação liberada.') : ' Aguardando a decisão do presidente.');
    return { fase, livre: !inst && !cont && !fim, nVerif: vs.length, falta };
  }

  function barras(v) {
    const tot = v.favor + v.contra + v.abstencao, p = n => tot ? n / tot * 100 : 0;
    return `<div class="vb"><span>A favor</span><i class="f" style="width:${p(v.favor)}%"></i><b>${v.favor}</b></div>
      <div class="vb"><span>Contra</span><i class="c" style="width:${p(v.contra)}%"></i><b>${v.contra}</b></div>
      <div class="vb"><span>Abstenção</span><i class="a" style="width:${p(v.abstencao)}%"></i><b>${v.abstencao}</b></div>`;
  }

  function controles(d, E) {
    const aberta = d.reuniao.status === 'aberta', vt = (d.votacoes || []).find(v => v.status === 'aberta');
    const b = [];
    if (aberta && E.livre) {
      if (E.nVerif < 3) b.push(`<button data-c="verificar" ${E.falta > 0 ? 'disabled' : ''}>${E.nVerif + 1}ª verificação de quórum</button>`);
      b.push(`<button data-c="continuar" class="verde">${d.atingido ? 'Instalar a reunião' : 'Continuar com os presentes'}</button>`);
      if (!d.atingido) b.push('<button data-c="sem-quorum" class="vermelho">Encerrar por falta de quórum</button>');
    }
    if (aberta) b.push(vt ? `<button data-c="fim-votacao" data-v="${esc(vt.id)}" class="vermelho">Encerrar votação</button>` : '<button data-c="votar" class="azul">Colocar em votação</button>');
    if (aberta && !vt && !E.livre) b.push('<button data-c="encerrar" class="vermelho">Encerrar reunião</button>');
    b.push('<button data-c="ocultar" class="leve">Ocultar controles</button>');
    return b.join('');
  }

  async function acao(c, el) {
    try {
      if (c === 'ocultar') { $('pj-controles').hidden = true; $('pj-mostrar').hidden = false; return; }
      if (c === 'verificar') await api('/verificar', {});
      if (c === 'continuar' && confirm(D.atingido ? 'Instalar a reunião com quórum?' : 'Continuar a reunião com os presentes, sem quórum? A decisão fica registrada para a ata.')) await api('/continuar', {});
      if (c === 'sem-quorum' && confirm('Encerrar a reunião por falta de quórum? A decisão fica registrada para a ata.')) await api('/sem-quorum', {});
      if (c === 'votar') { const t = prompt('O que será votado?\nEx.: Aprovação da ata da 3ª Reunião Ordinária'); if (t && t.trim().length >= 3) await api('/votacao', { titulo: t.trim() }); }
      if (c === 'encerrar' && confirm('Encerrar a reunião? Ninguém mais consegue registrar presença nem votar. Depois, no painel, colete as assinaturas e gere a lista de presença em PDF.')) await api('/encerrar', {});
      if (c === 'fim-votacao' && confirm('Encerrar a votação e mostrar o resultado?')) await api('/votacao/' + el.dataset.v + '/encerrar', {});
    } catch (e) { alert(e.message); }
    CTL = ''; clearTimeout(TIMER); atualizar();
  }

  async function atualizar() {
    try {
      const d = D = await api('/painel');
      const R = d.reuniao, c = R.comite === 'cbhto' ? { sigla: 'CBHTO', curto: 'Reunião conjunta dos comitês' } : porId[R.comite] || {};
      $('pj-comite').textContent = (c.sigla || '') + (c.curto ? ' – ' + c.curto : '');
      $('pj-titulo').textContent = R.titulo;
      document.title = 'Presença – ' + R.titulo;
      const aberta = R.status === 'aberta';
      $('pj-fechado').hidden = aberta;
      $('pj-fechado').textContent = R.status === 'encerrada' ? 'Reunião encerrada. Obrigado pela participação!' : 'O registro de presença ainda não foi aberto no painel.';
      document.body.classList.toggle('fechada', !aberta);
      if (aberta && d.codigo) {
        const url = `${location.origin}/sala?p=${R.id}.${d.codigo}`;
        if (url !== ULTIMO) { ULTIMO = url; desenharQR(url); }
      }
      $('pj-link').hidden = !(aberta && d.apelido);
      if (d.apelido) $('pj-link-url').textContent = `${location.host}/sala?r=${d.apelido}`;
      const E = estado(d);
      $('pj-fase').hidden = !E.fase; $('pj-fase').textContent = E.fase;
      $('pj-voto').textContent = d.comVoto;
      $('pj-de').textContent = `de ${d.total} ${d.unidade}`;
      $('pj-barra').style.width = (d.total ? Math.min(100, d.comVoto / d.total * 100) : 0) + '%';
      $('pj-marca').style.left = (d.total ? d.necessario / d.total * 100 : 0) + '%';
      $('pj-st').textContent = d.atingido ? '✔ Quórum atingido' : `Faltam ${Math.max(0, d.necessario - d.comVoto)} para o quórum`;
      $('pj-st').className = 'q-st' + (d.atingido ? ' ok' : '');
      // votação em andamento ou último resultado
      const vl = d.votacoes || [], vt = vl.find(v => v.status === 'aberta'), ult = vl.filter(v => v.status === 'encerrada').pop();
      const mostra = vt || ult;
      $('pj-votacao').hidden = !mostra;
      if (mostra) $('pj-votacao').innerHTML = `<h2>${vt ? 'Em votação' : 'Resultado da votação'} · item ${mostra.ordem}</h2><p class="vt-tit">${esc(mostra.titulo)}</p>${barras(mostra)}
        <p class="vt-rod">${vt ? `${vt.favor + vt.contra + vt.abstencao} de ${vt.aptos} cadeira(s) com voto já votaram · vote pelo link ao lado` : `<b class="${ult.resultado === 'Aprovado' ? 'ok' : 'nao'}">${esc(ult.resultado)}</b> (maioria simples dos votos)`}</p>`;
      document.body.classList.toggle('com-votacao', !!mostra);
      // depois de instalada (ou de decidido continuar), a lista de chegadas sai da tela para dar espaço à votação
      const iniciada = !E.livre;
      document.body.classList.toggle('iniciada', iniciada);
      $('pj-chegou').hidden = iniciada; $('pj-chegadas').hidden = iniciada;
      const n = mostra ? 2 : 5;
      const chegou = d.presentes.slice().sort((a, b) => (b.checkin_em || '').localeCompare(a.checkin_em || '')).slice(0, n);
      $('pj-chegadas').innerHTML = chegou.map(p => `<li><b>${esc(p.nome)}</b><span>${esc(p.numero ? p.instituicao : (p.entidade || 'Convidado(a)'))}</span></li>`).join('') || '<li class="vazio">Aguardando os primeiros participantes…</li>';
      $('pj-total').textContent = `${d.presentes.length} pessoa(s) presente(s)${d.convidados ? `, das quais ${d.convidados} convidada(s)` : ''}`;
      const ctl = controles(d, E);
      if (ctl !== CTL) { CTL = ctl; $('pj-controles').innerHTML = ctl; $('pj-controles').querySelectorAll('button').forEach(b => b.onclick = () => acao(b.dataset.c, b)); }
    } catch (e) {
      $('pj-titulo').textContent = e.message;
    }
    TIMER = setTimeout(atualizar, 3000);
  }
  $('pj-mostrar').onclick = () => { $('pj-controles').hidden = false; $('pj-mostrar').hidden = true; };
  $('pj-tela').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => { }); };
  atualizar();
})();
