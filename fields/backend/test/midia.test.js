import { test } from "node:test";
import assert from "node:assert/strict";
import { legivel, prepararArquivo, urlPermitida } from "../src/integracoes/midia.js";
import { criarCliente } from "../src/agente/cliente.js";

test("urlPermitida: só https para um nome público", () => {
  assert.ok(urlPermitida("https://t3.storageapi.dev/b/a.jpg?X-Amz-Signature=1"));
  for (const u of [
    "http://t3.storageapi.dev/a", "https://127.0.0.1/a", "https://169.254.169.254/a", "https://[::1]/a", "https://2130706433/a",
    "https://localhost/a", "https://db.railway.internal/a", "https://u:p@x.com/a", "https://x.com:8443/a", "file:///etc/passwd", "x", null,
  ]) assert.equal(urlPermitida(u), false, String(u));
});

test("legivel: pelo MIME, com parâmetros e caixa; sem link ou de outro tipo, não", () => {
  assert.ok(legivel({ url: "https://x.com/a", mime: "IMAGE/JPEG; q=1" }));
  assert.ok(legivel({ url: "https://x.com/a", mime: "application/pdf" }));
  for (const m of [{ url: null, mime: "image/png" }, { url: "https://x.com/a", mime: "video/mp4" }, { url: "https://x.com/a", mime: "constructor" }, undefined]) {
    assert.equal(legivel(m), false);
  }
});

test("prepararArquivo: conta os bytes que chegam, mesmo sem content-length", async () => {
  const grande = new ReadableStream({ start(c) { for (let i = 0; i < 3; i++) c.enqueue(new Uint8Array(600_000)); c.close(); } });
  let enviou = false;
  const r = await prepararArquivo({ url: "https://x.com/a.txt", mime: "text/plain" }, {
    enviar: async () => { enviou = true; return "f"; }, fetch: async () => new Response(grande),
  });
  assert.deepEqual([r, enviou], [null, false]);
});

test("enviarArquivo: POST /v1/files com o arquivo e a validade", async () => {
  let req;
  const cliente = criarCliente({ apiKey: "k", modelo: "m" }, { fetch: async (url, init) => {
    req = { url: String(url), corpo: await new Response(init.body, { headers: init.headers }).formData() };
    return Response.json({ id: "file_abc" });
  } });
  const id = await cliente.enviarArquivo({ conteudo: Buffer.from("pdf"), mime: "application/pdf", nome: "anexo.pdf", validadeS: 3600 });
  assert.equal(id, "file_abc");
  assert.match(req.url, /\/v1\/files$/);
  assert.equal(req.corpo.get("expires_in_seconds"), "3600");
  const f = req.corpo.get("file");
  assert.deepEqual([f.name, f.type, await f.text()], ["anexo.pdf", "application/pdf", "pdf"]);
});
