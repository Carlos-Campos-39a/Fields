// Bootstrap do Fields' API: config → banco → app → porta. Tudo o mais mora em src/.
// O Railway roda `node server.js` com raiz em fields/backend.

import { carregarConfig } from "./src/config.js";
import { criarPool } from "./src/db/pool.js";
import { initDB } from "./src/db/schema.js";
import { criarApp } from "./src/app.js";
import { log } from "./src/lib/log.js";
import { REPARO_POS_DEPLOY_MS, repararDivergencia } from "./src/db/migracoes.js";
import { agendarRecuperacaoDeOrfaos } from "./src/servicos/turnos.js";
import { agendarLimpezaDeEventos } from "./src/servicos/whatsapp.js";
import { agendarAvisos } from "./src/servicos/avisos.js";
import { criarEnviador } from "./src/integracoes/leschats_envio.js";
import { agendarSushi } from "./src/servicos/sushi/envios.js";
import { criarCliente } from "./src/agente/cliente.js";

let config;
try {
  config = carregarConfig(process.env);
} catch (err) {
  if (err.name !== "ErroConfig") throw err;
  log.erro("CONFIG_INVALIDA", err.problemas); // só NOMES de variável, nunca valores
  console.error(`\n  ✗ ${err.message}\n`);
  process.exit(1);
}

const pool = criarPool(config);

// initDB devolve o `estado` lido do banco: hoje, se a migração de comentários rodou. Uma migração de
// DADO que falha não derruba o boot (o app sobe no modo legado); falha de SCHEMA derruba, e o
// healthcheck do Railway mantém o deploy anterior no ar.
initDB(pool)
  .then((estado) => {
    const app = criarApp({ config, db: pool, estado });
    app.listen(config.porta, "0.0.0.0", () => {
      // O estado do agente no boot: é a primeira pergunta diante de um 503 AGENTE_DESLIGADO (nunca a chave).
      log.info("SERVIDOR_NO_AR", {
        porta: config.porta,
        agente_habilitado: config.agente.habilitado,
        agente_modelo: config.agente.modeloFalso ? "modelo-falso" : config.agente.modelo,
        // A3: diante de um 503 whatsapp_desligado (ou de um ticket NO_BOT) na Les Chats, é a primeira
        // coisa a olhar. Desligado, o webhook responde handoff a quem assina e 503 sem o segredo.
        whatsapp_habilitado: config.whatsapp.habilitado,
        whatsapp_desligado_responde: config.whatsapp.habilitado ? undefined : config.whatsapp.segredo ? "HANDOFF" : "503",
        pat_habilitada: config.pat.habilitado,
        papa_habilitado: config.papa.habilitado,
        sushi_habilitado: config.sushi.habilitado,
        sushi_hora_licao: config.sushi.habilitado ? config.sushi.horaLicao : undefined,
        pat_link_do_cliente: Boolean(config.pat.urlPublica),
        whatsapp_template_janela_fechada: Boolean(config.whatsapp.templateJanelaFechada),
        avisos_habilitados: config.avisos.habilitado,
        avisos_template: Boolean(config.avisos.template),
        resumo_manha: config.avisos.horaDoResumo ?? undefined,
      });
      // A instância anterior (A0 na primeira subida, ou depois de um rollback) segue escrevendo no
      // jsonb até o healthcheck desta passar — e o reparo do boot já rodou. Uma segunda passada,
      // depois da sobreposição, recupera essas escritas. Nunca lança; unref() não segura o processo.
      if (estado.comentariosMigrados) {
        setTimeout(() => repararDivergencia(pool, { momento: "pos_deploy" }), REPARO_POS_DEPLOY_MS).unref();
      }
      // Turno do agente que morreu com um processo: a passada do boot só pega o que já tem 5 min, e
      // o da queda de agora há pouco (ou o da instância velha deste deploy) ainda não tem. A cada
      // minuto, então — senão a tela mostraria "Trabalhando…" até o próximo deploy.
      agendarRecuperacaoDeOrfaos(pool);
      // A3: os wamids guardados para a idempotência do webhook saem depois de 7 dias (contrato §6.1).
      // Uma passada agora e uma por hora; a falha só loga.
      agendarLimpezaDeEventos(pool);
      // Fase 2: olha o relógio a cada 30 s e manda os avisos pela Les Chats.
      if (config.avisos.habilitado) {
        agendarAvisos(pool, {
          enviador: criarEnviador({ apiUrl: config.avisos.apiUrl, segredo: config.whatsapp.segredo }),
          template: config.avisos.template, horaDoResumo: config.avisos.horaDoResumo,
          comentariosMigrados: estado.comentariosMigrados,
        });
      }
      // Sushi-sensei: a lição diária. A cada minuto, vê quem tem lição devida e esvazia a fila.
      if (config.sushi.habilitado) {
        agendarSushi(pool, {
          enviador: criarEnviador({ apiUrl: config.sushi.apiUrl, segredo: config.sushi.segredo }),
          cliente: criarCliente(config.sushi), cfg: config.sushi,
        });
      }
    });
  })
  .catch((err) => {
    // No boot não há dado de usuário em jogo: a mensagem (host recusou, senha do banco errada…)
    // é o que diagnostica, e vai para o log.
    log.erro("DB_FALHA_NO_BOOT", { erro: err.name, codigo: err.code, mensagem: err.message });
    process.exit(1);
  });
