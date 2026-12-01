// Importação de cadastros (T-85 · US-14), só a carga: totais, amostra conferida e
// divergências aparecem antes da confirmação e depois da carga; o histórico guarda cada
// carga (jsdom). O piloto do protótipo saiu.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM('<!DOCTYPE html><body><dialog id="dialog"></dialog></body>', { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { ERROS, ErroApi } = await import("../base/api.js");
const { ARQUIVO_DE_EXEMPLO, dataIso, importaveis, montarCsv, mostrarCarga, mostrarHistorico, mostrarImportacao, validarArquivo } = await import("../telas/importacao.js");

const CSV = "nome,nascimento,responsavel,familia,programa\nHelena,2014-04-10,Marina,Exemplo,Semear\n";
const linha = (n, resultado, resultado_nome, extra = {}) => ({
  linha: n,
  nome: `Pessoa ${n}`,
  nascimento: "2014-04-10",
  responsavel: "Marina",
  familia: "Exemplo",
  programa: "Semear",
  resultado,
  resultado_nome,
  motivo: null,
  pessoa_id: null,
  conferencia: null,
  ...extra,
});
const PREVIA = {
  colunas: ["nome", "nascimento", "responsavel", "familia", "programa"],
  totais: { total_linhas: 4, importados: 2, com_pendencia: 1, nao_importados: 1, ja_cadastrados: 0 },
  linhas: [
    linha(2, "importado", "Importado"),
    linha(3, "importado", "Importado"),
    linha(4, "importado_com_pendencia", "Importado com pendência", { responsavel: null, motivo: "Responsável legal ausente" }),
    linha(5, "nao_importado", "Não importado", { nascimento: null, motivo: "Nascimento ausente ou inválido" }),
  ],
};
const CARGA = {
  id: "imp-1",
  nome_arquivo: "cadastros.csv",
  usuario_id: "ana",
  usuario: "Ana Martins",
  criado_em: "2026-12-01T13:00:00Z",
  totais: { ...PREVIA.totais },
  amostra_conferida: 3,
  amostra_divergente: 0,
  linhas: [
    linha(2, "importado", "Importado", { pessoa_id: "pe-1", conferencia: "confere" }),
    linha(3, "importado", "Importado", { pessoa_id: "pe-2", conferencia: "confere" }),
    linha(4, "importado_com_pendencia", "Importado com pendência", { pessoa_id: "pe-3", conferencia: "confere", motivo: "Responsável legal ausente" }),
    linha(5, "nao_importado", "Não importado", { motivo: "Nascimento ausente ou inválido" }),
  ],
};
CARGA.divergencias = CARGA.linhas.slice(2);

let container;
const { problemasDeLayout } = await import("./ajuda-layout.js");
afterEach(() => {
  if (container) assert.deepEqual(problemasDeLayout(container), []);
});
let registro;
let avisos;
const texto = (no = container) => {
  const partes = [];
  const andar = document.createTreeWalker(no, window.NodeFilter.SHOW_TEXT);
  while (andar.nextNode()) partes.push(andar.currentNode.nodeValue);
  return partes.join(" ").replace(/\s+/g, " ").trim();
};
const esperar = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((r) => setTimeout(r, 0));
};
const botao = (rotulo) => [...container.querySelectorAll("button, a")].find((b) => texto(b) === rotulo);
const chamadas = (nome) => registro.filter(([n]) => n === nome).map(([, ...args]) => args);
const arquivo = (nome = "cadastros.csv", conteudo = CSV) => ({ name: nome, size: conteudo.length, text: async () => conteudo });

function escolherEConferir(escolhido = arquivo()) {
  const entrada = container.querySelector('input[type="file"]');
  Object.defineProperty(entrada, "files", { value: escolhido ? [escolhido] : [], configurable: true });
  container.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
  return esperar();
}

function api(extra = {}) {
  const anotar = (nome, resposta) => async (...args) => {
    registro.push([nome, ...args]);
    return typeof resposta === "function" ? resposta(...args) : resposta;
  };
  return {
    avisar: (m) => avisos.push(m),
    previaDeImportacao: anotar("previaDeImportacao", PREVIA),
    importarCadastros: anotar("importarCadastros", CARGA),
    listarImportacoes: anotar("listarImportacoes", [{ ...CARGA, linhas: null, divergencias: null }]),
    obterImportacao: anotar("obterImportacao", CARGA),
    listarProgramas: anotar("listarProgramas", [{ id: "p-1", nome: "Semear", identificador: "SEMEAR" }]),
    ...extra,
  };
}

beforeEach(() => {
  container = document.createElement("div");
  const dialogo = document.createElement("dialog");
  dialogo.id = "dialog";
  document.body.replaceChildren(dialogo, container);
  registro = [];
  avisos = [];
});

// --- Apoio -----------------------------------------------------------------------

test("valida o arquivo escolhido e conta o que entra no banco", () => {
  assert.equal(validarArquivo(null), "Escolha o arquivo CSV de cadastros.");
  assert.equal(validarArquivo({ name: "cadastros.xlsx", size: 10 }), "Use um arquivo .csv (no Excel: Salvar como → CSV).");
  assert.match(validarArquivo({ name: "grande.csv", size: 2_000_000 }), /passa de 1,9 MB/);
  assert.equal(validarArquivo({ name: "Cadastros.CSV", size: 10 }), "");
  assert.equal(importaveis(PREVIA.totais), 3);
  assert.match(ARQUIVO_DE_EXEMPLO, /^nome,nascimento,responsavel,familia,programa\n/);
});

// --- Antes da confirmação: totais e o resultado de cada linha -------------------------------

test("a prévia mostra os totais e o resultado de cada linha antes de importar", async () => {
  await mostrarImportacao(container, api());
  await escolherEConferir();

  assert.deepEqual(chamadas("previaDeImportacao"), [[{ nome_arquivo: "cadastros.csv", conteudo: CSV }]]);
  assert.equal(chamadas("importarCadastros").length, 0);
  assert.deepEqual([...container.querySelectorAll(".stat")].map((s) => texto(s)), [
    "Linhas de origem 4 registros lidos no arquivo",
    "Prontos 2 entram completos",
    "Com pendência 1 entram para conferência",
    "Não importados 1 corrigir na origem",
  ]);
  const linhas = [...container.querySelectorAll("tbody tr")].map((tr) => texto(tr));
  assert.equal(linhas[0], "2 Pessoa 2 Responsável: Marina 2014-04-10 Semear Importado");
  assert.equal(linhas[2], "4 Pessoa 4 2014-04-10 Semear Importado com pendência Responsável legal ausente Corrigir");
  assert.equal(linhas[3], "5 Pessoa 5 Responsável: Marina — Semear Não importado Nascimento ausente ou inválido Corrigir");
  assert.match(texto(), /cadastros\.csv · nada foi gravado ainda/);
  assert.ok(botao("Importar 3 registros"));
});

test("arquivo inválido ou recusado pela API mostra o motivo e não sai da escolha", async () => {
  const recusar = async () => {
    throw new ErroApi(ERROS.FALHA, 400, "Colunas esperadas: nome, nascimento, responsavel, familia, programa. Faltam: familia.");
  };
  await mostrarImportacao(container, api({ previaDeImportacao: recusar }));

  await escolherEConferir(null);
  assert.equal(texto(container.querySelector(".error-message")), "Escolha o arquivo CSV de cadastros.");

  await escolherEConferir(arquivo("cadastros.csv", "nome,nascimento\n"));
  assert.match(texto(container.querySelector(".error-message")), /Faltam: familia/);
  assert.ok(container.querySelector('input[type="file"]'));
});

test("sem nada para importar, o botão de importar fica desabilitado", async () => {
  const nada = { ...PREVIA, totais: { total_linhas: 1, importados: 0, com_pendencia: 0, nao_importados: 0, ja_cadastrados: 1 }, linhas: [linha(2, "ja_cadastrado", "Já cadastrado")] };
  await mostrarImportacao(container, api({ previaDeImportacao: async () => nada }));
  await escolherEConferir();

  assert.equal(botao("Importar 0 registros").disabled, true);
  assert.match(texto(container.querySelectorAll(".stat")[3]), /Não importados 1 1 já cadastrados/);
});

// --- Depois da carga: totais, amostra conferida e divergências -------------------------------

test("importar mostra o resultado: totais, amostra conferida e divergências", async () => {
  await mostrarImportacao(container, api());
  await escolherEConferir();
  botao("Importar 3 registros").click();
  await esperar();

  assert.deepEqual(chamadas("importarCadastros"), [[{ nome_arquivo: "cadastros.csv", conteudo: CSV }]]);
  assert.deepEqual(avisos, ["3 cadastros importados."]);
  assert.match(texto(), /cadastros\.csv · importado por Ana Martins em 01\/12\/2026/);
  assert.match(texto(), /Os totais batem com a origem/);
  assert.match(texto(), /Amostra conferida 3 cadastros lidos de novo e comparados com a linha de origem · 0 divergentes/);
  const secoes = [...container.querySelectorAll(".secao")];
  assert.equal(secoes[0].querySelectorAll("tbody tr").length, 3);
  assert.match(texto(secoes[0]), /Confere/);
  assert.deepEqual([...secoes[1].querySelectorAll("tbody tr")].map((tr) => tr.cells[0].textContent), ["4", "5"]);
  assert.ok(botao("Consultar pessoas"));
});

test("a falha na importação aparece na conferência, sem perder o arquivo", async () => {
  const falhar = async () => {
    throw new ErroApi(ERROS.INDISPONIVEL, 503, "");
  };
  await mostrarImportacao(container, api({ importarCadastros: falhar }));
  await escolherEConferir();
  botao("Importar 3 registros").click();
  await esperar();

  assert.match(texto(container.querySelector(".error-message")), /temporariamente indisponível/);
  assert.equal(botao("Importar 3 registros").disabled, false);
});

// --- Histórico --------------------------------------------------------------------------

test("o histórico lista as cargas e cada uma abre o resultado", async () => {
  await mostrarHistorico(container, api());
  await esperar();

  const [carga] = container.querySelectorAll("tbody tr");
  assert.match(texto(carga), /^cadastros\.csv Ana Martins 01\/12\/2026 \d{2}:\d{2} 4 2 1 1 Ver carga$/);
  assert.equal(carga.querySelector("a").getAttribute("href"), "#/importacao/imp-1");

  await mostrarCarga(container, "imp-1", api());
  await esperar();
  assert.deepEqual(chamadas("obterImportacao"), [["imp-1"]]);
  assert.match(texto(), /Divergências registradas/);
});

test("sem cargas, o histórico explica o que aparece ali", async () => {
  await mostrarHistorico(container, api({ listarImportacoes: async () => [] }));
  await esperar();

  assert.match(texto(), /Nenhuma carga realizada/);
});

// --- Correção na conferência ------------------------------------------------------------

test("monta o CSV de novo a partir das linhas e converte a data para o campo", () => {
  assert.equal(
    montarCsv([{ nome: "Ana, a filha", nascimento: "10/04/2014", responsavel: 'Rita "Mãe"', familia: "", programa: "Semear" }]),
    'nome,nascimento,responsavel,familia,programa\n"Ana, a filha",10/04/2014,"Rita ""Mãe""",,Semear\n',
  );
  assert.equal(dataIso("10/04/2014"), "2014-04-10");
  assert.equal(dataIso("2014-04-10"), "2014-04-10");
  assert.equal(dataIso("abril de 2014"), "");
});

test("corrigir uma linha refaz a conferência com o arquivo corrigido e marca a linha", async () => {
  const corrigida = {
    ...PREVIA,
    totais: { total_linhas: 4, importados: 3, com_pendencia: 1, nao_importados: 0, ja_cadastrados: 0 },
    linhas: [...PREVIA.linhas.slice(0, 3), linha(5, "importado", "Importado", { nascimento: "2013-07-01" })],
  };
  let previas = 0;
  await mostrarImportacao(container, api({ previaDeImportacao: async (...args) => (registro.push(["previaDeImportacao", ...args]), previas++ ? corrigida : PREVIA) }));
  await escolherEConferir();

  const botoes = [...container.querySelectorAll("tbody tr")].map((tr) => tr.querySelector("button"));
  assert.deepEqual(botoes.map(Boolean), [false, false, true, true]);
  botoes[3].click();
  await esperar();
  const form = document.getElementById("dialog").querySelector("form");
  assert.match(texto(document.getElementById("dialog")), /Corrigir a linha 5 .*Não importado: Nascimento ausente ou inválido/);
  assert.equal(form.querySelector('[name="nome"]').value, "Pessoa 5");
  assert.equal(form.querySelector('[name="programa"]').value, "Semear");

  form.querySelector('[name="nascimento"]').value = "2013-07-01";
  form.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
  await esperar();

  const [, [{ conteudo }]] = chamadas("previaDeImportacao");
  assert.equal(conteudo.split("\n")[4], "Pessoa 5,2013-07-01,Marina,Exemplo,Semear");
  assert.equal(conteudo.split("\n")[1], "Pessoa 2,2014-04-10,Marina,Exemplo,Semear");
  assert.match(texto(), /cadastros\.csv · 1 linha corrigida · nada foi gravado ainda/);
  assert.match(texto(container.querySelectorAll("tbody tr")[3]), /Importado Corrigida na conferência/);

  // A importação leva o arquivo corrigido.
  botao("Importar 4 registros").click();
  await esperar();
  assert.equal(chamadas("importarCadastros")[0][0].conteudo, conteudo);
});

test("se a nova conferência falhar, o erro aparece na janela de correção", async () => {
  let previas = 0;
  const falharNaSegunda = async () => {
    if (previas++) throw new ErroApi(ERROS.REDE, 0, "");
    return PREVIA;
  };
  await mostrarImportacao(container, api({ previaDeImportacao: falharNaSegunda }));
  await escolherEConferir();
  container.querySelectorAll("tbody tr")[2].querySelector("button").click();
  await esperar();
  const dialogo = document.getElementById("dialog");
  dialogo.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
  await esperar();

  assert.match(texto(dialogo.querySelector(".error-message")), /Não foi possível falar com o servidor/);
  assert.match(texto(), /cadastros\.csv · nada foi gravado ainda/);
});
