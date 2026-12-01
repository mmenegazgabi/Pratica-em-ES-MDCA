// Componentes das regras visuais: pequenos blocos que toda tela redesenhada usa.
// Barra só para metas; dinheiro sempre escrito; aviso amarelo a partir de 80% usado;
// uma ação secundária vira botão de contorno, duas ou mais viram o menu "⋯".
import { el } from "../Financeiro/base/dom.js";
import { formatarMoeda } from "../Financeiro/base/formatar.js";
import { icone } from "../Financeiro/base/icones.js";

const LIMITE_AVISO = 80;

/** "Bom dia" até 11h59, "Boa tarde" até 17h59, "Boa noite" depois. */
export function saudacao(hora) {
  if (hora < 12) return "Bom dia";
  return hora < 18 ? "Boa tarde" : "Boa noite";
}

/** Barra verde com "N% da meta"; com null, "Sem metas cadastradas" e nenhuma barra. */
export function barraDeMeta(percentual, { rotulo = "da meta" } = {}) {
  if (percentual === null || percentual === undefined || !Number.isFinite(Number(percentual))) {
    return el("span", { class: "meta-vazia" }, "Sem metas cadastradas");
  }
  const largura = Math.min(100, Math.max(0, Number(percentual)));
  return el(
    "div",
    { class: "meta" },
    el("div", { class: "barra-meta", role: "progressbar", "aria-label": `${Math.floor(Number(percentual))}% ${rotulo}`, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(largura) },
      el("div", { class: "barra-meta__preenchimento", style: `width: ${largura}%` })),
    el("span", { class: "meta__texto" }, `${Math.floor(Number(percentual))}% ${rotulo}`),
  );
}

/** Aviso amarelo, sempre escrito. */
export function aviso(texto) {
  return el("p", { class: "aviso-atencao", role: "status" }, texto);
}

/**
 * Dinheiro do orçamento escrito: Restam X de Y / Passou X do orçamento de Y / Sem orçamento vigente.
 * semAviso: sem o aviso amarelo de 80% (Início da Direção, que vê os números sem alertas).
 */
export function textoDoOrcamento(orcamento, { podeCriar = false, aoCriar, semAviso = false } = {}) {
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
    !semAviso && usado >= LIMITE_AVISO ? aviso(`${Math.floor(usado)}% do orçamento já foi usado`) : null,
  );
}

const dia = (data) => String(data).slice(0, 10);

/** Entre os orçamentos do projeto vigentes em `hoje` (AAAA-MM-DD), o de data_inicio mais recente. */
export function orcamentoVigente(orcamentos, projetoId, hoje) {
  const vigentes = orcamentos.filter((o) => o.projeto_id === projetoId && dia(o.data_inicio) <= dia(hoje) && dia(hoje) <= dia(o.data_fim));
  if (!vigentes.length) return null;
  return vigentes.reduce((a, b) => (dia(b.data_inicio) > dia(a.data_inicio) ? b : a));
}

/**
 * Uma principal (.btn.primary, verde cheio); uma secundária (.btn.btn--sec, contorno);
 * duas ou mais, o menu "⋯". As mesmas classes valem na Gestão e no Financeiro.
 */
export function acoes({ principal, secundarias = [] } = {}) {
  const filhos = [];
  if (secundarias.length === 1) {
    const [s] = secundarias;
    filhos.push(el("button", { type: "button", class: "btn btn--sec", onclick: s.aoClicar }, s.rotulo));
  } else if (secundarias.length > 1) {
    filhos.push(menuMais(secundarias));
  }
  if (principal) {
    filhos.push(el("button", { type: "button", class: "btn primary", onclick: principal.aoClicar }, principal.rotulo));
  }
  return el("div", { class: "acoes" }, ...filhos);
}

let fecharAberto = null; // só um menu "⋯" aberto por vez

// Disclosure simples: botão com aria-expanded e uma lista de botões. Os ouvintes do
// documento só existem enquanto o menu está aberto.
function menuMais(itens) {
  const lista = el("div", { class: "menu-mais__lista", hidden: true });
  const gatilho = el("button", { type: "button", class: "btn btn--sec", "aria-expanded": "false", "aria-label": "Mais ações" }, "⋯");
  const caixa = el("div", { class: "menu-mais" }, gatilho, lista);

  const aoClicarFora = (e) => { if (!caixa.contains(e.target)) fechar(); };
  const aoTeclar = (e) => { if (e.key === "Escape") { fechar(); gatilho.focus(); } };
  function fechar() {
    lista.hidden = true;
    gatilho.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", aoClicarFora);
    document.removeEventListener("keydown", aoTeclar);
    if (fecharAberto === fechar) fecharAberto = null;
  }
  function abrir() {
    if (fecharAberto) fecharAberto();
    lista.hidden = false;
    gatilho.setAttribute("aria-expanded", "true");
    document.addEventListener("click", aoClicarFora);
    document.addEventListener("keydown", aoTeclar);
    fecharAberto = fechar;
  }
  gatilho.addEventListener("click", (e) => {
    e.stopPropagation();
    if (lista.hidden) abrir(); else fechar();
  });
  for (const item of itens) {
    lista.append(el("button", { type: "button", class: "menu-mais__item", onclick: () => { fechar(); item.aoClicar(); } }, item.rotulo));
  }
  return caixa;
}

/** Ícone do indicador num quadrado; destaque usa o verde do item ativo. */
export function iconeDoIndicador(nome, { destaque = false } = {}) {
  return el("span", { class: destaque ? "icone-indicador icone-indicador--destaque" : "icone-indicador" }, icone(nome));
}
