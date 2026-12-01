// Painel de indicadores (T-73 · US-10), ligado à API da T-72.
//
// Tela de consulta: o mês com setas, quatro totais e um cartão por programa, tudo da
// mesma resposta. A tela não calcula nada; só mostra os números da API, que são os
// mesmos da Visão geral e do relatório técnico.
//
// Período em aberto (o mês inclui hoje ou o futuro): a tela avisa que os números ainda
// podem mudar. A resposta só traz números agregados, sem nome de pessoa.

import * as api from "../base/api.js";
import { carregarNaTela } from "../base/estados.js";
import { el } from "../base/dom.js";
import { iconeDoIndicador } from "../../Shared/visual.js";

const API_PADRAO = { obterIndicadores: api.obterIndicadores };

const dataBr = (iso) => String(iso).split("-").reverse().join("/");
const numero = (valor) => Number(valor).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const porcento = (valor) => (valor === null || valor === undefined ? "—" : `${numero(valor)}%`);
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "AAAA-MM" do mês de hoje (hora local). */
export function mesAtual(hoje = new Date()) {
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
}

/** "setembro de 2026" para "2026-09-01". */
export function mesDescrito(iso) {
  const [ano, mes] = String(iso).split("-");
  return `${MESES[Number(mes) - 1]} de ${ano}`;
}

export function avisoDoPeriodo({ inicio, fim, fechado }) {
  const texto = fechado
    ? `Período fechado: ${dataBr(inicio)} a ${dataBr(fim)}.`
    : `Período em aberto (${dataBr(inicio)} a ${dataBr(fim)}): os números ainda podem mudar com as próximas chamadas.`;
  return el("p", { class: `indicadores-periodo${fechado ? "" : " em-aberto"}`, role: "note" }, texto);
}

const TOTAIS = [
  ["perfil", (t) => numero(t.pessoas_acompanhadas), "pessoas acompanhadas"],
  ["calendario", (t) => numero(t.encontros_realizados), "encontros realizados"],
  ["auditoria", (t) => porcento(t.frequencia), "de frequência"],
  ["relogio", (t) => `${numero(t.horas_de_atividades)} h`, "de atividades"],
];
const POR_PROGRAMA = [
  ["perfil", (n) => numero(n.pessoas_acompanhadas), "pessoas"],
  ["calendario", (n) => numero(n.encontros_realizados), "encontros"],
  ["auditoria", (n) => porcento(n.frequencia), "frequência"],
  ["relogio", (n) => `${numero(n.horas_de_atividades)} h`, "atividades"],
];

const totais = (t) =>
  el(
    "div",
    { class: "indicadores-totais" },
    TOTAIS.map(([icone, valor, rotulo]) =>
      el("div", { class: "indicador-total" }, iconeDoIndicador(icone, { destaque: true }), el("strong", {}, valor(t)), el("span", {}, rotulo)),
    ),
  );

const cartaoDoPrograma = ({ nome, numeros }) =>
  el(
    "div",
    { class: "indicador-programa" },
    el("strong", { class: "indicador-programa__nome" }, nome),
    el(
      "div",
      { class: "indicador-programa__numeros" },
      POR_PROGRAMA.map(([icone, valor, rotulo]) =>
        el("div", {}, iconeDoIndicador(icone), el("span", {}, el("b", {}, valor(numeros)), el("small", {}, rotulo))),
      ),
    ),
  );

export function painel(resposta) {
  const { periodo, programas } = resposta;
  if (!programas.length) {
    return el(
      "div",
      { class: "stack" },
      avisoDoPeriodo(periodo),
      el("div", { class: "empty" }, el("h2", {}, "Nenhum programa no seu recorte"), el("p", {}, "Os indicadores aparecem para os programas em que você tem vínculo ativo.")),
    );
  }
  return el(
    "div",
    { class: "stack" },
    avisoDoPeriodo(periodo),
    totais(resposta.totais),
    el("h2", {}, "Por programa"),
    el("div", { class: "stack" }, programas.map(cartaoDoPrograma)),
    el("p", { class: "muted texto-12", role: "note" }, "Esta visão usa só números agregados, sem identificar as pessoas atendidas."),
  );
}

/** "AAAA-MM" deslocado em `passo` meses. */
export function mesVizinho(mes, passo) {
  const [ano, m] = mes.split("-").map(Number);
  const indice = ano * 12 + (m - 1) + passo;
  return `${Math.floor(indice / 12)}-${String((indice % 12) + 1).padStart(2, "0")}`;
}

export function mostrarIndicadores(container, { hoje = new Date(), ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const limite = mesAtual(hoje);
  let mes = limite;
  const rotuloDoMes = el("b", { "aria-live": "polite" });
  const resultado = el("div", { class: "indicadores-resultado" });

  function consultar() {
    const descrito = mesDescrito(`${mes}-01`);
    rotuloDoMes.textContent = descrito[0].toUpperCase() + descrito.slice(1);
    proximo.disabled = mes >= limite;
    // Cada consulta escreve no seu próprio bloco; o bloco antigo sai da tela e a resposta
    // atrasada (ou o erro tardio) não sobrescreve o mês mais novo.
    const bloco = el("div", {});
    resultado.replaceChildren(bloco);
    carregarNaTela(bloco, () => chamadas.obterIndicadores({ programaId: "", inicio: `${mes}-01` }), painel);
  }
  const seta = (rotulo, simbolo, passo) =>
    el("button", { type: "button", class: "indicadores-seta", "aria-label": rotulo, onclick: () => { mes = mesVizinho(mes, passo); consultar(); } }, simbolo);
  const proximo = seta("Próximo mês", "›", 1);

  const topo = el(
    "div",
    { class: "indicadores-topo" },
    el("h1", { tabindex: "-1" }, "Indicadores"),
    el("div", { class: "indicadores-mes" }, seta("Mês anterior", "‹", -1), rotuloDoMes, proximo),
  );
  const tela = el("div", { class: "stack" }, topo, resultado);
  container.replaceChildren(tela);
  consultar();
  return tela;
}
