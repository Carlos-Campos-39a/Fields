// Quem fala com a Pat: o contato, o espelho da conversa e o que aconteceu nela. Todo acesso é por
// contato_id — nada aqui lista dados de duas pessoas juntas, fora as listas do operador.

import { createHmac, timingSafeEqual } from "node:crypto";
import { v4 as uuidv4 } from "uuid";
import { recusa, sucesso } from "../../lib/erros.js";
import { hojeISO } from "../../lib/datas.js";
import { formaCanonicaWaId } from "../../integracoes/leschats.js";
import { beneficioDoCupom } from "../../pat/dominio.js";
import { ranquear } from "../../pat/ranking.js";
import { listarDicas, listarLocais } from "./catalogo.js";

/** Uma localização compartilhada vale por 3 h: depois disso "perto de mim" já pode ser outro lugar. */
export const POSICAO_VALE_MS = 3 * 60 * 60_000;

const primeiroNome = (nome) => String(nome ?? "").trim().split(/\s+/)[0]?.slice(0, 40) || null;

/** Acha ou cria. As duas grafias do celular brasileiro (com e sem o 9) são a mesma pessoa. */
export async function garantirContato(db, { waId, nome = null }) {
  const canonico = formaCanonicaWaId(waId) ?? String(waId);
  const { rows: [c] } = await db.query(
    `INSERT INTO pat_contatos (id, wa_id, nome) VALUES ($1, $2, $3)
     ON CONFLICT (wa_id) DO UPDATE SET nome = COALESCE(EXCLUDED.nome, pat_contatos.nome), ultima_em = NOW()
     RETURNING *`, [uuidv4(), canonico, nome ? String(nome).replace(/\s+/g, " ").trim().slice(0, 80) : null]
  );
  return c;
}

export async function gravarPosicao(db, contatoId, { lat, lng }) {
  await db.query("UPDATE pat_contatos SET lat = $2, lng = $3, posicao_em = NOW() WHERE id = $1", [contatoId, lat, lng]);
}

/** {situacao: "ATUAL"|"ANTIGA"|"NENHUMA", posicao}. Só a ATUAL serve para medir distância. */
export function posicaoDoContato(c, agora = new Date()) {
  if (c.lat === null || c.lng === null || !c.posicao_em) return { situacao: "NENHUMA", posicao: null };
  if (agora - new Date(c.posicao_em) > POSICAO_VALE_MS) return { situacao: "ANTIGA", posicao: null };
  return { situacao: "ATUAL", posicao: { lat: c.lat, lng: c.lng } };
}

/** Junta ao que já se sabe; null apaga o campo. O bairro é coluna (a tela filtra por ele). */
export async function salvarPreferencias(db, contatoId, { bairro, ...resto }) {
  const novas = Object.fromEntries(Object.entries(resto).filter(([, v]) => v !== undefined));
  const { rows: [c] } = await db.query(
    `UPDATE pat_contatos SET preferencias = jsonb_strip_nulls(preferencias || $2::jsonb),
       bairro = CASE WHEN $3 THEN $4 ELSE bairro END WHERE id = $1 RETURNING *`,
    [contatoId, JSON.stringify(novas), bairro !== undefined, bairro ?? null]
  );
  return c;
}

// ── A conversa ────────────────────────────────────────────────────────────────

export async function gravarMensagem(db, contatoId, papel, { tipo = "TEXTO", texto }) {
  await db.query("INSERT INTO pat_mensagens (contato_id, papel, tipo, texto) VALUES ($1,$2,$3,$4)", [contatoId, papel, tipo, texto]);
}

/** As últimas mensagens dos últimos 7 dias, da mais antiga à mais nova. */
export async function ultimasMensagens(db, contatoId, limite = 20) {
  const { rows } = await db.query(
    `SELECT papel, tipo, texto, criado_em FROM pat_mensagens
     WHERE contato_id = $1 AND criado_em > NOW() - INTERVAL '7 days' ORDER BY id DESC LIMIT $2`, [contatoId, limite]
  );
  return rows.reverse();
}

export async function mensagensNasUltimas24h(db, contatoId) {
  const { rows } = await db.query(
    "SELECT COUNT(*)::int AS n FROM pat_mensagens WHERE contato_id = $1 AND papel = 'USUARIO' AND criado_em > NOW() - INTERVAL '24 hours'",
    [contatoId]
  );
  return rows[0].n;
}

// ── O que aconteceu ───────────────────────────────────────────────────────────

export async function registrarInteracao(db, contatoId, tipo, { localId = null, dados = {} } = {}) {
  await db.query(
    "INSERT INTO pat_interacoes (contato_id, tipo, local_id, dados) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",
    [contatoId, tipo, localId, JSON.stringify(dados)]
  );
}

const localVivo = async (db, id) =>
  (await db.query("SELECT id, nome FROM pat_locais WHERE id = $1 AND deleted_at IS NULL AND ativo", [id])).rows[0];

export async function favoritar(db, contatoId, localId, favorito = true) {
  const local = await localVivo(db, localId);
  if (!local) return recusa("NAO_ENCONTRADO");
  if (favorito) await registrarInteracao(db, contatoId, "FAVORITO", { localId });
  else await db.query("DELETE FROM pat_interacoes WHERE contato_id = $1 AND local_id = $2 AND tipo = 'FAVORITO'", [contatoId, localId]);
  return sucesso({ local: local.nome, favorito });
}

/** Uma avaliação por pessoa e local: avaliar de novo troca a anterior. Vira comentário no catálogo. */
export async function avaliar(db, contato, localId, { nota, comentario = "" }) {
  const local = await localVivo(db, localId);
  if (!local) return recusa("NAO_ENCONTRADO");
  // Uma avaliação que o operador excluiu continua excluída: avaliar de novo não a traz de volta.
  await db.query(
    `INSERT INTO pat_comentarios (id, local_id, contato_id, autor, nota, texto, origem) VALUES ($1,$2,$3,$4,$5,$6,'CLIENTE')
     ON CONFLICT (contato_id, local_id) DO UPDATE SET nota = EXCLUDED.nota, texto = EXCLUDED.texto, autor = EXCLUDED.autor, criado_em = NOW()`,
    [uuidv4(), localId, contato.id, primeiroNome(contato.nome), nota, comentario]
  );
  await registrarInteracao(db, contato.id, "AVALIACAO", { localId, dados: { nota } });
  return sucesso({ local: local.nome, nota });
}

export async function historicoDoContato(db, contatoId, { tipos = null, limite = 60 } = {}) {
  const { rows } = await db.query(
    `SELECT i.id::int AS id, i.tipo, i.dados, i.criado_em, i.local_id, l.nome AS local_nome, l.bairro AS local_bairro,
       k.codigo AS cupom_codigo, k.tipo AS cupom_tipo, k.valor AS cupom_valor, k.descricao AS cupom_descricao, k.validade AS cupom_validade
     FROM pat_interacoes i
     LEFT JOIN pat_locais l ON l.id = i.local_id
     LEFT JOIN pat_cupons k ON k.id = i.cupom_id
     WHERE i.contato_id = $1 AND ($2::text[] IS NULL OR i.tipo = ANY($2)) ORDER BY i.id DESC LIMIT $3`,
    [contatoId, tipos, limite]
  );
  return rows.map(({ cupom_codigo, cupom_tipo, cupom_valor, cupom_descricao, cupom_validade, ...i }) => ({
    ...i,
    cupom: cupom_codigo ? {
      codigo: cupom_codigo, validade: cupom_validade,
      beneficio: beneficioDoCupom({ tipo: cupom_tipo, valor: cupom_valor, descricao: cupom_descricao }),
    } : null,
  }));
}

// ── O link pessoal ────────────────────────────────────────────────────────────
//
// O token é "<id>.<hmac>", derivado do segredo de sessão: nada de credencial no banco, e a Pat manda
// sempre o MESMO link. Renovar sobe link_versao, e o link antigo morre na hora.

const macDoLink = (segredo, c) =>
  createHmac("sha256", segredo).update(`pat-link:${c.id}:${c.link_versao}`).digest("base64url");

export const tokenDoContato = (segredo, c) => `${c.id}.${macDoLink(segredo, c)}`;

/** A URL do cliente, ou null sem PAT_URL_PUBLICA. O token vai no hash: não chega ao log da Vercel. */
export const linkDoContato = (config, c) =>
  config.pat.urlPublica ? `${config.pat.urlPublica}/#/p/${tokenDoContato(config.segredoSessao, c)}` : null;

async function contatoDoToken(db, segredo, token) {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(String(token ?? ""));
  if (!m) return null;
  const { rows: [c] } = await db.query("SELECT * FROM pat_contatos WHERE id = $1", [m[1]]);
  if (!c) return null;
  const esperado = Buffer.from(macDoLink(segredo, c));
  return timingSafeEqual(esperado, Buffer.from(m[2])) ? c : null;
}

export async function renovarLink(db, config, id) {
  const { rows: [c] } = await db.query("UPDATE pat_contatos SET link_versao = link_versao + 1 WHERE id = $1 RETURNING *", [id]);
  return c ? sucesso({ link: linkDoContato(config, c) }) : recusa("NAO_ENCONTRADO");
}

const cartao = ({ id, tipo, nome, descricao, bairro, cidade, endereco, maps_url, faixa_preco, preco_medio, cozinha, nota, avaliacoes,
  tem_cupom, foto_url, data_evento, hora_evento }) => ({
  id, tipo, nome, descricao, bairro, cidade, endereco, maps_url, faixa_preco, preco_medio, cozinha, nota, avaliacoes, tem_cupom,
  foto_url, data_evento, hora_evento,
});

/** Critérios do ranking a partir do que se sabe da pessoa. */
export const criteriosDoPerfil = (c) => ({
  hoje: hojeISO(),
  bairroPreferido: c.bairro,
  restricoes: c.preferencias?.restricoes ?? [],
  preferencias: c.preferencias?.gostos ?? [],
  orcamento: c.preferencias?.orcamento ?? null,
});

/** A página do cliente. Sem telefone, sem coordenadas e sem a conversa: o link pode ser repassado. */
export async function paginaDoCliente(db, config, token) {
  const c = await contatoDoToken(db, config.segredoSessao, token);
  if (!c) return recusa("NAO_ENCONTRADO");
  const [historico, locais, dicas] = await Promise.all([
    historicoDoContato(db, c.id), listarLocais(db, { soAtivos: true }), listarDicas(db, { bairro: c.bairro, soAtivas: true, limite: 6 }),
  ]);
  const vivos = new Map(locais.map((l) => [l.id, l]));
  const semRepetir = (tipo) => [...new Set(historico.filter((i) => i.tipo === tipo).map((i) => i.local_id))]
    .map((id) => vivos.get(id)).filter(Boolean).map(cartao);
  return sucesso({
    nome: primeiroNome(c.nome),
    bairro: c.bairro,
    preferencias: c.preferencias,
    sugestoes: ranquear(locais, criteriosDoPerfil(c), { limite: 6 }).locais.map(cartao),
    favoritos: semRepetir("FAVORITO"),
    indicados: semRepetir("INDICACAO").slice(0, 12),
    cupons: historico.filter((i) => i.cupom).map((i) => ({ ...i.cupom, local: i.local_nome })),
    historico: historico.slice(0, 30).map(({ tipo, dados, criado_em, local_nome, cupom }) => ({ tipo, dados, criado_em, local_nome, cupom })),
    dicas: dicas.map(({ id, titulo, texto, bairro, local_nome }) => ({ id, titulo, texto, bairro, local_nome })),
  });
}

// ── O operador ────────────────────────────────────────────────────────────────

export async function listarContatos(db) {
  const { rows } = await db.query(
    `SELECT c.id, c.wa_id, c.nome, c.bairro, c.preferencias, c.criado_em, c.ultima_em,
       m.texto AS ultima_mensagem, m.papel AS ultimo_papel, n.mensagens
     FROM pat_contatos c
     LEFT JOIN LATERAL (SELECT texto, papel FROM pat_mensagens WHERE contato_id = c.id ORDER BY id DESC LIMIT 1) m ON true
     LEFT JOIN LATERAL (SELECT COUNT(*)::int AS mensagens FROM pat_mensagens WHERE contato_id = c.id) n ON true
     ORDER BY c.ultima_em DESC LIMIT 500`
  );
  return rows;
}

export async function obterContato(db, config, id) {
  const { rows: [c] } = await db.query("SELECT * FROM pat_contatos WHERE id = $1", [id]);
  if (!c) return recusa("NAO_ENCONTRADO");
  const { rows: mensagens } = await db.query(
    "SELECT id::int AS id, papel, tipo, texto, criado_em FROM pat_mensagens WHERE contato_id = $1 ORDER BY id DESC LIMIT 200", [id]
  );
  const { lat, lng, link_versao, ...contato } = c;
  return sucesso({
    contato: { ...contato, localizacao: posicaoDoContato(c).situacao },
    mensagens: mensagens.reverse(), historico: await historicoDoContato(db, id), link: linkDoContato(config, c),
  });
}

/** Exclusão de verdade, com tudo o que é da pessoa: é o pedido de "apague meus dados". */
export async function excluirContato(db, id) {
  const { rowCount } = await db.query("DELETE FROM pat_contatos WHERE id = $1", [id]);
  return rowCount ? sucesso({ id }) : recusa("NAO_ENCONTRADO");
}

/** Os números da visão geral, nos últimos `dias`. */
export async function resumoDaPat(db, dias = 30) {
  const { rows: [n] } = await db.query(
    `SELECT
       (SELECT COUNT(*)::int FROM pat_contatos WHERE ultima_em > NOW() - make_interval(days => $1)) AS pessoas,
       (SELECT COUNT(*)::int FROM pat_locais WHERE deleted_at IS NULL AND ativo) AS locais,
       (SELECT COUNT(*)::int FROM pat_locais WHERE deleted_at IS NULL AND ativo AND lat IS NULL) AS locais_sem_coordenadas,
       COUNT(*) FILTER (WHERE tipo = 'BUSCA')::int AS buscas,
       COUNT(*) FILTER (WHERE tipo = 'INDICACAO')::int AS indicacoes,
       COUNT(*) FILTER (WHERE tipo = 'CUPOM')::int AS cupons,
       COUNT(*) FILTER (WHERE tipo = 'BUSCA' AND (dados->>'total')::int = 0)::int AS buscas_sem_resultado
     FROM pat_interacoes WHERE criado_em > NOW() - make_interval(days => $1)`, [dias]
  );
  const { rows: mais_indicados } = await db.query(
    `SELECT l.id, l.nome, l.bairro, COUNT(*)::int AS indicacoes FROM pat_interacoes i JOIN pat_locais l ON l.id = i.local_id
     WHERE i.tipo = 'INDICACAO' AND i.criado_em > NOW() - make_interval(days => $1) AND l.deleted_at IS NULL
     GROUP BY l.id ORDER BY indicacoes DESC, l.nome LIMIT 5`, [dias]
  );
  const { rows: atividade } = await db.query(
    `SELECT i.id::int AS id, i.tipo, i.dados, i.criado_em, i.contato_id, c.nome AS contato_nome, l.nome AS local_nome
     FROM pat_interacoes i JOIN pat_contatos c ON c.id = i.contato_id LEFT JOIN pat_locais l ON l.id = i.local_id
     ORDER BY i.id DESC LIMIT 12`
  );
  return { dias, ...n, mais_indicados, atividade };
}
