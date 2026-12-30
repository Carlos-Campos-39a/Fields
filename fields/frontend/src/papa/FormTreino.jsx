import { api, codigoDe } from "../api.js";
import { Formulario } from "../pat/Formulario.jsx";
import { useToast } from "../ui/index.js";
import {
  ESTACOES, TIPO, TIPOS, alvo, comemorar, dataCurta, juntarEstacoes, lerExercicios, modalidadeDe, mudancas, semMetros, somarDias, treinoParaForm,
} from "./formato.js";

const RECUSA = {
  DATA_FUTURA: "O treino está com data no futuro.",
  SEM_MEDIDA: "Preencha a distância, o tempo ou os exercícios.",
  RITMO_IMPLAUSIVEL: "Essa distância nesse tempo não bate. Uma hora e cinco é 1:05:00.",
};

const corrida = (v) => modalidadeDe(v) === "CORRIDA";

/**
 * Os campos da tela → o que a API recebe. Exercício que não deu para ler vira erro com as linhas, e as
 * estações só vão quando algum tempo mudou.
 */
function paraApi(v, treino, inicial) {
  const { exercicios: texto, ...resto } = semMetros(v);
  const { itens, ruins } = lerExercicios(texto);
  if (ruins.length) throw Object.assign(new Error("exercício ilegível"), { corpo: { campos: ["exercicios"] }, ruins });
  const tempos = Object.fromEntries(ESTACOES.map(([c]) => [c, resto[c]]));
  for (const c of Object.keys(tempos)) delete resto[c];
  const mudouTempo = Object.keys(mudancas(inicial, tempos)).length > 0;
  return {
    ...resto, exercicios: texto ? itens : null,
    ...(v.tipo !== "HYROX" ? { estacoes: null } : mudouTempo ? { estacoes: juntarEstacoes(treino.estacoes, tempos) } : {}),
  };
}

/** Criar ou editar um treino. `treino` com id edita; sem id, são os valores de partida. */
export function FormTreino({ p, id, treino = {}, aoFechar, aoSalvar }) {
  const toast = useToast();
  const novo = !treino.id;
  const inicial = novo
    ? { data: p.hoje, tipo: "LEVE", tenis_id: p.tenis.find((t) => t.principal && !t.aposentado)?.id, ...treinoParaForm(treino) }
    : treinoParaForm(treino);
  const base = inicial.data;
  const livres = p.sessoes.filter((s) => (!s.treino && s.data >= somarDias(base, -14) && s.data <= somarDias(base, 14)) || s.id === treino.sessao_id);
  const temExercicios = treino.exercicios?.length > 0;
  const campos = [
    { nome: "data", rotulo: "Dia", tipo: "data", obrigatorio: true },
    { nome: "tipo", rotulo: "Tipo", tipo: "escolha", obrigatorio: true, opcoes: TIPOS },
    { nome: "atividade", rotulo: "Atividade ou foco", se: (v) => ["OUTRO", "FORCA"].includes(v.tipo), ajuda: "Yoga, futebol; ou perna, peito." },
    { nome: "distancia_km", rotulo: "Distância (km)", tipo: "numero", se: (v) => !["FORCA", "NATACAO"].includes(v.tipo) },
    { nome: "distancia_metros", rotulo: "Distância (m)", tipo: "numero", se: (v) => v.tipo === "NATACAO" },
    { nome: "duracao", rotulo: "Tempo total", ajuda: "42:30 ou 1:05:00" },
    { nome: "exercicios", rotulo: "Exercícios, um por linha", tipo: "area", largo: true, ajuda: "Supino 3x10 60 kg, 1x6 65 kg. Prancha 3x45s.",
      se: (v) => v.tipo === "FORCA" || (temExercicios && ["HYROX", "OUTRO"].includes(v.tipo)) },
    ...ESTACOES.map(([nome, rotulo, medida]) => ({ nome, rotulo: `${rotulo}, ${medida}`, se: (v) => v.tipo === "HYROX", ajuda: nome === "SKIERG" ? "O tempo de cada estação feita: 4:30" : undefined })),
    { nome: "hora", rotulo: "Começou às", tipo: "hora" },
    { nome: "esforco", rotulo: "Esforço, de 1 a 10", tipo: "numero" },
    { nome: "fc_media", rotulo: "Frequência média (bpm)", tipo: "numero" },
    { nome: "elevacao_m", rotulo: "Subida (m)", tipo: "numero", se: (v) => corrida(v) || ["BIKE", "OUTRO"].includes(v.tipo) },
    { nome: "tenis_id", rotulo: "Tênis", tipo: "escolha", se: corrida,
      opcoes: p.tenis.filter((t) => !t.aposentado || t.id === treino.tenis_id).map((t) => [t.id, t.nome]) },
    { nome: "sessao_id", rotulo: "Sessão do plano", tipo: "escolha", opcoes: livres.map((s) => [s.id, `${dataCurta(s.data)}: ${TIPO[s.tipo]} ${alvo(s)}`]),
      ajuda: novo ? "Sem escolher, ele casa com a sessão do dia." : "Tirar a sessão marca o treino como fora do plano." },
    { nome: "sensacao", rotulo: "Como se sentiu", largo: true },
    { nome: "observacao", rotulo: "Observação", tipo: "area", largo: true },
  ];

  async function salvar(valores) {
    const v = paraApi(valores, treino, inicial);
    if (!novo) {
      const { exercicios, estacoes, ...m } = mudancas(semMetros(inicial), v);
      const outroTexto = (valores.exercicios ?? "") !== inicial.exercicios;
      return api.papa.editar(id, "treinos", treino.id, {
        ...m, ...(outroTexto ? { exercicios: v.exercicios } : {}), ...(v.estacoes || (v.estacoes === null && treino.estacoes) ? { estacoes: v.estacoes } : {}),
      });
    }
    try { return await api.papa.criar(id, "treinos", v); }
    catch (e) {
      if (codigoDe(e) !== "POSSIVEL_DUPLICADO" || !window.confirm("Já existe um treino igual nesse dia. Salvar mesmo assim?")) throw e;
      return api.papa.criar(id, "treinos", { ...v, confirmar: true });
    }
  }

  return (
    <Formulario titulo={novo ? "Registrar treino" : "Editar treino"} campos={campos} inicial={inicial} aoFechar={aoFechar}
      aoRecusar={(e) => e.ruins ? `Não entendi: ${e.ruins.join("; ")}. Escreva como: Supino 3x10 60 kg.` : ({ ...RECUSA, POSSIVEL_DUPLICADO: "Já existe um treino igual nesse dia.", NADA_A_ATUALIZAR: "Nada mudou." })[codigoDe(e)]}
      aoSalvar={async (v) => {
        const d = await salvar(v);
        aoFechar();
        aoSalvar();
        toast.show({ message: comemorar(d), tone: "success" });
      }} />
  );
}
