// Tela única de um programa (#/programas/{id} · spec §7.2), sem abas e em duas colunas.
//
// - Cabeçalho: nome e "Ativo até MM/AAAA · Responsável: <nome>" (ou "Encerrado").
// - Esquerda, Metas: uma linha por meta com a barra verde. A Coordenação registra o
//   realizado em cada meta (o mesmo diálogo de plano.js).
// - Direita, dinheiro (Coordenação, Direção, Educador): "Restam R$ X de R$ Y" do orçamento
//   vigente hoje, com o aviso de 80%. Coordenação e Direção também veem as últimas
//   despesas aprovadas. Assistente social e Psicólogo não têm essa coluna (a API do
//   Financeiro não os aceita, então nem é chamada).
// - Abaixo do título: Turmas · Equipe e espaços · Sobre o programa.
// - Ações: Coordenação, o "⋯" (Editar programa, Editar plano e metas, Editar orçamento,
//   Encerrar); Direção, um botão de contorno (Encerrar ou Reabrir); Administração, o "⋯"
//   só com as edições da Gestão (sem Financeiro). Nenhuma em destaque. Encerrar e
//   Reabrir pedem confirmação.
//
// O programa da Gestão e o projeto do Financeiro têm o mesmo id.

import * as api from "../base/api.js";
import { carregarNaTela } from "../base/estados.js";
import { el, secao } from "../base/dom.js";
import { abrirFormulario, hojeIso } from "../base/formulario.js";
import { abrirRegistroDeRealizado } from "./plano.js";
import { abrirDialogoOrcamento } from "../../Financeiro/telas/orcamento-dialogo.js";
import { formatarMoeda } from "../../Financeiro/base/formatar.js";
import { acoes, barraDeMeta, orcamentoVigente, textoDoOrcamento } from "../../Shared/visual.js";

const API_PADRAO = {
  obterPrograma: api.obterPrograma,
  obterPainel: api.obterPainel,
  listarOrcamentosVigentes: api.listarOrcamentosVigentes,
  listarDespesas: api.listarDespesas,
  alterarStatusDoPrograma: api.alterarStatusDoPrograma,
  criarOrcamento: api.criarOrcamento,
  editarOrcamento: api.editarOrcamento,
  registrarRealizado: api.registrarRealizado,
};

const VEEM_DINHEIRO = ["coordenacao", "direcao", "educador"];
const VEEM_DESPESAS = ["coordenacao", "direcao"];
const ULTIMAS = 5;
const FALHOU = Symbol("falhou");

const mesAno = (iso) => `${String(iso).slice(5, 7)}/${String(iso).slice(0, 4)}`;
const diaMes = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "");
const caminho = (id, sufixo = "") => `/programas/${encodeURIComponent(id)}${sufixo}`;

/** "Ativo até 12/2026 · Responsável: Marcos Silva" ou "Encerrado · Responsável: …". */
export function situacaoDoPrograma(programa) {
  const partes = [];
  if (programa.status === "encerrado") partes.push("Encerrado");
  else partes.push(programa.vigencia_fim ? `Ativo até ${mesAno(programa.vigencia_fim)}` : "Ativo");
  if (programa.responsavel) partes.push(`Responsável: ${programa.responsavel}`);
  return partes.join(" · ");
}

/** As `ULTIMAS` despesas aprovadas do programa, da aprovação mais recente para a mais antiga. */
export function ultimasDespesasAprovadas(despesas, programaId) {
  const quando = (d) => String(d.aprovado_em || d.data_despesa || "");
  return despesas
    .filter((d) => d.projeto_id === programaId && d.status === "aprovado")
    .sort((a, b) => quando(b).localeCompare(quando(a)) || String(b.data_despesa).localeCompare(String(a.data_despesa)))
    .slice(0, ULTIMAS);
}

/** A promessa da API vira a resposta que o diálogo do Financeiro espera ({ status, corpo }). */
async function comoResposta(promessa) {
  try {
    return { status: 200, corpo: await promessa };
  } catch (erro) {
    return { status: erro?.status ?? 0, corpo: { detail: erro?.detalhe || "" } };
  }
}

const vazioOuFalha = (promessa) => promessa.catch(() => FALHOU);

export function mostrarTelaDoPrograma(container, programaId, { papel, hoje = hojeIso(), avisar = () => {}, ir, ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const navegar = ir || ((destino) => (window.location.hash = destino));
  const coordenacao = papel === "coordenacao";
  // Quem registra o realizado e edita o programa na Gestão (a Administração faz tudo da Gestão).
  const gerenciaNaGestao = coordenacao || papel === "administracao";
  const veDinheiro = VEEM_DINHEIRO.includes(papel);
  const veDespesas = VEEM_DESPESAS.includes(papel);

  async function buscar() {
    // O dinheiro vem do Financeiro: se falhar, as metas continuam na tela.
    const [programa, painel, orcamentos, despesas] = await Promise.all([
      chamadas.obterPrograma(programaId),
      chamadas.obterPainel(programaId),
      veDinheiro ? vazioOuFalha(chamadas.listarOrcamentosVigentes(papel, hoje)) : null,
      veDespesas ? vazioOuFalha(chamadas.listarDespesas(papel, { status: "aprovado" })) : null,
    ]);
    return { programa, painel, orcamentos, despesas };
  }

  const recarregar = () => carregarNaTela(container, buscar, desenhar);

  function abrirOrcamento(vigente) {
    abrirDialogoOrcamento(document.body, {
      titulo: vigente ? "Editar orçamento" : "Criar orçamento",
      subtitulo: "Valor total e vigência. Um orçamento por vez em cada programa.",
      rotuloSalvar: "Salvar orçamento",
      inicial: vigente,
      salvar: (dados) =>
        comoResposta(
          vigente
            ? chamadas.editarOrcamento(papel, vigente.id, dados)
            : chamadas.criarOrcamento(papel, { projeto_id: programaId, ...dados }),
        ),
      aoSalvar: () => {
        avisar("Orçamento salvo.");
        recarregar();
      },
    });
  }

  function alterarSituacao(programa) {
    const encerrar = programa.status !== "encerrado";
    abrirFormulario({
      titulo: encerrar ? "Encerrar programa" : "Reabrir programa",
      aviso: el(
        "p",
        {},
        encerrar
          ? `Encerrar ${programa.nome}? Ele sai das listas de programas ativos. Dá para reabrir depois.`
          : `Reabrir ${programa.nome}? Ele volta para as listas de programas ativos.`,
      ),
      campos: [],
      botao: encerrar ? "Encerrar" : "Reabrir",
      enviar: () => chamadas.alterarStatusDoPrograma(papel, programaId, encerrar ? "encerrado" : "ativo"),
      aoConcluir: () => {
        avisar(encerrar ? "Programa encerrado." : "Programa reaberto.");
        recarregar();
      },
    });
  }

  function acoesDoPapel(programa, vigente) {
    const situacao = {
      rotulo: programa.status === "encerrado" ? "Reabrir programa" : "Encerrar programa",
      aoClicar: () => alterarSituacao(programa),
    };
    const edicoes = [
      { rotulo: "Editar programa", aoClicar: () => navegar(caminho(programaId, "/editar")) },
      { rotulo: "Editar plano e metas", aoClicar: () => navegar(caminho(programaId, "/plano")) },
    ];
    if (papel === "direcao") return acoes({ secundarias: [situacao] });
    if (papel === "administracao") return acoes({ secundarias: edicoes });
    if (!coordenacao) return null;
    return acoes({
      secundarias: [
        ...edicoes,
        // Sem orçamento vigente, quem cria é o "Criar orçamento" da coluna de dinheiro.
        vigente ? { rotulo: "Editar orçamento", aoClicar: () => abrirOrcamento(vigente) } : null,
        situacao,
      ].filter(Boolean),
    });
  }

  function metas(painel) {
    const lista = painel?.metas || [];
    if (!lista.length) return barraDeMeta(null);
    return el(
      "div",
      { class: "programa__metas" },
      lista.map((meta) =>
        el(
          "div",
          { class: "programa__meta" },
          el("span", { class: "programa__meta-nome" }, meta.descricao),
          barraDeMeta(meta.percentual),
          gerenciaNaGestao
            ? el(
                "button",
                {
                  type: "button",
                  class: "text-link",
                  onclick: () =>
                    abrirRegistroDeRealizado(programaId, meta, {
                      registrarRealizado: chamadas.registrarRealizado,
                      aoConcluir: () => {
                        avisar("Realizado registrado.");
                        recarregar();
                      },
                    }),
                },
                "Registrar realizado",
              )
            : null,
        ),
      ),
    );
  }

  function despesasAprovadas(despesas) {
    if (despesas === FALHOU) return el("p", { class: "muted" }, "Não foi possível carregar as despesas.");
    const ultimas = ultimasDespesasAprovadas(despesas, programaId);
    if (!ultimas.length) return el("p", { class: "muted" }, "Nenhuma despesa aprovada.");
    return el(
      "div",
      { class: "programa__despesas" },
      ultimas.map((d) =>
        el(
          "div",
          { class: "programa__despesa" },
          el("div", {}, el("span", {}, d.descricao), el("small", {}, `${d.categoria} · ${diaMes(d.data_despesa)}`)),
          el("span", { class: "programa__valor" }, formatarMoeda(d.valor)),
        ),
      ),
    );
  }

  function desenhar({ programa, painel, orcamentos, despesas }) {
    if (programa?.nome) document.title = `MDCA · ${programa.nome}`;
    const vigente = Array.isArray(orcamentos) ? orcamentoVigente(orcamentos, programaId, hoje) : null;
    const dinheiro = veDinheiro
      ? el(
          "div",
          { class: "stack" },
          secao(
            "Restam do orçamento",
            "",
            orcamentos === FALHOU
              ? el("p", { class: "muted" }, "Não foi possível carregar o orçamento.")
              : textoDoOrcamento(vigente, { podeCriar: coordenacao, aoCriar: () => abrirOrcamento(null) }),
          ),
          veDespesas ? secao("Últimas despesas aprovadas", "", despesasAprovadas(despesas)) : null,
        )
      : null;

    return el(
      "div",
      { class: "stack programa" },
      el(
        "div",
        { class: "programa__topo" },
        el(
          "div",
          {},
          el("h1", {}, programa.nome),
          el("small", { class: "programa__situacao" }, situacaoDoPrograma(programa)),
          el(
            "nav",
            { class: "programa__links", "aria-label": "Mais sobre o programa" },
            el("a", { class: "text-link", href: `#${caminho(programaId, "/turmas")}` }, "Turmas"),
            el("a", { class: "text-link", href: `#${caminho(programaId, "/equipe")}` }, "Equipe e espaços"),
            el("a", { class: "text-link", href: `#${caminho(programaId, "/sobre")}` }, "Sobre o programa"),
          ),
        ),
        acoesDoPapel(programa, vigente),
      ),
      dinheiro
        ? el("div", { class: "detail-grid programa__colunas" }, secao("Metas", "", metas(painel)), dinheiro)
        : secao("Metas", "", metas(painel)),
    );
  }

  return recarregar();
}
