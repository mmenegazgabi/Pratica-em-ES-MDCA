import test from "node:test";
import assert from "node:assert/strict";
import { lerRota, rotaPermitida } from "../base/rotas.js";

test("vazio e #/ levam ao início", () => {
  assert.deepEqual(lerRota(""), { tela: "inicio", parametros: {} });
  assert.deepEqual(lerRota("#/"), { tela: "inicio", parametros: {} });
  assert.deepEqual(lerRota("#/inicio"), { tela: "inicio", parametros: {} });
});

test("lançamentos lê os filtros da consulta", () => {
  assert.deepEqual(lerRota("#/lancamentos?status=aprovado&orcamento=o1"), {
    tela: "lancamentos",
    parametros: { status: "aprovado", orcamento: "o1" },
  });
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

test("direção não abre lançamentos; projetos e painel não são mais telas do Financeiro", () => {
  assert.equal(rotaPermitida("lancamentos", "direcao"), false);
  for (const papel of ["coordenacao", "direcao", "voluntario_financeiro", "educador"]) {
    for (const tela of ["projetos", "projeto", "painel", "programas"]) assert.equal(rotaPermitida(tela, papel), false, `${tela} ${papel}`);
  }
  assert.equal(rotaPermitida("lancamentos", "voluntario_financeiro"), true);
  assert.equal(rotaPermitida("inicio", "educador"), false);
  assert.equal(rotaPermitida("papel", "educador"), true);
});

test("telas novas: conciliação, relatórios e auditoria por papel", () => {
  assert.deepEqual(lerRota("#/relatorios?orcamento=o1"), { tela: "relatorios", parametros: { orcamento: "o1" } });
  assert.equal(lerRota("#/conciliacao").tela, "conciliacao");
  assert.equal(lerRota("#/auditoria").tela, "auditoria");
  assert.equal(lerRota("#/acessos").tela, "inicio");
  assert.equal(rotaPermitida("conciliacao", "voluntario_financeiro"), true);
  assert.equal(rotaPermitida("conciliacao", "coordenacao"), false);
  assert.equal(rotaPermitida("relatorios", "direcao"), true);
  assert.equal(rotaPermitida("relatorios", "voluntario_financeiro"), false);
  // A Auditoria saiu do Financeiro: é uma tela só, na Gestão (o app leva #/auditoria para lá).
  assert.equal(rotaPermitida("auditoria", "coordenacao"), false);
  assert.equal(rotaPermitida("auditoria", "voluntario_financeiro"), false);
});
