// GET /api/conteudo – notícias e documentos publicados pelo painel (lido pelo site público).
// A resposta montada fica guardada no KV (chave "cache:conteudo") e é entregue na hora;
// depois de 5 minutos é refeita em segundo plano. O painel apaga a cópia a cada alteração.
import { json, preparar, CHAVE_CACHE } from '../_lib.js';
import { lerAparencia } from '../_aparencia.js';
import { paginasPublicadas } from '../_paginas.js';
import { agendaPublicada } from '../_agenda.js';
import { composicaoPublicada } from '../_membros.js';

const VALIDADE = 5 * 60 * 1000;
const CABECALHO = { 'cache-control': 'public, max-age=30' };

async function montar(env) {
  await preparar(env);
  const [[n, d], aparencia, comites, agenda, comp] = await Promise.all([
    env.DB.batch([
      env.DB.prepare("SELECT id, titulo, data, comites, imagem, resumo, html, status FROM noticias WHERE status IN ('publicado','removido')"),
      env.DB.prepare("SELECT id, titulo, descricao, comite, categoria, ano, arquivo, status FROM documentos WHERE status IN ('publicado','removido')")
    ]),
    lerAparencia(env),
    paginasPublicadas(env),
    agendaPublicada(env).catch(() => []),
    composicaoPublicada(env).catch(() => ({ composicao: {}, atualizada: {} }))
  ]);
  const noticias = [], documentos = [], removidos = { noticias: [], documentos: [] };
  for (const r of n.results) {
    if (r.status === 'removido') { removidos.noticias.push(r.id); continue; }
    let cs = []; try { cs = JSON.parse(r.comites || '[]'); } catch { }
    noticias.push({ id: r.id, titulo: r.titulo, data: r.data, comites: cs, imagem: r.imagem || '', resumo: r.resumo || '', html: r.html || '' });
  }
  for (const r of d.results) {
    if (r.status === 'removido') { removidos.documentos.push(r.id); continue; }
    documentos.push({ id: r.id, titulo: r.titulo, descricao: r.descricao || '', comite: r.comite, categoria: r.categoria, ano: r.ano || '', arquivo: r.arquivo });
  }
  return { noticias, documentos, removidos, aparencia, comites, agenda, composicao: comp.composicao, composicaoAtualizada: comp.atualizada };
}

async function montarESalvar(env) {
  const dados = await montar(env);
  if (env.ARQUIVOS) { try { await env.ARQUIVOS.put(CHAVE_CACHE, JSON.stringify({ t: Date.now(), dados })); } catch { } }
  return dados;
}

export async function onRequestGet({ env, waitUntil }) {
  try {
    let c = null;
    if (env.ARQUIVOS) { try { c = await env.ARQUIVOS.get(CHAVE_CACHE, 'json'); } catch { } }
    if (c && c.dados) {
      if (Date.now() - (c.t || 0) > VALIDADE && waitUntil) waitUntil(montarESalvar(env).catch(() => { }));
      return json(c.dados, 200, CABECALHO);
    }
    return json(await montarESalvar(env), 200, CABECALHO);
  } catch (e) {
    return json({ noticias: [], documentos: [], removidos: { noticias: [], documentos: [] }, aviso: 'painel não configurado' }, 200);
  }
}
