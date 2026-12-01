// Menu único no Financeiro (Shared/menu-plataforma.js): a mesma lista de itens por papel
// dos outros módulos; os itens da Gestão levam para ela com o mesmo papel.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { sessaoDeTeste } from "./ajuda-sessao.js";

const dom = new JSDOM('<!DOCTYPE html><body></body>', { url: "http://localhost/Financeiro/#/lancamentos" });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  localStorage: dom.window.localStorage,
  sessionStorage: dom.window.sessionStorage,
});
const { iniciar } = await import("../app.js");
globalThis.fetch = async () => {
  throw new TypeError("Failed to fetch");
};

const esperar = () => new Promise((r) => setTimeout(r, 30));
const itens = (raiz) => [...raiz.querySelectorAll(".lateral__item")];
const rotulos = (raiz) => itens(raiz).map((a) => a.textContent.replace(/\d+$/, ""));
const ativos = (raiz) => itens(raiz).filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent.replace(/\d+$/, ""));

async function abrir(hash) {
  window.location.hash = hash;
  const raiz = document.createElement("div");
  document.body.replaceChildren(raiz);
  iniciar(raiz, { redirecionar: () => {} });
  await esperar();
  return raiz;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

test("coordenação: o menu da plataforma, com Despesas nos Lançamentos de hoje", async () => {
  sessaoDeTeste({ papeis: ["coordenacao"] });
  const raiz = await abrir("#/lancamentos");
  assert.deepEqual(rotulos(raiz), [
    "Início", "Programas", "Pessoas", "Atividades", "Alertas", "Despesas", "Indicadores", "Relatórios", "Auditoria", "Aprendizagem", "Importação e piloto",
  ]);
  const href = (rotulo) => itens(raiz).find((a) => a.textContent.replace(/\d+$/, "") === rotulo).getAttribute("href");
  assert.equal(href("Início"), "../Gestao/#/inicio");
  assert.equal(href("Auditoria"), "../Gestao/#/auditoria");
  assert.equal(href("Despesas"), "#/lancamentos");
  assert.deepEqual(ativos(raiz), ["Despesas"]);
  assert.equal(raiz.querySelectorAll(".lateral__grupo").length, 0);
  assert.ok(itens(raiz).every((a) => a.querySelector("svg.icone")));
});

test("o contador de pendências fica em Despesas, não no Início", async () => {
  sessaoDeTeste({ papeis: ["coordenacao"] });
  const raiz = await abrir("#/lancamentos");
  const selos = [...raiz.querySelectorAll("[data-contador]")];
  assert.equal(selos.length, 1);
  assert.equal(selos[0].closest("a").getAttribute("href"), "#/lancamentos");
});

test("a barra lateral tem a mesma largura nos três módulos", async () => {
  sessaoDeTeste({ papeis: ["voluntario_financeiro"] });
  const raiz = await abrir("#/inicio");
  assert.ok(raiz.querySelector(".lateral").classList.contains("lateral--unica"));
});

test("o papel em uso no Financeiro vale na Gestão", async () => {
  sessaoDeTeste({ papeis: ["coordenacao", "direcao"], papel: "direcao" });
  await abrir("#/inicio");
  assert.equal(localStorage.getItem("mdca.gestao.papel"), "director");
});

test("direção: só itens da Gestão, sem contador", async () => {
  sessaoDeTeste({ papeis: ["direcao"] });
  const raiz = await abrir("#/inicio");
  assert.deepEqual(rotulos(raiz), ["Início", "Atividades", "Indicadores", "Relatórios", "Auditoria", "Aprendizagem"]);
  assert.ok(itens(raiz).every((a) => a.getAttribute("href").startsWith("../Gestao/#/")));
  assert.equal(raiz.querySelector("[data-contador]"), null);
});

test("voluntário financeiro: Início do Financeiro e Despesas na Conciliação, até a Task 9", async () => {
  sessaoDeTeste({ papeis: ["voluntario_financeiro"] });
  const raiz = await abrir("#/conciliacao");
  assert.deepEqual(
    itens(raiz).map((a) => [a.textContent.replace(/\d+$/, ""), a.getAttribute("href")]),
    [["Início", "#/inicio"], ["Despesas", "#/conciliacao"]],
  );
  assert.deepEqual(ativos(raiz), ["Despesas"]);
  assert.equal(localStorage.getItem("mdca.gestao.papel"), null);
});

test("embaixo do logo não aparece o nome do módulo", async () => {
  sessaoDeTeste({ papeis: ["coordenacao"] });
  const raiz = await abrir("#/lancamentos");
  assert.equal(raiz.querySelector(".lateral__marca span"), null);
  assert.ok(raiz.querySelector(".lateral__marca svg.logo"));
});
