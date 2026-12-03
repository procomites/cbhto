/* ==========================================================================
   PDF da lista de presença e assinaturas (modelo das atas dos comitês):
   cabeçalho com o logotipo do comitê, tabela de participantes (CPF parcial, sem e-mail),
   instalação da reunião, votações nominais e, no documento oficial, código + QR Code
   para conferência em cbhto.pages.dev/validar. A prévia sai marcada "sem validade".
   Bibliotecas locais: jsPDF 2.5.2 e jspdf-autotable 3.8.4 (MIT), qrcode-generator (MIT).
   ========================================================================== */
(function () {
  'use strict';
  const AZUL = [2, 57, 113];
  const TZ = { timeZone: 'America/Araguaina' };
  const dataBR = d => d ? d.split('-').reverse().join('/') : '';
  const hora = iso => iso ? new Date(iso).toLocaleTimeString('pt-BR', Object.assign({ hour: '2-digit', minute: '2-digit' }, TZ)) : '';
  const dataHora = iso => iso ? new Date(iso).toLocaleString('pt-BR', Object.assign({ dateStyle: 'short', timeStyle: 'short' }, TZ)) : '';
  const MODO = { qr: 'QR Code', link: 'link', manual: 'mesa' };

  async function carregar() {
    const c = window.PAINEL.carregarScript;
    if (!window.jspdf) await c('../assets/js/vendor/jspdf.umd.min.js');
    if (!window.jspdf.jsPDF.API.autoTable) await c('../assets/js/vendor/jspdf.plugin.autotable.min.js');
    if (!window.qrcode) await c('../assets/js/vendor/qrcode.js');
  }
  async function imagem(url) {
    try {
      const b = await (await fetch(url)).blob();
      const d = await new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b); });
      const i = await new Promise((ok, falha) => { const im = new Image(); im.onload = () => ok(im); im.onerror = falha; im.src = d; });
      // reduz para no máximo 450 px (≈300 dpi no tamanho impresso), para o PDF ficar leve
      const k = Math.min(1, 450 / Math.max(i.naturalWidth, i.naturalHeight)), w = Math.round(i.naturalWidth * k), h = Math.round(i.naturalHeight * k);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(i, 0, 0, w, h);
      return { d: cv.toDataURL('image/png'), w, h };
    } catch { return null; }
  }
  function textoEvento(e) {
    if (e.tipo === 'verificacao') return `${e.n}ª verificação de quórum às ${hora(e.quando)}: ${e.atingido ? 'com quórum' : 'sem quórum'} (${e.comVoto} de ${e.total}; necessário ${e.necessario}).`;
    if (e.tipo === 'instalada') return `Reunião instalada com quórum às ${hora(e.quando)}.`;
    if (e.tipo === 'continua_sem_quorum') return `Reunião continuou com os presentes, sem quórum (decisão às ${hora(e.quando)}).`;
    if (e.tipo === 'encerrada_sem_quorum') return `Reunião encerrada por falta de quórum às ${hora(e.quando)}.`;
    return '';
  }

  // dados: resultado de /documento ou /ata/fechar. oficial: true quando há código (assinaturas encerradas)
  async function gerar(dados, oficial) {
    await carregar();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const L = 210, M = 14, R = dados.reuniao, P = window.PAINEL;
    const com = R.comite === 'cbhto' ? { nome: 'Comitês de Bacias Hidrográficas do Tocantins – reunião conjunta', logo: '' } : (P.porId[R.comite] || {});
    doc.setProperties({ title: `Lista de presença – ${dados.titulo || R.titulo}`, subject: dados.codigo || 'Prévia', creator: 'CBHTO – Sala de Reuniões' });

    // cabeçalho
    const lg = com.logo ? await imagem('../' + com.logo) : null, cb = await imagem('../assets/img/marca/cbhto-azul.png');
    const caber = (im, x, y, wMax, hMax, dir) => { if (!im) return; const k = Math.min(wMax / im.w, hMax / im.h), w = im.w * k, h = im.h * k; doc.addImage(im.d, 'PNG', dir ? x - w : x, y + (hMax - h) / 2, w, h); };
    caber(lg, M, 10, 34, 22); caber(cb, L - M, 12, 38, 16, true);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...AZUL);
    doc.text('LISTA DE PRESENÇA E ASSINATURAS', L / 2, 18, { align: 'center' });
    doc.setFontSize(10.5); doc.setTextColor(30);
    let y = 25;
    for (const ln of doc.splitTextToSize(dados.titulo || R.titulo, 120)) { doc.text(ln, L / 2, y, { align: 'center' }); y += 5; }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(70);
    y = Math.max(y, 34) + 1;
    doc.text(com.nome || R.sigla, L / 2, y, { align: 'center' }); y += 4.5;
    doc.text(`${R.titulo} · ${dataBR(R.data)}${R.hora ? ' às ' + R.hora : ''}${R.local ? ' · ' + R.local : ''}`, L / 2, y, { align: 'center', maxWidth: L - 2 * M }); y += 4;
    doc.setDrawColor(...AZUL); doc.setLineWidth(0.6); doc.line(M, y, L - M, y); y += 4;

    if (!oficial) {   // marca d'água da prévia
      doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.12 })); doc.setFontSize(54); doc.setTextColor(200, 0, 0);
      doc.text('PRÉVIA – SEM VALIDADE', L / 2, 170, { align: 'center', angle: 35 }); doc.restoreGraphicsState();
    }

    // participantes
    const ps = dados.participantes || [];
    const nAss = ps.filter(p => p.assinatura).length;
    doc.autoTable({
      startY: y, margin: { left: M, right: M, bottom: 22 },
      head: [['#', 'Nome', 'Entidade', 'Participação', 'CPF', 'Presença', 'Assinatura eletrônica']],
      body: ps.map((p, i) => [i + 1, p.nome, p.entidade, p.participacao + (p.vota ? '' : p.participacao.startsWith('Convidado') ? '' : ' (sem voto)'), p.cpf || '–',
        `${hora(p.presenca_em)} (${MODO[p.modo] || p.modo})`, p.assinatura ? `${p.assinatura.codigo}\n${dataHora(p.assinatura.quando)}` : (oficial ? 'Não assinou' : '–')]),
      styles: { fontSize: 7.6, cellPadding: 1.6, valign: 'middle', lineColor: [200, 208, 220], lineWidth: 0.15 },
      headStyles: { fillColor: AZUL, textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 7, halign: 'center' }, 1: { cellWidth: 40, fontStyle: 'bold' }, 2: { cellWidth: 40 }, 3: { cellWidth: 28 }, 4: { cellWidth: 21 }, 5: { cellWidth: 18 }, 6: { cellWidth: 28 } },
      alternateRowStyles: { fillColor: [244, 247, 251] }
    });
    y = doc.lastAutoTable.finalY + 4;
    const linha = (txt, opt = {}) => {
      doc.setFont('helvetica', opt.negrito ? 'bold' : 'normal'); doc.setFontSize(opt.tam || 8.6); doc.setTextColor(...(opt.cor || [40, 40, 40]));
      for (const ln of doc.splitTextToSize(txt, L - 2 * M)) { if (y > 275) { doc.addPage(); y = 18; } doc.text(ln, M, y); y += (opt.tam || 8.6) * 0.45; }
      y += opt.depois || 0;
    };
    const membros = ps.filter(p => !p.participacao.startsWith('Convidado')).length;
    linha(`Total: ${ps.length} participante(s) – ${membros} membro(s) e ${ps.length - membros} convidado(s). ${nAss} assinatura(s) eletrônica(s). Quórum: ${dados.quorum.presentesComVoto} de ${dados.quorum.total} ${dados.quorum.unidade} (necessário ${dados.quorum.necessario}).`, { depois: 2 });

    // instalação
    const evs = (dados.eventos || []).map(textoEvento).filter(Boolean);
    if (evs.length) { linha('Instalação da reunião', { negrito: true, tam: 10, cor: AZUL, depois: 1 }); evs.forEach(t => linha('• ' + t)); y += 2; }

    // votações nominais
    if ((dados.votacoes || []).length) {
      linha('Votações', { negrito: true, tam: 10, cor: AZUL, depois: 1 });
      for (const v of dados.votacoes) {
        if (y > 250) { doc.addPage(); y = 18; }
        linha(`Item ${v.ordem}: ${v.titulo}`, { negrito: true, tam: 9 });
        linha(`Resultado: ${v.resultado} – ${v.favor} a favor, ${v.contra} contra, ${v.abstencao} abstenção(ões) (maioria simples dos votos). Código da votação: ${v.codigo || '–'}. Encerrada às ${hora(v.encerrada_em)}.`, { depois: 1 });
        doc.autoTable({
          startY: y, margin: { left: M, right: M, bottom: 22 },
          head: [['Nome', 'Instituição', 'Voto', 'Registro', 'Código do voto']],
          body: v.votos.map(x => [x.nome, x.instituicao, x.voto, x.registro === 'mesa' ? 'pela mesa' : 'pelo link', x.codigo || '–']),
          styles: { fontSize: 7.4, cellPadding: 1.3, lineColor: [210, 216, 226], lineWidth: 0.12 },
          headStyles: { fillColor: [230, 236, 245], textColor: AZUL, fontStyle: 'bold' },
          columnStyles: { 0: { cellWidth: 52, fontStyle: 'bold' }, 1: { cellWidth: 62 }, 2: { cellWidth: 20 }, 3: { cellWidth: 20 }, 4: { cellWidth: 28 } }
        });
        y = doc.lastAutoTable.finalY + 4;
      }
    }

    // bloco de validação (documento oficial)
    if (oficial && dados.codigo) {
      if (y > 238) { doc.addPage(); y = 18; }
      const url = `${location.origin}/validar?c=${encodeURIComponent(dados.codigo)}`;
      const q = qrcode(0, 'M'); q.addData(url); q.make();
      doc.setDrawColor(...AZUL); doc.setLineWidth(0.4); doc.roundedRect(M, y, L - 2 * M, 36, 2, 2);
      doc.addImage(q.createDataURL(6, 2), 'GIF', M + 3, y + 3, 30, 30);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...AZUL);
      doc.text('Documento com assinaturas eletrônicas', M + 38, y + 8);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.4); doc.setTextColor(40);
      doc.text(`Código do documento: ${dados.codigo}`, M + 38, y + 14);
      doc.text(`Assinaturas encerradas em ${dataHora(dados.gerado_em)}.`, M + 38, y + 19);
      doc.text(doc.splitTextToSize(`Confira a autenticidade em ${location.host}/validar (código, QR Code ou o próprio arquivo PDF). Assinatura eletrônica simples (Lei nº 14.063/2020), com login pela conta Google do participante.`, L - 2 * M - 42), M + 38, y + 24);
    }

    // rodapé em todas as páginas
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.4); doc.setTextColor(110);
      doc.text(oficial && dados.codigo ? `Documento ${dados.codigo} · verifique em ${location.host}/validar` : 'Prévia gerada pelo painel – sem validade como lista oficial', M, 289);
      doc.text(`Página ${i} de ${n}`, L - M, 289, { align: 'right' });
    }
    return doc.output('blob');
  }

  window.ATA_PDF = { gerar };
})();
