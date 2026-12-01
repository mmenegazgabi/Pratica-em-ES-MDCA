// Atendimentos técnicos (T-64 · US-07): o perfil autorizado vê o relato e o histórico de
// versões; sem permissão, a lista mostra só que o registro existe; a edição salva uma
// versão nova e a anterior aparece no histórico com autor e horário (jsdom). Os critérios
// do card ficam nas seções 1 a 3; depois vêm o registro e a lista de acessos.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM('<!DOCTYPE html><body><dialog id="dialog"></dialog></body>', { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { ERROS, ErroApi } = await import("../base/api.js");
const { filtrarAtendimentos, motivoDoSigilo, mostrarAtendimento, mostrarAtendimentos, mostrarFormularioDeAtendimento, validarAtendimento } =
  await import("../telas/atendimentos.js");

const HOJE = "2026-12-01";
const V1 = {
  numero: 1,
  data: "2026-11-20",
  modalidade: "individual",
  modalidade_nome: "Individual",
  participantes: null,
  relato: "Registro fictício de evolução psicológica.",
  providencias: "Novo encontro em duas semanas.",
  autor_id: "rafael",
  autor: "Rafael Nunes",
  criado_em: "2026-11-20T14:30:00Z",
};
const V2 = { ...V1, numero: 2, data: "2026-11-28", relato: "Relato revisado após o segundo encontro.", criado_em: "2026-11-28T16:05:00Z" };
const PSICOLOGICO = {
  id: "at-1",
  programa_id: "p-1",
  pessoa_id: "pe-lara",
  pessoa: "Lara Oliveira",
  nucleo_familiar_id: "f-1",
  familia: "Família Oliveira",
  tipo: "psicologico",
  tipo_nome: "Psicológico",
  nivel_sigilo: "restrito",
  nivel_sigilo_nome: "Restrito",
  profissional_id: "rafael",
  profissional: "Rafael Nunes",
  criado_em: "2026-11-20T14:30:00Z",
  data: "2026-11-28",
  modalidade: "individual",
  modalidade_nome: "Individual",
  total_de_versoes: 2,
  atualizado_em: "2026-11-28T16:05:00Z",
  conteudo_restrito: false,
  atual: V2,
  versoes: [V2, V1],
  pode_editar: true,
};
const SOCIAL = {
  ...PSICOLOGICO,
  id: "at-2",
  tipo: "social",
  tipo_nome: "Social",
  nivel_sigilo: "equipe_tecnica",
  nivel_sigilo_nome: "Equipe técnica",
  profissional_id: "patricia",
  profissional: "Patrícia Souza",
  data: "2026-11-25",
  modalidade: "familiar",
  modalidade_nome: "Familiar",
  total_de_versoes: 1,
  atual: null,
  versoes: null,
};
const ACESSOS = [
  { ocorrido_em: "2026-11-29T10:00:00Z", usuario_id: "paula", usuario: "Paula Antunes", acao: "acesso_negado", acao_nome: "Acesso negado" },
  { ocorrido_em: "2026-11-28T16:05:00Z", usuario_id: "rafael", usuario: "Rafael Nunes", acao: "atendimento_editado", acao_nome: "Editou atendimento técnico (nova versão)" },
];

let container;
const { problemasDeLayout } = await import("./ajuda-layout.js");
afterEach(() => {
  if (container) assert.deepEqual(problemasDeLayout(container), []);
});
let registro;
let avisos;
let destino;
const texto = (no = container) => {
  const partes = [];
  const andar = document.createTreeWalker(no, window.NodeFilter.SHOW_TEXT);
  while (andar.nextNode()) partes.push(andar.currentNode.nodeValue);
  return partes.join(" ").replace(/\s+/g, " ").trim();
};
const esperar = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((r) => setTimeout(r, 0));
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
    listarProgramas: anotar("listarProgramas", [{ id: "p-1", nome: "Semear" }]),
    listarPessoas: anotar("listarPessoas", [{ id: "pe-lara", nome: "Lara Oliveira", programa: "Semear" }]),
    listarAtendimentos: anotar("listarAtendimentos", [{ ...PSICOLOGICO, atual: null, versoes: null, pode_editar: null }, SOCIAL]),
    obterAtendimento: anotar("obterAtendimento", PSICOLOGICO),
    registrarAtendimento: anotar("registrarAtendimento", (dados) => ({ ...PSICOLOGICO, ...dados, id: "at-novo" })),
    editarAtendimento: anotar("editarAtendimento", (id) => ({ ...PSICOLOGICO, id })),
    listarAcessosAoAtendimento: anotar("listarAcessosAoAtendimento", ACESSOS),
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

test("valida o atendimento: pessoa (no registro), data, relato e data no passado", () => {
  const ok = { pessoa_id: "pe-lara", data: HOJE, relato: "Relato." };
  assert.equal(validarAtendimento(ok, { hoje: HOJE }), "");
  assert.equal(validarAtendimento({ ...ok, pessoa_id: "", relato: " " }, { hoje: HOJE }), "Informe a pessoa, o relato técnico.");
  assert.equal(validarAtendimento({ data: HOJE, relato: "Revisado." }, { novo: false, hoje: HOJE }), "");
  assert.equal(validarAtendimento({ ...ok, data: "2026-12-02" }, { hoje: HOJE }), "A data do atendimento não pode estar no futuro.");
});

test("a busca filtra por pessoa, tipo ou profissional, sem acento", () => {
  assert.deepEqual(filtrarAtendimentos([PSICOLOGICO, SOCIAL], "PATRICIA").map((a) => a.id), ["at-2"]);
  assert.deepEqual(filtrarAtendimentos([PSICOLOGICO, SOCIAL], "psicologico").map((a) => a.id), ["at-1"]);
  assert.equal(filtrarAtendimentos([PSICOLOGICO, SOCIAL], "lara").length, 2);
});

// --- 1. Perfil autorizado vê o relato e o histórico de versões ------------------------------

test("o perfil autorizado abre o atendimento com o relato e o histórico de versões", async () => {
  await mostrarAtendimento(container, "at-1", api());
  await esperar();

  assert.deepEqual(chamadas("obterAtendimento"), [["at-1"]]);
  assert.match(texto(), /Atendimento psicológico · Lara Oliveira 28\/11\/2026 · Individual · Restrito · Rafael Nunes/);
  assert.match(texto(), /Relato técnico Relato revisado após o segundo encontro\. Providências Novo encontro em duas semanas\./);
  assert.match(texto(container.querySelector(".info-box.amber")), /Registro restrito: só o profissional responsável lê o conteúdo/);
  assert.ok(botao("Editar registro"));
});

test("os acessos ao registro aparecem depois da consulta, com as tentativas negadas em destaque", async () => {
  await mostrarAtendimento(container, "at-1", api());
  await esperar();

  assert.deepEqual(chamadas("listarAcessosAoAtendimento"), [["at-1"]]);
  const linhas = [...container.querySelectorAll(".card tbody tr")].map(linha);
  assert.equal(linhas.length, 2);
  assert.match(linhas[0], /^29\/11\/2026 .* \| Paula Antunes \| Acesso negado$/);
  assert.equal(container.querySelector(".card tbody .badge").className, "badge red");
});

test("quem lê mas não edita (administração) não vê o botão de edição", async () => {
  await mostrarAtendimento(container, "at-1", api({ obterAtendimento: async () => ({ ...PSICOLOGICO, pode_editar: false }) }));
  await esperar();

  assert.equal(botao("Editar registro"), undefined);
});

// --- 2. Sem permissão, a lista mostra só a existência do registro -------------------------------

test("na lista, o registro que não abre aparece sem link e com o motivo do sigilo", async () => {
  const restritos = [
    { ...PSICOLOGICO, atual: null, versoes: null, conteudo_restrito: true },
    { ...SOCIAL, conteudo_restrito: true },
  ];
  await mostrarAtendimentos(container, api({ listarAtendimentos: async () => restritos }));
  await esperar();

  const [psico, social] = container.querySelectorAll("tbody tr");
  assert.equal(linha(psico), "Lara Oliveira Semear | Psicológico Individual | 28/11/2026 2 versões | Rafael Nunes | Restrito | Somente o profissional responsável");
  assert.equal(linha(social), "Lara Oliveira Semear | Social Familiar | 25/11/2026 | Patrícia Souza | Equipe técnica | Restrito à equipe técnica");
  assert.equal(container.querySelector('tbody a[href^="#/atendimentos/"]'), null);
  assert.equal(psico.querySelector(".badge").className, "badge amber");
  assert.equal(motivoDoSigilo(PSICOLOGICO), "Somente o profissional responsável");
});

test("quem pode abrir vê o link para o registro", async () => {
  await mostrarAtendimentos(container, api());
  await esperar();

  const links = [...container.querySelectorAll('tbody a[href^="#/atendimentos/"]')].map((a) => a.getAttribute("href"));
  assert.deepEqual(links, ["#/atendimentos/at-1", "#/atendimentos/at-2"]);
});

test("perfil sem acesso aos atendimentos vê acesso restrito", async () => {
  const negar = async () => {
    throw new ErroApi(ERROS.SEM_PERMISSAO, 403, "Atendimento restrito: só o profissional responsável abre o conteúdo.");
  };
  await mostrarAtendimento(container, "at-1", api({ obterAtendimento: negar }));
  await esperar();

  assert.match(texto(), /Acesso restrito/);
  assert.doesNotMatch(texto(), /Registro fictício/);
});

// --- 3. Edição: a versão anterior aparece no histórico com autor e horário ----------------------

test("o histórico mostra a versão atual e as anteriores com autor, data e horário", async () => {
  await mostrarAtendimento(container, "at-1", api());
  await esperar();

  const itens = [...container.querySelectorAll(".timeline-item")].map((i) => texto(i));
  assert.equal(itens.length, 2);
  assert.match(itens[0], /^Versão atual · 28\/11\/2026 às \d{2}:\d{2} Rafael Nunes 28\/11\/2026 · Individual$/);
  assert.match(itens[1], /^Versão 1 · salva em 20\/11\/2026 às \d{2}:\d{2} Rafael Nunes 20\/11\/2026 · Individual Registro fictício de evolução psicológica\.$/);
});

test("a edição vem com a versão atual preenchida e salva uma versão nova", async () => {
  await mostrarFormularioDeAtendimento(container, "at-1", api());
  await esperar();
  const form = container.querySelector("form");

  assert.equal(form.querySelector('[name="relato"]').value, "Relato revisado após o segundo encontro.");
  assert.equal(form.querySelector("#atendimento-pessoa").value, "Lara Oliveira");
  assert.equal(form.querySelector("#atendimento-sigilo").value, "Restrito");
  assert.match(texto(form.querySelector(".info-box")), /Salvar cria uma versão nova/);

  preencher(form, { relato: "Terceira versão do relato." });
  await enviar(form);

  assert.deepEqual(chamadas("editarAtendimento"), [
    ["at-1", { data: HOJE, modalidade: "individual", participantes: null, relato: "Terceira versão do relato.", providencias: "Novo encontro em duas semanas." }],
  ]);
  assert.deepEqual(avisos, ["Nova versão salva. A anterior continua no histórico."]);
  assert.equal(destino, "/atendimentos/at-1");
});

// --- Registro ----------------------------------------------------------------------

test("o psicólogo registra atendimento psicológico, sempre restrito", async () => {
  await mostrarFormularioDeAtendimento(container, "", { tipo: "psicologico", ...api() });
  await esperar();
  const form = container.querySelector("form");

  assert.equal(form.querySelector('[name="nivel_sigilo"]'), null);
  assert.equal(form.querySelector("#atendimento-tipo").value, "Psicológico");
  assert.match(texto(form.querySelector(".info-box")), /o registro é restrito a você/);

  preencher(form, { pessoa_id: "pe-lara", relato: "Primeiro encontro." });
  await enviar(form);

  assert.deepEqual(chamadas("registrarAtendimento"), [
    [{ pessoa_id: "pe-lara", tipo: "psicologico", data: HOJE, modalidade: "individual", participantes: null, relato: "Primeiro encontro.", providencias: null }],
  ]);
  assert.equal(destino, "/atendimentos/at-novo");
});

test("a assistente social escolhe o sigilo do atendimento social", async () => {
  await mostrarFormularioDeAtendimento(container, "", { tipo: "social", pessoaInicial: "pe-lara", ...api() });
  await esperar();
  const form = container.querySelector("form");

  assert.equal(form.querySelector('[name="pessoa_id"]').value, "pe-lara");
  preencher(form, { nivel_sigilo: "restrito", modalidade: "familiar", relato: "Visita à família." });
  await enviar(form);

  const [[dados]] = chamadas("registrarAtendimento");
  assert.deepEqual([dados.tipo, dados.nivel_sigilo, dados.modalidade], ["social", "restrito", "familiar"]);
});

test("sem relato o formulário mostra o erro, e a recusa da API também aparece", async () => {
  const recusar = async () => {
    throw new ErroApi(ERROS.SEM_PERMISSAO, 403, "Seu perfil não registra este tipo de atendimento neste programa.");
  };
  await mostrarFormularioDeAtendimento(container, "", { tipo: "social", ...api({ registrarAtendimento: recusar }) });
  await esperar();
  const form = container.querySelector("form");

  preencher(form, { pessoa_id: "pe-lara" });
  await enviar(form);
  assert.equal(texto(form.querySelector(".error-message")), "Informe o relato técnico.");

  preencher(form, { relato: "Conversa com a família." });
  await enviar(form);
  assert.equal(texto(form.querySelector(".error-message")), "Seu perfil não registra este tipo de atendimento neste programa.");
  assert.equal(destino, null);
});
