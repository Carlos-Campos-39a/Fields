import express from "express";
import { aw } from "../lib/rota.js";
import { hojeISO } from "../lib/datas.js";
import { dataReal } from "../papa/dominio.js";
import { lerPlano } from "../papa/leitorDePlano.js";
import * as corredores from "../servicos/papa/corredores.js";
import * as cuidados from "../servicos/papa/cuidados.js";
import * as planos from "../servicos/papa/planos.js";
import * as treinos from "../servicos/papa/treinos.js";
import { obterPanorama } from "../servicos/papa/panorama.js";

// A API da aba Papa-léguas (sessão do Fields). Um GET traz o corredor inteiro, com as contas feitas; toda
// escrita é aninhada no corredor, e o id de outro corredor no caminho é 404.

const STATUS = Object.freeze({ NAO_ENCONTRADO: 404, POSSIVEL_DUPLICADO: 409, TENIS_EM_USO: 409 });

function responder(res, r, status = 200) {
  if (r.ok) return res.status(status).json(r.valor);
  res.locals.motivo = r.motivo;
  return res.status(STATUS[r.motivo] ?? 400).json({ error: r.motivo.toLowerCase(), codigo: r.motivo, campos: r.campos });
}

const PLANO_TEXTO_MAX = 40_000;

export function rotasPapa({ db, papa = {} }) {
  const r = express.Router();
  const hoje = () => hojeISO((papa.relogio ?? (() => new Date()))());
  const base = "/papa/corredores/:id";
  /** Escrita: fn(corredorId, req, {hoje}) → resultado do serviço. */
  const escreve = (fn, status) => aw(async (req, res) => responder(res, await fn(req.params.id, req, { hoje: hoje() }), status));

  r.get("/papa/corredores", aw(async (_req, res) => res.json({ corredores: await corredores.listarCorredores(db) })));
  r.get(base, aw(async (req, res) => responder(res, await obterPanorama(db, req.params.id, hoje()))));
  r.delete(base, escreve((id) => corredores.excluirCorredor(db, id)));
  r.patch(`${base}/perfil`, escreve((id, req, o) => corredores.salvarPerfil(db, id, req.body, o)));

  r.post(`${base}/treinos`, escreve((id, req, o) => {
    const { confirmar, ...dados } = req.body ?? {};
    return treinos.registrarTreino(db, id, dados, { ...o, origem: "TELA", confirmar: confirmar === true });
  }, 201));
  r.patch(`${base}/treinos/:treinoId`, escreve((id, req, o) => treinos.corrigirTreino(db, id, req.params.treinoId, req.body, o)));
  r.delete(`${base}/treinos/:treinoId`, escreve((id, req, o) => treinos.apagarTreino(db, id, req.params.treinoId, o)));

  // Só lê o texto e devolve o que entendeu: quem grava é o POST do plano, depois de a pessoa conferir.
  r.post("/papa/ler-plano", aw(async (req, res) => {
    const { texto, inicio } = req.body ?? {};
    const campos = [
      ...(typeof texto === "string" && texto.trim() && texto.length <= PLANO_TEXTO_MAX ? [] : ["texto"]),
      ...(dataReal.safeParse(inicio).success ? [] : ["inicio"]),
    ];
    responder(res, campos.length ? { ok: false, motivo: "DADOS_INVALIDOS", campos } : { ok: true, valor: lerPlano(texto, inicio) });
  }));
  r.post(`${base}/plano`, escreve((id, req, o) => planos.salvarPlano(db, id, req.body, o), 201));
  r.post(`${base}/sessoes`, escreve((id, req, o) => planos.criarSessao(db, id, req.body, o), 201));
  r.patch(`${base}/sessoes/:sessaoId`, escreve((id, req, o) => planos.editarSessao(db, id, req.params.sessaoId, req.body, o)));
  r.delete(`${base}/sessoes/:sessaoId`, escreve((id, req, o) => planos.apagarSessao(db, id, req.params.sessaoId, o)));

  r.post(`${base}/tenis`, escreve((id, req, o) => cuidados.criarTenis(db, id, req.body, o), 201));
  r.patch(`${base}/tenis/:tenisId`, escreve((id, req, o) => cuidados.editarTenis(db, id, req.params.tenisId, req.body, o)));
  r.delete(`${base}/tenis/:tenisId`, escreve((id, req) => cuidados.apagarTenis(db, id, req.params.tenisId)));

  r.post(`${base}/dores`, escreve((id, req, o) => cuidados.registrarDor(db, id, req.body, o), 201));
  r.patch(`${base}/dores/:dorId`, escreve((id, req, o) => cuidados.editarDor(db, id, req.params.dorId, req.body, o)));
  r.delete(`${base}/dores/:dorId`, escreve((id, req, o) => cuidados.apagarDor(db, id, req.params.dorId, o)));

  return r;
}
