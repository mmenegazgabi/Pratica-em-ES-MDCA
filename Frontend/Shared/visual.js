// Componentes das regras visuais: pequenos blocos que toda tela redesenhada usa.
// Barra só para metas; dinheiro sempre escrito; aviso amarelo a partir de 80% usado;
// uma ação secundária vira botão de contorno, duas ou mais viram o menu "⋯".
import { el } from "../Financeiro/base/dom.js";
import { formatarMoeda } from "../Financeiro/base/formatar.js";
import { icone } from "../Financeiro/base/icones.js";

const LIMITE_AVISO = 80;

/** Barra verde com "N% da meta"; com null, "Sem metas cadastradas" e nenhuma barra. */
export function barraDeMeta(percentual, { rotulo = "da meta" } = {}) {
  if (percentual === null || percentual === undefined) {
    return el("span", { class: "meta-vazia" }, "Sem metas cadastradas");
  }
  const largura = Math.min(100, Math.max(0, Number(percentual)));
  return el(
    "div",
    { class: "meta" },
    el("div", { class: "barra-meta", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(largura) },
      el("div", { class: "barra-meta__preenchimento", style: `width: ${largura}%` })),
    el("span", { class: "meta__texto" }, `${Math.floor(Number(percentual))}% ${rotulo}`),
  );
}

/** Aviso amarelo, sempre escrito. */
export function aviso(texto) {
  return el("p", { class: "aviso-atencao", role: "status" }, texto);
}

/** Dinheiro do orçamento escrito: Restam X de Y / Passou X do orçamento de Y / Sem orçamento vigente. */
export function textoDoOrcamento(orcamento, { podeCriar = false, aoCriar } = {}) {
  if (!orcamento) {
    return el(
      "div",
      { class: "orcamento orcamento--vazio" },
      el("span", {}, "Sem orçamento vigente"),
      podeCriar ? el("button", { type: "button", class: "btn btn--sec btn--pequeno", onclick: () => aoCriar && aoCriar() }, "Criar orçamento") : null,
    );
  }
  const total = formatarMoeda(orcamento.valor_total);
  const saldo = Number(orcamento.saldo);
  const frase = saldo < 0
    ? `Passou ${formatarMoeda(Math.abs(saldo))} do orçamento de ${total}`
    : `Restam ${formatarMoeda(saldo)} de ${total}`;
  const usado = Number(orcamento.percentual_consumido);
  return el(
    "div",
    { class: "orcamento" },
    el("span", { class: "orcamento__texto" }, frase),
    usado >= LIMITE_AVISO ? aviso(`${Math.floor(usado)}% do orçamento já foi usado`) : null,
  );
}

/** Entre os orçamentos do projeto vigentes em `hoje` (AAAA-MM-DD), o de data_inicio mais recente. */
export function orcamentoVigente(orcamentos, projetoId, hoje) {
  const vigentes = orcamentos.filter((o) => o.projeto_id === projetoId && o.data_inicio <= hoje && hoje <= o.data_fim);
  if (!vigentes.length) return null;
  return vigentes.reduce((a, b) => (b.data_inicio > a.data_inicio ? b : a));
}

/** Uma principal (.btn); uma secundária (.btn--sec); duas ou mais, o menu "⋯". */
export function acoes({ principal, secundarias = [] } = {}) {
  const filhos = [];
  if (secundarias.length === 1) {
    const [s] = secundarias;
    filhos.push(el("button", { type: "button", class: "btn btn--sec", onclick: s.aoClicar }, s.rotulo));
  } else if (secundarias.length > 1) {
    filhos.push(menuMais(secundarias));
  }
  if (principal) {
    filhos.push(el("button", { type: "button", class: "btn", onclick: principal.aoClicar }, principal.rotulo));
  }
  return el("div", { class: "acoes" }, ...filhos);
}

function menuMais(itens) {
  const lista = el("div", { class: "menu-mais__lista", role: "menu", hidden: true });
  const gatilho = el("button", { type: "button", class: "btn btn--sec", "aria-haspopup": "menu", "aria-expanded": "false", "aria-label": "Mais ações" }, "⋯");
  const alternar = (aberto) => {
    lista.hidden = !aberto;
    gatilho.setAttribute("aria-expanded", String(aberto));
  };
  gatilho.addEventListener("click", () => alternar(lista.hidden));
  for (const item of itens) {
    lista.append(el("button", { type: "button", role: "menuitem", class: "menu-mais__item", onclick: () => { alternar(false); item.aoClicar(); } }, item.rotulo));
  }
  return el("div", { class: "menu-mais" }, gatilho, lista);
}

/** Ícone do indicador num quadrado; destaque usa o verde do item ativo. */
export function iconeDoIndicador(nome, { destaque = false } = {}) {
  return el("span", { class: destaque ? "icone-indicador icone-indicador--destaque" : "icone-indicador" }, icone(nome));
}
