// Início do voluntário financeiro e contador de Despesas no menu (sem DOM).
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { contagemDoMenu, resumoDoVoluntario } from "../telas/inicio-dados.js";

const lancamentos = [
  { id: "l1", valor: 180, status: "pendente", conciliado: false },
  { id: "l2", valor: 92.5, status: "pendente", conciliado: false },
  { id: "l3", valor: 45, status: "aprovado", conciliado: false },
  { id: "l4", valor: 30, status: "aprovado", conciliado: true },
  { id: "l5", valor: 20, status: "aprovado", conciliado: false },
  { id: "l6", valor: 10, status: "rejeitado", conciliado: false },
];

describe("resumoDoVoluntario", () => {
  test("conta os aprovados ainda sem conciliação", () => {
    assert.deepEqual(resumoDoVoluntario({ lancamentos, extrato: [{ id: "e1" }] }), { aConciliar: 2, semExtrato: false });
  });

  test("sem nenhuma linha de extrato importada, pede para importar", () => {
    assert.deepEqual(resumoDoVoluntario({ lancamentos, extrato: [] }), { aConciliar: 2, semExtrato: true });
    assert.deepEqual(resumoDoVoluntario({}), { aConciliar: 0, semExtrato: true });
  });
});

describe("contagemDoMenu", () => {
  test("coordenação conta só as despesas aguardando aprovação", () => {
    assert.equal(contagemDoMenu("coordenacao", { lancamentos, orcamentos: [] }), 2);
  });

  test("voluntário financeiro conta os aprovados sem conciliação", () => {
    assert.equal(contagemDoMenu("voluntario_financeiro", { lancamentos }), 2);
  });

  test("outros papéis não têm contador", () => {
    assert.equal(contagemDoMenu("direcao", { lancamentos }), 0);
    assert.equal(contagemDoMenu("educador", { lancamentos }), 0);
  });
});
