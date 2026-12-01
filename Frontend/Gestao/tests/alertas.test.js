// Alertas e busca ativa (T-60 · US-06): lista com pessoa, programa e faltas, linha do tempo
// do acompanhamento, registro de ação e encerramento só com justificativa (jsdom).
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM('<!DOCTYPE html><body><dialog id="dialog"></dialog></body>', { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { ERROS, ErroApi } = await import("../base/api.js");
const { filtrarAlertas, mostrarAlerta, mostrarAlertas, textoDasFaltas, validarAcao, validarEncerramento } = await import("../telas/alertas.js");

const HOJE = "2026-11-10";
const ALERTA = {
  id: "al-1",
  tipo: "infrequencia",
  titulo: "Lara Oliveira precisa de um contato",
  descricao: "3 faltas seguidas na turma Oficina de arte.",
  programa_id: "p-1",
  pessoa_id: "pe-lara",
  pessoa: "Lara Oliveira",
  turma_id: "t-1",
  turma: "Oficina de arte",
  responsavel_id: "patricia",
  responsavel: "Patrícia Souza",
  situacao: "aberto",
  faltas_consecutivas: 3,
  limite: 3,
  primeira_falta: "2026-11-03",
  ultima_falta: "2026-11-05",
  criado_em: "2026-11-05T18:00:00Z",
  encerrado_em: null,
  encerrado_por: null,
  justificativa_encerramento: null,
  faltas: [
    { atividade_id: "a-3", data: "2026-11-03" },
    { atividade_id: "a-4", data: "2026-11-04" },
    { atividade_id: "a-5", data: "2026-11-05" },
  ],
  acoes: [
    { id: "ac-2", tipo: "busca_ativa", tipo_nome: "Busca ativa", data: "2026-11-08", resultado: "Visita: família localizada.", responsavel_id: "patricia", responsavel: "Patrícia Souza", criado_em: "2026-11-08T12:00:00Z" },
    { id: "ac-1", tipo: "contato_familia", tipo_nome: "Contato com a família", data: "2026-11-06", resultado: "Telefone sem resposta.", responsavel_id: "ana", responsavel: "Ana Martins", criado_em: "2026-11-06T12:00:00Z" },
  ],
};
const ENCERRADO = {
  ...ALERTA,
  id: "al-2",
  titulo: "Davi Oliveira precisa de um contato",
  pessoa: "Davi Oliveira",
  pessoa_id: "pe-davi",
  programa_id: "p-2",
  situacao: "encerrado",
  encerrado_em: "2026-11-09T15:00:00Z",
  encerrado_por: "patricia",
  justificativa_encerramento: "Voltou a frequentar.",
};

let container;
// Espaçamento e caixas (T-00m): depois de cada teste, o que a tela montou passa pelo
// verificador de layout (nada de caixa dentro de caixa nem blocos sem espaço entre eles).
const { problemasDeLayout } = await import("./ajuda-layout.js");
afterEach(() => {
  if (container) assert.deepEqual(problemasDeLayout(container), []);
});
let registro;
let avisos;
const dialogo = () => document.getElementById("dialog");
// Texto visível, com um espaço entre os textos de elementos diferentes.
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
const linha = (tr) => [...tr.cells].map((td) => texto(td)).join(" | ");
const chamadas = (nome) => registro.filter(([n]) => n === nome).map(([, ...args]) => args);

function api(extra = {}) {
  const anotar = (nome, resposta) => async (...args) => {
    registro.push([nome, ...args]);
    return typeof resposta === "function" ? resposta(...args) : resposta;
  };
  return {
    listarProgramas: anotar("listarProgramas", [
      { id: "p-1", nome: "Semear" },
      { id: "p-2", nome: "Oficina" },
    ]),
    listarAlertas: anotar("listarAlertas", [ALERTA, ENCERRADO]),
    obterAlerta: anotar("obterAlerta", ALERTA),
    registrarAcaoDeAlerta: anotar("registrarAcaoDeAlerta", ALERTA),
    encerrarAlerta: anotar("encerrarAlerta", ENCERRADO),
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
});

// --- Apoio -----------------------------------------------------------------------

test("valida a ação e o encerramento", () => {
  assert.equal(textoDasFaltas(ALERTA), "3 faltas seguidas (limite 3)");
  const acao = { tipo: "busca_ativa", data: HOJE, resultado: "Visita." };
  assert.equal(validarAcao(acao, HOJE), "");
  assert.equal(validarAcao({ ...acao, resultado: "  ", data: "" }, HOJE), "Informe a data, o resultado da ação.");
  assert.equal(validarAcao({ ...acao, data: "2026-11-11" }, HOJE), "A data da ação não pode estar no futuro.");
  assert.equal(validarEncerramento("   "), "Escreva a justificativa do encerramento.");
  assert.equal(validarEncerramento("Voltou."), "");
});

// --- Lista ---------------------------------------------------------------------

test("test_lista_so_abertos_por_padrao: pede só os abertos e o seletor troca para encerrados", async () => {
  await mostrarAlertas(container, api());
  await esperar();
  assert.deepEqual(chamadas("listarAlertas").at(-1), [{ programaId: "", situacao: "aberto" }]);
  const situacao = container.querySelector('[name="situacao"]');
  assert.deepEqual([...situacao.options].map((o) => o.textContent), ["Abertos", "Encerrados"]);
  assert.equal(situacao.value, "aberto");
  situacao.value = "encerrado";
  situacao.dispatchEvent(new window.Event("change"));
  await esperar();
  assert.deepEqual(chamadas("listarAlertas").at(-1), [{ programaId: "", situacao: "encerrado" }]);
});

test("test_linha_resumida: pessoa e 'N faltas seguidas · turma', a linha toda leva ao detalhe", async () => {
  await mostrarAlertas(container, api());
  await esperar();
  const itens = [...container.querySelectorAll(".alerta-item")];
  assert.equal(itens.length, 2);
  assert.equal(texto(itens[0]), "Lara Oliveira 3 faltas seguidas · Oficina de arte ›");
  assert.equal(itens[0].getAttribute("href"), "#/alertas/al-1");
  assert.equal(container.querySelector("table"), null);
  assert.doesNotMatch(texto(container.querySelector(".alerta-lista")), /Em aberto|Semear|desde/);
});

test("filtra por programa", async () => {
  await mostrarAlertas(container, { programaInicial: "p-1", ...api() });
  await esperar();
  assert.deepEqual(chamadas("listarAlertas").at(-1), [{ programaId: "p-1", situacao: "aberto" }]);
});

test("a busca filtra por pessoa ou turma, sem acento e sem diferenciar maiúsculas", async () => {
  assert.deepEqual(filtrarAlertas([ALERTA, ENCERRADO], "DAVI").map((a) => a.id), ["al-2"]);
  assert.deepEqual(filtrarAlertas([ALERTA, ENCERRADO], "oficina de arte").map((a) => a.id), ["al-1", "al-2"]);
  assert.deepEqual(filtrarAlertas([{ ...ALERTA, pessoa: "Tainá Lopes" }], "taina").length, 1);
  assert.deepEqual(filtrarAlertas([ALERTA, ENCERRADO], "  ").length, 2);

  await mostrarAlertas(container, api());
  await esperar();
  const busca = container.querySelector('[name="busca"]');
  busca.value = "lara";
  busca.dispatchEvent(new window.Event("input"));

  assert.equal(container.querySelectorAll(".alerta-item").length, 1);
  assert.match(texto(container.querySelector(".alerta-item")), /Lara Oliveira/);
  // A busca não consulta a API de novo.
  assert.equal(chamadas("listarAlertas").length, 1);

  busca.value = "ninguém";
  busca.dispatchEvent(new window.Event("input"));
  assert.match(texto(), /Nenhum alerta encontrado/);
});

test("sem alertas, explica quando eles aparecem", async () => {
  await mostrarAlertas(container, api({ listarAlertas: async () => [] }));
  await esperar();
  assert.match(texto(), /Nenhum alerta.*limite de faltas do programa/);
});

test("perfil que não acompanha alertas vê acesso restrito", async () => {
  const negar = async () => {
    throw new ErroApi(ERROS.SEM_PERMISSAO, 403, "Seu perfil não acompanha os alertas deste programa.");
  };
  await mostrarAlertas(container, api({ listarAlertas: negar }));
  await esperar();
  assert.match(texto(), /Acesso restrito/);
  assert.equal(container.querySelector(".alerta-item"), null);
});

// --- Detalhe -------------------------------------------------------------------

test("o detalhe mostra a linha do tempo do acompanhamento, da mais recente para a mais antiga", async () => {
  await mostrarAlerta(container, "al-1", api());
  await esperar();

  assert.match(texto(), /3 faltas seguidas em Oficina de arte · Semear · aberto em 05\/11/);
  assert.equal(container.querySelector("h1").textContent, "Lara Oliveira");
  const itens = [...container.querySelectorAll(".timeline-item")].map((i) => texto(i));
  assert.deepEqual(itens, [
    "08/11/2026 · Patrícia Souza Busca ativa Visita: família localizada.",
    "06/11/2026 · Ana Martins Contato com a família Telefone sem resposta.",
  ]);
  assert.ok(botao("Registrar ação"));
  assert.ok(botao("Encerrar alerta"));
});

test("registrar ação envia tipo, data e resultado e recarrega a linha do tempo", async () => {
  await mostrarAlerta(container, "al-1", { hoje: HOJE, avisar: (t) => avisos.push(t), ...api() });
  await esperar();
  botao("Registrar ação").click();

  const form = dialogo().querySelector("form");
  assert.match(texto(dialogo()), /trajetória da pessoa/);
  form.querySelector('[name="tipo"]').value = "busca_ativa";
  form.querySelector('[name="resultado"]').value = "  Visita à família.  ";
  await enviar(form);

  assert.deepEqual(chamadas("registrarAcaoDeAlerta"), [["al-1", { tipo: "busca_ativa", data: HOJE, resultado: "Visita à família." }]]);
  assert.deepEqual(avisos, ["Ação registrada no acompanhamento."]);
  assert.equal(chamadas("obterAlerta").length, 2);
});

test("ação sem resultado não é enviada", async () => {
  await mostrarAlerta(container, "al-1", { hoje: HOJE, ...api() });
  await esperar();
  botao("Registrar ação").click();

  await enviar(dialogo().querySelector("form"));

  assert.match(texto(dialogo().querySelector('[role="alert"]')), /Informe o resultado da ação/);
  assert.deepEqual(chamadas("registrarAcaoDeAlerta"), []);
});

test("encerramento sem justificativa é bloqueado", async () => {
  await mostrarAlerta(container, "al-1", api());
  await esperar();
  botao("Encerrar alerta").click();

  const form = dialogo().querySelector("form");
  form.querySelector('[name="justificativa"]').value = "   ";
  await enviar(form);

  assert.match(texto(dialogo().querySelector('[role="alert"]')), /Escreva a justificativa do encerramento/);
  assert.deepEqual(chamadas("encerrarAlerta"), []);
});

test("encerramento com justificativa envia e mostra o alerta encerrado", async () => {
  let atual = ALERTA;
  await mostrarAlerta(container, "al-1", {
    avisar: (t) => avisos.push(t),
    ...api({ obterAlerta: async () => atual, encerrarAlerta: async (...args) => (registro.push(["encerrarAlerta", ...args]), (atual = ENCERRADO)) }),
  });
  await esperar();
  botao("Encerrar alerta").click();

  const form = dialogo().querySelector("form");
  form.querySelector('[name="justificativa"]').value = " Voltou a frequentar. ";
  await enviar(form);

  assert.deepEqual(chamadas("encerrarAlerta"), [["al-1", "Voltou a frequentar."]]);
  assert.deepEqual(avisos, ["Alerta encerrado."]);
  assert.match(texto(), /Acompanhamento encerrado.*09\/11\/2026.*Justificativa Voltou a frequentar\./);
  assert.equal(botao("Encerrar alerta"), undefined);
  assert.equal(botao("Registrar ação"), undefined);
});

test("erro da API aparece no formulário e não fecha o diálogo", async () => {
  const recusar = async () => {
    throw new ErroApi(ERROS.FALHA, 409, "O alerta já foi encerrado.");
  };
  await mostrarAlerta(container, "al-1", api({ encerrarAlerta: recusar }));
  await esperar();
  botao("Encerrar alerta").click();

  const form = dialogo().querySelector("form");
  form.querySelector('[name="justificativa"]').value = "Voltou.";
  await enviar(form);

  assert.match(texto(dialogo()), /O alerta já foi encerrado/);
});


test("o detalhe do alerta lista as faltas, cada uma com 'ver chamada' (T-89)", async () => {
  await mostrarAlerta(container, "al-1", api());
  await esperar();

  const encontros = [...container.querySelectorAll(".alerta-faltas a")];
  assert.deepEqual(
    encontros.map((a) => [texto(a), a.getAttribute("href")]),
    ["a-3", "a-4", "a-5"].map((id) => ["ver chamada", `#/atividades/p-1/encontro/${id}`]),
  );
  assert.deepEqual([...container.querySelectorAll(".alerta-faltas li")].map((li) => texto(li).split(" · ")[0].split(" ").pop()), ["03/11", "04/11", "05/11"]);
  assert.deepEqual([...container.querySelectorAll("h2")].map((h) => h.textContent), ["O que já foi feito", "Faltas", "Responsável"]);
  assert.match(texto(), /Responsável Patrícia Souza/);
});

test("test_detalhe_um_destaque_um_contorno", async () => {
  await mostrarAlerta(container, "al-1", api());
  await esperar();
  const principais = container.querySelectorAll(".btn.primary");
  const contornos = container.querySelectorAll(".btn--sec");
  assert.equal(principais.length, 1);
  assert.equal(texto(principais[0]), "Registrar ação");
  assert.equal(contornos.length, 1);
  assert.equal(texto(contornos[0]), "Encerrar alerta");
  assert.equal(contornos[0].querySelector("svg"), null);
});

test("test_encerrado_sem_botoes", async () => {
  await mostrarAlerta(container, "al-2", api({ obterAlerta: async () => ENCERRADO }));
  await esperar();
  assert.equal(container.querySelectorAll("button").length, 0);
  assert.match(texto(), /Justificativa Voltou a frequentar\./);
});

test("test_sem_menu_mais", async () => {
  await mostrarAlerta(container, "al-1", api());
  await esperar();
  await mostrarAlertas(container, api());
  await esperar();
  assert.ok(!texto().includes("⋯"));
  await mostrarAlerta(container, "al-1", api());
  await esperar();
  assert.ok(!texto().includes("⋯"));
  assert.equal(container.querySelector(".menu-mais"), null);
});
