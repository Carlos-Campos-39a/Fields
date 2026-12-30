import express from "express";
import { aw } from "../lib/rota.js";
import { resolverLinkDoMaps } from "../pat/localizacao.js";
import * as catalogo from "../servicos/pat/catalogo.js";
import * as contatos from "../servicos/pat/contatos.js";

// A API da aba Pat. O operador usa a sessão do Fields; o cliente só tem a página dele, pelo token.

const STATUS = Object.freeze({ NAO_ENCONTRADO: 404, DADOS_INVALIDOS: 400, NADA_A_ATUALIZAR: 400, COORDENADAS_NAO_ENCONTRADAS: 422 });

function responder(res, r, status = 200) {
  if (r.ok) return res.status(status).json(r.valor);
  res.locals.motivo = r.motivo;
  return res.status(STATUS[r.motivo] ?? 400).json({ error: r.motivo.toLowerCase(), codigo: r.motivo, campos: r.campos });
}

/** GET /pat/p/:token — pública: o token assinado é a credencial. */
export function rotasPatPublicas({ db, config }) {
  const r = express.Router();
  r.get("/pat/p/:token", aw(async (req, res) => {
    res.set("Cache-Control", "no-store");
    responder(res, await contatos.paginaDoCliente(db, config, req.params.token));
  }));
  return r;
}

export function rotasPat({ db, config, pat = {} }) {
  const r = express.Router();
  const resolver = pat.resolver ?? resolverLinkDoMaps;

  r.get("/pat/resumo", aw(async (_req, res) => res.json(await contatos.resumoDaPat(db))));

  r.get("/pat/locais", aw(async (req, res) => res.json({ locais: await catalogo.listarLocais(db, req.query) })));
  r.post("/pat/locais", aw(async (req, res) => responder(res, await catalogo.criarLocal(db, req.body, { resolver }), 201)));
  r.get("/pat/locais/:id", aw(async (req, res) => responder(res, await catalogo.obterLocal(db, req.params.id))));
  r.patch("/pat/locais/:id", aw(async (req, res) => responder(res, await catalogo.editarLocal(db, req.params.id, req.body, { resolver }))));
  r.delete("/pat/locais/:id", aw(async (req, res) => responder(res, await catalogo.excluirLocal(db, req.params.id))));
  r.post("/pat/locais/:id/restaurar", aw(async (req, res) => responder(res, await catalogo.restaurarLocal(db, req.params.id))));
  r.post("/pat/locais/:id/comentarios", aw(async (req, res) =>
    responder(res, await catalogo.comentarComoOperador(db, req.params.id, req.body), 201)));
  r.delete("/pat/comentarios/:id", aw(async (req, res) => responder(res, await catalogo.excluirComentario(db, req.params.id))));

  // O formulário confere o link antes de salvar.
  r.post("/pat/coordenadas", aw(async (req, res) => {
    const achado = await resolver(String(req.body?.maps_url ?? ""));
    responder(res, achado ? { ok: true, valor: achado } : { ok: false, motivo: "COORDENADAS_NAO_ENCONTRADAS" });
  }));

  r.get("/pat/cupons", aw(async (_req, res) => res.json({ cupons: await catalogo.listarCupons(db) })));
  r.post("/pat/cupons", aw(async (req, res) => responder(res, await catalogo.criarCupom(db, req.body), 201)));
  r.patch("/pat/cupons/:id", aw(async (req, res) => responder(res, await catalogo.editarCupom(db, req.params.id, req.body))));
  r.delete("/pat/cupons/:id", aw(async (req, res) => responder(res, await catalogo.excluirCupom(db, req.params.id))));

  r.get("/pat/dicas", aw(async (_req, res) => res.json({ dicas: await catalogo.listarDicas(db) })));
  r.post("/pat/dicas", aw(async (req, res) => responder(res, await catalogo.criarDica(db, req.body), 201)));
  r.patch("/pat/dicas/:id", aw(async (req, res) => responder(res, await catalogo.editarDica(db, req.params.id, req.body))));
  r.delete("/pat/dicas/:id", aw(async (req, res) => responder(res, await catalogo.excluirDica(db, req.params.id))));

  r.get("/pat/contatos", aw(async (_req, res) => res.json({ contatos: await contatos.listarContatos(db) })));
  r.get("/pat/contatos/:id", aw(async (req, res) => responder(res, await contatos.obterContato(db, config, req.params.id))));
  r.post("/pat/contatos/:id/renovar-link", aw(async (req, res) => responder(res, await contatos.renovarLink(db, config, req.params.id))));
  r.delete("/pat/contatos/:id", aw(async (req, res) => responder(res, await contatos.excluirContato(db, req.params.id))));

  return r;
}
