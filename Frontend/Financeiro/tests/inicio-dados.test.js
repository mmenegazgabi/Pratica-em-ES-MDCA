// Início · "O que precisa de você": pendências por papel (sem DOM).
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { contagemDoMenu, montarPendencias, painelDaDirecao } from "../telas/inicio-dados.js";

const AGORA = new Date("2026-10-27T15:00:00Z");

const orcamentos = [
  { id: "o1", projeto_id: "p1", projeto_nome: "Esporte", valor_total: 10000, saldo: 1500, realizado: 8500, percentual_consumido: 85, nivel_alerta: "atencao", data_fim: "2026-12-31" },
  { id: "o2", projeto_id: "p2", projeto_nome: "Leitura", valor_total: 10000, saldo: 3800, realizado: 6200, percentual_consumido: 62, nivel_alerta: "normal", data_fim: "2026-12-31" },
  { id: "o3", projeto_id: "p3", projeto_nome: "Música", valor_total: 1000, saldo: -50, realizado: 1050, percentual_consumido: 105, nivel_alerta: "estourado", data_fim: "2026-11-30" },
];

const lancamentos = [
  { id: "l1", orcamento_id: "o2", projeto_id: "p2", valor: 180, categoria: "Materiais", autor_id: "marcos-vieira", status: "pendente", conciliado: false, criado_em: "2026-10-26T12:00:00Z" },
  { id: "l2", orcamento_id: "o1", projeto_id: "p1", valor: 92.5, categoria: "Alimentação", status: "pendente", conciliado: false, criado_em: "2026-10-27T10:00:00Z" },
  { id: "l3", orcamento_id: "o2", projeto_id: "p2", valor: 45, categoria: "Transporte", status: "aprovado", conciliado: false, criado_em: "2026-10-10T10:00:00Z", aprovado_em: "2026-10-19T10:00:00Z" },
  { id: "l4", orcamento_id: "o1", projeto_id: "p1", valor: 30, categoria: "Materiais", status: "aprovado", conciliado: true, criado_em: "2026-10-01T10:00:00Z", aprovado_em: "2026-10-02T10:00:00Z" },
  { id: "l5", orcamento_id: "o1", projeto_id: "p1", valor: 20, categoria: "Materiais", status: "aprovado", conciliado: false, criado_em: "2026-10-25T10:00:00Z", aprovado_em: "2026-10-25T12:00:00Z" },
];

const dados = { lancamentos, orcamentos };

describe("montarPendencias", () => {
  test("coordenação: aprovações pendentes (mais antigas primeiro) e alertas", () => {
    const r = montarPendencias("coordenacao", dados, AGORA);
    assert.deepEqual(r.secoes.map((s) => s.titulo), ["Despesas aguardando aprovação", "Alertas de orçamento"]);
    const [aprov, alertas] = r.secoes;
    assert.equal(aprov.itens.length, 2);
    assert.equal(aprov.itens[0].rotulo, "Materiais · Marcos Vieira");
    assert.equal(aprov.itens[1].rotulo, "Alimentação");
    assert.equal(aprov.itens[0].detalhe, "Projeto Leitura · enviada há 1 dia");
    assert.equal(aprov.itens[0].valor, 180);
    assert.deepEqual(aprov.itens[0].acao, { rotulo: "Analisar", rota: "#/lancamentos?status=pendente&abrir=l1" });
    assert.equal(aprov.itens[1].detalhe, "Projeto Esporte · enviada hoje");
    assert.equal(alertas.itens.length, 2);
    assert.equal(alertas.itens[0].rotulo, "Esporte passou de 80% do orçamento");
    assert.match(alertas.itens[0].detalhe, /^Restam R\$\s1\.500,00 até 31\/12\/2026$/);
    assert.equal(alertas.itens[0].nivel, "atencao");
    assert.equal(alertas.itens[0].valor, 85);
    assert.deepEqual(alertas.itens[0].acao, { rotulo: "Ver projeto", rota: "#/projetos/o1" });
    assert.equal(alertas.itens[1].rotulo, "Música estourou o orçamento");
    assert.equal(alertas.itens[1].nivel, "estourado");
    assert.equal(r.total, 4);
  });

  test("direção: alertas de orçamento e nenhuma prestação quando nada termina em 30 dias", () => {
    const r = montarPendencias("direcao", dados, AGORA);
    assert.deepEqual(r.secoes.map((s) => s.titulo), ["Alertas de orçamento"]);
    assert.equal(r.total, 2);
  });

  test("direção: prestações de contas de orçamentos que terminaram ou terminam em até 30 dias", () => {
    const comFim = [
      ...orcamentos,
      { id: "o4", projeto_id: "p4", projeto_nome: "Horta", valor_total: 2000, saldo: 1700, realizado: 300, percentual_consumido: 15, nivel_alerta: "normal", data_fim: "2026-11-20" },
      { id: "o5", projeto_id: "p5", projeto_nome: "Teatro", valor_total: 3000, saldo: 0, realizado: 3000, percentual_consumido: 100, nivel_alerta: "normal", data_fim: "2026-09-30" },
    ];
    const r = montarPendencias("direcao", { lancamentos, orcamentos: comFim }, AGORA);
    const prestacoes = r.secoes.find((s) => s.titulo === "Prestações de contas a gerar");
    assert.deepEqual(prestacoes.itens.map((i) => i.rotulo), ["Prestação de contas · Teatro", "Prestação de contas · Horta"]);
    assert.equal(prestacoes.itens[0].detalhe, "Vigência terminou em 30/09/2026");
    assert.equal(prestacoes.itens[1].detalhe, "Vigência termina em 20/11/2026");
    assert.deepEqual(prestacoes.itens[1].acao, { rotulo: "Gerar", rota: "#/relatorios?orcamento=o4" });
    assert.equal(prestacoes.itens[1].valor, 300);
  });

  test("voluntário financeiro: aprovados sem conciliação", () => {
    const r = montarPendencias("voluntario_financeiro", dados, AGORA);
    assert.deepEqual(r.secoes.map((s) => s.titulo), ["Aprovados sem conciliação"]);
    const [i1, i2] = r.secoes[0].itens;
    assert.equal(r.total, 2);
    assert.equal(i1.acao.rota, "#/conciliacao");
    assert.equal(i1.acao.rotulo, "Conciliar");
    assert.equal(i2.detalhe, "Projeto Esporte");
  });

  test("aprovado há 8 dias mostra 'aberto há 8 dias'", () => {
    const r = montarPendencias("voluntario_financeiro", dados, AGORA);
    assert.equal(r.secoes[0].itens[0].detalhe, "Projeto Leitura · aberto há 8 dias");
  });

  test("sem pendências: total 0 e nenhuma seção", () => {
    const r = montarPendencias("coordenacao", { lancamentos: [], orcamentos: [] }, AGORA);
    assert.deepEqual(r, { total: 0, secoes: [] });
  });

  test("voluntário: rótulo com autor quando há autor_id", () => {
    const com = { ...lancamentos[2], autor_id: "ana-souza" };
    const r = montarPendencias("voluntario_financeiro", { lancamentos: [com], orcamentos }, AGORA);
    assert.equal(r.secoes[0].itens[0].rotulo, "Transporte · Ana Souza");
  });

  test("sem nome de projeto no orçamento, usa o projeto_id", () => {
    const r = montarPendencias("coordenacao", { lancamentos: [lancamentos[0]], orcamentos: [] }, AGORA);
    assert.equal(r.secoes[0].itens[0].detalhe, "Projeto p2 · enviada há 1 dia");
  });
});

describe("painelDaDirecao", () => {
  test("ativos primeiro (por nome), encerrados depois, com o total", () => {
    const r = painelDaDirecao([
      { projeto_id: "p3", nome: "Música", status: "encerrado", orcado: 1000, realizado: 1050, saldo: -50 },
      { projeto_id: "p2", nome: "Leitura", status: "ativo", orcado: 10000, realizado: 6200.1, saldo: 3799.9 },
      { projeto_id: "p1", nome: "Esporte", status: "ativo", orcado: 10000, realizado: 8500.2, saldo: 1499.8 },
    ]);
    assert.deepEqual(r.linhas.map((l) => l.nome), ["Esporte", "Leitura", "Música"]);
    assert.deepEqual(r.total, { orcado: 21000, realizado: 15750.3, saldo: 5249.7 });
  });

  test("lista vazia", () => {
    assert.deepEqual(painelDaDirecao([]), { linhas: [], total: { orcado: 0, realizado: 0, saldo: 0 } });
  });
});

describe("contagemDoMenu (contador do item Despesas)", () => {
  test("coordenação: só as despesas aguardando aprovação, sem os alertas de orçamento", () => {
    const umaDeCada = { lancamentos: [lancamentos[0]], orcamentos: [orcamentos[0]] };
    assert.equal(montarPendencias("coordenacao", umaDeCada, AGORA).total, 2);
    assert.equal(contagemDoMenu("coordenacao", umaDeCada, AGORA), 1);
    assert.equal(contagemDoMenu("coordenacao", dados, AGORA), 2);
  });

  test("voluntário: os aprovados a conciliar", () => {
    assert.equal(contagemDoMenu("voluntario_financeiro", dados, AGORA), 2);
  });

  test("direção e educador não têm contador", () => {
    assert.equal(contagemDoMenu("direcao", dados, AGORA), 0);
    assert.equal(contagemDoMenu("educador", dados, AGORA), 0);
  });
});
