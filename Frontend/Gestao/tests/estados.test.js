// carregarNaTela: só a chamada mais recente de um container escreve nele (jsdom).
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><body></body>", { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { carregarNaTela } = await import("../base/estados.js");
const { ErroApi, ERROS } = await import("../base/api.js");

let container;
beforeEach(() => {
  document.body.replaceChildren();
  container = document.createElement("div");
  document.body.append(container);
});

function adiavel() {
  let resolver;
  let rejeitar;
  const promessa = new Promise((res, rej) => ((resolver = res), (rejeitar = rej)));
  return { promessa, resolver, rejeitar };
}
const mostrar = (texto) => (dados) => Object.assign(document.createElement("p"), { textContent: `${texto}:${dados}` });
const esperar = () => new Promise((r) => setTimeout(r, 0));

test("resposta antiga que chega depois não sobrescreve a mais nova", async () => {
  const primeira = adiavel();
  const segunda = adiavel();
  const chamadas = [];
  const a = carregarNaTela(container, () => primeira.promessa, (d) => (chamadas.push("a"), mostrar("a")(d)));
  const b = carregarNaTela(container, () => segunda.promessa, (d) => (chamadas.push("b"), mostrar("b")(d)));
  segunda.resolver("novo");
  await b;
  primeira.resolver("velho");
  await a;
  assert.equal(container.textContent, "b:novo");
  assert.deepEqual(chamadas, ["b"]); // `mostrar` da antiga nem roda
});

test("falha antiga que chega depois não sobrescreve a resposta mais nova", async () => {
  const primeira = adiavel();
  const segunda = adiavel();
  const a = carregarNaTela(container, () => primeira.promessa, mostrar("a"));
  const b = carregarNaTela(container, () => segunda.promessa, mostrar("b"));
  segunda.resolver("novo");
  await b;
  primeira.rejeitar(new ErroApi(ERROS.FALHA));
  await a;
  assert.equal(container.textContent, "b:novo");
});

test("a chamada mais recente continua funcionando, e containers diferentes não se atrapalham", async () => {
  const outro = document.createElement("div");
  document.body.append(outro);
  await Promise.all([carregarNaTela(container, async () => 1, mostrar("x")), carregarNaTela(outro, async () => 2, mostrar("y"))]);
  assert.equal(container.textContent, "x:1");
  assert.equal(outro.textContent, "y:2");
  await esperar();
});
