// Início por papel (§7.1): saudação, um cartão com a ação principal do papel e "Seus
// programas"; na Direção, o total da MDCA e a tabela por programa (jsdom, API simulada).
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><body></body>", { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { mostrarInicio, somarVigentes } = await import("../telas/inicio.js");
const { problemasDeLayout } = await import("./ajuda-layout.js");

const HOJE = "2026-11-18";
const indicadores = () => ({
  periodo: { inicio: "2026-11-01", fim: "2026-11-30", fechado: false },
  totais: {},
  programas: [
    { programa_id: "p-1", nome: "Semear", identificador: null, numeros: { metas: 2, percentual_medio_das_metas: 78.4 } },
    { programa_id: "p-2", nome: "Oficina", identificador: null, numeros: { metas: 0, percentual_medio_das_metas: null } },
  ],
});
const encontro = (data, extra = {}) => ({
  data,
  turma_id: "t-1",
  turma: "Convivência",
  responsavel: "Jéssica",
  hora_inicio: "14:00:00",
  hora_fim: "16:00:00",
  atividades: [],
  ...extra,
});
const orcamento = (projeto_id, valor_total, saldo, extra = {}) => ({
  id: `o-${projeto_id}`,
  projeto_id,
  valor_total,
  saldo,
  realizado: valor_total - saldo,
  percentual_consumido: ((valor_total - saldo) / valor_total) * 100,
  data_inicio: "2026-01-01",
  data_fim: "2026-12-31",
  ...extra,
});

let container;
let consultas;
const texto = () => container.textContent.replace(/\s+/g, " ").trim();
const esperar = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
// Ação principal: .btn.primary (verde cheio); contorno: .btn.btn--sec.
const principais = () => [...container.querySelectorAll(".btn.primary")];
const linhasDosProgramas = () => [...container.querySelectorAll(".inicio__programa")];

function api(extra = {}) {
  const registrar = (nome, responder) => async (...args) => {
    consultas.push([nome, ...args]);
    return responder(...args);
  };
  return {
    listarProgramas: registrar("programas", () => [{ id: "p-1", nome: "Semear" }, { id: "p-2", nome: "Oficina" }]),
    obterIndicadores: registrar("indicadores", indicadores),
    obterAgenda: registrar("agenda", (id) => (id === "p-1" ? [encontro(HOJE)] : [])),
    listarAlertas: registrar("alertas", () => [{ id: "a-1" }, { id: "a-2" }, { id: "a-3" }]),
    listarContas: registrar("contas", () => [
      { id: "u-1", nome: "Bruna Lima", email: "bruna@mdca.test", situacao: "aguardando_primeiro_acesso" },
      { id: "u-2", nome: "Carlos Dias", email: "carlos@mdca.test", situacao: "ativo" },
      { id: "u-3", nome: "Dora Reis", email: "dora@mdca.test", situacao: "aguardando_primeiro_acesso" },
    ]),
    listarDespesas: registrar("despesas", () => [{ id: "l-1" }, { id: "l-2" }, { id: "l-3" }, { id: "l-4" }]),
    listarOrcamentosVigentes: registrar("orcamentos", () => [orcamento("p-1", 30000, 11400), orcamento("p-2", 22000, 3100), orcamento("p-3", 5000, 0)]),
    listarProjetosDoFinanceiro: registrar("projetos", () => [
      { id: "p-2", nome: "Oficina", status: "ativo" },
      { id: "p-1", nome: "Semear", status: "ativo" },
      { id: "p-3", nome: "Antigo", status: "encerrado" },
    ]),
    ...extra,
  };
}

async function abrir(papel, extra = {}) {
  mostrarInicio(container, { papel, nome: "Ana Martins", hoje: HOJE, ...api(extra) });
  await esperar();
}

beforeEach(() => {
  document.body.replaceChildren();
  container = document.createElement("div");
  document.body.append(container);
  consultas = [];
});

afterEach(() => {
  assert.deepEqual(problemasDeLayout(container), []);
  // Todo botão é principal (.btn.primary) ou contorno (.btn.btn--sec): nenhum sem papel visual.
  assert.equal(container.querySelectorAll(".btn:not(.primary):not(.btn--sec)").length, 0);
});

function seusProgramas() {
  assert.match(texto(), /Seus programas/);
  const linhas = linhasDosProgramas();
  assert.equal(linhas.length, 2);
  assert.equal(linhas[0].getAttribute("href"), "#/programas/p-1");
  assert.match(linhas[0].textContent, /Semear.*78% das metas/);
  assert.match(linhas[1].textContent, /Oficina.*Sem metas cadastradas/);
}

test("saudação com o primeiro nome", async () => {
  await abrir("coordenacao");
  assert.match(container.querySelector("h1").textContent, /^(Bom dia|Boa tarde|Boa noite), Ana$/);
});

test("coordenação: despesas aguardando aprovação, Revisar despesas e Seus programas", async () => {
  await abrir("coordenacao");
  assert.match(texto(), /4 despesas aguardando aprovação/);
  assert.deepEqual(principais().map((b) => b.textContent), ["Revisar despesas"]);
  // O mesmo destino do item Despesas do menu (até a Task 9, os Lançamentos de hoje).
  assert.equal(principais()[0].getAttribute("href"), "../Financeiro/#/lancamentos");
  assert.deepEqual(consultas.find((c) => c[0] === "despesas"), ["despesas", "coordenacao", { status: "pendente" }]);
  assert.deepEqual(consultas.find((c) => c[0] === "indicadores"), ["indicadores", { inicio: "2026-11-01" }]);
  seusProgramas();
});

test("test_sem_pendencia_nao_fica_em_branco", async () => {
  await abrir("coordenacao", { listarDespesas: async () => [] });
  assert.match(texto(), /Nenhuma despesa aguardando aprovação/);
  assert.deepEqual(principais().map((b) => b.textContent), ["Revisar despesas"]);
  seusProgramas();
});

test("coordenação: falha ao contar as despesas ainda mostra o cartão e o botão", async () => {
  await abrir("coordenacao", { listarDespesas: async () => { throw new Error("offline"); } });
  assert.deepEqual(principais().map((b) => b.textContent), ["Revisar despesas"]);
  seusProgramas();
});

test("educador: encontro de hoje leva a Fazer chamada", async () => {
  await abrir("educador");
  assert.match(texto(), /Próximo encontro: Convivência · hoje 14:00/);
  assert.deepEqual(principais().map((b) => b.textContent), ["Fazer chamada"]);
  assert.equal(principais()[0].getAttribute("href"), "#/atividades/p-1/registro/t-1?data=2026-11-18");
  seusProgramas();
});

test("educador: encontro atrasado sem chamada também leva a Fazer chamada", async () => {
  await abrir("educador", { obterAgenda: async (id) => (id === "p-1" ? [encontro("2026-11-16"), encontro("2026-11-20")] : []) });
  assert.match(texto(), /Próximo encontro: Convivência · seg 16\/11 14:00/);
  assert.equal(principais()[0].getAttribute("href"), "#/atividades/p-1/registro/t-1?data=2026-11-16");
});

test("educador: encontro futuro mostra Ver agenda em contorno", async () => {
  await abrir("educador", { obterAgenda: async (id) => (id === "p-2" ? [encontro("2026-11-20", { turma: "Marcenaria" })] : [encontro("2026-11-17", { atividades: ["a-1"] })]) });
  assert.match(texto(), /Próximo encontro: Marcenaria · sex 20\/11 14:00/);
  assert.equal(principais().length, 0);
  const ver = container.querySelector(".btn.btn--sec");
  assert.equal(ver.textContent, "Ver agenda");
  assert.equal(ver.getAttribute("href"), "#/atividades");
  seusProgramas();
});

test("educador sem encontros na semana", async () => {
  await abrir("educador", { obterAgenda: async () => [] });
  assert.match(texto(), /Nenhum encontro nos próximos dias/);
  assert.equal(container.querySelector(".btn.btn--sec").textContent, "Ver agenda");
});

test("assistente social: alertas abertos e Ver alertas", async () => {
  await abrir("assistente_social");
  assert.match(texto(), /3 alertas abertos/);
  assert.deepEqual(principais().map((b) => b.textContent), ["Ver alertas"]);
  assert.equal(principais()[0].getAttribute("href"), "#/alertas");
  assert.deepEqual(consultas.find((c) => c[0] === "alertas"), ["alertas", { situacao: "aberto" }]);
  seusProgramas();
});

test("test_psicologo_sem_botao", async () => {
  await abrir("psicologo");
  assert.match(texto(), /Seus programas e atividades estão abaixo/);
  assert.equal(container.querySelectorAll(".btn").length, 0);
  seusProgramas();
});

test("administração: Nova conta e, abaixo, as contas aguardando primeiro acesso (sem Seus programas)", async () => {
  await abrir("administracao");
  assert.match(texto(), /2 contas aguardando primeiro acesso/);
  assert.deepEqual(principais().map((b) => b.textContent), ["Nova conta"]);
  assert.equal(principais()[0].getAttribute("href"), "../Admin/");
  const contas = [...container.querySelectorAll(".inicio__conta")].map((li) => li.textContent);
  assert.deepEqual(contas, ["Bruna Limabruna@mdca.test", "Dora Reisdora@mdca.test"]);
  // Uma chamada só para o cartão e a lista.
  assert.equal(consultas.filter((c) => c[0] === "contas").length, 1);
  assert.doesNotMatch(texto(), /Seus programas/);
  assert.equal(consultas.some((c) => c[0] === "indicadores"), false);
});

test("administração sem contas aguardando: o cartão continua", async () => {
  await abrir("administracao", { listarContas: async () => [{ id: "u-2", nome: "Carlos Dias", situacao: "ativo" }] });
  assert.match(texto(), /Nenhuma conta aguardando primeiro acesso/);
  assert.deepEqual(principais().map((b) => b.textContent), ["Nova conta"]);
  assert.equal(container.querySelectorAll(".inicio__conta").length, 0);
});

test("direção: Exportar relatório, total da MDCA e a tabela por programa, sem avisos", async () => {
  await abrir("direcao");
  assert.deepEqual(principais().map((b) => b.textContent), ["Exportar relatório"]);
  assert.equal(principais()[0].getAttribute("href"), "#/relatorios");
  // Só os programas ativos somam: 11.400 + 3.100 de 30.000 + 22.000.
  const total = container.querySelector(".inicio__total").textContent;
  assert.match(total, /^Orçamento da MDCARestam R\$\s14\.500,00 de R\$\s52\.000,00$/);
  assert.equal(total.match(/Restam/g).length, 1);
  const cabecalhos = [...container.querySelectorAll("thead th")].map((th) => th.textContent);
  assert.deepEqual(cabecalhos, ["Programa", "Metas", "Restam do orçamento"]);
  const linhas = [...container.querySelectorAll("tbody tr")];
  assert.equal(linhas.length, 2);
  assert.match(linhas[0].textContent, /Oficina.*Sem metas cadastradas.*Restam R\$\s3\.100,00 de R\$\s22\.000,00/);
  assert.match(linhas[1].textContent, /Semear.*78% das metas.*Restam R\$\s11\.400,00 de R\$\s30\.000,00/);
  assert.equal(linhas[1].querySelector("a").getAttribute("href"), "#/programas/p-1");
  // Oficina usou 86%: na Direção não aparece o aviso.
  assert.equal(container.querySelector(".aviso-atencao"), null);
  assert.doesNotMatch(texto(), /Seus programas/);
  const encerrados = [...container.querySelectorAll("a")].find((a) => a.textContent === "Ver encerrados");
  assert.equal(encerrados.getAttribute("href"), "#/programas?situacao=encerrado");
  assert.deepEqual(consultas.find((c) => c[0] === "orcamentos"), ["orcamentos", "direcao", HOJE]);
});

test("direção: programa ativo sem orçamento vigente", async () => {
  await abrir("direcao", { listarOrcamentosVigentes: async () => [orcamento("p-1", 30000, 11400)] });
  const linhas = [...container.querySelectorAll("tbody tr")];
  assert.match(linhas[0].textContent, /Oficina.*Sem orçamento vigente/);
  assert.equal(container.querySelectorAll(".btn").length, 1);
  assert.equal(principais().length, 1);
});

test("somarVigentes: soma só os vigentes dos programas ativos, um orçamento por programa", () => {
  const sobreposto = orcamento("p-1", 1000, 1000, { id: "velho", data_inicio: "2025-06-01" });
  const vencido = orcamento("p-2", 9000, 9000, { id: "vencido", data_inicio: "2025-01-01", data_fim: "2025-12-31" });
  const orcamentos = [orcamento("p-1", 30000, 11400), sobreposto, orcamento("p-2", 22000, -600), vencido, orcamento("p-3", 5000, 0)];
  assert.deepEqual(somarVigentes(orcamentos, [{ id: "p-1" }, { id: "p-2" }], HOJE), { saldo: 10800, valor_total: 52000 });
  assert.deepEqual(somarVigentes(orcamentos, ["p-1"], HOJE), { saldo: 11400, valor_total: 30000 });
  assert.deepEqual(somarVigentes([], [{ id: "p-1" }], HOJE), { saldo: 0, valor_total: 0 });
});
