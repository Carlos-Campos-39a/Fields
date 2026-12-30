import { api, codigoDe } from "../api.js";
import { Formulario } from "../pat/Formulario.jsx";
import { useToast } from "../ui/index.js";
import { TIPO, TIPOS, alvo, comemorar, dataCurta, mudancas, somarDias, treinoParaForm } from "./formato.js";

const RECUSA = {
  DATA_FUTURA: "O treino está com data no futuro.",
  SEM_MEDIDA: "Preencha a distância ou o tempo.",
  RITMO_IMPLAUSIVEL: "Essa distância nesse tempo não bate. Uma hora e cinco é 1:05:00.",
};

/** Criar ou editar um treino. `treino` com id edita; sem id, são os valores de partida. */
export function FormTreino({ p, id, treino = {}, aoFechar, aoSalvar }) {
  const toast = useToast();
  const novo = !treino.id;
  const inicial = novo
    ? { data: p.hoje, tipo: "LEVE", tenis_id: p.tenis.find((t) => t.principal && !t.aposentado)?.id, ...treinoParaForm(treino) }
    : treinoParaForm(treino);
  const base = inicial.data;
  const livres = p.sessoes.filter((s) => (!s.treino && s.data >= somarDias(base, -14) && s.data <= somarDias(base, 14)) || s.id === treino.sessao_id);
  const campos = [
    { nome: "data", rotulo: "Dia", tipo: "data", obrigatorio: true },
    { nome: "tipo", rotulo: "Tipo", tipo: "escolha", obrigatorio: true, opcoes: TIPOS },
    { nome: "distancia_km", rotulo: "Distância (km)", tipo: "numero" },
    { nome: "duracao", rotulo: "Tempo", ajuda: "42:30 ou 1:05:00" },
    { nome: "hora", rotulo: "Começou às", tipo: "hora" },
    { nome: "esforco", rotulo: "Esforço, de 1 a 10", tipo: "numero" },
    { nome: "fc_media", rotulo: "Frequência média (bpm)", tipo: "numero" },
    { nome: "elevacao_m", rotulo: "Subida (m)", tipo: "numero" },
    { nome: "tenis_id", rotulo: "Tênis", tipo: "escolha", se: (v) => v.tipo !== "FORCA",
      opcoes: p.tenis.filter((t) => !t.aposentado || t.id === treino.tenis_id).map((t) => [t.id, t.nome]) },
    { nome: "sessao_id", rotulo: "Sessão do plano", tipo: "escolha", opcoes: livres.map((s) => [s.id, `${dataCurta(s.data)}: ${TIPO[s.tipo]} ${alvo(s)}`]),
      ajuda: novo ? "Sem escolher, ele casa com a sessão do dia." : "Tirar a sessão marca o treino como fora do plano." },
    { nome: "sensacao", rotulo: "Como se sentiu", largo: true },
    { nome: "observacao", rotulo: "Observação", tipo: "area", largo: true },
  ];

  async function salvar(v) {
    if (!novo) return api.papa.editar(id, "treinos", treino.id, mudancas(inicial, v));
    try { return await api.papa.criar(id, "treinos", v); }
    catch (e) {
      if (codigoDe(e) !== "POSSIVEL_DUPLICADO" || !window.confirm("Já existe um treino igual nesse dia. Salvar mesmo assim?")) throw e;
      return api.papa.criar(id, "treinos", { ...v, confirmar: true });
    }
  }

  return (
    <Formulario titulo={novo ? "Registrar treino" : "Editar treino"} campos={campos} inicial={inicial} aoFechar={aoFechar}
      aoRecusar={(e) => ({ ...RECUSA, POSSIVEL_DUPLICADO: "Já existe um treino igual nesse dia.", NADA_A_ATUALIZAR: "Nada mudou." })[codigoDe(e)]}
      aoSalvar={async (v) => {
        const d = await salvar(v);
        aoFechar();
        aoSalvar();
        toast.show({ message: comemorar(d), tone: "success" });
      }} />
  );
}
