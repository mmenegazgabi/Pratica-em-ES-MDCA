// Auditoria: a trilha única da plataforma (Gestão, Financeiro, acesso e contas), lida de
// GET /auditoria. Uma tela só para os três módulos, no menu único e no menu da Gestão.
//
// Só leitura: nenhuma ação altera ou apaga um registro (o banco também recusa). A API
// decide o que cada papel vê: Coordenação, Direção e Administração veem tudo; a
// Psicologia vê só os próprios registros (`escopo: "proprios"`); os demais recebem 403.

import * as api from "../base/api.js";
import { carregarNaTela } from "../base/estados.js";
import { el } from "../base/dom.js";
import {
  CHIPS_DE_MODULO,
  PERIODOS,
  filtrarAuditoria,
  filtrosDaApi,
  formatarQuando,
  fraseDoEvento,
  hojeEmBrasilia,
  intervaloDaPagina,
  periodoEscolhido,
  rotuloDoModulo,
  ultimaPagina,
} from "../../Shared/auditoria-dados.js";

const TOM_DO_MODULO = { gestao: "green", financeiro: "blue", plataforma: "amber" };

/** "24/11/2026 16:00" → "24/11 16:00" (o ano não cabe na linha). */
const quandoCurto = (iso) => formatarQuando(iso).replace(/^(\d\d\/\d\d)\/\d{4}/, "$1");

function linha(r) {
  const { frase, detalhe } = fraseDoEvento(r);
  return el(
    "li",
    { class: "auditoria-linha", "data-codigo": r.codigo, "data-modulo": r.modulo },
    el("span", { class: "auditoria-quando" }, quandoCurto(r.quando)),
    el("div", { class: "auditoria-texto" }, el("div", { class: "auditoria-frase" }, frase), detalhe ? el("div", { class: "muted auditoria-detalhe" }, detalhe) : null),
    el("span", { class: `badge ${TOM_DO_MODULO[r.modulo] || ""}`.trim() }, rotuloDoModulo(r.modulo)),
  );
}

/** Lista de uma página da trilha; `busca` filtra só o que já veio. */
export function tabelaDaAuditoria(pagina, busca = "", { irPara = () => {} } = {}) {
  const registros = filtrarAuditoria(pagina.itens || [], busca);
  const aviso =
    pagina.escopo === "proprios"
      ? el("div", { class: "info-box", id: "auditoria-escopo", role: "note" }, el("span", {}, "Você vê só os registros feitos por você."))
      : null;

  if (!pagina.total) {
    return el("div", { class: "stack" }, aviso, el("section", { class: "card" }, el("div", { class: "empty" }, el("h2", {}, "Nenhuma ação registrada"), el("p", {}, "Nada foi registrado com estes filtros."))));
  }
  const lista = registros.length
    ? el("ul", { id: "auditoria-lista", class: "auditoria-lista" }, registros.map(linha))
    : el("div", { class: "empty" }, el("p", {}, "Nenhuma ação desta página corresponde à busca."));

  const anterior = el("button", { type: "button", class: "btn btn--sec", id: "auditoria-anterior", disabled: pagina.pagina <= 1, onclick: () => irPara(pagina.pagina - 1) }, "Anterior");
  const proxima = el(
    "button",
    { type: "button", class: "btn btn--sec", id: "auditoria-proxima", disabled: pagina.pagina >= ultimaPagina(pagina.tamanho, pagina.total), onclick: () => irPara(pagina.pagina + 1) },
    "Próxima",
  );
  return el(
    "div",
    { class: "stack" },
    aviso,
    el(
      "section",
      { class: "card" },
      lista,
      el(
        "div",
        { class: "auditoria-paginas" },
        el("span", { class: "muted", id: "auditoria-intervalo" }, intervaloDaPagina(pagina.pagina, pagina.tamanho, pagina.total)),
        anterior,
        proxima,
      ),
    ),
  );
}

export function mostrarAuditoria(container, { listar = api.listarAuditoria, hoje = hojeEmBrasilia() } = {}) {
  const estado = { modulo: "todos", desde: "", ate: "", pagina: 1 };
  let ultima = null; // última página recebida, para a busca filtrar sem chamar a API

  const chips = CHIPS_DE_MODULO.map(([valor, texto]) =>
    el("button", { type: "button", class: "btn btn--sec auditoria-chip", "data-modulo": valor, "aria-pressed": valor === "todos" ? "true" : "false", onclick: () => escolherModulo(valor) }, texto),
  );
  const periodo = el(
    "select",
    { class: "filter-control", id: "auditoria-periodo", name: "periodo", "aria-label": "Período" },
    PERIODOS.map(([valor, texto]) => el("option", { value: valor }, texto)),
  );
  const desde = el("input", { type: "date", class: "filter-control", id: "auditoria-desde", name: "desde", "aria-label": "De", hidden: true });
  const ate = el("input", { type: "date", class: "filter-control", id: "auditoria-ate", name: "ate", "aria-label": "Até", hidden: true });
  const busca = el("input", { type: "search", class: "filter-control", id: "auditoria-busca", placeholder: "Pessoa, ação ou detalhe", "aria-label": "Buscar nesta página" });
  const aviso = el("p", { class: "error-message", role: "alert", hidden: true });
  const resultado = el("div", { class: "auditoria-resultado", "aria-live": "polite" });

  function desenhar() {
    if (ultima) resultado.replaceChildren(tabelaDaAuditoria(ultima, busca.value, { irPara }));
  }

  function irPara(numero) {
    estado.pagina = numero;
    return carregarNaTela(
      resultado,
      () => listar(filtrosDaApi(estado)),
      (pagina) => {
        ultima = { itens: [], total: 0, pagina: numero, tamanho: filtrosDaApi(estado).tamanho, escopo: "todos", ...pagina };
        return tabelaDaAuditoria(ultima, busca.value, { irPara });
      },
    );
  }

  function consultar() {
    const escolhendo = periodo.value === "datas";
    desde.hidden = ate.hidden = !escolhendo;
    const { desde: de, ate: ateData } = periodoEscolhido(periodo.value, hoje, { desde: desde.value, ate: ate.value });
    if (de && ateData && ateData < de) {
      aviso.textContent = "A data final não pode ser anterior à inicial.";
      aviso.hidden = false;
      return null;
    }
    aviso.hidden = true;
    Object.assign(estado, { desde: de, ate: ateData });
    return irPara(1);
  }

  function escolherModulo(valor) {
    estado.modulo = valor;
    for (const chip of chips) chip.setAttribute("aria-pressed", String(chip.dataset.modulo === valor));
    return consultar();
  }

  periodo.addEventListener("change", consultar);
  desde.addEventListener("change", consultar);
  ate.addEventListener("change", consultar);
  busca.addEventListener("input", desenhar);
  const filtros = el(
    "div",
    { class: "toolbar auditoria-filtros" },
    el("div", { class: "filters" }, busca, el("div", { class: "auditoria-chips", role: "group", "aria-label": "Módulo" }, chips)),
    el("div", { class: "filters" }, periodo, desde, ate),
  );

  container.replaceChildren(el("div", { class: "stack" }, filtros, aviso, resultado));
  return consultar();
}
