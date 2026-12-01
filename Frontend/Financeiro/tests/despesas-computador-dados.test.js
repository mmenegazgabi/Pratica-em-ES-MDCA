// Despesas (computador): regras sem DOM. (despesas-dados.test.js é do app do celular.)
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  diasSemConciliar,
  filtroDaLista,
  itensDoExtratoComMesmoValor,
  linhaDoHistorico,
  mensagemDaImportacao,
  opcoesDoSeletor,
  ordenarDespesas,
  precisaDestaque,
  statusDoSeletor,
  validarMotivo,
  valorDoExtrato,
} from "../telas/despesas-dados.js";

const AGORA = new Date("2026-11-30T15:00:00Z");
const haDias = (n) => new Date(AGORA.getTime() - n * 86400000).toISOString();
const aprovada = (extra) => ({ id: "l1", status: "aprovado", conciliado: false, valor: 340, aprovado_em: haDias(8), ...extra });

describe("dias sem conciliar e o destaque de +7 dias", () => {
  test("conta os dias desde a aprovação", () => {
    assert.equal(diasSemConciliar(haDias(8), AGORA), 8);
    assert.equal(diasSemConciliar(haDias(0), AGORA), 0);
    assert.equal(diasSemConciliar(null, AGORA), 0);
  });

  test("test_tag_7_dias: aprovada há 8 dias tem destaque; há 6 (ou 7) não", () => {
    assert.equal(precisaDestaque(aprovada(), AGORA), true);
    assert.equal(precisaDestaque(aprovada({ aprovado_em: haDias(6) }), AGORA), false);
    assert.equal(precisaDestaque(aprovada({ aprovado_em: haDias(7) }), AGORA), false);
  });

  test("conciliada, pendente ou sem data de aprovação não tem destaque", () => {
    assert.equal(precisaDestaque(aprovada({ conciliado: true }), AGORA), false);
    assert.equal(precisaDestaque(aprovada({ status: "pendente" }), AGORA), false);
    assert.equal(precisaDestaque(aprovada({ aprovado_em: null }), AGORA), false);
  });
});

describe("itens do extrato com o mesmo valor", () => {
  // No extrato do banco, a saída vem negativa; a despesa é sempre positiva.
  const extrato = [
    { id: "e1", valor: -340, descricao: "DEB LOJA ESPORTES", conciliado_com: null },
    { id: "e2", valor: -86, descricao: "PADARIA", conciliado_com: null },
    { id: "e3", valor: -340, descricao: "OUTRA LOJA", conciliado_com: "l9" },
    { id: "e4", valor: -0.3, descricao: "TARIFA", conciliado_com: null },
  ];

  test("compara em centavos, sem o sinal, e ignora os já conciliados", () => {
    assert.deepEqual(itensDoExtratoComMesmoValor(aprovada(), extrato).map((i) => i.id), ["e1"]);
    assert.deepEqual(itensDoExtratoComMesmoValor(aprovada({ valor: 0.1 + 0.2 }), extrato).map((i) => i.id), ["e4"]);
    assert.deepEqual(itensDoExtratoComMesmoValor(aprovada({ valor: 12 }), extrato), []);
    assert.deepEqual(itensDoExtratoComMesmoValor(null, extrato), []);
  });
});

describe("seletor de cada papel", () => {
  test("coordenação abre em Aguardando aprovação", () => {
    assert.deepEqual(opcoesDoSeletor("coordenacao").map((o) => o.rotulo), ["Aguardando aprovação", "Aprovadas", "Rejeitadas", "Todas"]);
    assert.equal(statusDoSeletor("coordenacao", undefined), "pendente");
    assert.equal(statusDoSeletor("coordenacao", "rejeitado"), "rejeitado");
    assert.equal(statusDoSeletor("coordenacao", "a_conciliar"), "pendente");
  });

  test("voluntário abre em A conciliar", () => {
    assert.deepEqual(opcoesDoSeletor("voluntario_financeiro").map((o) => o.rotulo), ["A conciliar", "Conciliadas", "Todas"]);
    assert.equal(statusDoSeletor("voluntario_financeiro", undefined), "a_conciliar");
    assert.equal(statusDoSeletor("voluntario_financeiro", "pendente"), "a_conciliar");
  });

  test("filtro pedido à API", () => {
    assert.deepEqual(filtroDaLista("coordenacao", "pendente"), { status: "pendente" });
    assert.deepEqual(filtroDaLista("coordenacao", "todos"), {});
    assert.deepEqual(filtroDaLista("voluntario_financeiro", "a_conciliar"), { status: "aprovado", conciliado: false });
    assert.deepEqual(filtroDaLista("voluntario_financeiro", "conciliado"), { status: "aprovado", conciliado: true });
    assert.deepEqual(filtroDaLista("voluntario_financeiro", "todos"), { status: "aprovado" });
  });
});

describe("ordem da lista", () => {
  const l = [
    { id: "a", criado_em: "2026-10-01T10:00:00Z", aprovado_em: "2026-10-05T10:00:00Z" },
    { id: "b", criado_em: "2026-10-03T10:00:00Z", aprovado_em: "2026-10-04T10:00:00Z" },
    { id: "c", criado_em: "2026-10-02T10:00:00Z", aprovado_em: "2026-10-06T10:00:00Z" },
  ];
  test("aguardando aprovação: quem espera há mais tempo primeiro", () => {
    assert.deepEqual(ordenarDespesas(l, "pendente").map((x) => x.id), ["a", "c", "b"]);
  });
  test("a conciliar: aprovadas há mais tempo primeiro", () => {
    assert.deepEqual(ordenarDespesas(l, "a_conciliar").map((x) => x.id), ["b", "a", "c"]);
  });
  test("demais: mais novas primeiro, sem alterar a entrada", () => {
    assert.deepEqual(ordenarDespesas(l, "todos").map((x) => x.id), ["b", "c", "a"]);
    assert.equal(l[0].id, "a");
  });
});

describe("histórico", () => {
  test("DD/MM · quem fez o quê", () => {
    assert.equal(linhaDoHistorico({ quando: "2026-11-12T13:00:00Z", quem: "Marcos", acao: "criar_lancamento" }), "12/11 · Marcos lançou");
    assert.equal(linhaDoHistorico({ quando: "2026-11-13T13:00:00Z", quem: "Luana", acao: "aprovar_lancamento" }), "13/11 · Luana aprovou");
    assert.equal(linhaDoHistorico({ quando: "2026-11-13T13:00:00Z", quem: "Luana", acao: "rejeitar_lancamento" }), "13/11 · Luana rejeitou");
    assert.equal(linhaDoHistorico({ quando: "2026-11-14T13:00:00Z", quem: "Marcos", acao: "reenviar_lancamento" }), "14/11 · Marcos reenviou");
    assert.equal(linhaDoHistorico({ quando: "2026-11-20T13:00:00Z", quem: "Lucas", acao: "conciliar_lancamento" }), "20/11 · Lucas conciliou");
  });
});

describe("reaproveitado da Conciliação e dos Lançamentos", () => {
  test("valor do extrato: saída com sinal de menos, entrada com mais", () => {
    assert.match(valorDoExtrato(-180), /^−R\$\s180,00$/);
    assert.match(valorDoExtrato(50), /^\+R\$\s50,00$/);
  });

  test("mensagem da importação no singular e no plural", () => {
    assert.equal(mensagemDaImportacao({ importados: 3, ignorados_repetidos: 2 }), "3 itens importados, 2 repetidos ignorados.");
    assert.equal(mensagemDaImportacao({ importados: 1, ignorados_repetidos: 1 }), "1 item importado, 1 repetido ignorado.");
  });

  test("motivo da rejeição: obrigatório e com no máximo 500 caracteres", () => {
    assert.equal(validarMotivo("   "), "Informe o motivo da rejeição.");
    assert.equal(validarMotivo("a".repeat(501)), "Use no máximo 500 caracteres.");
    assert.equal(validarMotivo("Foto ilegível"), null);
  });
});
