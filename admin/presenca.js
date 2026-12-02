// Tela para projetar na reunião: QR Code que muda a cada 30 s e quórum ao vivo (atualiza a cada 3 s).
(function () {
  'use strict';
  const id = new URLSearchParams(location.search).get('r') || '';
  const $ = s => document.getElementById(s);
  const porId = {}; (window.COMITES || []).forEach(c => porId[c.id] = c);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  let ULTIMO = '';

  function desenharQR(texto) {
    const q = qrcode(0, 'M'); q.addData(texto); q.make();
    $('pj-qr').innerHTML = q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
  }

  async function atualizar() {
    try {
      const r = await fetch('/api/admin/reunioes/' + encodeURIComponent(id) + '/painel', { credentials: 'same-origin', headers: { 'x-cbhto-painel': '1' } });
      const d = await r.json();
      if (!r.ok) throw new Error(d.erro || 'Erro ' + r.status);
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
      $('pj-link').hidden = !(aberta && d.linkPresenca);
      if (d.linkPresenca) { $('pj-link-url').textContent = `${location.host}/sala?p=${d.linkPresenca}`; $('pj-sala').textContent = `${location.host}/sala`; }
      // fase da verificação de quórum
      const ev = d.eventos || [], vs = ev.filter(e => e.tipo === 'verificacao'), uv = vs[vs.length - 1];
      const inst = ev.find(e => e.tipo === 'instalada'), cont = ev.find(e => e.tipo === 'continua_sem_quorum'), fim = ev.find(e => e.tipo === 'encerrada_sem_quorum');
      const hm = iso => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      let fase = '';
      if (inst) fase = `Reunião instalada com quórum (${inst.n}ª verificação, ${hm(inst.quando)})`;
      else if (cont) fase = 'Reunião continua com os presentes, sem quórum, após a 3ª verificação';
      else if (fim) fase = 'Reunião encerrada por falta de quórum';
      else if (uv) {
        const falta = new Date(uv.quando).getTime() + (d.espera || 5) * 60000 - Date.now();
        fase = `${uv.n}ª verificação às ${hm(uv.quando)}: sem quórum.` + (vs.length < 3 ? (falta > 0 ? ` Nova verificação em ${Math.floor(falta / 60000)}:${String(Math.floor(falta / 1000) % 60).padStart(2, '0')}` : ' Nova verificação a qualquer momento') : ' Aguardando a decisão do presidente.');
      }
      $('pj-fase').hidden = !fase; $('pj-fase').textContent = fase;
      $('pj-voto').textContent = d.comVoto;
      $('pj-de').textContent = `de ${d.total} ${d.unidade}`;
      $('pj-barra').style.width = (d.total ? Math.min(100, d.comVoto / d.total * 100) : 0) + '%';
      $('pj-marca').style.left = (d.total ? d.necessario / d.total * 100 : 0) + '%';
      $('pj-st').textContent = d.atingido ? '✔ Quórum atingido' : `Faltam ${Math.max(0, d.necessario - d.comVoto)} para o quórum`;
      $('pj-st').className = 'q-st' + (d.atingido ? ' ok' : '');
      const ult = d.presentes.slice().sort((a, b) => (b.checkin_em || '').localeCompare(a.checkin_em || '')).slice(0, 6);
      $('pj-chegadas').innerHTML = ult.map(p => `<li><b>${esc(p.nome)}</b><span>${esc(p.numero ? p.instituicao : (p.entidade || 'Convidado(a)'))}</span></li>`).join('') || '<li class="vazio">Aguardando os primeiros participantes…</li>';
      $('pj-total').textContent = `${d.presentes.length} pessoa(s) presente(s)${d.convidados ? `, das quais ${d.convidados} convidada(s)` : ''}`;
    } catch (e) {
      $('pj-titulo').textContent = e.message;
    }
    setTimeout(atualizar, 3000);
  }
  $('pj-tela').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => { }); };
  atualizar();
})();
