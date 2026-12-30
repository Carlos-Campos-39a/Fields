// O aviso de um lembrete ou evento, a parte pura: QUANDO ele toca, para que dia a repetição anda, e o
// texto que chega no WhatsApp. O banco e o envio moram em servicos/avisos.js.
//
// O aviso não tem hora própria: é a data e a hora da entrada menos `avisar_min` minutos. Duas horas
// guardadas divergiriam no primeiro "adia para sexta" — assim, mudar a data (aqui, na tela ou pelo
// MCP) muda o aviso junto.

import { agoraLocal, somarDias } from "../lib/datas.js";
import { REPETE_ANUAL, REPETE_DIARIA, REPETE_DIAS_UTEIS, REPETE_MENSAL, REPETE_SEMANAL } from "./enums.js";

/** A hora de quem não disse hora: "me lembra amanhã do boleto". */
export const HORA_PADRAO_AVISO = "09:00";
/** A maior antecedência: uma semana. */
export const AVISAR_MIN_MAX = 7 * 24 * 60;

const ISO_DATA = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const comoUtc = (data, hora) => Date.parse(`${data}T${hora}:00Z`);

/** Data e hora de parede em Brasília → o instante. Sem supor -03:00: horário de verão já voltou antes. */
export function instanteLocal(data, hora) {
  const alvo = comoUtc(data, hora);
  if (!ISO_DATA.test(data) || !Number.isFinite(alvo)) return null;
  let t = alvo;
  for (let i = 0; i < 2; i++) {
    const p = agoraLocal(new Date(t));
    t += alvo - comoUtc(p.data, p.hora);
  }
  return new Date(t);
}

/** O instante da própria entrada (sem hora marcada, às 09:00), ou null com data ilegível. */
export const momentoDaEntrada = ({ date, time }) =>
  instanteLocal(String(date ?? ""), HHMM.test(time ?? "") ? time : HORA_PADRAO_AVISO);

/** O instante do aviso de uma linha de `entries`, ou null (sem aviso, ou data ilegível). */
export function momentoDoAviso(linha) {
  const min = linha.avisar_min;
  if (min === null || min === undefined) return null;
  const base = momentoDaEntrada(linha);
  return base && new Date(base.getTime() - min * 60_000);
}

const diaDaSemana = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();

// O mesmo dia n meses depois; mês curto usa o último dia dele. `dia` é o ORIGINAL: sem ele, um aviso
// do dia 31 viraria 28 em fevereiro e ficaria no 28 para sempre.
function somarMeses(iso, n, dia) {
  const [a, m] = iso.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m - 1 + n + 1, 0));
  ultimo.setUTCDate(Math.min(dia, ultimo.getUTCDate()));
  return ultimo.toISOString().slice(0, 10);
}

/** A próxima data da repetição depois de `date`, ou null quando não repete. */
export function proximaData(date, repetir, dia = Number(String(date).slice(8, 10))) {
  switch (repetir) {
    case REPETE_DIARIA: return somarDias(date, 1);
    case REPETE_SEMANAL: return somarDias(date, 7);
    case REPETE_MENSAL: return somarMeses(date, 1, dia);
    case REPETE_ANUAL: return somarMeses(date, 12, dia);
    case REPETE_DIAS_UTEIS: {
      let d = somarDias(date, 1);
      while ([0, 6].includes(diaDaSemana(d))) d = somarDias(d, 1);
      return d;
    }
    default: return null;
  }
}

/** A primeira data da repetição cujo aviso ainda está por vir. */
export function dataFutura(linha, agora) {
  const dia = linha.repetir_dia ?? Number(linha.date.slice(8, 10));
  let date = linha.date;
  do {
    date = proximaData(date, linha.repetir, dia);
    if (!date) return null;
  } while (momentoDoAviso({ ...linha, date }).getTime() <= agora.getTime());
  return { date, dia };
}

const CONTEUDO_MAX = 600;
const cortar = (t, max) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** O texto do aviso. `atrasado`: a hora da entrada já passou faz tempo (servidor fora do ar), e ele precisa saber. */
export function textoDoAviso(linha, { atrasado = false } = {}) {
  const titulo = String(linha.title ?? "").trim();
  const conteudo = String(linha.content ?? "").trim();
  const partes = [`🔔 *${cortar(titulo, 200)}*`];
  if (conteudo && conteudo !== titulo) partes.push(cortar(conteudo, CONTEUDO_MAX));
  const quando = `${ddmm(linha.date)}${linha.time ? ` às ${linha.time}` : ""}`;
  if (atrasado) partes.push(`(era para ${quando}; atrasou)`);
  else if (linha.avisar_min > 0) partes.push(`É ${quando}.`);
  return partes.join("\n");
}

/** O texto como UMA variável de template: a Meta recusa quebra de linha, tab e espaços seguidos. */
export function paraVariavelDeTemplate(texto) {
  return cortar(String(texto).replace(/[*🔔]/gu, "").replace(/\s*\n+\s*/g, " — ").replace(/\s+/g, " ").trim(), 900);
}

const LINHAS_POR_PARTE = 8;

/** O resumo da manhã a partir do ResumoDoDia, ou null num dia sem nada: silêncio, não "nada hoje". */
export function textoDoResumo({ data, reunioes, tarefas, lembretes }) {
  const parte = (titulo, itens) => (itens.length
    ? [`*${titulo}*`, ...itens.slice(0, LINHAS_POR_PARTE).map((i) => `- ${cortar(i, 160)}`),
      ...(itens.length > LINHAS_POR_PARTE ? [`- e mais ${itens.length - LINHAS_POR_PARTE}`] : [])].join("\n")
    : null);
  const comHora = (hora, t) => (hora ? `${hora} ${t}` : t);
  const partes = [
    parte("Reuniões", reunioes.map((r) => comHora(r.inicio, r.titulo))),
    parte("Lembretes e eventos", lembretes.map((e) => comHora(e.hora, e.titulo))),
    parte("Vencem hoje", tarefas.filter((t) => !t.atrasada).map((t) => t.nome)),
    parte("Atrasadas", tarefas.filter((t) => t.atrasada).map((t) => `${t.nome} (${ddmm(t.prazo)})`)),
  ].filter(Boolean);
  return partes.length ? [`☀️ *Seu dia, ${ddmm(data)}*`, ...partes].join("\n\n") : null;
}
