// Relatórios (spec §7.4): uma tela para os dois relatórios da plataforma.
//
// - "Prestação de contas" (Financeiro): GET /relatorios/prestacao-contas, que baixa o
//   arquivo direto (Coordenação e Direção; a API do Financeiro não aceita a Administração).
// - "Relatório técnico" (Gestão): POST /gestao/relatorios-tecnicos/previa mostra o conteúdo,
//   as pendências e as evidências; "Exportar" pede o arquivo (/exportacao), que entra no
//   histórico. A Direção emite só para circulação externa (acesso.finalidades_do_relatorio).
//
// O formulário tem um destaque, "Gerar relatório". A prévia aparece só depois do clique e troca
// o formulário: na prestação, o que entra no arquivo (orçado, realizado, saldo e despesas
// aprovadas, como a tela antiga do Financeiro) com o destaque "Baixar"; no técnico, o
// conteúdo, as pendências e as evidências, com o destaque "Exportar". As duas têm "Voltar"
// em contorno. Embaixo, "Gerados recentemente": as
// emissões do técnico (GET /emissoes); "Baixar" pede de novo o arquivo com a configuração
// registrada. A prestação de contas não tem histórico na API, por isso não aparece ali.
//
// Período padrão: a vigência do orçamento vigente do programa; sem orçamento, o ano corrente.

import * as api from "../base/api.js";
import { carregarNaTela } from "../base/estados.js";
import { el } from "../base/dom.js";
import { hojeIso } from "../base/formulario.js";
import { acoes, aviso, orcamentoVigente, textoDoOrcamento } from "../../Shared/visual.js";
import { formatarMoeda, somarReais } from "../../Financeiro/base/formatar.js";

const API_PADRAO = {
  listarProgramas: api.listarProgramas,
  listarOrcamentosVigentes: api.listarOrcamentosVigentes,
  baixarPrestacaoDeContas: api.baixarPrestacaoDeContas,
  obterPreviaDoRelatorio: api.obterPreviaDoRelatorio,
  exportarRelatorio: api.exportarRelatorio,
  listarEmissoes: api.listarEmissoes,
  listarDespesas: api.listarDespesas,
  baixar: baixarArquivo,
};

const TIPOS = [
  ["prestacao", "Prestação de contas", "Orçado, realizado, saldo e despesas com comprovantes"],
  ["tecnico", "Relatório técnico", "Metas, atividades, pessoas atendidas e evidências"],
];
const FORMATOS = [["pdf", "PDF"], ["xlsx", "XLSX"]];
const FINALIDADES = { externa: "Circulação externa", interna: "Consulta interna" };
// Todas as seções do técnico; a API tira a financeira de quem não vê valores.
const SECOES = ["plano", "pessoas", "atividades", "indicadores", "evidencias", "financeiro"];
// Papéis da plataforma que a API do Financeiro aceita na prestação de contas.
const PAPEIS_DA_PRESTACAO = ["coordenacao", "direcao"];

const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
const lisa = (texto) =>
  String(texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Nome do arquivo da prestação, como o Financeiro sempre usou. */
export const nomeDaPrestacao = (programa, inicio, fim, formato) => `prestacao-de-contas-${lisa(programa) || "projeto"}-${inicio}-a-${fim}.${formato}`;

/** Nome do arquivo do técnico, como a API o monta a partir do título (Shared/relatorios.py). */
export const nomeDoTecnico = (programa, inicio, fim, formato) =>
  `${lisa(`Relatório técnico ${programa} ${dataBr(inicio)} a ${dataBr(fim)}`)}.${formato}`;

/** Período padrão: a vigência do orçamento vigente do programa; sem orçamento, o ano de `hoje`. */
export function periodoPadrao(orcamentos, programaId, hoje) {
  const vigente = orcamentoVigente(orcamentos || [], programaId, hoje);
  if (vigente) return { inicio: String(vigente.data_inicio).slice(0, 10), fim: String(vigente.data_fim).slice(0, 10) };
  const ano = String(hoje).slice(0, 4);
  return { inicio: `${ano}-01-01`, fim: `${ano}-12-31` };
}

function baixarArquivo(nome, arquivo) {
  const endereco = URL.createObjectURL(arquivo);
  const link = el("a", { href: endereco, download: nome, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(endereco), 60000);
}

const motivo = (e) => e?.detalhe || e?.message || "Não foi possível gerar o relatório. Tente de novo.";

function campo(id, rotulo, entrada) {
  entrada.id = id;
  return el("div", { class: "field" }, el("label", { for: id }, rotulo), entrada);
}

function selecao(opcoes, valor) {
  const s = el("select", {}, opcoes.map(([v, r]) => el("option", { value: v }, r)));
  s.value = valor;
  return s;
}

function tabela(colunas, linhas) {
  return el(
    "div",
    { class: "table-wrap" },
    el(
      "table",
      {},
      el("thead", {}, el("tr", {}, colunas.map((c) => el("th", { scope: "col" }, c)))),
      el("tbody", {}, linhas.map((l) => el("tr", {}, l.map((v) => el("td", {}, v))))),
    ),
  );
}

/**
 * Monta a tela em `container`. `papel` é o da plataforma ("coordenacao", "direcao",
 * "administracao"); `hoje` em AAAA-MM-DD. Os demais itens substituem as chamadas da API
 * (testes) e `baixar(nome, blob)`, que salva o arquivo.
 */
export function mostrarRelatorios(container, { papel = "", hoje = hojeIso(), avisar = () => {}, ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const tipos = PAPEIS_DA_PRESTACAO.includes(papel) ? TIPOS : TIPOS.filter(([v]) => v === "tecnico");
  const finalidades = papel === "direcao" ? ["externa"] : ["externa", "interna"];

  return carregarNaTela(
    container,
    async () => {
      const [programas, orcamentos] = await Promise.all([
        chamadas.listarProgramas(),
        // Sem orçamento (ou sem acesso ao Financeiro), o período cai no ano corrente.
        tipos.length > 1 ? Promise.resolve(chamadas.listarOrcamentosVigentes(papel, hoje)).catch(() => []) : [],
      ]);
      return { programas: programas || [], orcamentos: orcamentos || [] };
    },
    ({ programas, orcamentos }) => montar(programas, orcamentos),
  );

  function montar(programas, orcamentos) {
    const nomes = new Map(programas.map((p) => [p.id, p.nome]));
    const primeiro = programas[0]?.id || "";
    const estado = {
      tipo: tipos[0][0],
      programa: primeiro,
      ...periodoPadrao(orcamentos, primeiro, hoje),
      formato: "pdf",
      finalidade: finalidades[0],
    };
    const corpo = el("div", { class: "stack relatorios__corpo" });
    const gerados = el("section", { class: "relatorios-gerados", "aria-labelledby": "relatorios-gerados-titulo" });

    // --- Formulário ---------------------------------------------------------------

    function formulario() {
      const erro = el("div", { class: "error-message", role: "alert", hidden: true });
      const mostrarErro = (texto) => {
        erro.textContent = texto;
        erro.hidden = !texto;
      };

      const grupo = el(
        "div",
        { role: "radiogroup", "aria-label": "Qual relatório?", class: "relatorios__tipos" },
        tipos.map(([valor, rotulo, descricao]) =>
          el(
            "label",
            { class: "relatorios__tipo" },
            el("input", {
              type: "radio",
              name: "tipo-de-relatorio",
              value: valor,
              checked: estado.tipo === valor,
              onchange: () => {
                estado.tipo = valor;
                desenhar();
              },
            }),
            el("span", { class: "relatorios__tipo-nome" }, rotulo),
            el("small", {}, descricao),
          ),
        ),
      );

      if (!programas.length) {
        return el("div", { class: "stack" }, grupo, el("p", { class: "muted" }, "Nenhum programa cadastrado."));
      }

      const programa = selecao(programas.map((p) => [p.id, p.nome]), estado.programa);
      const inicio = el("input", { type: "date", value: estado.inicio, "aria-label": "Início do período" });
      const fim = el("input", { type: "date", value: estado.fim, "aria-label": "Fim do período" });
      const formato = selecao(FORMATOS, estado.formato);
      const finalidade = selecao(finalidades.map((f) => [f, FINALIDADES[f]]), estado.finalidade);
      inicio.id = "relatorio-inicio";
      fim.id = "relatorio-fim";

      const ler = () => Object.assign(estado, { programa: programa.value, inicio: inicio.value, fim: fim.value, formato: formato.value, finalidade: finalidade.value });
      programa.addEventListener("change", () => {
        const periodo = periodoPadrao(orcamentos, programa.value, hoje);
        inicio.value = periodo.inicio;
        fim.value = periodo.fim;
        ler();
      });
      for (const entrada of [inicio, fim, formato, finalidade]) entrada.addEventListener("change", ler);

      const gerar = acoes({ principal: { rotulo: "Gerar relatório", aoClicar: () => gerarRelatorio() } });
      const botaoGerar = gerar.querySelector(".btn.primary");

      async function gerarRelatorio() {
        ler();
        mostrarErro("");
        if (!estado.inicio || !estado.fim) return mostrarErro("Informe o início e o fim do período.");
        if (estado.fim < estado.inicio) return mostrarErro("O fim do período deve ser igual ou posterior ao início.");
        botaoGerar.disabled = true;
        try {
          if (estado.tipo === "prestacao") {
            const pedido = { projeto_id: estado.programa, data_inicio: estado.inicio, data_fim: estado.fim, formato: estado.formato };
            // Sem a lista de despesas, a prévia avisa e o arquivo continua podendo ser baixado.
            const despesas = await Promise.resolve(chamadas.listarDespesas(papel, { status: "aprovado" })).catch(() => null);
            corpo.replaceChildren(previaDaPrestacao(pedido, despesas));
          } else {
            const pedido = pedidoTecnico();
            const resposta = await chamadas.obterPreviaDoRelatorio(pedido);
            corpo.replaceChildren(previa(pedido, resposta));
          }
        } catch (e) {
          mostrarErro(motivo(e));
        } finally {
          botaoGerar.disabled = false;
        }
      }

      const tecnico = estado.tipo === "tecnico";
      return el(
        "div",
        { class: "stack relatorios__form" },
        el("div", { class: "field" }, el("span", { class: "field-label" }, "Qual relatório?"), grupo),
        campo("relatorio-programa", "Programa", programa),
        el("div", { class: "field" }, el("span", { class: "field-label" }, "Período"), el("div", { class: "relatorios__periodo" }, inicio, fim)),
        tecnico && finalidades.length > 1 ? campo("relatorio-finalidade", "Finalidade", finalidade) : null,
        campo("relatorio-formato", "Formato", formato),
        erro,
        gerar,
      );
    }

    const pedidoTecnico = () => ({
      programa_id: estado.programa,
      inicio: estado.inicio,
      fim: estado.fim,
      finalidade: estado.finalidade,
      secoes: [...SECOES],
      evidencias: null,
    });

    // --- Prévia da prestação de contas ----------------------------------------------

    function previaDaPrestacao(pedido, despesas) {
      const erro = el("div", { class: "error-message", role: "alert", hidden: true });
      const programa = nomes.get(pedido.projeto_id) || pedido.projeto_id;
      const orcamento = orcamentoVigente(orcamentos, pedido.projeto_id, hoje);
      // As mesmas despesas do arquivo: aprovadas, do programa, com data dentro do período.
      const doPeriodo = (despesas || [])
        .filter((l) => l.status === "aprovado" && l.projeto_id === pedido.projeto_id && l.data_despesa && l.data_despesa >= pedido.data_inicio && l.data_despesa <= pedido.data_fim)
        .sort((a, b) => a.data_despesa.localeCompare(b.data_despesa));
      const naoConciliadas = doPeriodo.filter((l) => !l.conciliado).length;

      let resumo;
      if (!despesas) {
        resumo = [el("p", { class: "muted" }, "Não foi possível carregar as despesas deste programa. O arquivo pode ser baixado mesmo assim.")];
      } else {
        const quantas = doPeriodo.length === 0
          ? "Nenhuma despesa aprovada neste período."
          : doPeriodo.length === 1 ? "1 despesa aprovada entra no relatório." : `${doPeriodo.length} despesas aprovadas entram no relatório.`;
        const nota = doPeriodo.length === 0
          ? null
          : "O arquivo inclui só despesas aprovadas." +
            (naoConciliadas === 0 ? "" : naoConciliadas === 1 ? " 1 despesa do período ainda não foi conciliada." : ` ${naoConciliadas} despesas do período ainda não foram conciliadas.`);
        resumo = [
          el("p", {}, `Realizado no período: ${formatarMoeda(somarReais(doPeriodo.map((l) => l.valor)))}`),
          el("p", {}, quantas),
          doPeriodo.length
            ? tabela(["Data", "Categoria", "Descrição", "Valor"], doPeriodo.map((l) => [dataBr(l.data_despesa), l.categoria, l.descricao, formatarMoeda(l.valor)]))
            : null,
          nota ? el("p", { class: "muted" }, nota) : null,
        ];
      }

      async function baixar(botao) {
        erro.hidden = true;
        botao.disabled = true;
        try {
          const arquivo = await chamadas.baixarPrestacaoDeContas(papel, pedido);
          chamadas.baixar(nomeDaPrestacao(programa, pedido.data_inicio, pedido.data_fim, pedido.formato), arquivo);
        } catch (e) {
          erro.textContent = motivo(e);
          erro.hidden = false;
        } finally {
          botao.disabled = false;
        }
      }

      return el(
        "div",
        { class: "stack relatorio-previa" },
        el(
          "div",
          {},
          el("h2", {}, `Prestação de contas — ${programa}`),
          el("p", { class: "muted" }, `${dataBr(pedido.data_inicio)} a ${dataBr(pedido.data_fim)} · ${pedido.formato.toUpperCase()}`),
        ),
        el("div", { class: "relatorio-prestacao" }, textoDoOrcamento(orcamento), ...resumo),
        erro,
        acoes({
          secundarias: [{ rotulo: "Voltar", aoClicar: () => desenhar() }],
          principal: { rotulo: "Baixar", aoClicar: (evento) => baixar(evento.currentTarget) },
        }),
      );
    }

    // --- Prévia do técnico ----------------------------------------------------------

    function previa(pedido, r) {
      const erro = el("div", { class: "error-message", role: "alert", hidden: true });
      const externa = r.finalidade === "externa";

      const pendencias = el(
        "div",
        { class: "relatorio-pendencias" },
        el("h2", {}, "Pendências"),
        r.pendencias?.length
          ? el("div", { class: "pilha-justa" }, r.pendencias.map((p) => aviso(`${p.descricao}: ${p.quantidade}`)))
          : el("p", { class: "muted" }, "Nenhuma pendência no período."),
      );

      // Na circulação externa, evidência sem liberação (autorização de imagem) fica
      // desmarcada e bloqueada, e nunca vai no pedido.
      const bloqueada = (e) => externa && !e.liberada_externa;
      const escolhas = (r.evidencias_disponiveis || []).map((e) =>
        el(
          "label",
          { class: "check-row" },
          el("input", { type: "checkbox", name: "evidencia", value: e.id, checked: !bloqueada(e), disabled: bloqueada(e) }),
          el("span", {}, `${dataBr(e.data)} · ${e.turma}${externa && !e.liberada_externa ? " · sem autorização para circulação externa" : ""}`),
        ),
      );
      const evidencias = pedido.secoes.includes("evidencias")
        ? el(
            "div",
            { class: "relatorio-evidencias" },
            el("h2", {}, "Evidências"),
            escolhas.length ? el("div", {}, el("p", { class: "muted" }, "Escolha o que entra no relatório."), escolhas) : el("p", { class: "muted" }, "Nenhuma evidência no período."),
          )
        : null;

      const conteudo = (r.conteudo || []).map((s) =>
        el(
          "div",
          { class: "relatorio-secao" },
          el("h3", {}, s.titulo),
          s.linhas.length ? tabela(s.colunas, s.linhas) : el("p", { class: "muted" }, s.vazio),
          s.nota ? el("p", { class: "muted" }, s.nota) : null,
        ),
      );

      async function exportar(botao) {
        erro.hidden = true;
        const escolhidas = escolhas.length ? escolhas.map((l) => l.querySelector("input")).filter((i) => i.checked && !i.disabled).map((i) => i.value) : null;
        const dados = { ...pedido, evidencias: escolhidas, formato: estado.formato };
        botao.disabled = true;
        try {
          const arquivo = await chamadas.exportarRelatorio(dados);
          chamadas.baixar(nomeDoTecnico(r.programa, r.periodo?.inicio || pedido.inicio, r.periodo?.fim || pedido.fim, estado.formato), arquivo);
          avisar("Relatório exportado.");
          carregarGerados();
        } catch (e) {
          erro.textContent = motivo(e);
          erro.hidden = false;
        } finally {
          botao.disabled = false;
        }
      }

      const botoes = acoes({
        secundarias: [{ rotulo: "Voltar", aoClicar: () => desenhar() }],
        principal: { rotulo: "Exportar", aoClicar: (evento) => exportar(evento.currentTarget) },
      });

      return el(
        "div",
        { class: "stack relatorio-previa" },
        el(
          "div",
          {},
          el("h2", {}, r.titulo),
          el("p", { class: "muted" }, `${r.programa} · ${dataBr(r.periodo?.inicio)} a ${dataBr(r.periodo?.fim)} · ${FINALIDADES[r.finalidade] || r.finalidade} · ${estado.formato.toUpperCase()}`),
        ),
        pendencias,
        evidencias,
        ...conteudo,
        erro,
        botoes,
      );
    }

    // --- Gerados recentemente -------------------------------------------------------

    async function baixarEmissao(e, botao) {
      botao.disabled = true;
      try {
        const formato = e.formato || "pdf";
        const arquivo = await chamadas.exportarRelatorio({
          programa_id: e.programa_id,
          inicio: e.inicio,
          fim: e.fim,
          finalidade: e.finalidade,
          secoes: e.secoes,
          evidencias: e.evidencias ?? null,
          formato,
        });
        chamadas.baixar(nomeDoTecnico(e.programa || nomes.get(e.programa_id), e.inicio, e.fim, formato), arquivo);
        carregarGerados();
      } catch (erro) {
        avisar(motivo(erro));
      } finally {
        botao.disabled = false;
      }
    }

    function linhaDaEmissao(e) {
      const baixar = el("button", { type: "button", class: "link-acao", onclick: () => baixarEmissao(e, baixar) }, "Baixar");
      return el(
        "li",
        { class: "relatorios-gerados__item" },
        el(
          "span",
          {},
          `Relatório técnico · ${e.programa || nomes.get(e.programa_id) || ""}`,
          el("small", {}, `${dataBr(e.inicio)} a ${dataBr(e.fim)} · ${String(e.formato || "pdf").toUpperCase()}`),
        ),
        baixar,
      );
    }

    async function carregarGerados() {
      let lista;
      try {
        const emissoes = await chamadas.listarEmissoes();
        lista = emissoes?.length
          ? el("ul", { class: "relatorios-gerados__lista" }, emissoes.slice(0, 10).map(linhaDaEmissao))
          : el("p", { class: "muted" }, "Nenhum relatório técnico gerado ainda.");
      } catch {
        lista = el("p", { class: "muted" }, "Não foi possível carregar os relatórios gerados.");
      }
      gerados.replaceChildren(
        el("h2", { id: "relatorios-gerados-titulo" }, "Gerados recentemente"),
        lista,
        tipos.length > 1 ? el("p", { class: "muted" }, "A prestação de contas é baixada na hora e não fica nesta lista.") : null,
      );
    }

    function desenhar() {
      corpo.replaceChildren(formulario());
    }

    desenhar();
    carregarGerados();
    return el("div", { class: "stack relatorios" }, el("h1", {}, "Relatórios"), corpo, gerados);
  }
}
