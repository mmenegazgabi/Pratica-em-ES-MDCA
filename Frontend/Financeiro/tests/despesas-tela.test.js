// Despesas (computador): a tela montada (jsdom) com a API simulada, para a Coordenação e o voluntário.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM('<!DOCTYPE html><body><span data-contador hidden>0</span><div id="c"></div></body>', { url: "http://localhost/Financeiro/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const revogadas = [];
URL.createObjectURL = () => "blob:fake-1";
URL.revokeObjectURL = (u) => revogadas.push(u);
const { mostrar } = await import("../telas/despesas.js");

const resposta = (status, corpo) => ({ ok: status < 400, status, headers: { get: () => "application/json" }, json: async () => corpo, text: async () => JSON.stringify(corpo) });
const container = () => document.getElementById("c");
const esperar = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const botoes = (raiz = container()) => [...raiz.querySelectorAll("button")];
const botao = (texto, raiz = container()) => botoes(raiz).find((b) => b.textContent === texto);
const haDias = (n) => new Date(Date.now() - n * 86400000).toISOString();

const orcamentos = [
  { id: "o1", projeto_id: "p1", projeto_nome: "Esporte na Praça", valor_total: 22000, saldo: 3100, percentual_consumido: 86 },
  { id: "o2", projeto_id: "p2", projeto_nome: "Arte e Cultura", valor_total: 9000, saldo: 4000, percentual_consumido: 55 },
];
const base = (id, extra) => ({
  id, orcamento_id: "o1", projeto_id: "p1", valor: 340, descricao: "Bolas e coletes", categoria: "Material", autor_id: "marcos-vieira",
  status: "pendente", conciliado: false, data_despesa: "2026-11-12", criado_em: "2026-11-12T12:00:00Z", aprovado_em: null, comprovante_url: "/arquivos/l1.jpg", ...extra,
});

let lancamentos;
let extrato;
let categorias;
let historico;
let chamadas;
let respostas;

function preparar() {
  lancamentos = [
    base("l1"),
    base("l2", { orcamento_id: "o2", projeto_id: "p2", valor: 86, descricao: "Lanche da oficina", categoria: "Alimentação", autor_id: "jessica-lima", autor_nome: "Jéssica Lima Prado", criado_em: "2026-11-10T12:00:00Z" }),
    base("l3", { status: "aprovado", valor: 48, descricao: "Passagens", categoria: "Transporte", aprovado_em: haDias(9) }),
    base("l4", { status: "aprovado", valor: 86, descricao: "Lanche aprovado", aprovado_em: haDias(2) }),
    base("l5", { status: "aprovado", valor: 12, descricao: "Já conciliada", conciliado: true, aprovado_em: haDias(20) }),
    base("l6", { status: "rejeitado", descricao: "Coisa", motivo_rejeicao: "Foto ilegível" }),
  ];
  extrato = [
    { id: "e1", data: "2026-11-14", descricao: "DEB LOJA ESPORTES", valor: -48, conciliado_com: null },
    { id: "e2", data: "2026-11-15", descricao: "PADARIA", valor: -86, conciliado_com: null },
    { id: "e3", data: "2026-11-01", descricao: "ANTIGO", valor: -12, conciliado_com: "l5" },
  ];
  categorias = ["Alimentação", "Material escolar", "Transporte"];
  historico = [
    { quando: "2026-11-12T13:00:00Z", quem: "Marcos", acao: "criar_lancamento", descricao: null },
    { quando: "2026-11-13T13:00:00Z", quem: "Luana", acao: "aprovar_lancamento", descricao: null },
  ];
  respostas = {};
}

function filtrar(u) {
  const consulta = new URLSearchParams(u.split("?")[1] || "");
  return lancamentos.filter(
    (l) => (!consulta.get("status") || l.status === consulta.get("status")) && (!consulta.has("conciliado") || String(l.conciliado) === consulta.get("conciliado")),
  );
}

function simular() {
  chamadas = [];
  globalThis.fetch = async (url, op = {}) => {
    const u = String(url).replace(/^https?:\/\/[^/]+/, "");
    const metodo = op.method || "GET";
    const corpo = typeof op.body === "string" ? JSON.parse(op.body) : op.body ?? null;
    chamadas.push({ metodo, url: u, corpo });
    const propria = respostas[`${metodo} ${u.split("?")[0]}`];
    if (propria) return propria(corpo);
    if (u.startsWith("/orcamentos")) return resposta(200, orcamentos);
    if (u.startsWith("/arquivos/")) return { ok: true, status: 200, blob: async () => new window.Blob(["x"], { type: "image/jpeg" }) };
    if (u.startsWith("/extrato")) {
      if (metodo === "POST") return resposta(201, { importados: 1, ignorados_repetidos: 0, itens: [] });
      return resposta(200, u.includes("em_aberto=true") ? extrato.filter((i) => !i.conciliado_com) : extrato);
    }
    if (u.startsWith("/categorias")) {
      if (metodo === "POST") {
        categorias = [...categorias, corpo.nome].sort();
        return resposta(201, corpo.nome);
      }
      if (metodo === "DELETE") {
        const nome = decodeURIComponent(u.split("/")[2]);
        categorias = categorias.filter((c) => c !== nome);
        return { ok: true, status: 204, headers: { get: () => null }, json: async () => { throw new Error("sem corpo"); } };
      }
      return resposta(200, categorias);
    }
    let achado = u.match(/^\/lancamentos\/([^/?]+)\/historico$/);
    if (achado) return resposta(200, historico);
    achado = u.match(/^\/lancamentos\/([^/?]+)\/(aprovar|rejeitar|conciliar)$/);
    if (achado) {
      const novo = { aprovar: { status: "aprovado", aprovado_em: new Date().toISOString() }, rejeitar: { status: "rejeitado" }, conciliar: { conciliado: true } }[achado[2]];
      lancamentos = lancamentos.map((l) => (l.id === achado[1] ? { ...l, ...novo } : l));
      if (achado[2] === "conciliar") extrato = extrato.map((i) => (i.id === corpo.referencia_extrato ? { ...i, conciliado_com: achado[1] } : i));
      return resposta(200, { id: achado[1] });
    }
    achado = u.match(/^\/lancamentos\/([^/?]+)$/);
    if (achado) {
      const l = lancamentos.find((x) => x.id === achado[1]);
      return resposta(200, { ...l, motivos_rejeicao_anteriores: [], referencia_extrato: null });
    }
    if (u.startsWith("/lancamentos")) return resposta(200, filtrar(u));
    return resposta(404, { detail: "?" });
  };
}

const coord = { papel: "coordenacao", nome: "Luana Ferraz" };
const voluntario = { papel: "voluntario_financeiro", nome: "Lucas Prado" };
const linhas = () => [...container().querySelectorAll(".despesas__linha")];
const pedidos = (metodo, inicio) => chamadas.filter((c) => c.metodo === metodo && c.url.startsWith(inicio));

async function abrirComo(sessao, parametros = {}, navegar = () => {}) {
  preparar();
  simular();
  await mostrar(container(), { parametros, sessao, navegar });
  await esperar();
}

// ---------- Coordenação ----------

test("test_coordenacao_abre_em_aguardando (pede status=pendente)", async () => {
  await abrirComo(coord);
  assert.ok(chamadas.some((c) => c.url === "/lancamentos?status=pendente"));
  assert.equal(container().querySelector("h1").textContent, "Despesas");
  const seletor = container().querySelector("select.despesas__seletor");
  assert.equal(seletor.selectedOptions[0].textContent, "Aguardando aprovação");
  assert.deepEqual([...seletor.options].map((o) => o.textContent), ["Aguardando aprovação", "Aprovadas", "Rejeitadas", "Todas"]);
  assert.equal(linhas().length, 2);
  // Quem espera há mais tempo primeiro. Quem lançou: o nome da conta (autor_nome) ou, sem
  // conta, o montado do id.
  assert.match(linhas()[0].textContent, /Lanche da oficina.*Jéssica Lima Prado · Arte e Cultura · Alimentação.*R\$\s86,00/);
  assert.match(linhas()[1].textContent, /Bolas e coletes.*Marcos Vieira · Esporte na Praça · Material.*R\$\s340,00/);
  assert.equal(document.querySelector("[data-contador]").textContent, "2");
});

test("coordenação: o seletor navega pela rota (status)", async () => {
  const destinos = [];
  await abrirComo(coord, {}, (h) => destinos.push(h));
  const seletor = container().querySelector("select.despesas__seletor");
  seletor.value = "aprovado";
  seletor.dispatchEvent(new window.Event("change"));
  assert.deepEqual(destinos, ["#/despesas?status=aprovado"]);
});

test("coordenação em Todas pede a lista inteira e mostra a situação de cada uma", async () => {
  await abrirComo(coord, { status: "todos" });
  assert.ok(chamadas.some((c) => c.url === "/lancamentos"));
  assert.equal(linhas().length, 6);
  assert.match(container().textContent, /Rejeitada/);
});

test("test_aprovar_destaque_rejeitar_contorno", async () => {
  await abrirComo(coord);
  linhas()[1].click();
  await esperar();
  const painel = container().querySelector(".painel-lateral");
  assert.ok(painel);
  assert.equal(painel.querySelector("img").getAttribute("src"), "blob:fake-1");
  const aprovar = botao("Aprovar", painel);
  const rejeitar = botao("Rejeitar", painel);
  assert.ok(aprovar.classList.contains("btn") && aprovar.classList.contains("primary"));
  assert.ok(rejeitar.classList.contains("btn--sec"));
  assert.ok(!rejeitar.classList.contains("primary"));
  // Uma ação principal na tela.
  assert.equal(container().querySelectorAll(".btn.primary").length, 1);
});

test("coordenação: aprovar pede confirmação, aprova e atualiza a lista e o contador", async () => {
  await abrirComo(coord, { abrir: "l1" });
  botao("Aprovar", container().querySelector(".painel-lateral")).click();
  const dialogo = container().querySelector("dialog");
  assert.match(dialogo.textContent, /serão debitados do saldo/);
  dialogo.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true }));
  await esperar();
  assert.equal(pedidos("PATCH", "/lancamentos/l1/aprovar").length, 1);
  assert.equal(container().querySelector(".painel-lateral"), null);
  assert.equal(linhas().length, 1);
  assert.equal(document.querySelector("[data-contador]").textContent, "1");
});

test("coordenação: rejeitar exige o motivo (diálogo de hoje) e envia", async () => {
  await abrirComo(coord, { abrir: "l1" });
  botao("Rejeitar", container().querySelector(".painel-lateral")).click();
  const dialogo = container().querySelector("dialog");
  dialogo.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true }));
  assert.match(dialogo.querySelector("[role=alert]").textContent, /Informe o motivo da rejeição\./);
  assert.equal(pedidos("PATCH", "/lancamentos/l1/rejeitar").length, 0);
  dialogo.querySelector("textarea").value = "  Recibo ilegível ";
  dialogo.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true }));
  await esperar();
  assert.deepEqual(pedidos("PATCH", "/lancamentos/l1/rejeitar")[0].corpo, { motivo: "Recibo ilegível" });
  assert.equal(container().querySelector("dialog"), null);
  assert.equal(linhas().length, 1);
});

test("coordenação: rejeitada mostra o motivo e não tem ações; o histórico aparece ao abrir", async () => {
  await abrirComo(coord, { status: "rejeitado", abrir: "l6" });
  const painel = container().querySelector(".painel-lateral");
  assert.match(painel.textContent, /Motivo: Foto ilegível/);
  assert.equal(botao("Aprovar", painel), undefined);
  assert.equal(painel.querySelector("h2").textContent, "Histórico");
  assert.ok(pedidos("GET", "/lancamentos/l6/historico").length);
});

test("coordenação: comprovante em PDF vira link e o blob é liberado ao fechar", async () => {
  preparar();
  simular();
  respostas["GET /arquivos/l1.jpg"] = () => ({ ok: true, status: 200, blob: async () => new window.Blob(["x"], { type: "application/pdf" }) });
  revogadas.length = 0;
  await mostrar(container(), { parametros: { abrir: "l1" }, sessao: coord, navegar() {} });
  await esperar();
  assert.equal(container().querySelector(".painel-lateral a").textContent, "Abrir comprovante");
  container().querySelector("[aria-label='Fechar painel']").click();
  assert.equal(container().querySelector(".painel-lateral"), null);
  assert.deepEqual(revogadas, ["blob:fake-1"]);
});

test("test_menu_mais_com_importar_e_categorias", async () => {
  await abrirComo(coord);
  const topo = container().querySelector(".despesas__topo");
  const mais = topo.querySelector('[aria-label="Mais ações"]');
  assert.ok(mais, "duas secundárias viram o menu ⋯");
  assert.equal(mais.textContent, "⋯");
  assert.deepEqual([...topo.querySelectorAll(".menu-mais__item")].map((b) => b.textContent), ["Importar extrato", "Categorias"]);
  assert.equal(topo.querySelector(".btn.primary"), null);
});

test("test_dialogo_de_categorias_inclui (POST /categorias) e retira", async () => {
  await abrirComo(coord);
  botao("Categorias").click();
  await esperar();
  const dialogo = container().querySelector("dialog.dialogo");
  assert.equal(dialogo.querySelector("h2").textContent, "Categorias");
  assert.deepEqual([...dialogo.querySelectorAll("li .categoria__nome")].map((s) => s.textContent), categorias);
  assert.equal(dialogo.querySelectorAll("li button").length, 3);
  assert.ok([...dialogo.querySelectorAll("li button")].every((b) => b.textContent === "Retirar"));

  dialogo.querySelector("input").value = "  Limpeza ";
  botao("Incluir", dialogo).click();
  await esperar();
  assert.deepEqual(pedidos("POST", "/categorias")[0].corpo, { nome: "Limpeza" });
  assert.ok([...dialogo.querySelectorAll("li .categoria__nome")].some((s) => s.textContent === "Limpeza"));
  assert.equal(dialogo.querySelector("input").value, "");

  const item = [...dialogo.querySelectorAll("li")].find((li) => li.textContent.includes("Material escolar"));
  botao("Retirar", item).click();
  await esperar();
  assert.equal(pedidos("DELETE", "/categorias/")[0].url, "/categorias/Material%20escolar");
  assert.ok(![...dialogo.querySelectorAll("li")].some((li) => li.textContent.includes("Material escolar")));
});

test("categorias: nome vazio não vai à API e a recusa do servidor aparece", async () => {
  await abrirComo(coord);
  respostas["POST /categorias"] = () => resposta(400, { detail: "Categoria já existe." });
  botao("Categorias").click();
  await esperar();
  const dialogo = container().querySelector("dialog.dialogo");
  botao("Incluir", dialogo).click();
  await esperar();
  assert.equal(pedidos("POST", "/categorias").length, 0);
  assert.match(dialogo.querySelector("[role=alert]").textContent, /Informe o nome da categoria/);
  dialogo.querySelector("input").value = "Transporte";
  botao("Incluir", dialogo).click();
  await esperar();
  assert.match(dialogo.querySelector("[role=alert]").textContent, /Categoria já existe\./);
});

test("coordenação: Importar extrato pelo ⋯ envia o CSV", async () => {
  await abrirComo(coord);
  const entrada = container().querySelector('input[type="file"]');
  assert.equal(entrada.getAttribute("accept"), ".csv,text/csv");
  let abriu = false;
  entrada.click = () => { abriu = true; };
  botao("Importar extrato").click();
  assert.ok(abriu);
  Object.defineProperty(entrada, "files", { value: [new window.File(["x"], "banco.csv", { type: "text/csv" })], configurable: true });
  entrada.dispatchEvent(new window.Event("change"));
  await esperar();
  assert.equal(pedidos("POST", "/extrato").length, 1);
  assert.match(container().querySelector('[role="status"]').textContent, /1 item importado, 0 repetidos ignorados/);
});

test("falha da API mostra a mensagem", async () => {
  globalThis.fetch = async () => { throw new Error("offline"); };
  await mostrar(container(), { parametros: {}, sessao: coord, navegar() {} });
  assert.match(container().textContent, /Não foi possível carregar as despesas/);
});

// ---------- Voluntário financeiro ----------

test("test_voluntario_abre_em_a_conciliar", async () => {
  await abrirComo(voluntario);
  assert.ok(chamadas.some((c) => c.url === "/lancamentos?status=aprovado&conciliado=false"));
  const seletor = container().querySelector("select.despesas__seletor");
  assert.equal(seletor.selectedOptions[0].textContent, "A conciliar");
  assert.deepEqual([...seletor.options].map((o) => o.textContent), ["A conciliar", "Conciliadas", "Todas"]);
  // Aprovadas há mais tempo primeiro.
  assert.deepEqual(linhas().map((l) => l.querySelector(".despesas__descricao").textContent), ["Passagens", "Lanche aprovado"]);
  assert.match(linhas()[0].textContent, /aprovada há 9 dias/);
  assert.equal(document.querySelector("[data-contador]").textContent, "2");
});

test("test_tag_7_dias na lista: aprovada há 9 dias tem a tag; há 2, não", async () => {
  await abrirComo(voluntario);
  const [antiga, recente] = linhas();
  assert.equal(antiga.querySelector(".etiqueta--atraso").textContent, "+7 dias");
  assert.equal(recente.querySelector(".etiqueta--atraso"), null);
});

test("test_historico_aparece_ao_escolher (GET /lancamentos/l3/historico) e Conciliar no item do extrato", async () => {
  await abrirComo(voluntario);
  linhas()[0].click();
  await esperar();
  assert.equal(pedidos("GET", "/lancamentos/l3/historico").length, 1);
  const painel = container().querySelector(".painel-lateral");
  assert.equal(painel.querySelector("h2").textContent, "Histórico");
  assert.deepEqual([...painel.querySelectorAll(".despesas__historico li")].map((li) => li.textContent), ["12/11 · Marcos lançou", "13/11 · Luana aprovou"]);
  // Só o item do extrato com o mesmo valor (e em aberto) aparece; único, já vem escolhido.
  const itens = [...painel.querySelectorAll(".despesas__extrato [role=radio]")];
  assert.equal(itens.length, 1);
  assert.match(itens[0].textContent, /DEB LOJA ESPORTES.*14\/11.*−R\$\s48,00/);
  assert.equal(itens[0].getAttribute("aria-checked"), "true");
  const conciliar = botao("Conciliar", painel);
  assert.ok(conciliar.classList.contains("primary"));
  conciliar.click();
  await esperar();
  assert.deepEqual(pedidos("PATCH", "/lancamentos/l3/conciliar")[0].corpo, { referencia_extrato: "e1" });
  assert.equal(linhas().length, 1);
  assert.equal(document.querySelector("[data-contador]").textContent, "1");
  assert.match(container().querySelector('[role="status"]').textContent, /conciliad/);
});

test("voluntário: sem item do extrato com o mesmo valor, não há Conciliar", async () => {
  preparar();
  extrato = extrato.filter((i) => i.id !== "e1");
  simular();
  await mostrar(container(), { parametros: {}, sessao: voluntario, navegar() {} });
  await esperar();
  linhas()[0].click();
  await esperar();
  const painel = container().querySelector(".painel-lateral");
  assert.match(painel.textContent, /Nenhum item do extrato com o mesmo valor/);
  assert.equal(botao("Conciliar", painel), undefined);
  assert.equal(painel.querySelector("h2").textContent, "Histórico");
});

test("voluntário com extrato: Importar extrato é a única secundária, em contorno", async () => {
  await abrirComo(voluntario);
  const topo = container().querySelector(".despesas__topo");
  assert.equal(topo.querySelector('[aria-label="Mais ações"]'), null);
  const importar = botao("Importar extrato", topo);
  assert.ok(importar.classList.contains("btn--sec"));
  assert.equal(container().querySelectorAll(".btn.primary").length, 0);
});

test("test_voluntario_sem_extrato_ve_so_importar", async () => {
  preparar();
  extrato = [];
  simular();
  await mostrar(container(), { parametros: {}, sessao: voluntario, navegar() {} });
  await esperar();
  assert.match(container().textContent, /Importe o extrato do banco para começar/);
  assert.equal(container().querySelector("select"), null);
  assert.equal(linhas().length, 0);
  const visiveis = botoes().filter((b) => !b.closest("[hidden]"));
  assert.deepEqual(visiveis.map((b) => b.textContent), ["Importar extrato"]);
  assert.ok(visiveis[0].classList.contains("primary"));
  // Importado, a lista aparece.
  respostas["POST /extrato"] = () => {
    extrato = [{ id: "e1", data: "2026-11-14", descricao: "DEB LOJA ESPORTES", valor: -48, conciliado_com: null }];
    return resposta(201, { importados: 1, ignorados_repetidos: 0, itens: [] });
  };
  const entrada = container().querySelector('input[type="file"]');
  Object.defineProperty(entrada, "files", { value: [new window.File(["x"], "banco.csv", { type: "text/csv" })], configurable: true });
  entrada.dispatchEvent(new window.Event("change"));
  await esperar();
  assert.equal(linhas().length, 2);
  assert.match(container().querySelector('[role="status"]').textContent, /1 item importado/);
});

test("voluntário: arquivo acima de 1 MB nem é enviado", async () => {
  await abrirComo(voluntario);
  const entrada = container().querySelector('input[type="file"]');
  Object.defineProperty(entrada, "files", { value: [new window.File([new Uint8Array(1024 * 1024 + 1)], "grande.csv", { type: "text/csv" })], configurable: true });
  entrada.dispatchEvent(new window.Event("change"));
  await esperar();
  assert.equal(pedidos("POST", "/extrato").length, 0);
  assert.match(container().querySelector('[role="alert"]').textContent, /Arquivo acima de 1 MB/);
});

test("test_voluntario_nao_ve_numero_de_orcamento", async () => {
  await abrirComo(voluntario);
  linhas()[0].click();
  await esperar();
  assert.equal(pedidos("GET", "/orcamentos").length, 0, "nem pede os orçamentos");
  const texto = container().textContent;
  assert.doesNotMatch(texto, /Restam|Saldo|orçamento|R\$\s22\.000|R\$\s3\.100/i);
  assert.equal(botao("Aprovar"), undefined);
  assert.equal(botao("Categorias"), undefined);
});

// ---------- Conciliada: mostra o item do extrato, nunca o id interno ----------

test("despesa conciliada mostra a descrição e a data do item do extrato (voluntário)", async () => {
  preparar();
  simular();
  respostas["GET /lancamentos/l5"] = () => resposta(200, { ...lancamentos.find((l) => l.id === "l5"), motivos_rejeicao_anteriores: [], referencia_extrato: "e3" });
  await mostrar(container(), { parametros: { status: "conciliado", abrir: "l5" }, sessao: voluntario, navegar() {} });
  await esperar();
  const painel = container().querySelector(".painel-lateral");
  assert.ok(painel, "painel aberto");
  assert.match(painel.textContent, /Conciliada ANTIGO · 01\/11/);
  assert.doesNotMatch(painel.textContent, /\be3\b/);
});

test("despesa conciliada sem o item na lista do extrato diz só 'Conciliada' (sem id interno)", async () => {
  preparar();
  simular();
  extrato = extrato.filter((i) => i.id !== "e3");
  respostas["GET /lancamentos/l5"] = () => resposta(200, { ...lancamentos.find((l) => l.id === "l5"), motivos_rejeicao_anteriores: [], referencia_extrato: "e3" });
  await mostrar(container(), { parametros: { status: "conciliado", abrir: "l5" }, sessao: voluntario, navegar() {} });
  await esperar();
  const painel = container().querySelector(".painel-lateral");
  assert.ok(painel, "painel aberto");
  assert.equal(painel.querySelector(".etiqueta--conciliado").parentElement.textContent, "Conciliada");

  // A Coordenação não carrega o extrato: também só "Conciliada".
  preparar();
  simular();
  respostas["GET /lancamentos/l5"] = () => resposta(200, { ...lancamentos.find((l) => l.id === "l5"), motivos_rejeicao_anteriores: [], referencia_extrato: "e3" });
  await mostrar(container(), { parametros: { status: "aprovado", abrir: "l5" }, sessao: coord, navegar() {} });
  await esperar();
  const doCoord = container().querySelector(".painel-lateral");
  assert.ok(doCoord);
  assert.equal(doCoord.querySelector(".etiqueta--conciliado").parentElement.textContent, "Conciliada");
});

test("aprovar sem o nome do programa fala 'do programa', não o id", async () => {
  preparar();
  simular();
  lancamentos = [base("l1", { orcamento_id: "desconhecido", projeto_id: "p-interno-9" })];
  await mostrar(container(), { parametros: { abrir: "l1" }, sessao: coord, navegar() {} });
  await esperar();
  botao("Aprovar", container().querySelector(".painel-lateral")).click();
  const texto = container().querySelector("dialog").textContent;
  assert.match(texto, /do programa serão debitados do saldo/);
  assert.doesNotMatch(texto, /p-interno-9/);
});
