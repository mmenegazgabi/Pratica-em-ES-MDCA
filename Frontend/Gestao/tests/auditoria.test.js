// Auditoria única (telas/auditoria.js): a trilha da Gestão, do Financeiro e do acesso numa
// tela só, com coluna e filtro de módulo, lida de GET /auditoria (jsdom).
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><body></body>", { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { mostrarAuditoria } = await import("../telas/auditoria.js");
const { listarAuditoria, ErroApi, ERROS } = await import("../base/api.js");
const { problemasDeLayout } = await import("./ajuda-layout.js");

const EVENTOS = [
  { id: 3, quando: "2026-11-24T21:06:00Z", modulo: "plataforma", quem: "Luana Ferraz", acao: "Entrou no sistema", alvo: null, codigo: "login" },
  { id: 2, quando: "2026-11-24T20:00:00Z", modulo: "gestao", quem: "Paula", acao: "Baixou documento de pessoa atendida", alvo: "Download de documento da pessoa atendida", codigo: "download_documento" },
  { id: 1, quando: "2026-11-24T19:00:00Z", modulo: "financeiro", quem: "Luana Ferraz", acao: "Aprovou despesa", alvo: "Materiais · R$ 180,00 · Semear", codigo: "aprovar_lancamento" },
];

let container;
let consultas;
const esperar = () => new Promise((r) => setTimeout(r, 0));
const $ = (seletor) => container.querySelector(seletor);

function pagina(itens = EVENTOS, extra = {}) {
  return { itens, total: itens.length, pagina: 1, tamanho: 50, escopo: "todos", ...extra };
}

async function abrir(responder = () => pagina()) {
  await mostrarAuditoria(container, {
    listar: async (filtros) => {
      consultas.push(filtros);
      return responder(filtros);
    },
  });
  await esperar();
}

beforeEach(() => {
  document.body.replaceChildren();
  container = document.createElement("div");
  document.body.append(container);
  consultas = [];
});
afterEach(() => assert.deepEqual(problemasDeLayout(container), []));

test("o cliente da API pede GET /auditoria só com os filtros preenchidos", async () => {
  localStorage.setItem("mdca.sessao", JSON.stringify({ token: "sessao-de-teste", expira_em: "2999-01-01T00:00:00Z", usuario: { id: "luana", nome: "Luana", papeis: [] } }));
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    return new Response(JSON.stringify(pagina([])), { status: 200 });
  };
  await listarAuditoria({ modulo: "todos", desde: "", ate: "2026-11-24", pagina: 2, tamanho: 50 });
  assert.match(urls[0], /\/auditoria\?modulo=todos&ate=2026-11-24&pagina=2&tamanho=50$/);
});

const { periodoEscolhido, fraseDoEvento } = await import("../../Shared/auditoria-dados.js");
const linhaTexto = (li) => li.textContent.replace(/\s+/g, " ").trim();
const chip = (texto) => [...container.querySelectorAll(".auditoria-chips button")].find((b) => b.textContent === texto);

test("abre em Tudo, últimos 30 dias, com linhas em frase e a etiqueta do módulo", async () => {
  await abrir();
  assert.equal(consultas[0].modulo, "todos");
  assert.match(consultas[0].desde, /^\d{4}-\d\d-\d\d$/);
  assert.match(consultas[0].ate, /^\d{4}-\d\d-\d\d$/);
  assert.deepEqual([...container.querySelectorAll(".auditoria-chips button")].map((b) => b.textContent), ["Tudo", "Gestão", "Financeiro", "Acesso"]);
  assert.equal(chip("Tudo").getAttribute("aria-pressed"), "true");
  const itens = [...container.querySelectorAll("#auditoria-lista li")];
  assert.equal(itens.length, 3);
  assert.equal(itens[2].querySelector(".auditoria-quando").textContent, "24/11 16:00");
  assert.match(linhaTexto(itens[2]), /Luana aprovou a despesa "Materiais"/);
  assert.match(linhaTexto(itens[2]), /R\$ 180,00 · Semear/);
  assert.match(linhaTexto(itens[2]), /Financeiro$/);
  assert.equal($("#auditoria-intervalo").textContent, "1–3 de 3");
  assert.equal($("#auditoria-escopo"), null);
});

test("test_sem_botao_aplicar: sem botão Aplicar nem botão principal: só chips, paginação e o que muda e consulta", async () => {
  await abrir();
  const botoes = [...container.querySelectorAll("button")].map((b) => b.textContent);
  assert.ok(!botoes.includes("Aplicar"));
  assert.equal(container.querySelector("button.btn:not(.btn--sec)"), null); // tela de consulta: nenhum botão verde cheio
  assert.deepEqual(botoes, ["Tudo", "Gestão", "Financeiro", "Acesso", "Anterior", "Próxima"]);
});

test("test_chip_filtra_modulo: o chip consulta a API com o módulo escolhido", async () => {
  await abrir((filtros) => pagina(EVENTOS.filter((e) => filtros.modulo === "todos" || e.modulo === filtros.modulo)));
  chip("Gestão").click();
  await esperar();
  assert.equal(consultas.at(-1).modulo, "gestao");
  assert.equal(chip("Gestão").getAttribute("aria-pressed"), "true");
  assert.equal(chip("Tudo").getAttribute("aria-pressed"), "false");
  assert.deepEqual([...container.querySelectorAll("#auditoria-lista li")].map((li) => li.dataset.modulo), ["gestao"]);
  chip("Acesso").click();
  await esperar();
  assert.equal(consultas.at(-1).modulo, "plataforma");
  chip("Tudo").click();
  await esperar();
  assert.equal(consultas.at(-1).modulo, "todos");
});

test("período: Este mês e Escolher datas consultam sozinhos; datas invertidas não consultam", async () => {
  await abrir();
  const periodo = $("#auditoria-periodo");
  assert.deepEqual([...periodo.options].map((o) => o.textContent), ["Últimos 30 dias", "Este mês", "Escolher datas…"]);
  assert.equal($("#auditoria-desde").hidden, true);

  periodo.value = "mes";
  periodo.dispatchEvent(new window.Event("change"));
  await esperar();
  assert.match(consultas.at(-1).desde, /-01$/);

  periodo.value = "datas";
  periodo.dispatchEvent(new window.Event("change"));
  await esperar();
  assert.equal($("#auditoria-desde").hidden, false);
  assert.equal($("#auditoria-ate").hidden, false);

  $("#auditoria-desde").value = "2026-11-01";
  $("#auditoria-ate").value = "2026-11-30";
  $("#auditoria-ate").dispatchEvent(new window.Event("change"));
  await esperar();
  assert.deepEqual(consultas.at(-1), { modulo: "todos", desde: "2026-11-01", ate: "2026-11-30", pagina: 1, tamanho: 50 });

  const antes = consultas.length;
  $("#auditoria-ate").value = "2026-10-01";
  $("#auditoria-ate").dispatchEvent(new window.Event("change"));
  await esperar();
  assert.equal(consultas.length, antes);
  assert.match(container.querySelector('[role="alert"]').textContent, /data final não pode ser anterior/);
});

test("a busca filtra a página enquanto digita, sem chamar a API, inclusive pelo módulo", async () => {
  await abrir();
  const total = consultas.length;
  const busca = $("#auditoria-busca");
  busca.value = "gestão";
  busca.dispatchEvent(new window.Event("input"));
  assert.deepEqual([...container.querySelectorAll("#auditoria-lista li")].map((li) => li.dataset.codigo), ["download_documento"]);
  busca.value = "ninguém";
  busca.dispatchEvent(new window.Event("input"));
  assert.match(container.textContent, /Nenhuma ação desta página corresponde à busca/);
  assert.equal(consultas.length, total);
});

test("test_periodo_30_dias", () => {
  assert.deepEqual(periodoEscolhido("30dias", "2026-11-30"), { desde: "2026-10-31", ate: "2026-11-30" });
  assert.deepEqual(periodoEscolhido("mes", "2026-11-30"), { desde: "2026-11-01", ate: "2026-11-30" });
  assert.deepEqual(periodoEscolhido("datas", "2026-11-30", { desde: "2026-01-02", ate: "2026-01-09" }), { desde: "2026-01-02", ate: "2026-01-09" });
  assert.deepEqual(periodoEscolhido("datas", "2026-11-30"), { desde: "", ate: "" });
});

test("test_frase_aprovacao e demais frases", () => {
  assert.deepEqual(
    fraseDoEvento({ quem: "Luana Ferraz", acao: "Aprovou despesa", codigo: "aprovar_lancamento", alvo: "Bolas e coletes · R$ 180,00 · Semear" }),
    { frase: 'Luana aprovou a despesa "Bolas e coletes"', detalhe: "R$ 180,00 · Semear" },
  );
  assert.equal(fraseDoEvento({ quem: "Luana Ferraz", codigo: "login", acao: "Entrou no sistema", alvo: null }).frase, "Luana entrou no sistema");
  assert.equal(fraseDoEvento({ quem: "Paula", codigo: "download_documento", acao: "x", alvo: "Doc" }).frase, "Paula baixou um documento de pessoa atendida");
  assert.deepEqual(fraseDoEvento({ quem: "Ana Souza", codigo: "inventado", acao: "Fez algo", alvo: "Detalhe" }), { frase: "Ana Souza · Fez algo", detalhe: "Detalhe" });
  assert.equal(fraseDoEvento({ quem: null, codigo: "inventado", acao: "Fez algo", alvo: null }).frase, "— · Fez algo");
  assert.deepEqual(
    fraseDoEvento({ quem: null, codigo: "login_bloqueado", acao: "Login bloqueado por muitas tentativas", alvo: "ana@mdca.org.br" }),
    { frase: "Alguém teve o login bloqueado por muitas tentativas", detalhe: "ana@mdca.org.br" },
  );
});

test("páginas: Próxima pede a página seguinte", async () => {
  const muitos = Array.from({ length: 50 }, (_, i) => ({ ...EVENTOS[2], id: 100 - i }));
  await abrir((filtros) => pagina(muitos, { total: 120, pagina: filtros.pagina }));
  assert.equal($("#auditoria-anterior").disabled, true);
  $("#auditoria-proxima").click();
  await esperar();
  assert.equal(consultas.at(-1).pagina, 2);
  assert.equal($("#auditoria-intervalo").textContent, "51–100 de 120");
  assert.equal($("#auditoria-anterior").disabled, false);
});

test("test_psicologo_continua_so_proprios: a tela avisa que mostra só os próprios registros", async () => {
  await abrir(() => pagina([EVENTOS[1]], { escopo: "proprios" }));
  assert.equal($("#auditoria-escopo").textContent, "Você vê só os registros feitos por você.");
  assert.equal(container.querySelectorAll("#auditoria-lista li").length, 1);
});

test("sem registros e sem permissão", async () => {
  await abrir(() => pagina([]));
  assert.match(container.textContent, /Nenhuma ação registrada/);

  container.replaceChildren();
  await abrir(() => {
    throw new ErroApi(ERROS.SEM_PERMISSAO, 403, "A auditoria é para Coordenação, Direção e Administração.");
  });
  assert.match(container.textContent, /Acesso restrito/);
});

test("chips trocados rápido: a resposta lenta do primeiro não sobrescreve o segundo", async () => {
  const lentas = [];
  await mostrarAuditoria(container, {
    listar: (filtros) => {
      consultas.push(filtros);
      if (filtros.modulo === "todos") return Promise.resolve(pagina());
      return new Promise((resolver) => lentas.push(() => resolver(pagina(EVENTOS.filter((e) => e.modulo === filtros.modulo)))));
    },
  });
  await esperar();
  chip("Gestão").click();
  chip("Financeiro").click();
  lentas[1](); // Financeiro responde primeiro
  await esperar();
  lentas[0](); // Gestão chega tarde
  await esperar();
  assert.equal(chip("Financeiro").getAttribute("aria-pressed"), "true");
  assert.deepEqual([...container.querySelectorAll("#auditoria-lista li")].map((li) => li.dataset.modulo), ["financeiro"]);
  // a busca usa a página mais recente
  const busca = $("#auditoria-busca");
  busca.value = "paula";
  busca.dispatchEvent(new window.Event("input"));
  assert.match(container.textContent, /Nenhuma ação desta página corresponde/);
});

test("a busca acha pela frase e pelo detalhe que aparecem na linha", async () => {
  await abrir();
  const busca = $("#auditoria-busca");
  const codigos = () => [...container.querySelectorAll("#auditoria-lista li")].map((li) => li.dataset.codigo);
  busca.value = "aprovou a despesa";
  busca.dispatchEvent(new window.Event("input"));
  assert.deepEqual(codigos(), ["aprovar_lancamento"]);
  busca.value = "entrou no sistema";
  busca.dispatchEvent(new window.Event("input"));
  assert.deepEqual(codigos(), ["login"]);
  busca.value = "R$ 180,00 · Semear";
  busca.dispatchEvent(new window.Event("input"));
  assert.deepEqual(codigos(), ["aprovar_lancamento"]);
});

test("datas invertidas: o chip clicado não muda enquanto a consulta não acontece", async () => {
  await abrir();
  $("#auditoria-periodo").value = "datas";
  $("#auditoria-periodo").dispatchEvent(new window.Event("change"));
  await esperar();
  $("#auditoria-desde").value = "2026-11-30";
  $("#auditoria-ate").value = "2026-11-01";
  const antes = consultas.length;
  chip("Gestão").click();
  await esperar();
  assert.equal(consultas.length, antes);
  assert.equal(chip("Tudo").getAttribute("aria-pressed"), "true");
  assert.equal(chip("Gestão").getAttribute("aria-pressed"), "false");
});
