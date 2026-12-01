import test from "node:test";
import assert from "node:assert/strict";
import { lerRota, rotaPermitida } from "../base/rotas.js";

test("vazio e #/ levam ao início", () => {
  assert.deepEqual(lerRota(""), { tela: "inicio", parametros: {} });
  assert.deepEqual(lerRota("#/"), { tela: "inicio", parametros: {} });
  assert.deepEqual(lerRota("#/inicio"), { tela: "inicio", parametros: {} });
});

test("despesas lê os filtros da consulta", () => {
  assert.deepEqual(lerRota("#/despesas?status=aprovado&abrir=l1"), { tela: "despesas", parametros: { status: "aprovado", abrir: "l1" } });
});

test("Lançamentos e Conciliação viraram Despesas: o endereço antigo é trocado, com o status e a despesa aberta", () => {
  assert.deepEqual(lerRota("#/lancamentos?status=aprovado&orcamento=o1&abrir=l1"), {
    tela: "despesas",
    parametros: { status: "aprovado", abrir: "l1" },
    endereco: "#/despesas?status=aprovado&abrir=l1",
  });
  assert.deepEqual(lerRota("#/lancamentos"), { tela: "despesas", parametros: {}, endereco: "#/despesas" });
  assert.deepEqual(lerRota("#/conciliacao"), { tela: "despesas", parametros: {}, endereco: "#/despesas" });
});

test("projetos, projeto e painel viram Programas (na Gestão)", () => {
  for (const hash of ["#/projetos", "#/projetos/o1", "#/painel?inicio=2026-03-01&situacao=ativo"]) {
    assert.deepEqual(lerRota(hash), { tela: "programas", parametros: {} }, hash);
  }
});

test("escolha de papel e rota desconhecida", () => {
  assert.equal(lerRota("#/papel").tela, "papel");
  assert.equal(lerRota("#/entrar").tela, "inicio");
  assert.deepEqual(lerRota("#/qualquer-coisa"), { tela: "inicio", parametros: {} });
});

test("Despesas só para a Coordenação e o voluntário; projetos e painel não são mais telas do Financeiro", () => {
  assert.equal(rotaPermitida("despesas", "coordenacao"), true);
  assert.equal(rotaPermitida("despesas", "voluntario_financeiro"), true);
  assert.equal(rotaPermitida("despesas", "direcao"), false);
  assert.equal(rotaPermitida("despesas", "educador"), false);
  for (const papel of ["coordenacao", "direcao", "voluntario_financeiro", "educador"]) {
    for (const tela of ["projetos", "projeto", "painel", "programas", "lancamentos", "conciliacao", "relatorios", "auditoria"]) {
      assert.equal(rotaPermitida(tela, papel), false, `${tela} ${papel}`);
    }
  }
  assert.equal(rotaPermitida("inicio", "direcao"), true);
  assert.equal(rotaPermitida("inicio", "educador"), false);
  assert.equal(rotaPermitida("papel", "educador"), true);
});

test("relatórios e auditoria são lidos para levar os links antigos à Gestão", () => {
  assert.deepEqual(lerRota("#/relatorios?orcamento=o1"), { tela: "relatorios", parametros: {} });
  assert.equal(lerRota("#/auditoria").tela, "auditoria");
  assert.equal(lerRota("#/acessos").tela, "inicio");
});
