// As medalhas. Cada uma é uma conta sobre os dados: {atual, alvo}, e está ganha quando atual >= alvo.
// Puro. Por ser só conta, corrigir um treino digitado errado também desfaz a medalha que ele deu
// (servicos/papa/panorama.js reconcilia).

import { ESTACOES, ehCorrida, modalidadeDe } from "./dominio.js";
import { hyroxCompleto } from "./metricas.js";

const maisLonga = (d) => Math.max(0, ...d.treinos.filter(ehCorrida).map((t) => t.distancia_m ?? 0));
const acumulado = (d) => d.totais.distancia_m;
const conta = (d, f) => d.treinos.filter(f).length;

const distancia = (km, nome, descricao) => ({
  codigo: `DISTANCIA_${km}K`, grupo: "Distância", nome, descricao, alvo: km * 1000, unidade: "m", medir: maisLonga,
});
const rodagem = (km, nome) => ({
  codigo: `TOTAL_${km}K`, grupo: "Quilometragem", nome, descricao: `${km.toLocaleString("pt-BR")} km somados`, alvo: km * 1000, unidade: "m", medir: acumulado,
});
const daModalidade = (m, codigo, grupo, nome, descricao, alvo, unidade, medir) => ({
  codigo, grupo, nome, descricao, alvo, unidade, medir: (d) => medir(d.treinos.filter((t) => modalidadeDe(t) === m)),
});
const quantos = (l) => l.length;
const maiorDistancia = (l) => Math.max(0, ...l.map((t) => t.distancia_m ?? 0));
const somaDistancia = (l) => l.reduce((s, t) => s + (t.distancia_m ?? 0), 0);
const estacoesFeitas = (l) => new Set(l.flatMap((t) => (t.estacoes ?? []).map((e) => e.estacao)).filter((c) => c in ESTACOES)).size;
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
  daModalidade("FORCA", "FORCA_1", "Musculação", "Primeira anilha", "O primeiro treino de musculação", 1, "treinos", quantos),
  daModalidade("FORCA", "FORCA_25", "Musculação", "Rato de academia", "25 treinos de musculação", 25, "treinos", quantos),
  daModalidade("BIKE", "BIKE_50K", "Bike", "Meio cento", "Um pedal de 50 km", 50_000, "m", maiorDistancia),
  daModalidade("BIKE", "BIKE_100K", "Bike", "Gran fondo", "Um pedal de 100 km", 100_000, "m", maiorDistancia),
  daModalidade("BIKE", "BIKE_TOTAL_500K", "Bike", "Quinhentos no pedal", "500 km pedalados", 500_000, "m", somaDistancia),
  daModalidade("NATACAO", "NADO_1K", "Natação", "Quilômetro molhado", "Um nado de 1.000 m", 1000, "m", maiorDistancia),
  daModalidade("NATACAO", "NADO_TOTAL_10K", "Natação", "Travessia", "10 km nadados", 10_000, "m", somaDistancia),
  daModalidade("HYROX", "HYROX_ESTACOES", "Hyrox", "Oito estações", "Cada estação treinada ao menos uma vez", 8, "estações", estacoesFeitas),
  daModalidade("HYROX", "HYROX_INTEIRO", "Hyrox", "Circuito completo", "As oito estações no mesmo treino", 1, "circuitos", (l) => l.filter(hyroxCompleto).length),
  { codigo: "MULTIESPORTE", grupo: "Especiais", nome: "Multiesporte", descricao: "Três modalidades na mesma semana", alvo: 3, unidade: "modalidades",
    medir: (d) => Math.max(0, ...d.semanas.map((s) => Object.values(s.por_modalidade ?? {}).filter((m) => m.treinos).length)) },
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
