// Redesign Financeiro · celular — como a tela "Minhas despesas" agrupa os dados.

import { test } from "node:test";
import assert from "node:assert/strict";

import { ordenarDespesas, nomeDoProjeto, quandoFoiTirada, rotuloDoStatus, ultimoProjetoUsado } from "../lancamento/despesas-dados.js";

function lancamento(id, status, criado_em, extra = {}) {
  return { id, status, criado_em, orcamento_id: `orc-${id}`, valor: 10, ...extra };
}

test("ordenarDespesas: ajuste, a completar, em análise, aprovada; dentro de cada, da mais nova para a mais antiga", () => {
  const lancamentos = [
    lancamento("a", "pendente", "2026-10-20T10:00:00Z"),
    lancamento("b", "rejeitado", "2026-10-21T10:00:00Z"),
    lancamento("c", "aprovado", "2026-10-22T10:00:00Z"),
    lancamento("d", "rejeitado", "2026-10-23T10:00:00Z"),
  ];
  const rascunhos = [
    { id: "r1", criado_em: "2026-10-01T10:00:00Z" },
    { id: "r2", criado_em: "2026-10-02T10:00:00Z" },
  ];

  const lista = ordenarDespesas(lancamentos, rascunhos);

  assert.deepEqual(lista.map((x) => [x.tipo, x.situacao, x.item.id]), [
    ["lancamento", "Precisa de ajuste", "d"],
    ["lancamento", "Precisa de ajuste", "b"],
    ["rascunho", "A completar", "r2"],
    ["rascunho", "A completar", "r1"],
    ["lancamento", "Em análise", "a"],
    ["lancamento", "Aprovada", "c"],
  ]);
});

test("ordenarDespesas aceita listas vazias", () => {
  assert.deepEqual(ordenarDespesas(null, undefined), []);
});

test("ultimoProjetoUsado pega o orçamento da despesa mais recente; lista vazia → null", () => {
  const lancamentos = [
    lancamento("a", "aprovado", "2026-10-20T10:00:00Z", { orcamento_id: "orc-leitura" }),
    lancamento("b", "pendente", "2026-10-25T10:00:00Z", { orcamento_id: "orc-esporte" }),
    lancamento("c", "rejeitado", "2026-10-22T10:00:00Z", { orcamento_id: "orc-arte" }),
  ];
  assert.equal(ultimoProjetoUsado(lancamentos), "orc-esporte");
  assert.equal(ultimoProjetoUsado([]), null);
});

test("status aparece no tom do educador", () => {
  assert.deepEqual(rotuloDoStatus("pendente"), { texto: "Em análise", classe: "etiqueta--pendente" });
  assert.deepEqual(rotuloDoStatus("aprovado"), { texto: "Aprovada", classe: "etiqueta--aprovado" });
  assert.deepEqual(rotuloDoStatus("rejeitado"), { texto: "Rejeitada", classe: "etiqueta--rejeitado" });
});

test("nome do projeto vem do orçamento; sem nome, usa o projeto_id", () => {
  const orcamentos = [
    { id: "o1", projeto_id: "p1", projeto_nome: "Leitura" },
    { id: "o2", projeto_id: "p2", projeto_nome: null },
  ];
  assert.equal(nomeDoProjeto("o1", orcamentos), "Leitura");
  assert.equal(nomeDoProjeto("o2", orcamentos), "p2");
  assert.equal(nomeDoProjeto("o3", orcamentos, "p3"), "p3");
});

test("horário da foto: 'Hoje, 10:42' no dia, senão a data curta", () => {
  const agora = new Date(2026, 9, 27, 15, 0);
  assert.equal(quandoFoiTirada(new Date(2026, 9, 27, 10, 42).toISOString(), agora), "Hoje, 10:42");
  assert.equal(quandoFoiTirada(new Date(2026, 9, 26, 9, 5).toISOString(), agora), "26/10, 09:05");
});
