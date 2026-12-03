// Validação pública: código (documento, assinatura, voto, votação) ou o próprio PDF (SHA-256 calculado no navegador).
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const porId = {}; (window.COMITES || []).forEach(c => porId[c.id] = c);
  const dataBR = d => d ? d.split('-').reverse().join('/') : '';
  const TZ = { timeZone: 'America/Araguaina' };
  const dataHora = iso => iso ? new Date(iso).toLocaleString('pt-BR', Object.assign({ dateStyle: 'short', timeStyle: 'short' }, TZ)) : '';
  const hora = iso => iso ? new Date(iso).toLocaleTimeString('pt-BR', Object.assign({ hour: '2-digit', minute: '2-digit' }, TZ)) : '';
  const res = $('v-res');

  const reuniao = r => r ? `<dl><dt>Comitê</dt><dd>${esc(r.comite === 'cbhto' ? 'CBHTO – reunião conjunta' : (porId[r.comite] ? porId[r.comite].sigla + ' – ' + porId[r.comite].nome : r.sigla))}</dd>
    <dt>Reunião</dt><dd>${esc(r.titulo)}</dd><dt>Data</dt><dd>${dataBR(r.data)}${r.hora ? ' às ' + esc(r.hora) : ''}${r.local ? ' · ' + esc(r.local) : ''}</dd></dl>` : '';
  const caixa = (ok, titulo, corpo) => `<div class="cartao-sala resultado ${ok ? 'ok-box' : 'erro-box'}"><h2>${titulo}</h2>${corpo}</div>`;
  const tabelaVotos = vs => `<div class="v-tabela"><table><thead><tr><th>Nome</th><th>Voto</th><th>Registro</th><th>Código</th></tr></thead><tbody>${vs.map(v => `<tr><td>${esc(v.nome)}${v.instituicao ? `<div class="ajuda">${esc(v.instituicao)}</div>` : ''}</td><td>${esc(v.voto)}</td><td>${v.registro === 'mesa' ? 'pela mesa' : 'pelo link'}</td><td><code>${esc(v.codigo)}</code></td></tr>`).join('')}</tbody></table></div>`;

  function documento(d) {
    let h = '';
    if (d.arquivoConfere) h += '<p><b>✔ O arquivo PDF confere com o documento oficial</b> (mesma impressão digital SHA-256).</p>';
    h += `<dl><dt>Documento</dt><dd><code>${esc(d.codigo)}</code></dd><dt>Ata</dt><dd>${esc(d.titulo)}</dd><dt>Situação</dt><dd>${d.situacao === 'fechada' ? `Assinaturas encerradas em ${dataHora(d.fechada_em)}` : 'Coletando assinaturas (documento ainda em aberto)'}</dd></dl>${reuniao(d.reuniao)}`;
    if (d.situacao === 'fechada') {
      const x = d.dados || {}, ps = x.participantes || [];
      if (d.pdf) h += `<p><a class="btn btn-azul btn-sm" href="${esc(d.pdf)}" target="_blank" rel="noopener">Baixar o PDF oficial</a></p>`;
      h += `<h3>Lista de presença (${ps.length})</h3><div class="v-tabela"><table><thead><tr><th>Nome</th><th>Participação</th><th>CPF</th><th>Assinatura</th></tr></thead><tbody>
        ${ps.map(p => `<tr><td><b>${esc(p.nome)}</b><div class="ajuda">${esc(p.entidade)}</div></td><td>${esc(p.participacao)}</td><td>${esc(p.cpf || '–')}</td><td>${p.assinatura ? `<code>${esc(p.assinatura.codigo)}</code><div class="ajuda">${dataHora(p.assinatura.quando)}</div>` : '<span class="ajuda">sem assinatura eletrônica</span>'}</td></tr>`).join('')}</tbody></table></div>`;
      for (const v of x.votacoes || []) h += `<h3>Votação – item ${v.ordem}: ${esc(v.titulo)}</h3><p><b>${esc(v.resultado)}</b>: ${v.favor} a favor, ${v.contra} contra, ${v.abstencao} abstenção(ões). Código <code>${esc(v.codigo)}</code>.</p>${tabelaVotos(v.votos || [])}`;
      if (d.pdf_hash) h += `<p class="ajuda">Impressão digital (SHA-256) do PDF oficial: <code class="hash">${esc(d.pdf_hash)}</code></p>`;
    } else if ((d.assinaturas || []).length) {
      h += `<h3>Assinaturas até agora (${d.assinaturas.length})</h3><ul>${d.assinaturas.map(a => `<li><b>${esc(a.nome)}</b> – ${esc(a.papel)} · ${dataHora(a.quando)} · <code>${esc(a.codigo)}</code></li>`).join('')}</ul>`;
    }
    return caixa(true, d.situacao === 'fechada' ? 'Documento autêntico' : 'Documento encontrado', h);
  }
  function mostrar(d) {
    if (!d) return;
    if (d.tipo === 'documento') res.innerHTML = documento(d);
    else if (d.tipo === 'assinatura') res.innerHTML = caixa(true, 'Assinatura válida', `<dl><dt>Código</dt><dd><code>${esc(d.codigo)}</code></dd><dt>Assinou</dt><dd><b>${esc(d.nome)}</b></dd><dt>Entidade</dt><dd>${esc(d.entidade)}</dd><dt>Participação</dt><dd>${esc(d.papel)}</dd><dt>CPF</dt><dd>${esc(d.cpf || '–')}</dd><dt>Data e hora</dt><dd>${dataHora(d.quando)}</dd><dt>Documento</dt><dd>${esc(d.ata.titulo)} – <a href="?c=${encodeURIComponent(d.ata.codigo)}">${esc(d.ata.codigo)}</a></dd></dl>${reuniao(d.reuniao)}`);
    else if (d.tipo === 'voto') res.innerHTML = caixa(true, 'Voto registrado', `<dl><dt>Código</dt><dd><code>${esc(d.codigo)}</code></dd><dt>Votante</dt><dd><b>${esc(d.nome)}</b></dd><dt>Voto</dt><dd><b>${esc(d.voto)}</b> (${d.registro === 'mesa' ? 'registrado pela mesa' : 'pelo link, com a conta Google'}) às ${hora(d.quando)}</dd><dt>Votação</dt><dd>${esc(d.votacao.titulo)} – ${d.votacao.situacao === 'encerrada' ? `encerrada: <b>${esc(d.votacao.resultado)}</b>${d.votacao.codigo ? ` (<a href="?c=${encodeURIComponent(d.votacao.codigo)}">${esc(d.votacao.codigo)}</a>)` : ''}` : 'em andamento'}</dd></dl>${reuniao(d.reuniao)}`);
    else if (d.tipo === 'votacao') res.innerHTML = caixa(true, 'Votação registrada', `<dl><dt>Código</dt><dd><code>${esc(d.codigo)}</code></dd><dt>Ponto votado</dt><dd><b>${esc(d.titulo)}</b></dd><dt>Resultado</dt><dd><b>${esc(d.resultado)}</b>: ${d.favor} a favor, ${d.contra} contra, ${d.abstencao} abstenção(ões) – encerrada em ${dataHora(d.encerrada_em)}</dd></dl>${reuniao(d.reuniao)}<h3>Votos nominais</h3>${tabelaVotos(d.votos || [])}`);
    res.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  async function consultar(q, nao) {
    res.innerHTML = '<p class="ajuda">Conferindo…</p>';
    try {
      const r = await fetch('/api/validar?' + q), j = await r.json().catch(() => ({}));
      if (r.status === 404) { res.innerHTML = caixa(false, 'Não encontrado', `<p>${nao}</p>`); return; }
      if (!r.ok) throw new Error(j.erro || 'Erro ' + r.status);
      mostrar(j);
    } catch (e) { res.innerHTML = caixa(false, 'Não foi possível conferir', `<p>${esc(e.message)}</p>`); }
  }
  const porCodigo = c => { c = c.trim().toUpperCase(); if (!c) return; history.replaceState(null, '', '?c=' + encodeURIComponent(c)); consultar('c=' + encodeURIComponent(c), 'Nenhum documento, assinatura, voto ou votação tem este código. Confira se foi digitado exatamente como está impresso.'); };
  $('v-form').onsubmit = e => { e.preventDefault(); porCodigo($('v-cod').value); };
  $('v-pdf').onchange = async () => {
    const f = $('v-pdf').files[0]; if (!f) return;
    res.innerHTML = '<p class="ajuda">Calculando a impressão digital do arquivo…</p>';
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map(x => x.toString(16).padStart(2, '0')).join('');
    consultar('h=' + h, `Este arquivo não confere com nenhum documento oficial. Ele pode ter sido alterado, ou não é a versão oficial. Confira pelo código impresso no rodapé do documento.<br><span class="ajuda">SHA-256: <code class="hash">${h}</code></span>`);
  };
  const c0 = new URLSearchParams(location.search).get('c');
  if (c0) { $('v-cod').value = c0; porCodigo(c0); }
})();
