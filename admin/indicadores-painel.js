/* ==========================================================================
   Painel – indicadores das bacias (bloco da aba Aprovações, só administrador).
   Mostra quando os dados da página /indicadores foram publicados e a situação
   da última atualização, e dispara uma nova busca em todas as fontes
   (workflow do GitHub, por meio de /api/admin/indicadores).
   ========================================================================== */
(function () {
  'use strict';
  const P = () => window.PAINEL;
  const INTERVALO = 20000;          // recarrega a situação a cada 20 s enquanto houver busca em andamento
  const ESPERA_INICIO = 3 * 60000;  // tempo para a execução pedida aparecer na lista do GitHub
  const SITUACAO = {
    fila: ['Na fila', 'pendente'],
    andamento: ['Em andamento', 'pendente'],
    concluida: ['Concluída', 'publicado'],
    falhou: ['Falhou', 'recusado']
  };

  function dataHora(iso) {
    if (!iso) return '';
    const d = new Date(iso); if (isNaN(d)) return '';
    const o = { timeZone: 'America/Araguaina' };
    return d.toLocaleDateString('pt-BR', o) + ' às ' + d.toLocaleTimeString('pt-BR', Object.assign({ hour: '2-digit', minute: '2-digit' }, o));
  }
  function situacao(x) {
    if (x.status === 'in_progress') return 'andamento';
    if (x.status !== 'completed') return 'fila';
    return x.conclusion === 'success' ? 'concluida' : 'falhou';
  }

  async function indicadoresAdmin(el) {
    if (!el) return;
    const { api, aviso, esc } = P();
    let solicitadoEm = 0, timer = null;

    function desenhar(d) {
      const ultima = (d.execucoes || [])[0];
      // logo após o pedido, a execução nova pode levar alguns segundos para aparecer no GitHub
      const aguardando = solicitadoEm && Date.now() - solicitadoEm < ESPERA_INICIO &&
        !(d.execucoes || []).some(x => Date.parse(x.created_at) >= solicitadoEm - 60000);
      const sit = aguardando ? 'fila' : ultima ? situacao(ultima) : null;
      const ocupado = sit === 'fila' || sit === 'andamento';
      // em andamento: hora em que começou; concluída ou com falha: hora em que terminou
      const quando = aguardando ? 'solicitada em ' + dataHora(new Date(solicitadoEm).toISOString())
        : !ultima ? '' : ocupado ? 'iniciada em ' + dataHora(ultima.created_at) : 'em ' + dataHora(ultima.updated_at || ultima.created_at);

      let linhaSit;
      if (!d.configurado) linhaSit = '';
      else if (d.falha_github) linhaSit = '<div class="leve" style="font-size:.85rem">Não foi possível consultar a situação da última atualização no GitHub agora.</div>';
      else if (!sit) linhaSit = '<div class="leve" style="font-size:.85rem">Nenhuma atualização registrada até agora.</div>';
      else linhaSit = `<div>Última atualização: <span class="selo ${SITUACAO[sit][1]}">${SITUACAO[sit][0]}</span>${quando ? ` <span class="leve">${esc(quando)}</span>` : ''}${!aguardando && ultima && /^https:\/\/github\.com\//.test(ultima.html_url || '') ? ` · <a href="${esc(ultima.html_url)}" target="_blank" rel="noopener">ver detalhes</a>` : ''}</div>`;

      el.innerHTML = `<h2 class="sec">Indicadores das bacias</h2>
        <div class="cartao" style="margin-bottom:8px"><div style="padding:16px 18px;display:grid;gap:10px">
          ${d.configurado ? '' : '<div class="aviso-box" style="margin:0">A atualização automática ainda não está configurada. Falta cadastrar o token do GitHub no Cloudflare Pages.</div>'}
          <div>${d.atualizado_em ? `Dados publicados em <b>${esc(dataHora(d.atualizado_em))}</b>.` : 'Não foi possível ler a data de publicação dos dados.'}</div>
          ${linhaSit}
          ${ocupado ? '<div class="leve" style="font-size:.85rem">A busca leva alguns minutos. Esta área é atualizada sozinha e a página pública recebe os dados novos ao final.</div>' : ''}
          <div class="leve" style="font-size:.85rem">Os dados também são atualizados automaticamente todo dia 5. Quando a busca não encontra dados novos, a data de publicação não muda.</div>
          <div><button class="btn" id="ind-atualizar"${ocupado || !d.configurado ? ' disabled' : ''}>Atualizar dados agora</button>
            <a class="btn linha" href="/indicadores" target="_blank" rel="noopener">Ver página pública</a></div>
        </div></div>`;

      el.querySelector('#ind-atualizar').onclick = async ev => {
        if (!confirm('Buscar de novo os dados de todas as fontes (IDSC-BR, Atlas Brasil, IBGE e SICONFI)?\n\nA busca leva alguns minutos. Ao final, a página pública de indicadores é atualizada automaticamente.')) return;
        ev.target.disabled = true;
        try {
          await api('indicadores', { method: 'POST', body: {} });
          solicitadoEm = Date.now();
          aviso('Atualização solicitada. Acompanhe a situação nesta área.');
        } catch (e) { aviso(e.message, true); }
        carregar();
      };
      if (ocupado) agendar();
    }

    function agendar() {
      clearTimeout(timer);
      // para sozinho quando o administrador muda de aba (o bloco sai da página)
      timer = setTimeout(() => { if (el.isConnected) carregar(); }, INTERVALO);
    }

    async function carregar() {
      if (!el.isConnected) return;
      try { desenhar(await api('indicadores')); }
      catch (e) {
        el.innerHTML = `<h2 class="sec">Indicadores das bacias</h2><div class="cartao" style="margin-bottom:8px"><div class="vazio">${esc(e.message)}</div></div>`;
      }
    }

    el.innerHTML = '<h2 class="sec">Indicadores das bacias</h2><div class="cartao" style="margin-bottom:8px"><div class="vazio">Carregando…</div></div>';
    carregar();
  }

  window.PAINEL_TELAS = Object.assign(window.PAINEL_TELAS || {}, { indicadoresAdmin });
})();
