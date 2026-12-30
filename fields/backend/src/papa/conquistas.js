// As medalhas. Cada uma é uma conta sobre os dados: {atual, alvo}, e está ganha quando atual >= alvo.
// Puro. Por ser só conta, corrigir um treino digitado errado também desfaz a medalha que ele deu
// (servicos/papa/panorama.js reconcilia).

import { ehCorrida } from "./dominio.js";

const maisLonga = (d) => Math.max(0, ...d.treinos.filter(ehCorrida).map((t) => t.distancia_m ?? 0));
const acumulado = (d) => d.totais.distancia_m;
const conta = (d, f) => d.treinos.filter(f).length;

const distancia = (km, nome, descricao) => ({
  codigo: `DISTANCIA_${km}K`, grupo: "Distância", nome, descricao, alvo: km * 1000, unidade: "m", medir: maisLonga,
});
const rodagem = (km, nome) => ({
  codigo: `TOTAL_${km}K`, grupo: "Quilometragem", nome, descricao: `${km.toLocaleString("pt-BR")} km somados`, alvo: km * 1000, unidade: "m", medir: acumulado,
});
const sequencia = (n, nome) => ({
  codigo: `SEQUENCIA_${n}`, grupo: "Constância", nome, descricao: `${n} semanas seguidas em dia`, alvo: n, unidade: "semanas",
  medir: (d) => d.sequencia.melhor,
});

export const CONQUISTAS = Object.freeze([
  { codigo: "PRIMEIRO_TREINO", grupo: "Constância", nome: "Largada", descricao: "O primeiro treino registrado", alvo: 1, unidade: "treinos", medir: (d) => d.treinos.length },
  sequencia(4, "Mês redondo"),
  sequencia(12, "Trimestre de ferro"),
  { codigo: "SEMANA_PERFEITA", grupo: "Constância", nome: "Semana perfeita", descricao: "Todas as sessões da semana feitas por inteiro", alvo: 1, unidade: "semanas",
    medir: (d) => d.semanas.filter((s) => s.perfeita).length },
  distancia(5, "Cinco de uma vez", "Uma corrida de 5 km"),
  distancia(10, "Dois dígitos", "Uma corrida de 10 km"),
  distancia(21, "Meia volta", "Uma corrida de 21 km"),
  distancia(42, "Maratonista", "Uma corrida de 42 km"),
  rodagem(50, "Aquecido"),
  rodagem(100, "Três dígitos"),
  rodagem(250, "Pé na estrada"),
  rodagem(500, "Meio milhar"),
  rodagem(1000, "Mil quilômetros"),
  { codigo: "MADRUGADOR", grupo: "Especiais", nome: "Madrugador", descricao: "5 treinos começados antes das 7h", alvo: 5, unidade: "treinos",
    medir: (d) => conta(d, (t) => t.hora && t.hora < "07:00") },
  { codigo: "PRIMEIRA_PROVA", grupo: "Especiais", nome: "Número no peito", descricao: "A primeira prova registrada", alvo: 1, unidade: "provas",
    medir: (d) => conta(d, (t) => t.tipo === "PROVA") },
  { codigo: "DE_VOLTA", grupo: "Especiais", nome: "De volta à pista", descricao: "Correr depois de se livrar de uma dor", alvo: 1, unidade: "voltas",
    medir: (d) => d.dores.filter((x) => x.resolvida_em && d.treinos.some((t) => ehCorrida(t) && t.data >= x.resolvida_em)).length },
]);

/** Todas, com o progresso: [{codigo, grupo, nome, descricao, unidade, alvo, atual, ganha}]. */
export function avaliarConquistas(dados) {
  return CONQUISTAS.map(({ medir, ...c }) => {
    const atual = medir(dados);
    return { ...c, atual: Math.min(atual, c.alvo), ganha: atual >= c.alvo };
  });
}
