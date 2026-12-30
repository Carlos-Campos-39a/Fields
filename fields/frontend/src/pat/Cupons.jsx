import { useState } from "react";
import { api } from "../api.js";
import { Button, EmptyState, Icon, IconButton, useToast } from "../ui/index.js";
import { useFalha } from "../lib/useFalha.js";
import { dataCurta } from "./formato.js";
import { Formulario } from "./Formulario.jsx";
import { Bilhete, Espera } from "./pecas.jsx";
import { useDados } from "./usePat.js";
import styles from "./Pat.module.css";

export const CAMPOS_CUPOM = [
  { nome: "codigo", rotulo: "Código", obrigatorio: true },
  { nome: "tipo", rotulo: "Tipo", tipo: "escolha", obrigatorio: true, padrao: "PERCENTUAL", opcoes: [["PERCENTUAL", "Desconto em %"], ["VALOR", "Desconto em R$"], ["BRINDE", "Brinde"]] },
  { nome: "valor", rotulo: "Valor do desconto", tipo: "numero", obrigatorio: true, se: (v) => v.tipo !== "BRINDE" },
  { nome: "descricao", rotulo: "Descrição", largo: true, ajuda: "Condições ou o que é o brinde: “uma sobremesa por mesa”." },
  { nome: "validade", rotulo: "Vale até", tipo: "data" },
  { nome: "limite_usos", rotulo: "Limite de entregas", tipo: "numero", ajuda: "Cada pessoa recebe uma vez. Vazio, sem limite." },
  { nome: "ativo", rotulo: "Ativo: a Pat pode entregar", tipo: "sim" },
];

function situacao(k) {
  const usos = `${k.usos}${k.limite_usos ? ` de ${k.limite_usos}` : ""} ${k.usos === 1 && !k.limite_usos ? "entregue" : "entregues"}`;
  if (!k.ativo) return `Pausado, ${usos}`;
  if (k.limite_usos && k.usos >= k.limite_usos) return `Esgotado, ${usos}`;
  if (!k.valido) return `Venceu em ${dataCurta(k.validade)}, ${usos}`;
  return `${k.validade ? `Vale até ${dataCurta(k.validade)}` : "Sem data para acabar"}, ${usos}`;
}

export function Cupons({ irPara }) {
  const toast = useToast();
  const falha = useFalha();
  const { dados, erro, recarregar } = useDados(
    () => Promise.all([api.pat.cupons(), api.pat.locais()]).then(([c, l]) => ({ ...c, ...l })), "cupons",
  );
  const [form, setForm] = useState(null); // {} novo | cupom
  if (!dados) return <Espera erro={erro} aoTentar={recarregar} />;
  const campos = [
    { nome: "local_id", rotulo: "Lugar", tipo: "escolha", obrigatorio: true, largo: true, padrao: dados.locais[0]?.id, opcoes: dados.locais.map((l) => [l.id, l.nome]) },
    ...CAMPOS_CUPOM,
  ];

  async function excluir(k) {
    if (!window.confirm(`Excluir o cupom ${k.codigo}? Quem já recebeu não poderá mais pedir o código à Pat.`)) return;
    try { await api.pat.excluirCupom(k.id); recarregar(); }
    catch (e) { falha("PAT_EXCLUIR_FALHOU", "Não foi possível excluir o cupom.", e); }
  }

  return (
    <div className={styles.pilha}>
      <div className={styles.cabeca}>
        <div><h1>Cupons</h1><p>A Pat entrega o código a quem se interessa pelo lugar.</p></div>
        {dados.locais.length > 0 && <Button variant="primary" icon={<Icon name="plus" />} onClick={() => setForm({})}>Novo cupom</Button>}
      </div>
      {dados.cupons.length === 0 ? (
        <EmptyState icon="ticket" title="Nenhum cupom"
          description={dados.locais.length ? "Crie um desconto ou um brinde para um lugar do catálogo." : "Cupom pertence a um lugar: cadastre um primeiro."}
          action={dados.locais.length ? null : <Button variant="primary" onClick={() => irPara("catalogo", "novo")}>Cadastrar um lugar</Button>} />
      ) : (
        <div className={styles.gradeLarga}>
          {dados.cupons.map((k) => (
            <Bilhete key={k.id} beneficio={k.beneficio} codigo={k.codigo} local={k.local_nome} apagado={!k.valido} rodape={situacao(k)}
              acoes={<div className={styles.acoes}>
                <IconButton size="sm" aria-label={`Editar ${k.codigo}`} onClick={() => setForm(k)}><Icon name="pencil" /></IconButton>
                <IconButton size="sm" tone="danger" aria-label={`Excluir ${k.codigo}`} onClick={() => excluir(k)}><Icon name="trash" /></IconButton>
              </div>} />
          ))}
        </div>
      )}
      {form && (
        <Formulario titulo={form.id ? `Editar ${form.codigo}` : "Novo cupom"} campos={campos} inicial={form} aoFechar={() => setForm(null)}
          aoSalvar={async (v) => {
            await (form.id ? api.pat.editarCupom(form.id, v) : api.pat.criarCupom(v));
            setForm(null);
            recarregar();
            toast.show({ message: "Cupom salvo.", tone: "success" });
          }} />
      )}
    </div>
  );
}
