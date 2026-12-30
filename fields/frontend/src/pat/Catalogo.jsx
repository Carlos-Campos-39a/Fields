import { useEffect, useState } from "react";
import { api } from "../api.js";
import { Badge, Button, EmptyState, Icon, IconButton, useToast } from "../ui/index.js";
import { useFalha } from "../lib/useFalha.js";
import { cifroes, dataCurta, diaDe, nota, reais, RESTRICOES, TIPO } from "./formato.js";
import { Formulario } from "./Formulario.jsx";
import { Bilhete, CartaoLocal, Espera, Foto, Secao, Selos, subtitulo } from "./pecas.jsx";
import { CAMPOS_CUPOM } from "./Cupons.jsx";
import { linkPat, useDados } from "./usePat.js";
import styles from "./Pat.module.css";

const festa = (v) => v.tipo === "FESTA";
const CAMPOS = [
  { nome: "nome", rotulo: "Nome", obrigatorio: true },
  { nome: "tipo", rotulo: "Tipo", tipo: "escolha", obrigatorio: true, padrao: "RESTAURANTE", opcoes: Object.entries(TIPO).map(([v, t]) => [v, t.rotulo]) },
  { nome: "data_evento", rotulo: "Data da festa", tipo: "data", se: festa },
  { nome: "hora_evento", rotulo: "Horário de início", tipo: "hora", se: festa },
  { nome: "descricao", rotulo: "Descrição", tipo: "area", largo: true, ajuda: "O que faz valer a visita. A Pat usa este texto para combinar com o pedido." },
  { nome: "maps_url", rotulo: "Link do Google Maps", tipo: "url", largo: true, ajuda: "É dele que sai a localização para o “perto de mim”.",
    aoMudar: () => ({ lat: "", lng: "" }) },
  { nome: "lat", rotulo: "Latitude", tipo: "numero" },
  { nome: "lng", rotulo: "Longitude", tipo: "numero" },
  { nome: "endereco", rotulo: "Endereço", largo: true },
  { nome: "bairro", rotulo: "Bairro" },
  { nome: "cidade", rotulo: "Cidade" },
  { nome: "cozinha", rotulo: "Cozinha ou estilo", ajuda: "Japonesa, pizza, samba, eletrônico…" },
  { nome: "faixa_preco", rotulo: "Faixa de preço", tipo: "escolha", opcoes: [1, 2, 3, 4].map((n) => [n, cifroes(n)]) },
  { nome: "preco_medio", rotulo: "Preço médio por pessoa (R$)", tipo: "numero" },
  { nome: "horario", rotulo: "Horário de funcionamento" },
  { nome: "tags", rotulo: "Etiquetas", tipo: "lista", largo: true, ajuda: "Separe por vírgula: saudável, ao ar livre, romântico, música ao vivo." },
  { nome: "restricoes", rotulo: "Atende", tipo: "marcas", opcoes: Object.entries(RESTRICOES) },
  { nome: "telefone", rotulo: "Telefone" },
  { nome: "instagram", rotulo: "Instagram" },
  { nome: "foto_url", rotulo: "Link da foto", tipo: "url", largo: true },
  { nome: "ativo", rotulo: "Ativo: a Pat pode indicar", tipo: "sim" },
];
const paraApi = (v) => ({ ...v, faixa_preco: v.faixa_preco ? Number(v.faixa_preco) : null });

function BuscarCoordenadas({ url, aoAchar }) {
  const [estado, setEstado] = useState("");
  useEffect(() => setEstado(""), [url]);
  const buscar = async () => {
    setEstado("buscando");
    try { aoAchar(await api.pat.coordenadas(url)); setEstado("achou"); } catch { setEstado("falhou"); }
  };
  return (
    <div className={styles.acoes}>
      <Button size="sm" disabled={!url} loading={estado === "buscando"} icon={<Icon name="map-pin" size={14} />} onClick={buscar}>
        Buscar localização do link
      </Button>
      <small role="status">
        {estado === "achou" && "Localização encontrada."}
        {estado === "falhou" && "Este link não traz a localização. No Maps, toque com o botão direito no lugar e copie as coordenadas."}
      </small>
    </div>
  );
}

function FormularioLocal({ local, aoSalvo, aoFechar }) {
  return (
    <Formulario
      titulo={local ? `Editar ${local.nome}` : "Novo lugar"} campos={CAMPOS} inicial={local} aoFechar={aoFechar}
      aoSalvar={async (v) => aoSalvo(await (local ? api.pat.editarLocal(local.id, paraApi(v)) : api.pat.criarLocal(paraApi(v))))}
      extra={(nome, v, mudar) => nome === "maps_url" && <BuscarCoordenadas url={v.maps_url} aoAchar={mudar} />}
    />
  );
}

const salvoComo = (l) => (l.lat === null ? `${l.nome} salvo, mas sem localização: não entra no “perto de mim”.` : `${l.nome} salvo.`);

export function Catalogo({ id, irPara }) {
  return id && id !== "novo" ? <Detalhe id={id} irPara={irPara} /> : <Lista novo={id === "novo"} irPara={irPara} />;
}

function Lista({ novo, irPara }) {
  const toast = useToast();
  const [tipo, setTipo] = useState("");
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  useEffect(() => { const t = setTimeout(() => setTermo(busca.trim()), 250); return () => clearTimeout(t); }, [busca]);
  const { dados, erro, recarregar } = useDados(() => api.pat.locais({ tipo, busca: termo }), `${tipo}|${termo}`);
  const filtrando = Boolean(tipo || termo);

  return (
    <div className={styles.pilha}>
      <div className={styles.cabeca}>
        <div><h1>Catálogo</h1><p>Os lugares que a Pat conhece e pode indicar.</p></div>
        <Button variant="primary" icon={<Icon name="plus" />} onClick={() => irPara("catalogo", "novo")}>Novo lugar</Button>
      </div>
      <div className={styles.filtros}>
        <input type="search" className={styles.busca} aria-label="Buscar no catálogo" placeholder="Nome, cozinha, bairro ou etiqueta"
          value={busca} onChange={(e) => setBusca(e.target.value)} />
        {[["", "Tudo"], ["RESTAURANTE", "Restaurantes"], ["BAR", "Bares"], ["FESTA", "Festas"]].map(([v, r]) => (
          <Button key={v} aria-pressed={tipo === v} onClick={() => setTipo(v)}>{r}</Button>
        ))}
      </div>
      {!dados ? <Espera erro={erro} aoTentar={recarregar} /> : dados.locais.length === 0 ? (
        <EmptyState icon="utensils" title={filtrando ? "Nada com esses filtros" : "Nenhum lugar cadastrado"}
          description={filtrando ? "Tente outra palavra ou veja tudo." : "A Pat só indica o que está aqui."}
          action={filtrando
            ? <Button onClick={() => { setTipo(""); setBusca(""); }}>Ver tudo</Button>
            : <Button variant="primary" onClick={() => irPara("catalogo", "novo")}>Cadastrar o primeiro lugar</Button>} />
      ) : (
        <div className={styles.grade}>
          {dados.locais.map((l) => (
            <CartaoLocal key={l.id} local={l} href={linkPat("catalogo", l.id)}
              aviso={!l.ativo ? "Pausado" : l.lat === null ? "Sem localização" : null} />
          ))}
        </div>
      )}
      {novo && (
        <FormularioLocal aoFechar={() => irPara("catalogo", null, { substituir: true })}
          aoSalvo={(l) => { toast.show({ message: salvoComo(l), tone: "success" }); irPara("catalogo", l.id, { substituir: true }); }} />
      )}
    </div>
  );
}

function Detalhe({ id, irPara }) {
  const toast = useToast();
  const falha = useFalha();
  const { dados: l, erro, recarregar } = useDados(() => api.pat.local(id), id);
  const [aberto, setAberto] = useState(null); // "local" | "cupom" | "comentario"
  if (!l) return <Espera erro={erro} aoTentar={recarregar} />;
  const fechar = () => setAberto(null);
  const salvo = (mensagem) => { fechar(); recarregar(); toast.show({ message: mensagem, tone: "success" }); };

  async function excluir() {
    try {
      await api.pat.excluirLocal(id);
      irPara("catalogo", null, { substituir: true });
      toast.show({ message: `${l.nome} saiu do catálogo.`, action: { label: "Desfazer", onClick: async () => {
        try { await api.pat.restaurarLocal(id); irPara("catalogo", id); }
        catch (e) { falha("PAT_RESTAURAR_FALHOU", "Não foi possível restaurar o lugar.", e); }
      } } });
    } catch (e) { falha("PAT_EXCLUIR_FALHOU", "Não foi possível excluir o lugar.", e); }
  }
  async function excluirComentario(cid) {
    try { await api.pat.excluirComentario(cid); recarregar(); }
    catch (e) { falha("PAT_EXCLUIR_FALHOU", "Não foi possível excluir o comentário.", e); }
  }

  const dados = [
    ["Endereço", l.endereco], ["Cidade", l.cidade],
    ["Quando", l.data_evento && `${dataCurta(l.data_evento)}${l.hora_evento ? `, ${l.hora_evento}` : ""}`],
    ["Horário", l.horario], ["Preço médio", l.preco_medio !== null && `${reais(l.preco_medio)} por pessoa`],
    ["Telefone", l.telefone], ["Instagram", l.instagram],
    ["Atende", l.restricoes.map((r) => RESTRICOES[r] ?? r).join(", ")], ["Etiquetas", l.tags.join(", ")],
    ["Mapa", l.maps_url && <a href={l.maps_url} target="_blank" rel="noreferrer">Abrir no Google Maps</a>],
    ["Localização", l.lat === null ? "Faltando: não entra no “perto de mim”" : `${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}`],
  ].filter(([, v]) => v);

  return (
    <div className={styles.pilha}>
      <a className={styles.voltarLista} href={linkPat("catalogo")}><Icon name="chevron-left" size={14} />Catálogo</a>
      <div className={styles.cabeca}>
        <div><h1>{l.nome}</h1><p>{subtitulo(l)}</p></div>
        <div className={styles.acoes}>
          {!l.ativo && <Badge tone="warning">Pausado</Badge>}
          <Button icon={<Icon name="pencil" />} onClick={() => setAberto("local")}>Editar</Button>
          <IconButton aria-label="Excluir lugar" tone="danger" onClick={excluir}><Icon name="trash" /></IconButton>
        </div>
      </div>
      <div className={styles.detalhe}>
        <div className={styles.pilha}>
          <Foto local={l} className={styles.detalheFoto} />
          <Selos local={l} />
          {l.descricao && <p className={styles.texto}>{l.descricao}</p>}
          <dl className={styles.dados}>{dados.map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={`${k}v`}>{v}</dd>])}</dl>
        </div>
        <div className={styles.pilha}>
          <Secao titulo="Cupons" acao={<Button size="sm" icon={<Icon name="plus" size={14} />} onClick={() => setAberto("cupom")}>Cupom</Button>}>
            {l.cupons.length === 0 && <p className={styles.vazioLinha}>Sem cupom. Um desconto ajuda a Pat a pôr este lugar na frente.</p>}
            {l.cupons.map((k) => (
              <Bilhete key={k.id} {...k} local={k.descricao ?? l.nome} apagado={!k.valido} />
            ))}
          </Secao>
          <Secao titulo="Comentários" acao={<Button size="sm" icon={<Icon name="plus" size={14} />} onClick={() => setAberto("comentario")}>Comentário</Button>}>
            {l.lista_comentarios.length === 0 && <p className={styles.vazioLinha}>Ninguém comentou ainda. A Pat conta aos outros o que está aqui.</p>}
            <ul className={styles.comentarios}>
              {l.lista_comentarios.map((c) => (
                <li key={c.id}>
                  <div>
                    <strong>{c.autor ?? (c.origem === "CLIENTE" ? "Cliente" : "Equipe")}</strong>{c.nota !== null && ` · nota ${nota(c.nota)}`}
                    {c.texto && <p className={styles.texto}>{c.texto}</p>}
                    <small>{diaDe(c.criado_em)}{c.origem === "CLIENTE" && ", pelo WhatsApp"}</small>
                  </div>
                  <IconButton aria-label="Excluir comentário" size="sm" tone="danger" onClick={() => excluirComentario(c.id)}><Icon name="trash" /></IconButton>
                </li>
              ))}
            </ul>
          </Secao>
        </div>
      </div>

      {aberto === "local" && <FormularioLocal local={l} aoFechar={fechar} aoSalvo={(n) => salvo(salvoComo(n))} />}
      {aberto === "cupom" && (
        <Formulario titulo={`Cupom para ${l.nome}`} campos={CAMPOS_CUPOM} aoFechar={fechar}
          aoSalvar={async (v) => { await api.pat.criarCupom({ ...v, local_id: id }); salvo("Cupom criado."); }} />
      )}
      {aberto === "comentario" && (
        <Formulario titulo="Novo comentário" aoFechar={fechar}
          campos={[
            { nome: "autor", rotulo: "Quem disse" },
            { nome: "nota", rotulo: "Nota", tipo: "escolha", opcoes: [5, 4, 3, 2, 1].map((n) => [n, String(n)]) },
            { nome: "texto", rotulo: "Comentário", tipo: "area", largo: true, obrigatorio: true },
          ]}
          aoSalvar={async (v) => { await api.pat.comentar(id, { ...v, nota: v.nota ? Number(v.nota) : null }); salvo("Comentário salvo."); }} />
      )}
    </div>
  );
}
