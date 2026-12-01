// Aprendizagem profissional (T-70 · US-09): o formulário mostra o erro do contrato sem
// campo obrigatório, o percurso mostra as horas previstas, realizadas e pendentes e o
// contrato perto do fim fica em destaque (jsdom). Os critérios do card ficam nas seções
// 1 a 3; depois vêm a lista, a edição e o registro de horas.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM('<!DOCTYPE html><body><dialog id="dialog"></dialog></body>', { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { ERROS, ErroApi } = await import("../base/api.js");
const { filtrarContratos, horas, mostrarAprendizagem, mostrarContrato, mostrarFormularioDeContrato, textoDoTermino, validarContrato, validarJornada } =
  await import("../telas/aprendizagem.js");

const HOJE = "2026-12-01";
const BIA = {
  id: "c-bia",
  programa_id: "p-2",
  pessoa_id: "pe-bia",
  pessoa: "Beatriz Lima",
  empresa_id: "e-1",
  empresa: "Cooperativa Amanhã",
  supervisor: "Paulo Ribeiro",
  funcao: "Aprendiz de atendimento",
  inicio: "2026-02-01",
  fim: "2026-12-31",
  horas_semanais: 20,
  teoricas: { previstas: 400, realizadas: 312.5, pendentes: 87.5 },
  praticas: { previstas: 800, realizadas: 640, pendentes: 160 },
  situacao: "vigente",
  situacao_nome: "Vigente",
  dias_para_terminar: 30,
  aviso_de_termino: true,
  criado_em: "2026-02-01T12:00:00Z",
  jornadas: [
    { id: "j-2", data: "2026-11-28", horas_teoricas: 0, horas_praticas: 6, observacao: "Atendimento ao público.", registrado_por: "Ana Martins", criado_em: "2026-11-28T12:00:00Z" },
    { id: "j-1", data: "2026-11-27", horas_teoricas: 3.5, horas_praticas: 0, observacao: null, registrado_por: "Ana Martins", criado_em: "2026-11-27T12:00:00Z" },
  ],
};
const LUCAS = {
  ...BIA,
  id: "c-lucas",
  pessoa_id: "pe-lucas",
  pessoa: "Lucas Almeida",
  empresa: "Empresa Horizonte",
  funcao: "Aprendiz administrativo",
  fim: "2027-11-10",
  teoricas: { previstas: 400, realizadas: 0, pendentes: 400 },
  praticas: { previstas: 800, realizadas: 0, pendentes: 800 },
  dias_para_terminar: 344,
  aviso_de_termino: false,
  jornadas: [],
};
const ENCERRADO = { ...LUCAS, id: "c-antigo", fim: "2026-11-01", situacao: "encerrado", situacao_nome: "Encerrado", dias_para_terminar: -30 };

let container;
const { problemasDeLayout } = await import("./ajuda-layout.js");
afterEach(() => {
  if (container) assert.deepEqual(problemasDeLayout(container), []);
});
let registro;
let avisos;
let destino;
const dialogo = () => document.getElementById("dialog");
const texto = (no = container) => {
  const partes = [];
  const andar = document.createTreeWalker(no, window.NodeFilter.SHOW_TEXT);
  while (andar.nextNode()) partes.push(andar.currentNode.nodeValue);
  return partes.join(" ").replace(/\s+/g, " ").trim();
};
const esperar = async () => {
  for (let i = 0; i < 4; i += 1) await new Promise((r) => setTimeout(r, 0));
};
const botao = (rotulo, raiz = document) => [...raiz.querySelectorAll("button, a")].find((b) => texto(b) === rotulo);
const enviar = async (form) => {
  form.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
  await esperar();
};
const preencher = (raiz, valores) => {
  for (const [nome, valor] of Object.entries(valores)) {
    const campo = raiz.querySelector(`[name="${nome}"]`);
    campo.value = valor;
    campo.dispatchEvent(new window.Event("change"));
  }
};
const linha = (tr) => [...tr.cells].map((td) => texto(td)).join(" | ");
const chamadas = (nome) => registro.filter(([n]) => n === nome).map(([, ...args]) => args);

function api(extra = {}) {
  const anotar = (nome, resposta) => async (...args) => {
    registro.push([nome, ...args]);
    return typeof resposta === "function" ? resposta(...args) : resposta;
  };
  return {
    hoje: HOJE,
    avisar: (m) => avisos.push(m),
    ir: (rota) => (destino = rota),
    listarProgramas: anotar("listarProgramas", [{ id: "p-2", nome: "Aprendiz" }]),
    listarPessoas: anotar("listarPessoas", [{ id: "pe-bia", nome: "Beatriz Lima", programa: "Aprendiz" }]),
    listarEmpresasParceiras: anotar("listarEmpresasParceiras", [{ id: "e-1", nome: "Cooperativa Amanhã" }]),
    listarContratos: anotar("listarContratos", [BIA, LUCAS, ENCERRADO]),
    obterContrato: anotar("obterContrato", BIA),
    cadastrarContrato: anotar("cadastrarContrato", (dados) => ({ ...BIA, ...dados, id: "c-novo" })),
    editarContrato: anotar("editarContrato", (id, dados) => ({ ...BIA, ...dados, id })),
    registrarJornada: anotar("registrarJornada", BIA),
    ...extra,
  };
}

beforeEach(() => {
  document.body.replaceChildren(document.createElement("dialog"));
  document.querySelector("dialog").id = "dialog";
  container = document.createElement("div");
  document.body.append(container);
  registro = [];
  avisos = [];
  destino = null;
});

const COMPLETO = {
  pessoa_id: "pe-bia",
  empresa: "Cooperativa Amanhã",
  supervisor: "Paulo Ribeiro",
  funcao: "Aprendiz de atendimento",
  inicio: "2026-02-01",
  fim: "2027-02-01",
  horas_semanais: "20",
  horas_teoricas_previstas: "400",
  horas_praticas_previstas: "800",
};

// --- Apoio -----------------------------------------------------------------------

test("formata horas e o tempo até o término", () => {
  assert.equal(horas(8), "8");
  assert.equal(horas(312.5), "312,5");
  assert.equal(textoDoTermino(0), "termina hoje");
  assert.equal(textoDoTermino(1), "termina amanhã");
  assert.equal(textoDoTermino(30), "termina em 30 dias");
});

test("a busca filtra por aprendiz, empresa ou função, sem acento", () => {
  const todos = [BIA, LUCAS];
  assert.deepEqual(filtrarContratos(todos, "HORIZONTE").map((c) => c.id), ["c-lucas"]);
  assert.deepEqual(filtrarContratos(todos, "amanha").map((c) => c.id), ["c-bia"]);
  assert.deepEqual(filtrarContratos(todos, "administrativo").map((c) => c.id), ["c-lucas"]);
  assert.equal(filtrarContratos(todos, " ").length, 2);
});

// --- 1. Contrato sem campo obrigatório: o formulário mostra o erro ---------------------------

test("valida o contrato com as regras da API", () => {
  assert.equal(validarContrato(COMPLETO), "");
  assert.equal(validarContrato({ ...COMPLETO, supervisor: "  ", horas_semanais: null }), "Informe o supervisor, a carga horária semanal.");
  assert.equal(validarContrato({ ...COMPLETO, pessoa_id: "", empresa: "" }), "Informe o aprendiz, a empresa.");
  assert.equal(validarContrato({ ...COMPLETO, fim: "2026-02-01" }), "O fim da vigência deve ser posterior ao início.");
  assert.equal(validarContrato({ ...COMPLETO, horas_semanais: 0 }), "Informe horas maiores que zero.");
});

test("contrato sem campo obrigatório: o formulário mostra o erro e não envia", async () => {
  await mostrarFormularioDeContrato(container, "", api());
  await esperar();
  const form = container.querySelector("form");

  preencher(form, { ...COMPLETO, funcao: "", fim: "" });
  await enviar(form);

  assert.equal(chamadas("cadastrarContrato").length, 0);
  assert.equal(texto(form.querySelector(".error-message")), "Informe a função, o fim da vigência.");
  assert.equal(destino, null);
});

test("com todos os campos, o contrato é cadastrado e o percurso abre", async () => {
  await mostrarFormularioDeContrato(container, "", api());
  await esperar();
  const form = container.querySelector("form");
  // A empresa já cadastrada aparece como sugestão.
  assert.deepEqual([...form.querySelectorAll("datalist option")].map((o) => o.value), ["Cooperativa Amanhã"]);

  preencher(form, COMPLETO);
  await enviar(form);

  assert.deepEqual(chamadas("cadastrarContrato"), [
    [{ ...COMPLETO, horas_semanais: 20, horas_teoricas_previstas: 400, horas_praticas_previstas: 800 }],
  ]);
  assert.equal(destino, "/aprendizagem/c-novo");
  assert.deepEqual(avisos, ["Contrato cadastrado."]);
});

test("a recusa da API aparece no formulário", async () => {
  const recusar = async () => {
    throw new ErroApi(ERROS.FALHA, 400, "Contrato sem supervisor.");
  };
  await mostrarFormularioDeContrato(container, "", api({ cadastrarContrato: recusar }));
  await esperar();
  const form = container.querySelector("form");

  preencher(form, COMPLETO);
  await enviar(form);

  assert.equal(texto(form.querySelector(".error-message")), "Contrato sem supervisor.");
  assert.equal(form.querySelector('button[type="submit"]').disabled, false);
});

test("a edição vem preenchida, não troca o aprendiz e volta ao percurso", async () => {
  await mostrarFormularioDeContrato(container, "c-bia", api());
  await esperar();
  const form = container.querySelector("form");

  assert.equal(form.querySelector('[name="pessoa_id"]'), null);
  assert.equal(form.querySelector("#contrato-pessoa").value, "Beatriz Lima");
  assert.equal(form.querySelector('[name="supervisor"]').value, "Paulo Ribeiro");
  assert.equal(form.querySelector('[name="horas_teoricas_previstas"]').value, "400");

  preencher(form, { supervisor: "Clara Mendes" });
  await enviar(form);

  const [[id, dados]] = chamadas("editarContrato");
  assert.equal(id, "c-bia");
  assert.equal(dados.supervisor, "Clara Mendes");
  assert.equal("pessoa_id" in dados, false);
  assert.equal(destino, "/aprendizagem/c-bia");
});

// --- 2. Aprendiz aberto: horas previstas, realizadas e pendentes ------------------------------

test("o percurso mostra as horas previstas, realizadas e pendentes", async () => {
  await mostrarContrato(container, "c-bia", { podeGerenciar: true, ...api() });
  await esperar();

  const numeros = [...container.querySelectorAll(".stat")].map((s) => texto(s));
  assert.deepEqual(numeros, [
    "Horas teóricas 312,5 / 400 87,5 h pendentes",
    "Horas práticas 640 / 800 160 h pendentes",
    "Jornada semanal 20 h formação e prática",
    "Prazo restante 30 dias até o encerramento",
  ]);
  assert.deepEqual(
    [...container.querySelectorAll("tbody tr")].map(linha),
    ["28/11/2026 Atendimento ao público. | 0 h | 6 h | Ana Martins", "27/11/2026 | 3,5 h | 0 h | Ana Martins"],
  );
});

test("registrar horas exige horas e data dentro da vigência e atualiza o percurso", async () => {
  assert.equal(validarJornada({ data: HOJE, horas_teoricas: 0, horas_praticas: 0 }, BIA, HOJE), "Informe as horas teóricas e/ou práticas realizadas.");
  assert.equal(validarJornada({ data: HOJE, horas_teoricas: 20, horas_praticas: 6 }, BIA, HOJE), "Um dia não passa de 24 horas.");
  assert.equal(validarJornada({ data: "2026-12-02", horas_teoricas: 4 }, BIA, HOJE), "A data das horas não pode estar no futuro.");
  assert.equal(validarJornada({ data: "2026-01-31", horas_teoricas: 4 }, BIA, HOJE), "A data das horas deve estar dentro da vigência do contrato.");

  await mostrarContrato(container, "c-bia", { podeGerenciar: true, ...api() });
  await esperar();
  botao("Registrar horas").click();
  const form = dialogo().querySelector("form");

  await enviar(form);
  assert.equal(chamadas("registrarJornada").length, 0);

  preencher(form, { horas_teoricas: "4", horas_praticas: "2.5" });
  await enviar(form);

  assert.deepEqual(chamadas("registrarJornada"), [["c-bia", { data: HOJE, horas_teoricas: 4, horas_praticas: 2.5, observacao: null }]]);
  assert.deepEqual(avisos, ["Horas registradas no percurso."]);
  assert.equal(chamadas("obterContrato").length, 2);
});

test("quem só consulta vê o percurso sem registrar horas nem editar", async () => {
  await mostrarContrato(container, "c-bia", { podeGerenciar: false, ...api() });
  await esperar();

  assert.equal(botao("Registrar horas"), undefined);
  assert.equal(botao("Editar contrato"), undefined);
  assert.match(texto(), /Consulta sem edição: a coordenação cadastra o contrato e registra as horas/);
});

test("perfil sem acesso vê acesso restrito", async () => {
  const negar = async () => {
    throw new ErroApi(ERROS.SEM_PERMISSAO, 403, "Seu perfil não acompanha a aprendizagem deste programa.");
  };
  await mostrarContrato(container, "c-bia", api({ obterContrato: negar }));
  await esperar();

  assert.match(texto(), /Acesso restrito/);
  assert.equal(container.querySelector(".stat"), null);
});

// --- 3. Contrato perto do fim: destacado ------------------------------------------------------

test("o contrato a até 60 dias do fim fica destacado na lista, com aviso no topo", async () => {
  await mostrarAprendizagem(container, api());
  await esperar();

  const [bia, lucas, encerrado] = container.querySelectorAll("tbody tr");
  assert.equal(bia.className, "linha-termino");
  assert.equal(
    linha(bia),
    "Beatriz Lima Aprendiz de atendimento | Cooperativa Amanhã Aprendiz · supervisão de Paulo Ribeiro | 01/02/2026 a 31/12/2026 termina em 30 dias | 312,5 / 400 h 87,5 h pendentes | 640 / 800 h 160 h pendentes | Encerra em até 60 dias | Ver percurso",
  );
  assert.equal(lucas.className, "");
  assert.match(linha(lucas), /Vigente \| Ver percurso$/);
  assert.match(linha(encerrado), /Encerrado \| Ver percurso$/);
  assert.match(texto(container.querySelector(".info-box.amber")), /^1 contrato termina nos próximos 60 dias/);
  assert.equal(bia.querySelector('a[href^="#/aprendizagem/"]').getAttribute("href"), "#/aprendizagem/c-bia");
});

test("o percurso do contrato perto do fim avisa quando ele termina", async () => {
  await mostrarContrato(container, "c-bia", { podeGerenciar: true, ...api() });
  await esperar();

  assert.equal(
    texto(container.querySelector(".info-box.amber")),
    "O contrato termina em 30 dias, em 31/12/2026. A coordenação recebe este aviso nas notificações.",
  );
});

// --- Lista ---------------------------------------------------------------------

test("filtra por programa e situação na API; a busca filtra a lista já carregada", async () => {
  await mostrarAprendizagem(container, { programaInicial: "p-2", ...api() });
  await esperar();
  assert.deepEqual(chamadas("listarContratos").at(-1), [{ programaId: "p-2", situacao: "" }]);

  preencher(container, { situacao: "vigente" });
  await esperar();
  assert.deepEqual(chamadas("listarContratos").at(-1), [{ programaId: "p-2", situacao: "vigente" }]);

  const busca = container.querySelector('[name="busca"]');
  busca.value = "horizonte";
  busca.dispatchEvent(new window.Event("input"));
  assert.equal(container.querySelectorAll("tbody tr").length, 2);
  assert.equal(container.querySelector(".info-box.amber"), null);

  busca.value = "ninguém";
  busca.dispatchEvent(new window.Event("input"));
  assert.match(texto(), /Nenhum contrato encontrado/);
});

test("sem contratos, explica o que aparece na tela", async () => {
  await mostrarAprendizagem(container, api({ listarContratos: async () => [] }));
  await esperar();

  assert.match(texto(), /Nenhum contrato Os contratos de aprendizagem cadastrados aparecem aqui/);
});
