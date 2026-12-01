// Redesign Financeiro · celular do educador — testes da TELA de verdade.
//
// Carrega Frontend/Financeiro/lancamento/index.html + lancamento.js num
// navegador simulado (jsdom), com a API simulada em memória, e percorre o
// fluxo "fotografa agora, completa depois" como o educador faria.
//
// Rodar em Frontend/Financeiro:  npm install  (uma vez)  e  node --test

import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { sessaoDeTeste } from "./ajuda-sessao.js";

let JSDOM = null;
let VirtualConsole = null;
try {
  ({ JSDOM, VirtualConsole } = await import("jsdom"));
} catch {
  /* sem jsdom: os testes abaixo são pulados com aviso */
}
const SEM_JSDOM = JSDOM ? false : "jsdom não instalado — rode `npm install` em Frontend/Financeiro";

const HTML = await readFile(new URL("../lancamento/index.html", import.meta.url), "utf8");
const API = "https://pratica-em-es-mdca-547285598829.southamerica-east1.run.app";
const SESSAO_EDUCADOR = { papeis: ["educador"], nome: "Marcos Vieira", id: "u-marcos", token: "token-de-teste" };

const CATEGORIAS = ["Materiais", "Alimentação", "Transporte"];

function orcamento(id, projeto_nome, extra = {}) {
  return { id, projeto_id: `p-${id}`, projeto_nome, data_inicio: "2026-01-01", data_fim: "2026-12-31", valor_total: 10000, saldo: 7500, percentual_consumido: 25, ...extra };
}

function dadosIniciais() {
  return {
    orcamentos: [orcamento("orc-leitura", "Leitura"), orcamento("orc-esporte", "Esporte")],
    lancamentos: [
      { id: "l1", orcamento_id: "orc-leitura", projeto_id: "p-orc-leitura", valor: 180, descricao: "Livros", categoria: "Materiais", data_despesa: "2026-10-22", status: "aprovado", motivo_rejeicao: null, comprovante_url: "/comprovantes/2026/10/a.jpg", criado_em: "2026-10-22T12:00:00Z" },
      { id: "l2", orcamento_id: "orc-esporte", projeto_id: "p-orc-esporte", valor: 64, descricao: "Lanche do treino", categoria: "Alimentação", data_despesa: "2026-10-23", status: "rejeitado", motivo_rejeicao: "A nota está cortada.", comprovante_url: "/comprovantes/2026/10/b.jpg", criado_em: "2026-10-23T12:00:00Z" },
      { id: "l3", orcamento_id: "orc-leitura", projeto_id: "p-orc-leitura", valor: 45, descricao: "Ônibus", categoria: "Transporte", data_despesa: "2026-10-24", status: "pendente", motivo_rejeicao: null, comprovante_url: "/comprovantes/2026/10/c.jpg", criado_em: "2026-10-24T12:00:00Z" },
    ],
    rascunhos: [
      { id: "r1", criado_em: "2026-10-20T13:42:00Z", comprovante_url: "/comprovantes/2026/10/r1.jpg", nome_original: "r1.jpg", content_type: "image/jpeg", tamanho: 10 },
    ],
    categorias: CATEGORIAS,
    notificacoes: [
      { id: "n1", lancamento_id: "l2", tipo: "lancamento_rejeitado", mensagem: "Lançamento de R$ 64,00 foi rejeitado. Motivo: A nota está cortada.", motivo: "A nota está cortada.", lida: false, criada_em: "2026-10-25T12:00:00Z" },
    ],
  };
}

let versao = 0;
let janelaAberta = null;

afterEach(() => {
  janelaAberta?.close(); // encerra os temporizadores da página
  janelaAberta = null;
});

async function esperar(condicao, descricao = "condição", limiteMs = 2000) {
  const inicio = Date.now();
  while (!condicao()) {
    if (Date.now() - inicio > limiteMs) throw new Error(`Tempo esgotado esperando: ${descricao}`);
    await new Promise((ok) => setTimeout(ok, 5));
  }
}

const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status });

/** Abre a página com a API simulada. `responder(metodo, caminho)` pode sobrepor uma rota. */
/** `sessao` = opções de sessaoDeTeste (sessão da plataforma), ou null para abrir sem sessão. */
async function abrirTela({ sessao = SESSAO_EDUCADOR, hash = "", dados = dadosIniciais(), responder } = {}) {
  // A saída por 401 chama location.assign, que o jsdom não navega: ignora só esse aviso.
  const virtualConsole = new VirtualConsole();
  let saidas = 0; // quantas vezes a página tentou navegar (location.assign)
  virtualConsole.sendTo(console, { omitJSDOMErrors: true });
  virtualConsole.on("jsdomError", (erro) => {
    if (/Not implemented: navigation/.test(erro.message)) saidas += 1;
    else console.error(erro);
  });
  const dom = new JSDOM(HTML, { url: `https://mdca-sistema.pages.dev/Financeiro/lancamento/${hash}`, virtualConsole });
  const { window } = dom;
  janelaAberta = window;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.localStorage = window.localStorage;
  globalThis.sessionStorage = window.sessionStorage;
  if (sessao) sessaoDeTeste(sessao);

  const chamadas = [];
  globalThis.fetch = async (url, opcoes = {}) => {
    const metodo = opcoes.method || "GET";
    const caminho = url.replace(API, "").split("?")[0];
    chamadas.push({ url, caminho, metodo, headers: opcoes.headers || {}, corpo: opcoes.body });
    const sobreposta = await responder?.(metodo, caminho);
    if (sobreposta) return json(sobreposta.corpo, sobreposta.status);

    if (metodo === "GET" && caminho === "/categorias") return json(dados.categorias);
    if (metodo === "GET" && caminho === "/orcamentos") return json(dados.orcamentos);
    if (metodo === "GET" && caminho === "/lancamentos") return json(dados.lancamentos);
    if (metodo === "GET" && caminho === "/rascunhos") return json(dados.rascunhos);
    if (metodo === "GET" && caminho === "/notificacoes") return json(dados.notificacoes);
    if (metodo === "GET" && caminho.startsWith("/comprovantes/")) {
      return new Response(new Blob([new Uint8Array(4)], { type: "image/jpeg" }), { status: 200 });
    }
    if (metodo === "POST" && caminho === "/rascunhos") {
      const novo = { id: "r-novo", criado_em: new Date().toISOString(), comprovante_url: "/comprovantes/2026/10/novo.jpg", content_type: "image/jpeg" };
      dados.rascunhos = [novo, ...dados.rascunhos];
      return json(novo, 201);
    }
    let achado = caminho.match(/^\/rascunhos\/([^/]+)\/completar$/);
    if (metodo === "POST" && achado) {
      dados.rascunhos = dados.rascunhos.filter((r) => r.id !== achado[1]);
      return json({ id: "l-novo", status: "pendente" }, 201);
    }
    achado = caminho.match(/^\/lancamentos\/([^/]+)$/);
    if (metodo === "GET" && achado) {
      const l = dados.lancamentos.find((x) => x.id === achado[1]);
      return l ? json({ ...l, motivos_rejeicao_anteriores: [] }) : json({ detail: "Lançamento não encontrado" }, 404);
    }
    achado = caminho.match(/^\/lancamentos\/([^/]+)\/reenviar$/);
    if (metodo === "PATCH" && achado) {
      const l = dados.lancamentos.find((x) => x.id === achado[1]);
      l.status = "pendente";
      return json({ ...l, motivos_rejeicao_anteriores: ["A nota está cortada."] });
    }
    if (metodo === "PATCH" && /^\/notificacoes\/[^/]+\/lida$/.test(caminho)) return json({});
    return json({ detail: "rota não simulada" }, 404);
  };

  versao += 1;
  await import(`../lancamento/lancamento.js?tela=${versao}`);

  const $ = (id) => window.document.getElementById(id);
  const texto = () => window.document.getElementById("tela").textContent;
  return { window, $, texto, chamadas, dados, saidas: () => saidas, de: (metodo, caminho) => chamadas.filter((c) => c.metodo === metodo && c.caminho === caminho) };
}

async function irPara(tela, hash) {
  tela.window.location.hash = hash;
  await new Promise((ok) => setTimeout(ok, 0));
}

function digitar(tela, id, valor) {
  const campo = tela.$(id);
  campo.value = valor;
  campo.dispatchEvent(new tela.window.Event("input", { bubbles: true }));
}

function botaoComTexto(tela, texto) {
  return [...tela.window.document.querySelectorAll("button")].find((b) => b.textContent === texto);
}

/** Faz o computador ou o celular: `toque` simula tela de toque (câmera do aparelho). */
function simularAparelho(tela, { toque }) {
  tela.window.matchMedia = (consulta) => ({ matches: toque && consulta === "(pointer: coarse)", media: consulta });
}

/** Conta os cliques num <input type=file> (o jsdom não abre seletor nenhum). */
function contarCliques(entrada) {
  const contagem = { cliques: 0 };
  entrada.click = () => (contagem.cliques += 1);
  return contagem;
}

/**
 * Webcam simulada: `getUserMedia` resolve com uma trilha (ou rejeita com `erro`), e o
 * canvas devolve um JPEG. Sem `webcam`, o navegador não tem getUserMedia.
 */
function simularWebcam(tela, { erro = null, semWebcam = false } = {}) {
  const trilha = { paradas: 0, stop() { this.paradas += 1; } };
  const pedidos = [];
  const mediaDevices = semWebcam
    ? undefined
    : {
        getUserMedia: async (restricoes) => {
          pedidos.push(restricoes);
          if (erro) throw Object.assign(new Error(erro), { name: erro });
          return { getTracks: () => [trilha] };
        },
      };
  Object.defineProperty(tela.window.navigator, "mediaDevices", { value: mediaDevices, configurable: true });
  tela.window.HTMLMediaElement.prototype.play = () => Promise.resolve();
  tela.window.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} });
  tela.window.HTMLCanvasElement.prototype.toBlob = function (pronto, tipo) {
    pronto(new Blob([new Uint8Array(3000)], { type: tipo }));
  };
  return { trilha, pedidos };
}

const visivel = (no) => Boolean(no) && !no.hidden;

async function enviarFormulario(tela, id) {
  tela.$(id).dispatchEvent(new tela.window.Event("submit", { bubbles: true, cancelable: true }));
  await new Promise((ok) => setTimeout(ok, 20));
}

// --- Entrada pela sessão da plataforma ---------------------------------------

describe("sessão da plataforma", { skip: SEM_JSDOM }, () => {
  test("com sessão de educador: requisições levam o token da sessão e o papel educador", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    const [chamada] = tela.de("GET", "/lancamentos");
    assert.equal(chamada.headers.Authorization, "Bearer token-de-teste");
    assert.equal(chamada.headers["X-Papel-Usuario"], "educador");
    assert.equal("X-Usuario-Id" in chamada.headers, false);
    assert.equal(tela.saidas(), 0);
  });

  test("educador com outro papel salvo usa educador sem trocar o papel do computador", async () => {
    const tela = await abrirTela({ sessao: { papeis: ["coordenacao", "educador"], papel: "coordenacao", nome: "Marcos Vieira" } });
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    assert.equal(tela.window.localStorage.getItem("mdca.financeiro.papel"), "coordenacao");
    assert.equal(tela.de("GET", "/lancamentos")[0].headers["X-Papel-Usuario"], "educador");
  });

  test("sem sessão: vai para a página inicial sem nenhuma chamada", async () => {
    const tela = await abrirTela({ sessao: null });
    await esperar(() => tela.saidas() > 0, "ida para ../../");
    assert.equal(tela.de("GET", "/lancamentos").length, 0);
  });

  test("pessoa sem o papel educador vê o aviso com link para o início do Financeiro", async () => {
    const tela = await abrirTela({ sessao: { papeis: ["coordenacao"], nome: "Luana" } });
    await esperar(() => tela.$("aviso-educadores"), "aviso de educadores");
    assert.equal(tela.$("aviso-educadores").textContent, "Este app é para educadores.");
    assert.equal(tela.$("link-inicio").getAttribute("href"), "../");
    assert.equal(tela.$("abas").hidden, true);
    assert.equal(tela.de("GET", "/lancamentos").length, 0);
    assert.equal(tela.saidas(), 0);
  });

  test("sessão recusada pela API (401) apaga a sessão e volta para a página inicial", async () => {
    const tela = await abrirTela({ responder: () => ({ status: 401, corpo: { detail: "Sessão expirada." } }) });
    await esperar(() => tela.saidas() > 0, "ida para ../../");
    assert.equal(tela.window.localStorage.getItem("mdca.sessao"), null);
  });
});

// --- Minhas despesas ---------------------------------------------------------

describe("Minhas despesas", { skip: SEM_JSDOM }, () => {
  test("test_lista_unica_sem_secoes", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    assert.equal(tela.$("secao-ajuste"), null);
    assert.equal(tela.$("secao-completar"), null);
    assert.equal(tela.$("secao-enviadas"), null);
    assert.equal(tela.window.document.querySelectorAll("section").length, 0);
    assert.equal(tela.window.document.querySelector("h1").textContent, "Minhas despesas");
    assert.equal(tela.$("abas").hidden, false);
    assert.equal(tela.window.document.querySelector('[data-aba="despesas"]').getAttribute("aria-current"), "page");
    assert.match(tela.texto(), /Escolher da galeria ou arquivo/);
  });

  test("test_ajuste_primeiro e test_situacao_escrita_em_cada_item", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    const itens = [...tela.$("lista-despesas").querySelectorAll(".item")].map((a) => a.textContent);
    assert.equal(itens.length, 4);
    assert.match(itens[0], /Alimentação.*Esporte · 23\/10.*R\$\s?64,00.*Precisa de ajuste/);
    assert.match(itens[1], /A completar/);
    assert.match(itens[2], /Transporte.*Leitura · 24\/10.*Em análise/);
    assert.match(itens[3], /Materiais.*Leitura · 22\/10.*Aprovada/);
    // O motivo só aparece ao abrir a despesa.
    assert.doesNotMatch(tela.texto(), /A nota está cortada/);
  });

  test("test_restam_do_programa_aparece", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    assert.match(tela.texto(), /Restam R\$\s?7\.500,00 de R\$\s?10\.000,00/);
  });

  test("sem orçamento vigente, a linha diz isso", async () => {
    const dados = dadosIniciais();
    dados.orcamentos = [orcamento("orc-leitura", "Leitura", { data_inicio: "2020-01-01", data_fim: "2020-12-31" })];
    const tela = await abrirTela({ dados });
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    assert.match(tela.texto(), /Sem orçamento vigente/);
  });

  test("sem nenhum orçamento, a linha diz 'Sem orçamento vigente'", async () => {
    const dados = dadosIniciais();
    dados.orcamentos = [];
    const tela = await abrirTela({ dados });
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    assert.match(tela.texto(), /Sem orçamento vigente/);
  });

  test("o detalhe da despesa abre mesmo se /categorias falhar", async () => {
    const tela = await abrirTela({
      hash: "#/despesa/l2",
      responder: (metodo, caminho) => (caminho === "/categorias" ? { status: 500, corpo: { detail: "erro" } } : null),
    });
    await esperar(() => tela.$("motivo-rejeicao"), "motivo");
    assert.equal(tela.de("GET", "/categorias").length, 0);
  });

  test("'Ver todas' só aparece com mais de 5 aprovadas e mostra todas", async () => {
    const dados = dadosIniciais();
    dados.lancamentos = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...dados.lancamentos[0], id: `x${n}`, criado_em: `2026-10-0${n}T10:00:00Z` }));
    const tela = await abrirTela({ dados });
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    assert.equal(tela.$("lista-despesas").querySelectorAll(".item").length, 6); // 1 rascunho + 5 aprovadas

    botaoComTexto(tela, "Ver todas").click();
    await esperar(() => tela.$("lista-despesas")?.querySelectorAll(".item").length === 8, "todas as despesas");
    assert.equal(botaoComTexto(tela, "Ver todas"), undefined);
  });
});

// --- Câmera e completar ------------------------------------------------------

describe("fotografar e completar", { skip: SEM_JSDOM }, () => {
  test("a foto vira rascunho e o aviso oferece 'Completar agora'", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    assert.equal(tela.$("campo-camera").getAttribute("capture"), "environment");
    assert.equal(tela.$("campo-camera").getAttribute("accept"), "image/*");

    const foto = new File([new Uint8Array(2048)], "nota.jpg", { type: "image/jpeg" });
    Object.defineProperty(tela.$("campo-camera"), "files", { value: [foto], configurable: true });
    tela.$("campo-camera").dispatchEvent(new tela.window.Event("change"));
    await esperar(() => /A completar/.test(tela.$("aviso-flutuante").textContent), "aviso da foto");

    const [envio] = tela.de("POST", "/rascunhos");
    assert.equal(envio.corpo.get("comprovante").name, "nota.jpg");
    assert.match(tela.$("aviso-flutuante").textContent, /Foto salva em "A completar"/);
    const acao = tela.$("aviso-flutuante").querySelector("a");
    assert.equal(acao.textContent, "Completar agora");
    assert.equal(acao.getAttribute("href"), "#/completar/r-novo");
    await esperar(() => (tela.$("lista-despesas")?.textContent.match(/A completar/g) || []).length === 2, "lista atualizada");
  });

  test("arquivo que não é foto nem PDF não é enviado", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    const doc = new File([new Uint8Array(10)], "nota.docx", { type: "application/msword" });
    Object.defineProperty(tela.$("campo-galeria"), "files", { value: [doc], configurable: true });
    tela.$("campo-galeria").dispatchEvent(new tela.window.Event("change"));
    await esperar(() => !tela.$("aviso-flutuante").hidden, "aviso");
    assert.match(tela.$("aviso-flutuante").textContent, /foto|PDF/);
    assert.equal(tela.de("POST", "/rascunhos").length, 0);
  });

  test("completar: data da foto, último projeto usado, categoria por botão, envia sem a foto", async () => {
    const tela = await abrirTela({ hash: "#/completar/r1" });
    await esperar(() => tela.$("form-despesa"), "formulário de completar");

    const criada = new Date("2026-10-20T13:42:00Z");
    const esperada = `${criada.getFullYear()}-${String(criada.getMonth() + 1).padStart(2, "0")}-${String(criada.getDate()).padStart(2, "0")}`;
    assert.equal(tela.$("campo-data").value, esperada);
    assert.equal(tela.$("campo-projeto").value, "orc-leitura"); // l3 é a mais recente
    assert.equal(tela.$("abas").hidden, true);
    const categorias = [...tela.$("campo-categoria").querySelectorAll("button")];
    assert.deepEqual(categorias.map((b) => b.textContent), ["Materiais", "Alimentação", "Transporte"]);

    categorias[0].click();
    assert.equal(tela.$("campo-categoria").querySelector("[aria-pressed=true]").textContent, "Materiais");
    digitar(tela, "campo-valor", "180,00");
    digitar(tela, "campo-descricao", "  Livros para a oficina ");
    await enviarFormulario(tela, "form-despesa");
    await esperar(() => tela.window.location.hash === "#/", "volta para Minhas despesas");

    const [envio] = tela.de("POST", "/rascunhos/r1/completar");
    assert.equal(envio.corpo.get("orcamento_id"), "orc-leitura");
    assert.equal(envio.corpo.get("categoria"), "Materiais");
    assert.equal(envio.corpo.get("valor"), "180.00");
    assert.equal(envio.corpo.get("descricao"), "Livros para a oficina");
    assert.equal(envio.corpo.get("data_despesa"), esperada);
    assert.equal(envio.corpo.has("comprovante"), false);
    assert.equal(tela.$("aviso-flutuante").textContent, "Despesa enviada para aprovação");

    tela.window.location.hash = "#/avisos";
    await esperar(() => tela.$("aviso-flutuante").hidden, "aviso some ao trocar de aba");
  });

  test("completar sem valor e sem categoria não envia e aponta os campos", async () => {
    const tela = await abrirTela({ hash: "#/completar/r1" });
    await esperar(() => tela.$("form-despesa"), "formulário de completar");
    digitar(tela, "campo-descricao", "Livros");
    await enviarFormulario(tela, "form-despesa");

    assert.equal(tela.de("POST", "/rascunhos/r1/completar").length, 0);
    assert.equal(tela.$("erro-valor").hidden, false);
    assert.equal(tela.$("erro-categoria").hidden, false);
    assert.equal(tela.$("erro-descricao").hidden, true);
  });

  test("erro da API aparece no formulário e não sai da tela", async () => {
    const tela = await abrirTela({
      hash: "#/completar/r1",
      responder: (metodo, caminho) => (metodo === "POST" && caminho.endsWith("/completar") ? { status: 400, corpo: { detail: "Saldo insuficiente." } } : null),
    });
    await esperar(() => tela.$("form-despesa"), "formulário de completar");
    tela.$("campo-categoria").querySelector("button").click();
    digitar(tela, "campo-valor", "10");
    digitar(tela, "campo-descricao", "Livros");
    await enviarFormulario(tela, "form-despesa");

    await esperar(() => !tela.$("aviso-geral").hidden, "aviso de erro");
    assert.equal(tela.$("aviso-geral").textContent, "Saldo insuficiente.");
    assert.equal(tela.window.location.hash, "#/completar/r1");
  });
});

// --- Rejeitada ---------------------------------------------------------------

describe("despesa rejeitada", { skip: SEM_JSDOM }, () => {
  test("mostra o motivo em destaque e 'Corrigir e reenviar'", async () => {
    const tela = await abrirTela({ hash: "#/despesa/l2" });
    await esperar(() => tela.$("motivo-rejeicao"), "motivo");
    assert.match(tela.$("motivo-rejeicao").textContent, /Motivo informado pela coordenação.*A nota está cortada\./);
    assert.match(tela.texto(), /Alimentação · Esporte/);
    assert.match(tela.texto(), /Lanche do treino · 23\/10\/2026/);
    assert.equal(tela.$("botao-corrigir").getAttribute("href"), "#/corrigir/l2");
  });

  test("despesa aprovada não oferece reenviar", async () => {
    const tela = await abrirTela({ hash: "#/despesa/l1" });
    await esperar(() => tela.window.document.querySelector(".despesa"), "despesa");
    assert.equal(tela.$("motivo-rejeicao"), null);
    assert.equal(tela.$("botao-corrigir"), null);
  });

  test("corrigir abre o formulário preenchido e reenvia pelo PATCH", async () => {
    const tela = await abrirTela({ hash: "#/corrigir/l2" });
    await esperar(() => tela.$("form-despesa"), "formulário de correção");

    assert.equal(tela.$("campo-valor").value, "64,00");
    assert.equal(tela.$("campo-descricao").value, "Lanche do treino");
    assert.equal(tela.$("campo-data").value, "2026-10-23");
    assert.equal(tela.$("campo-projeto").value, "orc-esporte");
    assert.equal(tela.$("campo-projeto").disabled, true);
    assert.equal(tela.$("campo-categoria").querySelector("[aria-pressed=true]").textContent, "Alimentação");

    digitar(tela, "campo-descricao", "Lanche do treino de sábado");
    await enviarFormulario(tela, "form-despesa");
    await esperar(() => tela.window.location.hash === "#/", "volta para Minhas despesas");

    const [envio] = tela.de("PATCH", "/lancamentos/l2/reenviar");
    assert.equal(envio.corpo.get("descricao"), "Lanche do treino de sábado");
    assert.equal(envio.corpo.get("valor"), "64.00");
    assert.equal(envio.corpo.get("categoria"), "Alimentação");
    assert.equal(envio.corpo.has("comprovante"), false);
  });

  test("ao corrigir, a foto nova tirada pela câmera vai junto", async () => {
    const tela = await abrirTela({ hash: "#/corrigir/l2" });
    await esperar(() => tela.$("form-despesa"), "formulário de correção");
    const foto = new File([new Uint8Array(100)], "nova.jpg", { type: "image/jpeg" });
    Object.defineProperty(tela.$("campo-foto"), "files", { value: [foto], configurable: true });
    tela.$("campo-foto").dispatchEvent(new tela.window.Event("change"));
    await new Promise((ok) => setTimeout(ok, 10));

    await enviarFormulario(tela, "form-despesa");
    await esperar(() => tela.de("PATCH", "/lancamentos/l2/reenviar").length === 1, "reenvio");
    assert.equal(tela.de("PATCH", "/lancamentos/l2/reenviar")[0].corpo.get("comprovante").name, "nova.jpg");
  });
});

// --- Câmera: celular, computador e sem permissão -----------------------------

describe("câmera e arquivo do comprovante", { skip: SEM_JSDOM }, () => {
  test("no celular, 'Fotografar comprovante' abre a câmera do aparelho (só imagem)", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    simularAparelho(tela, { toque: true });
    const camera = contarCliques(tela.$("campo-camera"));
    const galeria = contarCliques(tela.$("campo-galeria"));

    tela.$("botao-fotografar").click();
    assert.equal(camera.cliques, 1);
    assert.equal(galeria.cliques, 0);
    assert.equal(tela.$("camera"), null); // nada de webcam na página
    assert.equal(tela.$("campo-camera").getAttribute("accept"), "image/*");
    assert.equal(tela.$("campo-camera").getAttribute("capture"), "environment");
  });

  test("'Escolher da galeria ou arquivo' aceita imagem e PDF, sem câmera", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    const galeria = contarCliques(tela.$("campo-galeria"));
    botaoComTexto(tela, "Escolher da galeria ou arquivo").click();
    assert.equal(galeria.cliques, 1);
    assert.equal(tela.$("campo-galeria").getAttribute("accept"), "image/*,application/pdf");
    assert.equal(tela.$("campo-galeria").hasAttribute("capture"), false);

    const pdf = new File([new Uint8Array(500)], "nota.pdf", { type: "application/pdf" });
    Object.defineProperty(tela.$("campo-galeria"), "files", { value: [pdf], configurable: true });
    tela.$("campo-galeria").dispatchEvent(new tela.window.Event("change"));
    await esperar(() => tela.de("POST", "/rascunhos").length === 1, "rascunho com o PDF");
    assert.equal(tela.de("POST", "/rascunhos")[0].corpo.get("comprovante").name, "nota.pdf");
  });

  test("no computador, a webcam abre na página com prévia; 'Usar foto' salva em 'A completar'", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    simularAparelho(tela, { toque: false });
    const { trilha, pedidos } = simularWebcam(tela);
    const camera = contarCliques(tela.$("campo-camera"));

    tela.$("botao-fotografar").click();
    assert.equal(camera.cliques, 0); // no computador o capture não faria nada
    await esperar(() => visivel(tela.$("camera-tirar")), "botão Tirar foto");
    assert.equal(tela.$("camera").getAttribute("role"), "dialog");
    assert.equal(pedidos[0].audio, false);
    assert.ok(pedidos[0].video);

    tela.$("camera-tirar").click();
    await esperar(() => visivel(tela.$("camera-usar")), "prévia da foto");
    assert.equal(visivel(tela.$("camera-foto")), true);
    assert.equal(visivel(tela.$("camera-video")), false);
    assert.equal(visivel(tela.$("camera-outra")), true);

    tela.$("camera-usar").click();
    await esperar(() => tela.de("POST", "/rascunhos").length === 1, "rascunho com a foto");
    const enviada = tela.de("POST", "/rascunhos")[0].corpo.get("comprovante");
    assert.match(enviada.name, /^comprovante-\d{8}-\d{6}\.jpg$/);
    assert.equal(enviada.type, "image/jpeg");
    assert.equal(tela.$("camera"), null);
    assert.equal(trilha.paradas, 1); // a câmera é devolvida ao sistema
    await esperar(() => /A completar/.test(tela.$("aviso-flutuante").textContent), "aviso da foto");
  });

  test("'Tirar outra' volta para a imagem da câmera e 'Cancelar' fecha sem enviar", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    simularAparelho(tela, { toque: false });
    const { trilha } = simularWebcam(tela);

    tela.$("botao-fotografar").click();
    await esperar(() => visivel(tela.$("camera-tirar")), "botão Tirar foto");
    tela.$("camera-tirar").click();
    await esperar(() => visivel(tela.$("camera-outra")), "prévia da foto");
    tela.$("camera-outra").click();
    assert.equal(visivel(tela.$("camera-video")), true);
    assert.equal(visivel(tela.$("camera-tirar")), true);
    assert.equal(visivel(tela.$("camera-usar")), false);

    tela.$("camera-cancelar").click();
    assert.equal(tela.$("camera"), null);
    assert.equal(trilha.paradas, 1);
    assert.equal(tela.de("POST", "/rascunhos").length, 0);
  });

  test("sem permissão para a câmera: aviso e 'Escolher arquivo' abre o seletor", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    simularAparelho(tela, { toque: false });
    simularWebcam(tela, { erro: "NotAllowedError" });
    const galeria = contarCliques(tela.$("campo-galeria"));

    tela.$("botao-fotografar").click();
    await esperar(() => visivel(tela.$("camera-aviso")), "aviso de permissão");
    assert.match(tela.$("camera-aviso").textContent, /Sem permissão para usar a câmera/);
    assert.equal(visivel(tela.$("camera-tirar")), false);

    tela.$("camera-arquivo").click();
    assert.equal(galeria.cliques, 1);
    assert.equal(tela.$("camera"), null);
  });

  test("computador sem câmera: avisa que não há câmera", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    simularAparelho(tela, { toque: false });
    simularWebcam(tela, { erro: "NotFoundError" });
    tela.$("botao-fotografar").click();
    await esperar(() => visivel(tela.$("camera-aviso")), "aviso sem câmera");
    assert.match(tela.$("camera-aviso").textContent, /Nenhuma câmera encontrada/);
    assert.equal(visivel(tela.$("camera-arquivo")), true);
  });

  test("navegador sem acesso à webcam: aviso e seletor de arquivo direto", async () => {
    const tela = await abrirTela();
    await esperar(() => tela.$("lista-despesas"), "Minhas despesas");
    simularAparelho(tela, { toque: false });
    simularWebcam(tela, { semWebcam: true });
    const galeria = contarCliques(tela.$("campo-galeria"));

    tela.$("botao-fotografar").click();
    assert.equal(galeria.cliques, 1);
    assert.equal(tela.$("camera"), null);
    assert.match(tela.$("aviso-flutuante").textContent, /Nenhuma câmera encontrada/);
  });

  test("corrigir tem as duas opções: câmera (só imagem) e arquivo (imagem ou PDF)", async () => {
    const tela = await abrirTela({ hash: "#/corrigir/l2" });
    await esperar(() => tela.$("form-despesa"), "formulário de correção");
    assert.equal(tela.$("botao-tirar-foto").textContent, "Tirar outra foto");
    assert.equal(tela.$("botao-escolher-arquivo").textContent, "Escolher arquivo");
    assert.equal(tela.$("campo-foto").getAttribute("accept"), "image/*");
    assert.equal(tela.$("campo-foto").getAttribute("capture"), "environment");
    assert.equal(tela.$("campo-arquivo").getAttribute("accept"), "image/*,application/pdf");
    assert.equal(tela.$("campo-arquivo").hasAttribute("capture"), false);

    simularAparelho(tela, { toque: true });
    const foto = contarCliques(tela.$("campo-foto"));
    const arquivo = contarCliques(tela.$("campo-arquivo"));
    tela.$("botao-tirar-foto").click();
    tela.$("botao-escolher-arquivo").click();
    assert.equal(foto.cliques, 1);
    assert.equal(arquivo.cliques, 1);
  });

  test("ao corrigir, o PDF escolhido em 'Escolher arquivo' vai junto no reenvio", async () => {
    const tela = await abrirTela({ hash: "#/corrigir/l2" });
    await esperar(() => tela.$("form-despesa"), "formulário de correção");
    const pdf = new File([new Uint8Array(300)], "nota-nova.pdf", { type: "application/pdf" });
    Object.defineProperty(tela.$("campo-arquivo"), "files", { value: [pdf], configurable: true });
    tela.$("campo-arquivo").dispatchEvent(new tela.window.Event("change"));
    await esperar(() => /PDF/.test(tela.window.document.querySelector(".foto").textContent), "prévia do PDF");

    await enviarFormulario(tela, "form-despesa");
    await esperar(() => tela.de("PATCH", "/lancamentos/l2/reenviar").length === 1, "reenvio");
    assert.equal(tela.de("PATCH", "/lancamentos/l2/reenviar")[0].corpo.get("comprovante").name, "nota-nova.pdf");
  });

  test("ao corrigir no computador, a foto da webcam vai junto no reenvio", async () => {
    const tela = await abrirTela({ hash: "#/corrigir/l2" });
    await esperar(() => tela.$("form-despesa"), "formulário de correção");
    simularAparelho(tela, { toque: false });
    simularWebcam(tela);

    tela.$("botao-tirar-foto").click();
    await esperar(() => visivel(tela.$("camera-tirar")), "botão Tirar foto");
    tela.$("camera-tirar").click();
    await esperar(() => visivel(tela.$("camera-usar")), "prévia da foto");
    tela.$("camera-usar").click();
    await esperar(() => tela.window.document.querySelector(".foto img[alt='Comprovante novo']"), "prévia da foto nova");

    await enviarFormulario(tela, "form-despesa");
    await esperar(() => tela.de("PATCH", "/lancamentos/l2/reenviar").length === 1, "reenvio");
    assert.match(tela.de("PATCH", "/lancamentos/l2/reenviar")[0].corpo.get("comprovante").name, /^comprovante-.*\.jpg$/);
  });
});

// --- Avisos e perfil ---------------------------------------------------------

describe("avisos e perfil", { skip: SEM_JSDOM }, () => {
  test("avisos lista as notificações e marca as novas como lidas", async () => {
    const tela = await abrirTela({ hash: "#/avisos" });
    await esperar(() => tela.window.document.querySelector(".item--aviso"), "avisos");
    assert.match(tela.texto(), /foi rejeitado\. Motivo: A nota está cortada\./);
    assert.equal(tela.window.document.querySelector(".item--aviso").getAttribute("href"), "#/despesa/l2");
    await esperar(() => tela.de("PATCH", "/notificacoes/n1/lida").length === 1, "marcar como lida");
  });

  test("perfil mostra nome e e-mail, sem campo de código, e 'Sair deste aparelho' encerra a sessão", async () => {
    const tela = await abrirTela({ sessao: { ...SESSAO_EDUCADOR, email: "marcos@mdca.org.br" }, hash: "#/perfil" });
    await esperar(() => tela.$("perfil-nome"), "perfil");
    assert.equal(tela.$("perfil-nome").textContent, "Marcos Vieira");
    assert.equal(tela.$("perfil-email").textContent, "marcos@mdca.org.br");
    assert.equal(tela.$("campo-token"), null);
    assert.equal(tela.$("campo-servidor"), null);

    tela.$("botao-sair").click();
    await esperar(() => tela.saidas() > 0, "ida para ../../");
    assert.equal(tela.de("POST", "/auth/sair").length, 1);
    assert.equal(tela.window.localStorage.getItem("mdca.sessao"), null);
  });

  test("perfil de quem tem mais de um papel do Financeiro leva a Trocar papel no computador", async () => {
    const tela = await abrirTela({ sessao: { ...SESSAO_EDUCADOR, papeis: ["educador", "coordenacao"] }, hash: "#/perfil" });
    await esperar(() => tela.$("perfil-nome"), "perfil");
    const link = tela.$("trocar-papel");
    assert.ok(link, "link Trocar papel");
    assert.equal(link.tagName, "A");
    assert.equal(link.textContent, "Trocar papel");
    assert.equal(link.getAttribute("href"), "../#/papel");
  });

  test("perfil de quem só é educador não mostra Trocar papel", async () => {
    const tela = await abrirTela({ hash: "#/perfil" });
    await esperar(() => tela.$("perfil-nome"), "perfil");
    assert.equal(tela.$("trocar-papel"), null);
  });
});
