// Rede de proteção (T-67 · US-08): lista com o retorno vencido em destaque, registro de
// possível violação bloqueado sem providência e a coordenação consultando sem editar
// (jsdom). Os critérios do card ficam nas seções 1 a 3; depois vêm o detalhe e o retorno.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM('<!DOCTYPE html><body><dialog id="dialog"></dialog></body>', { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { ERROS, ErroApi } = await import("../base/api.js");
const { diasDeAtraso, filtrarRegistros, mostrarNovoRegistro, mostrarRede, mostrarRegistroDaRede, textoDoAtraso, validarRegistro, validarRetorno } =
  await import("../telas/rede.js");

const HOJE = "2026-11-30";
const BASE = {
  programa_id: "p-1",
  pessoa_id: "pe-lara",
  pessoa: "Lara Oliveira",
  nucleo_familiar_id: "f-1",
  familia: "Família Oliveira",
  nivel_sigilo: "equipe_tecnica",
  nivel_sigilo_nome: "Equipe técnica",
  responsavel_id: "patricia",
  responsavel: "Patrícia Souza",
  criado_em: "2026-11-01T12:00:00Z",
  retorno_em: null,
  conteudo_restrito: false,
  participantes: "Lara e responsável legal",
  providencias: null,
  retorno_relato: null,
  retorno_por: null,
};
const VENCIDO = {
  ...BASE,
  id: "r-vencido",
  tipo: "encaminhamento",
  tipo_nome: "Encaminhamento",
  data: "2026-11-01",
  prazo_retorno: "2026-11-27",
  situacao: "retorno_vencido",
  situacao_nome: "Retorno vencido",
  retorno_vencido: true,
  destino: "CRAS de referência",
  relato: "Articulação com a rede para acompanhamento familiar.",
};
const NO_PRAZO = {
  ...VENCIDO,
  id: "r-no-prazo",
  pessoa_id: "pe-davi",
  pessoa: "Davi Prado",
  familia: "Família Prado",
  prazo_retorno: "2026-12-10",
  situacao: "aguardando_retorno",
  situacao_nome: "Aguardando retorno",
  retorno_vencido: false,
  destino: "CREAS",
};
const SIGILOSO = {
  ...BASE,
  id: "r-sigiloso",
  tipo: "protecao_direitos",
  tipo_nome: "Proteção de direitos",
  data: "2026-11-20",
  prazo_retorno: null,
  nivel_sigilo: "sigilo_reforcado",
  nivel_sigilo_nome: "Sigilo reforçado",
  situacao: "registrado",
  situacao_nome: "Registrado",
  retorno_vencido: false,
  conteudo_restrito: true,
  destino: null,
  participantes: null,
  relato: null,
};
const CONCLUIDO = {
  ...VENCIDO,
  id: "r-concluido",
  situacao: "concluido",
  situacao_nome: "Concluído",
  retorno_vencido: false,
  retorno_em: "2026-11-28",
  retorno_relato: "CRAS confirmou o acompanhamento.",
  retorno_por: "patricia",
};

let container;
// Espaçamento e caixas (T-00m): o que a tela montou passa pelo verificador de layout.
const { problemasDeLayout } = await import("./ajuda-layout.js");
afterEach(() => {
  if (container) assert.deepEqual(problemasDeLayout(container), []);
});
let registro;
let avisos;
let destino;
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
    listarProgramas: anotar("listarProgramas", [
      { id: "p-1", nome: "Semear" },
      { id: "p-2", nome: "Oficina" },
    ]),
    listarPessoas: anotar("listarPessoas", [
      { id: "pe-lara", nome: "Lara Oliveira", programa: "Semear" },
      { id: "pe-davi", nome: "Davi Prado", programa: "Semear" },
    ]),
    listarRegistrosDaRede: anotar("listarRegistrosDaRede", [VENCIDO, NO_PRAZO, SIGILOSO, CONCLUIDO]),
    obterRegistroDaRede: anotar("obterRegistroDaRede", VENCIDO),
    registrarNaRede: anotar("registrarNaRede", (dados) => ({ ...VENCIDO, ...dados, id: "r-novo" })),
    registrarRetornoDaRede: anotar("registrarRetornoDaRede", CONCLUIDO),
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

// --- Apoio -----------------------------------------------------------------------

test("conta os dias de atraso a partir do prazo", () => {
  assert.equal(diasDeAtraso("2026-11-30", HOJE), 0);
  assert.equal(diasDeAtraso("2026-11-29", HOJE), 1);
  assert.equal(diasDeAtraso("2026-10-31", HOJE), 30);
  assert.equal(diasDeAtraso("2026-12-05", HOJE), 0);
  assert.equal(textoDoAtraso("2026-11-29", HOJE), "vencido há 1 dia");
  assert.equal(textoDoAtraso("2026-11-27", HOJE), "vencido há 3 dias");
});

test("a busca filtra por pessoa, família, tipo ou destino, sem acento", () => {
  const todos = [VENCIDO, NO_PRAZO, SIGILOSO];
  assert.deepEqual(filtrarRegistros(todos, "PRADO").map((r) => r.id), ["r-no-prazo"]);
  assert.deepEqual(filtrarRegistros(todos, "creas").map((r) => r.id), ["r-no-prazo"]);
  assert.deepEqual(filtrarRegistros(todos, "protecao").map((r) => r.id), ["r-sigiloso"]);
  assert.equal(filtrarRegistros(todos, "  ").length, 3);
});

// --- 1. Encaminhamento com prazo vencido recebe destaque --------------------------

test("o encaminhamento com o prazo vencido recebe destaque na lista", async () => {
  await mostrarRede(container, { podeRegistrar: true, ...api() });
  await esperar();

  const [vencido, noPrazo] = container.querySelectorAll("tbody tr");
  assert.equal(vencido.className, "linha-vencida");
  assert.equal(
    linha(vencido),
    "Lara Oliveira Família Oliveira | Encaminhamento 01/11/2026 · Semear | CRAS de referência | 27/11/2026 vencido há 3 dias | Retorno vencido | Acompanhar",
  );
  assert.equal(vencido.querySelector(".badge").className, "badge red");
  assert.equal(noPrazo.className, "");
  assert.match(linha(noPrazo), /10\/12\/2026 \| Aguardando retorno/);
  assert.equal(noPrazo.querySelector(".badge").className, "badge amber");
  // O aviso do topo conta os vencidos.
  const topo = container.querySelector(".info-box.red");
  assert.equal(topo.getAttribute("role"), "alert");
  assert.match(texto(topo), /^1 registro com o retorno da rede vencido/);
});

test("sem retorno vencido, a lista não tem destaque nem aviso", async () => {
  await mostrarRede(container, api({ listarRegistrosDaRede: async () => [NO_PRAZO, CONCLUIDO] }));
  await esperar();

  assert.equal(container.querySelector(".linha-vencida"), null);
  assert.equal(container.querySelector(".info-box.red"), null);
  assert.match(linha(container.querySelectorAll("tbody tr")[1]), /27\/11\/2026 retorno em 28\/11\/2026 \| Concluído/);
});

test("filtra por programa e situação na API; a busca filtra a lista já carregada", async () => {
  await mostrarRede(container, { programaInicial: "p-1", ...api() });
  await esperar();
  assert.deepEqual(chamadas("listarRegistrosDaRede").at(-1), [{ programaId: "p-1", situacao: "" }]);

  preencher(container, { situacao: "retorno_vencido" });
  await esperar();
  assert.deepEqual(chamadas("listarRegistrosDaRede").at(-1), [{ programaId: "p-1", situacao: "retorno_vencido" }]);

  const busca = container.querySelector('[name="busca"]');
  busca.value = "davi";
  busca.dispatchEvent(new window.Event("input"));
  assert.equal(container.querySelectorAll("tbody tr").length, 1);
  assert.equal(chamadas("listarRegistrosDaRede").length, 2);
  // O aviso do topo acompanha a busca.
  assert.equal(container.querySelector(".info-box.red"), null);

  busca.value = "ninguém";
  busca.dispatchEvent(new window.Event("input"));
  assert.match(texto(), /Nenhum registro encontrado/);
});

// --- 2. Possível violação salva sem providência: envio bloqueado -------------------

test("valida o registro com as regras da API", () => {
  const ok = { pessoa_id: "pe-lara", tipo: "visita_domiciliar", data: HOJE, prazo_retorno: null, relato: "Visita.", providencias: null };
  assert.equal(validarRegistro(ok), "");
  assert.equal(validarRegistro({ ...ok, pessoa_id: "", relato: " " }), "Informe a pessoa, o relato.");
  assert.equal(validarRegistro({ ...ok, tipo: "encaminhamento" }), "Informe o prazo de retorno.");
  assert.equal(
    validarRegistro({ ...ok, tipo: "protecao_direitos", providencias: "   " }),
    "Possível violação de direitos: registre a providência tomada antes de salvar.",
  );
  assert.equal(validarRegistro({ ...ok, tipo: "protecao_direitos", providencias: "Conselho Tutelar acionado." }), "");
  assert.equal(validarRegistro({ ...ok, prazo_retorno: "2026-11-29" }), "O prazo de retorno não pode ser anterior à data do registro.");
});

test("registro de possível violação sem providência não é enviado", async () => {
  await mostrarNovoRegistro(container, api());
  await esperar();
  const form = container.querySelector("form");

  preencher(form, { pessoa_id: "pe-lara", tipo: "protecao_direitos", relato: "Relato fictício de possível violação." });
  // O tipo muda o aviso e marca a providência como obrigatória.
  assert.match(texto(form.querySelector(".info-box.amber")), /sigilo reforçado e só é salvo com a providência/);
  assert.equal(texto(form.querySelector('label[for="rede-providencias"]')), "Providências (obrigatório)");
  await enviar(form);

  assert.equal(chamadas("registrarNaRede").length, 0);
  assert.equal(texto(form.querySelector('[role="alert"]:not(.info-box)')), "Possível violação de direitos: registre a providência tomada antes de salvar.");
  assert.equal(destino, null);
});

test("com a providência, a violação é registrada e o registro abre", async () => {
  await mostrarNovoRegistro(container, api());
  await esperar();
  const form = container.querySelector("form");

  preencher(form, {
    pessoa_id: "pe-lara",
    tipo: "protecao_direitos",
    destino: "Conselho Tutelar",
    relato: "Relato fictício de possível violação.",
    providencias: "Conselho Tutelar acionado no mesmo dia.",
  });
  await enviar(form);

  assert.deepEqual(chamadas("registrarNaRede"), [
    [
      {
        pessoa_id: "pe-lara",
        tipo: "protecao_direitos",
        data: HOJE,
        prazo_retorno: null,
        destino: "Conselho Tutelar",
        participantes: null,
        relato: "Relato fictício de possível violação.",
        providencias: "Conselho Tutelar acionado no mesmo dia.",
      },
    ],
  ]);
  assert.equal(destino, "/rede/r-novo");
  assert.deepEqual(avisos, ["Registro da rede salvo."]);
});

test("encaminhamento sem prazo não é enviado, e a recusa da API aparece no formulário", async () => {
  const recusar = async () => {
    throw new ErroApi(ERROS.FALHA, 400, "Registro sem prazo de retorno.");
  };
  await mostrarNovoRegistro(container, api({ registrarNaRede: recusar }));
  await esperar();
  const form = container.querySelector("form");
  assert.equal(texto(form.querySelector('label[for="rede-prazo"]')), "Prazo de retorno (obrigatório)");

  preencher(form, { pessoa_id: "pe-lara", relato: "Articulação com o CRAS." });
  await enviar(form);
  assert.equal(texto(form.querySelector(".error-message")), "Informe o prazo de retorno.");

  preencher(form, { prazo_retorno: "2026-12-10" });
  await enviar(form);
  assert.equal(texto(form.querySelector(".error-message")), "Registro sem prazo de retorno.");
  assert.equal(form.querySelector('button[type="submit"]').disabled, false);
  assert.equal(destino, null);
});

// --- 3. A coordenação consulta sem editar ---------------------------------------------

test("a coordenação consulta a lista sem editar e vê só que o registro sigiloso existe", async () => {
  await mostrarRede(container, { podeRegistrar: false, ...api() });
  await esperar();

  const linhas = [...container.querySelectorAll("tbody tr")];
  assert.deepEqual(
    linhas.map((tr) => texto(tr.cells[5])),
    ["Consultar", "Consultar", "Sigilo reforçado", "Consultar"],
  );
  const sigiloso = linhas[2];
  assert.equal(texto(sigiloso.cells[2]), "Conteúdo restrito");
  assert.equal(sigiloso.querySelector('a[href^="#/rede/"]'), null);
  assert.equal(botao("Acompanhar"), undefined);
});

test("a coordenação abre o registro sem o botão de retorno", async () => {
  await mostrarRegistroDaRede(container, "r-vencido", { podeRegistrar: false, ...api() });
  await esperar();

  assert.equal(botao("Registrar retorno"), undefined);
  assert.match(texto(), /Consulta sem edição: o retorno é registrado pela assistência social do programa/);
});

test("registro com sigilo reforçado recusado pela API aparece como acesso restrito", async () => {
  const negar = async () => {
    throw new ErroApi(ERROS.SEM_PERMISSAO, 403, "Registro com sigilo reforçado: só a assistência social do programa abre.");
  };
  await mostrarRegistroDaRede(container, "r-sigiloso", api({ obterRegistroDaRede: negar }));
  await esperar();

  assert.match(texto(), /Acesso restrito/);
  assert.equal(container.querySelector(".details"), null);
});

// --- Detalhe e retorno -----------------------------------------------------------------

test("o detalhe do vencido mostra o atraso, o acompanhamento e o relato", async () => {
  await mostrarRegistroDaRede(container, "r-vencido", { podeRegistrar: true, ...api() });
  await esperar();

  assert.deepEqual(chamadas("obterRegistroDaRede"), [["r-vencido"]]);
  assert.equal(texto(container.querySelector(".info-box.red")), "O retorno da rede venceu em 27/11/2026 (vencido há 3 dias).");
  assert.match(texto(container.querySelector(".details")), /Pessoa Lara Oliveira Família Família Oliveira Tipo Encaminhamento Data 01\/11\/2026 Destino \/ local CRAS de referência/);
  assert.match(texto(), /Situação e relato Articulação com a rede para acompanhamento familiar\./);
  assert.equal(container.querySelector('.details a').getAttribute("href"), "#/pessoas/pe-lara");
});

test("o retorno exige data e relato e conclui o acompanhamento", async () => {
  await mostrarRegistroDaRede(container, "r-vencido", { podeRegistrar: true, ...api() });
  await esperar();
  botao("Registrar retorno").click();
  const form = dialogo().querySelector("form");

  await enviar(form);
  assert.equal(chamadas("registrarRetornoDaRede").length, 0);
  assert.match(texto(dialogo()), /Informe o relato do retorno\./);

  preencher(form, { relato: "CRAS confirmou o acompanhamento." });
  await enviar(form);

  assert.deepEqual(chamadas("registrarRetornoDaRede"), [["r-vencido", { data: HOJE, relato: "CRAS confirmou o acompanhamento." }]]);
  assert.deepEqual(avisos, ["Retorno registrado. Acompanhamento concluído."]);
  // Recarrega o registro: agora concluído.
  assert.equal(chamadas("obterRegistroDaRede").length, 2);
});

test("valida a data do retorno", () => {
  assert.equal(validarRetorno({ data: HOJE, relato: "ok" }, "2026-11-01"), "");
  assert.equal(validarRetorno({ data: "", relato: "" }), "Informe a data e o relato do retorno.");
  assert.equal(validarRetorno({ data: "2026-10-31", relato: "ok" }, "2026-11-01"), "A data do retorno não pode ser anterior à data do registro.");
});

test("o registro concluído mostra o retorno, sem botão", async () => {
  await mostrarRegistroDaRede(container, "r-concluido", { podeRegistrar: true, ...api({ obterRegistroDaRede: async () => CONCLUIDO }) });
  await esperar();

  assert.match(texto(), /Retorno registrado em 28\/11\/2026\. Acompanhamento concluído\./);
  assert.match(texto(), /Retorno da rede Em 28\/11\/2026 CRAS confirmou o acompanhamento\./);
  assert.equal(botao("Registrar retorno"), undefined);
  // O id de quem registrou o retorno não aparece na tela.
  assert.doesNotMatch(texto(), /patricia/);
});
