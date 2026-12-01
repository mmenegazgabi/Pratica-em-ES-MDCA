// Início do Financeiro (jsdom, API simulada): é a tela do voluntário financeiro. Os outros
// papéis têm o Início na Gestão.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM('<!DOCTYPE html><body><span data-contador hidden>0</span><div id="c"></div></body>', { url: "http://localhost/Financeiro/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { mostrar } = await import("../telas/inicio.js");

const resposta = (status, corpo) => ({ ok: status < 400, status, headers: { get: () => "application/json" }, json: async () => corpo, text: async () => JSON.stringify(corpo) });
const container = () => document.getElementById("c");
// Ação principal com as classes de Shared/visual.js: .btn.primary.
const principais = () => [...container().querySelectorAll(".btn.primary")];

const LANCAMENTOS = [
  { id: "l1", valor: 1800, categoria: "Materiais", status: "aprovado", conciliado: false, aprovado_em: "2026-11-20T10:00:00Z" },
  { id: "l2", valor: 92.5, categoria: "Lanche", status: "aprovado", conciliado: false, aprovado_em: "2026-11-21T10:00:00Z" },
  { id: "l3", valor: 30, categoria: "Lanche", status: "pendente", conciliado: false },
];
const ORCAMENTOS = [{ id: "o1", projeto_id: "p1", projeto_nome: "Esporte", valor_total: 10000, saldo: 1500, realizado: 8500, percentual_consumido: 85, data_inicio: "2026-01-01", data_fim: "2026-12-31" }];

function api({ extrato = [{ id: "e1", valor: -1800 }], falhar = false } = {}) {
  const urls = [];
  globalThis.fetch = async (url) => {
    const u = String(url).replace(/^https?:\/\/[^/]+/, "");
    urls.push(u);
    if (falhar) throw new Error("offline");
    if (u.startsWith("/extrato")) return resposta(200, extrato);
    if (u.startsWith("/orcamentos")) return resposta(200, ORCAMENTOS);
    if (u.startsWith("/lancamentos")) return resposta(200, LANCAMENTOS);
    return resposta(200, []);
  };
  return urls;
}

const voluntario = { papel: "voluntario_financeiro", nome: "Lucas Prado" };

test("voluntário: saudação, despesas a conciliar e Conciliar", async () => {
  api();
  await mostrar(container(), { parametros: {}, sessao: voluntario, navegar() {} });
  assert.match(container().querySelector("h1").textContent, /^(Bom dia|Boa tarde|Boa noite), Lucas$/);
  assert.match(container().textContent, /2 despesas a conciliar/);
  assert.deepEqual(principais().map((b) => b.textContent), ["Conciliar"]);
  // O mesmo destino do item Despesas do menu do voluntário.
  assert.equal(principais()[0].getAttribute("href"), "#/conciliacao");
  assert.equal(document.querySelector("[data-contador]").textContent, "2");
});

test("test_voluntario_sem_numeros_de_orcamento", async () => {
  const urls = api();
  await mostrar(container(), { parametros: {}, sessao: voluntario, navegar() {} });
  assert.doesNotMatch(container().textContent, /R\$/);
  assert.equal(container().querySelector(".barra-meta, .aviso-atencao"), null);
  assert.equal(urls.some((u) => u.startsWith("/dashboard")), false);
});

test("voluntário sem extrato importado: Importar extrato", async () => {
  api({ extrato: [] });
  await mostrar(container(), { parametros: {}, sessao: voluntario, navegar() {} });
  assert.match(container().textContent, /Importe o extrato do banco para começar/);
  assert.deepEqual(principais().map((b) => b.textContent), ["Importar extrato"]);
  assert.equal(principais()[0].getAttribute("href"), "#/conciliacao");
});

test("voluntário com tudo conciliado ainda vê o cartão", async () => {
  globalThis.fetch = async (url) => resposta(200, String(url).includes("/extrato") ? [{ id: "e1" }] : []);
  await mostrar(container(), { parametros: {}, sessao: voluntario, navegar() {} });
  assert.match(container().textContent, /Nenhuma despesa a conciliar/);
  assert.deepEqual(principais().map((b) => b.textContent), ["Conciliar"]);
});

test("falha da API mostra mensagem em vez de quebrar", async () => {
  api({ falhar: true });
  await mostrar(container(), { parametros: {}, sessao: voluntario, navegar() {} });
  assert.match(container().querySelector("[role=alert]").textContent, /Não foi possível carregar/);
});

test("coordenação e direção: o Início fica na Gestão", async () => {
  const urls = api();
  await mostrar(container(), { parametros: {}, sessao: { papel: "direcao", nome: "Jane Almeida" }, navegar() {} });
  assert.match(container().querySelector("h1").textContent, /Jane$/);
  assert.deepEqual(principais().map((b) => b.textContent), ["Ir para o Início"]);
  assert.equal(principais()[0].getAttribute("href"), "../Gestao/#/inicio");
  assert.doesNotMatch(container().textContent, /R\$/);
  assert.equal(urls.some((u) => u.startsWith("/dashboard")), false);
});
