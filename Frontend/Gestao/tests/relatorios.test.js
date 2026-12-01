// Relatórios (telas/relatorios.js · spec §7.4): uma tela para a Prestação de contas
// (Financeiro) e o Relatório técnico (Gestão), com "Gerados recentemente" embaixo (jsdom).
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><body></body>", { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { mostrarRelatorios } = await import("../telas/relatorios.js");
const { exportarRelatorio, listarEmissoes, obterPreviaDoRelatorio } = await import("../base/api.js");
const { rotaPermitida } = await import("../base/papeis.js");
const { problemasDeLayout } = await import("./ajuda-layout.js");

const PROGRAMAS = [
  { id: "p-1", nome: "Semear" },
  { id: "p-2", nome: "Arte e Cultura" },
];
const ORCAMENTOS = [{ id: "o-1", projeto_id: "p-1", projeto_nome: "Semear", data_inicio: "2026-02-01", data_fim: "2026-11-30", valor_total: 1000, saldo: 400 }];
const PREVIA = {
  programa_id: "p-1",
  programa: "Semear",
  periodo: { inicio: "2026-02-01", fim: "2026-11-30", fechado: false },
  finalidade: "externa",
  secoes: ["plano", "evidencias"],
  titulo: "Relatório técnico · Semear · 01/02/2026 a 30/11/2026",
  cabecalho: [["Programa", "Semear"]],
  conteudo: [
    { titulo: "Objetivos, ações e resultados", colunas: ["Meta", "Realizado"], linhas: [["Oficinas", "12"]], nota: null, vazio: "Sem metas." },
    { titulo: "Evidências", colunas: ["Data"], linhas: [], nota: null, vazio: "Nenhuma evidência no período." },
  ],
  rodape: "MDCA",
  pendencias: [{ tipo: "chamadas_sem_registro", descricao: "Chamadas sem registro no período", quantidade: 2 }],
  evidencias_disponiveis: [
    { id: "ev-1", data: "2026-09-02", turma: "Oficina de arte", liberada_externa: true },
    { id: "ev-2", data: "2026-09-16", turma: "Reforço", liberada_externa: true },
  ],
  finalidades_permitidas: ["externa", "interna"],
};
// Despesas aprovadas: duas do Semear no período (uma não conciliada), uma fora do período e uma de outro programa.
const DESPESAS = [
  { id: "l-1", projeto_id: "p-1", orcamento_id: "o-1", valor: 100, descricao: "Tintas", categoria: "Materiais", data_despesa: "2026-03-10", status: "aprovado", conciliado: true },
  { id: "l-2", projeto_id: "p-1", orcamento_id: "o-1", valor: 50.5, descricao: "Lanche", categoria: "Alimentação", data_despesa: "2026-09-01", status: "aprovado", conciliado: false },
  { id: "l-3", projeto_id: "p-1", orcamento_id: "o-1", valor: 999, descricao: "Antiga", categoria: "Materiais", data_despesa: "2026-01-15", status: "aprovado", conciliado: false },
  { id: "l-4", projeto_id: "p-2", orcamento_id: "o-2", valor: 70, descricao: "Outro", categoria: "Materiais", data_despesa: "2026-05-01", status: "aprovado", conciliado: false },
];
const EMISSOES = [
  { momento: "2026-11-20T14:00:00Z", usuario: "Ana Martins", programa_id: "p-2", programa: "Arte e Cultura", inicio: "2026-08-01", fim: "2026-10-31", finalidade: "interna", secoes: ["plano", "indicadores"], formato: "xlsx", evidencias: ["ev-9"] },
];

let container;
let chamadas;
let baixados;
const esperar = () => new Promise((r) => setTimeout(r, 0));
const $ = (s) => container.querySelector(s);
const $$ = (s) => [...container.querySelectorAll(s)];
const botao = (texto) => $$("button").find((b) => b.textContent.trim() === texto);
const destaques = () => $$(".btn.primary");

function substitutos(extra = {}) {
  const anotar = (nome, resposta) => async (...args) => {
    chamadas.push([nome, ...args]);
    return typeof resposta === "function" ? resposta(...args) : resposta;
  };
  return {
    listarProgramas: anotar("listarProgramas", PROGRAMAS),
    listarOrcamentosVigentes: anotar("listarOrcamentosVigentes", ORCAMENTOS),
    baixarPrestacaoDeContas: anotar("baixarPrestacaoDeContas", new Blob(["pdf"])),
    obterPreviaDoRelatorio: anotar("obterPreviaDoRelatorio", PREVIA),
    exportarRelatorio: anotar("exportarRelatorio", new Blob(["arquivo"])),
    listarEmissoes: anotar("listarEmissoes", EMISSOES),
    listarDespesas: anotar("listarDespesas", DESPESAS),
    baixar: (nome, blob) => baixados.push([nome, blob]),
    ...extra,
  };
}

async function abrir(papel = "coordenacao", extra = {}) {
  await mostrarRelatorios(container, { papel, hoje: "2026-11-20", ...substitutos(extra) });
  await esperar();
}

function escolher(valor) {
  const radio = $(`input[name="tipo-de-relatorio"][value="${valor}"]`);
  radio.checked = true;
  radio.dispatchEvent(new window.Event("change", { bubbles: true }));
}

beforeEach(() => {
  document.body.replaceChildren();
  container = document.createElement("div");
  document.body.append(container);
  chamadas = [];
  baixados = [];
});
afterEach(() => assert.deepEqual(problemasDeLayout(container), []));

test("o cliente da API usa as rotas do relatório técnico", async () => {
  localStorage.setItem("mdca.sessao", JSON.stringify({ token: "t", expira_em: "2999-01-01T00:00:00Z", usuario: { id: "ana", papeis: [] } }));
  const pedidos = [];
  globalThis.fetch = async (url, opcoes) => {
    pedidos.push([url, opcoes.method, opcoes.body]);
    return new Response(url.includes("exportacao") ? "x" : "[]", { status: 200 });
  };
  const pedido = { programa_id: "p-1", inicio: "2026-01-01", fim: "2026-12-31", finalidade: "externa", secoes: ["plano"], evidencias: null };
  await obterPreviaDoRelatorio(pedido);
  const arquivo = await exportarRelatorio({ ...pedido, formato: "xlsx" });
  await listarEmissoes();
  await listarEmissoes("p-1");

  assert.match(pedidos[0][0], /\/gestao\/relatorios-tecnicos\/previa$/);
  assert.equal(pedidos[0][1], "POST");
  assert.deepEqual(JSON.parse(pedidos[0][2]), pedido);
  assert.match(pedidos[1][0], /\/gestao\/relatorios-tecnicos\/exportacao\?formato=xlsx$/);
  assert.deepEqual(JSON.parse(pedidos[1][2]), pedido); // o formato vai na URL, não no corpo
  assert.ok(arquivo instanceof Blob);
  assert.match(pedidos[2][0], /\/gestao\/relatorios-tecnicos\/emissoes$/);
  assert.match(pedidos[3][0], /\/gestao\/relatorios-tecnicos\/emissoes\?programa_id=p-1$/);
});

test("test_um_destaque", async () => {
  await abrir();

  assert.equal($("h1").textContent, "Relatórios");
  assert.deepEqual(destaques().map((b) => b.textContent), ["Gerar relatório"]);
  escolher("tecnico");
  botao("Gerar relatório").click();
  await esperar();
  // A prévia troca o formulário: o destaque passa a ser "Exportar", com "Voltar" em contorno.
  assert.deepEqual(destaques().map((b) => b.textContent), ["Exportar"]);
  assert.ok(botao("Voltar").classList.contains("btn--sec"));
});

test("test_escolhe_tipo", async () => {
  await abrir();

  const grupo = $('[role="radiogroup"]');
  assert.equal(grupo.getAttribute("aria-label"), "Qual relatório?");
  const opcoes = [...grupo.querySelectorAll("label")].map((l) => l.textContent);
  assert.deepEqual(opcoes, [
    "Prestação de contasOrçado, realizado, saldo e despesas com comprovantes",
    "Relatório técnicoMetas, atividades, pessoas atendidas e evidências",
  ]);
  assert.equal($('input[name="tipo-de-relatorio"]:checked').value, "prestacao");
  // Programa, período (vigência do orçamento vigente) e formato.
  assert.deepEqual($$("#relatorio-programa option").map((o) => o.textContent), ["Semear", "Arte e Cultura"]);
  assert.equal($("#relatorio-inicio").value, "2026-02-01");
  assert.equal($("#relatorio-fim").value, "2026-11-30");
  assert.deepEqual($$("#relatorio-formato option").map((o) => [o.value, o.textContent]), [["pdf", "PDF"], ["xlsx", "XLSX"]]);
  assert.equal($("#relatorio-finalidade"), null);

  escolher("tecnico");
  // A Coordenação escolhe a finalidade do técnico; começa pela circulação externa.
  assert.deepEqual($$("#relatorio-finalidade option").map((o) => [o.value, o.textContent]), [["externa", "Circulação externa"], ["interna", "Consulta interna"]]);

  // Programa sem orçamento vigente: o ano corrente.
  const programa = $("#relatorio-programa");
  programa.value = "p-2";
  programa.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal($("#relatorio-inicio").value, "2026-01-01");
  assert.equal($("#relatorio-fim").value, "2026-12-31");
  // O período pode ser editado.
  assert.equal($("#relatorio-inicio").readOnly, false);
});

test("a Direção emite o técnico só para circulação externa", async () => {
  await abrir("direcao");
  escolher("tecnico");

  assert.equal($("#relatorio-finalidade"), null);
  botao("Gerar relatório").click();
  await esperar();
  assert.equal(chamadas.find((c) => c[0] === "obterPreviaDoRelatorio")[1].finalidade, "externa");
});

test("a Administração não tem a prestação de contas (o Financeiro não a aceita)", async () => {
  await abrir("administracao");

  assert.equal($('input[value="prestacao"]'), null);
  assert.equal($('input[name="tipo-de-relatorio"]:checked').value, "tecnico");
  assert.ok(!chamadas.some((c) => c[0] === "listarOrcamentosVigentes"));
  assert.equal($("#relatorio-inicio").value, "2026-01-01");
});

test("test_prestacao_baixa_arquivo", async () => {
  await abrir();
  $("#relatorio-formato").value = "xlsx";
  $("#relatorio-fim").value = "2026-10-31";

  botao("Gerar relatório").click();
  await esperar();

  // Gerar mostra a prévia e não baixa nada.
  assert.ok(!chamadas.some((c) => c[0] === "baixarPrestacaoDeContas"));
  assert.deepEqual(baixados, []);
  assert.equal($("#relatorio-programa"), null);
  assert.deepEqual(chamadas.find((c) => c[0] === "listarDespesas").slice(1), ["coordenacao", { status: "aprovado" }]);
  const previa = $(".relatorio-previa");
  assert.equal(previa.querySelector("h2").textContent, "Prestação de contas — Semear");
  assert.match(previa.textContent, /01\/02\/2026 a 31\/10\/2026 · XLSX/);
  const texto = previa.textContent.replace(/ /g, " ");
  assert.match(texto, /Restam R\$ 400,00 de R\$ 1\.000,00/);
  assert.match(texto, /Realizado no período: R\$ 150,50/);
  assert.match(texto, /2 despesas aprovadas entram no relatório\./);
  assert.match(texto, /O arquivo inclui só despesas aprovadas\. 1 despesa do período ainda não foi conciliada\./);
  assert.equal(previa.querySelector(".barra-meta"), null); // dinheiro escrito, sem barra
  assert.deepEqual(destaques().map((b) => b.textContent), ["Baixar"]);
  assert.ok(botao("Voltar").classList.contains("btn--sec"));

  botao("Baixar").click();
  await esperar();
  const pedido = chamadas.find((c) => c[0] === "baixarPrestacaoDeContas");
  assert.deepEqual(pedido.slice(1), ["coordenacao", { projeto_id: "p-1", data_inicio: "2026-02-01", data_fim: "2026-10-31", formato: "xlsx" }]);
  assert.deepEqual(baixados.map(([nome]) => nome), ["prestacao-de-contas-semear-2026-02-01-a-2026-10-31.xlsx"]);
  assert.ok(baixados[0][1] instanceof Blob);
  assert.ok(!chamadas.some((c) => c[0] === "obterPreviaDoRelatorio"));

  botao("Voltar").click();
  assert.equal($(".relatorio-previa"), null);
  assert.equal($("#relatorio-fim").value, "2026-10-31");
  assert.equal($('input[name="tipo-de-relatorio"]:checked').value, "prestacao");
  assert.deepEqual(destaques().map((b) => b.textContent), ["Gerar relatório"]);
});

test("prévia da prestação sem orçamento vigente e sem despesas", async () => {
  await abrir();
  const programa = $("#relatorio-programa");
  programa.value = "p-2";
  programa.dispatchEvent(new window.Event("change", { bubbles: true }));
  $("#relatorio-inicio").value = "2026-06-01";

  botao("Gerar relatório").click();
  await esperar();

  const texto = $(".relatorio-previa").textContent;
  assert.match(texto, /Sem orçamento vigente/);
  assert.match(texto, /Nenhuma despesa aprovada neste período\./);
  assert.doesNotMatch(texto, /conciliad/);
});

test("período invertido não gera nada e explica", async () => {
  await abrir();
  $("#relatorio-inicio").value = "2026-12-01";
  $("#relatorio-fim").value = "2026-11-01";

  botao("Gerar relatório").click();
  await esperar();

  assert.ok(!chamadas.some((c) => c[0] === "baixarPrestacaoDeContas"));
  assert.equal($('[role="alert"]').textContent, "O fim do período deve ser igual ou posterior ao início.");
});

test("test_tecnico_mostra_previa_depois_do_clique", async () => {
  await abrir();
  escolher("tecnico");

  // Antes do clique: nada da prévia.
  assert.equal($(".relatorio-previa"), null);
  assert.ok(!chamadas.some((c) => c[0] === "obterPreviaDoRelatorio"));

  botao("Gerar relatório").click();
  await esperar();

  const [, pedido] = chamadas.find((c) => c[0] === "obterPreviaDoRelatorio");
  assert.deepEqual(pedido, {
    programa_id: "p-1",
    inicio: "2026-02-01",
    fim: "2026-11-30",
    finalidade: "externa",
    secoes: ["plano", "pessoas", "atividades", "indicadores", "evidencias", "financeiro"],
    evidencias: null,
  });
  assert.ok($(".relatorio-previa"));
  assert.equal($("#relatorio-programa"), null); // o formulário sai
  assert.match($(".relatorio-pendencias").textContent, /Chamadas sem registro no período/);
  assert.match($(".relatorio-pendencias").textContent, /2/);
  const evidencias = $$('input[name="evidencia"]');
  assert.deepEqual(evidencias.map((e) => [e.value, e.checked]), [["ev-1", true], ["ev-2", true]]);
  assert.match($(".relatorio-previa").textContent, /Objetivos, ações e resultados/);
  assert.match($(".relatorio-previa").textContent, /Nenhuma evidência no período\./);

  evidencias[1].checked = false;
  botao("Exportar").click();
  await esperar();
  const [, exportado] = chamadas.find((c) => c[0] === "exportarRelatorio");
  assert.deepEqual(exportado, { ...pedido, evidencias: ["ev-1"], formato: "pdf" });
  assert.deepEqual(baixados.map(([nome]) => nome), ["relatorio-tecnico-semear-01-02-2026-a-30-11-2026.pdf"]);
  // Depois de exportar, a lista de gerados é lida de novo.
  assert.equal(chamadas.filter((c) => c[0] === "listarEmissoes").length, 2);

  botao("Voltar").click();
  assert.equal($(".relatorio-previa"), null);
  assert.equal($("#relatorio-programa").value, "p-1");
  assert.equal($('input[name="tipo-de-relatorio"]:checked').value, "tecnico");
});

test("na circulação externa, evidência sem liberação fica desmarcada, bloqueada e fora do pedido", async () => {
  const previa = {
    ...PREVIA,
    evidencias_disponiveis: [
      { id: "ev-1", data: "2026-09-02", turma: "Oficina de arte", liberada_externa: true },
      { id: "ev-3", data: "2026-09-20", turma: "Reforço", liberada_externa: false },
    ],
  };
  await abrir("coordenacao", { obterPreviaDoRelatorio: async () => previa });
  escolher("tecnico");
  botao("Gerar relatório").click();
  await esperar();

  const [livre, bloqueada] = $$('input[name="evidencia"]');
  assert.deepEqual([livre.checked, livre.disabled], [true, false]);
  assert.deepEqual([bloqueada.checked, bloqueada.disabled], [false, true]);
  assert.match(bloqueada.parentElement.textContent, /sem autorização para circulação externa/);
  bloqueada.checked = true; // mesmo forçada, não vai no pedido
  botao("Exportar").click();
  await esperar();
  assert.deepEqual(chamadas.find((c) => c[0] === "exportarRelatorio")[1].evidencias, ["ev-1"]);
});

test("na consulta interna, toda evidência pode ser escolhida", async () => {
  const previa = { ...PREVIA, finalidade: "interna", evidencias_disponiveis: [{ id: "ev-3", data: "2026-09-20", turma: "Reforço", liberada_externa: false }] };
  await abrir("coordenacao", { obterPreviaDoRelatorio: async () => previa });
  escolher("tecnico");
  botao("Gerar relatório").click();
  await esperar();

  const [ev] = $$('input[name="evidencia"]');
  assert.deepEqual([ev.checked, ev.disabled], [true, false]);
});

test("erro da API na prévia aparece na tela, sem trocar o formulário", async () => {
  await abrir("coordenacao", { obterPreviaDoRelatorio: async () => { throw Object.assign(new Error("falhou"), { detalhe: "Escolha ao menos uma seção do relatório." }); } });
  escolher("tecnico");
  botao("Gerar relatório").click();
  await esperar();

  assert.equal($(".relatorio-previa"), null);
  assert.equal($('[role="alert"]').textContent, "Escolha ao menos uma seção do relatório.");
  assert.deepEqual(destaques().map((b) => b.textContent), ["Gerar relatório"]);
});

test("test_gerados_recentemente", async () => {
  await abrir();

  const titulo = $$("h2").find((h) => h.textContent === "Gerados recentemente");
  assert.ok(titulo);
  const linhas = $$(".relatorios-gerados__item");
  assert.equal(linhas.length, 1);
  assert.match(linhas[0].textContent, /Relatório técnico · Arte e Cultura/);
  assert.match(linhas[0].textContent, /01\/08\/2026 a 31\/10\/2026 · XLSX/);

  linhas[0].querySelector("button").click();
  await esperar();
  const [, pedido] = chamadas.find((c) => c[0] === "exportarRelatorio");
  assert.deepEqual(pedido, {
    programa_id: "p-2",
    inicio: "2026-08-01",
    fim: "2026-10-31",
    finalidade: "interna",
    secoes: ["plano", "indicadores"],
    evidencias: ["ev-9"],
    formato: "xlsx",
  });
  assert.deepEqual(baixados.map(([nome]) => nome), ["relatorio-tecnico-arte-e-cultura-01-08-2026-a-31-10-2026.xlsx"]);
});

test("sem emissões, a lista diz que não há nada", async () => {
  await abrir("coordenacao", { listarEmissoes: async () => [] });

  assert.equal($(".relatorios-gerados__item"), null);
  assert.match($(".relatorios-gerados").textContent, /Nenhum relatório técnico gerado ainda\./);
});

test("test_so_coordenacao_e_direcao", () => {
  for (const papel of ["coord", "director", "admin"]) assert.equal(rotaPermitida(papel, "relatorios"), true, papel);
  for (const papel of ["educator", "social", "psych"]) assert.equal(rotaPermitida(papel, "relatorios"), false, papel);
});
