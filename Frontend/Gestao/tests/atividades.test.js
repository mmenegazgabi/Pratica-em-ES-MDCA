// Atividades e frequência, registro em campo e fila local (T-57 · US-05), no formato do
// protótipo da E2, com a fila do aparelho em memória e a API substituída (jsdom).
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM('<!DOCTYPE html><body><dialog id="dialog"></dialog></body>', { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { ERROS, ErroApi } = await import("../base/api.js");
const { armazenamentoEmMemoria, criarFila } = await import("../base/fila.js");
const {
  inicioDaSemana,
  matriculadosNaData,
  mostrarAgenda,
  mostrarEncontro,
  mostrarRegistro,
  mostrarSincronizacao,
  presencasParaApi,
  situacaoDoEncontro,
  validarArquivo,
  validarChamada,
} = await import("../telas/atividades.js");

const HOJE = "2026-10-07"; // quarta-feira
const PROGRAMAS = [{ id: "p-1", nome: "Semear" }, { id: "p-2", nome: "Oficina" }];
const encontro = (data, extra = {}) => ({
  data,
  turma_id: "t-1",
  turma: "Oficina de arte",
  espaco: "Ateliê",
  responsavel_id: "jessica",
  responsavel: "Jéssica Almeida",
  hora_inicio: "14:00",
  hora_fim: "16:00",
  previsto: true,
  atividades: [],
  ...extra,
});
const matricula = (pessoa, entrada, saida = null) => ({
  id: `m-${pessoa}`,
  pessoa_id: `pe-${pessoa.toLowerCase()}`,
  pessoa,
  situacao: saida ? "desligada" : "ativa",
  data_entrada: entrada,
  data_saida: saida,
});
const TURMA = {
  turma: { id: "t-1", nome: "Oficina de arte", espaco: "Ateliê", hora_inicio: "14:00:00", hora_fim: "16:00:00" },
  matriculas: [matricula("Lara", "2026-09-01"), matricula("Davi", "2026-09-01"), matricula("Nina", "2026-10-06")],
  lista_de_espera: [],
  desligadas: [matricula("Bia", "2026-09-01", "2026-10-01")],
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
let idas;
let fila;
let respostasDaApi;

const esperar = () => new Promise((r) => setTimeout(r, 0));
// Texto como aparece na tela: cada pedaço de texto separado por espaço (o espaçamento
// entre elementos vizinhos vem do CSS).
function texto(no = container) {
  const pedacos = [];
  const andar = no.ownerDocument.createTreeWalker(no, 4 /* NodeFilter.SHOW_TEXT */);
  while (andar.nextNode()) pedacos.push(andar.currentNode.textContent);
  return pedacos.join(" ").replace(/\s+/g, " ").trim();
}
const botao = (rotulo, raiz = container) => [...raiz.querySelectorAll("button, a.btn")].find((b) => texto(b) === rotulo);
/** Linhas da tabela do computador (os cartões do celular trazem o mesmo conteúdo). */
const linhas = () => [...container.querySelectorAll(".so-computador tbody tr")].map((tr) => [...tr.cells].map((td) => texto(td)));
const cartoes = () => [...container.querySelectorAll(".so-celular .phone-record")];

function novaFila() {
  return criarFila({
    armazenamento: armazenamentoEmMemoria(),
    api: {
      registrarAtividade: async (...args) => {
        registro.push(["registrarAtividade", ...args]);
        const r = respostasDaApi.shift();
        if (r instanceof Error) throw r;
        return { id: "srv-1" };
      },
      enviarEvidencia: async (...args) => {
        registro.push(["enviarEvidencia", ...args]);
        return { id: "srv-ev" };
      },
    },
    agora: () => new Date("2026-10-07T17:32:00"),
  });
}

const apiDaAgenda = (encontros) => ({
  listarProgramas: async () => PROGRAMAS,
  obterAgenda: async (...args) => {
    registro.push(["obterAgenda", ...args]);
    if (encontros instanceof Error) throw encontros;
    return encontros;
  },
});

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  container = document.createElement("div");
  document.body.append(container);
  registro = [];
  avisos = [];
  idas = [];
  respostasDaApi = [];
  fila = novaFila();
});

const abrirAgenda = async (encontros, opcoes = {}) => {
  await mostrarAgenda(container, { programaInicial: "p-1", podeRegistrar: true, fila, hoje: HOJE, ...apiDaAgenda(encontros), ...opcoes });
  await esperar();
  await esperar();
};

async function abrirRegistro({ online = false, data = "2026-10-07", obterTurma = async () => TURMA } = {}) {
  await mostrarRegistro(container, "p-1", "t-1", data, {
    fila,
    hoje: HOJE,
    online: () => online,
    ir: (url) => idas.push(url),
    avisar: (m) => avisos.push(m),
    obterTurma,
  });
}

async function salvar() {
  container.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
  await esperar();
  await esperar();
}

function preencherConteudo(conteudo = "Pintura com guache") {
  container.querySelector("textarea[name=conteudo]").value = conteudo;
}

/** Clica em Veio, Faltou ou Justif. na linha da pessoa (e escreve o motivo). */
function marcar(pessoa, rotulo, motivo = "") {
  const linha = container.querySelector(`[data-pessoa="pe-${pessoa}"]`);
  [...linha.querySelectorAll("button")].find((b) => texto(b) === rotulo).click();
  if (motivo) {
    const campo = container.querySelector(`input[name="motivo-pe-${pessoa}"]`);
    campo.value = motivo;
    campo.dispatchEvent(new window.Event("input"));
  }
}

/** Chamada completa: todos presentes e o conteúdo preenchido. */
function preencherTudo() {
  botao("Todos presentes").click();
  preencherConteudo();
}

// --- Apoio -----------------------------------------------------------------------------

test("a semana começa na segunda-feira", () => {
  assert.equal(inicioDaSemana("2026-10-07"), "2026-10-05");
  assert.equal(inicioDaSemana("2026-10-05"), "2026-10-05");
  assert.equal(inicioDaSemana("2026-10-11"), "2026-10-05");
});

test("a chamada lista quem estava matriculado na data, como a API confere", () => {
  assert.deepEqual(matriculadosNaData(TURMA, "2026-10-05").map((p) => p.pessoa), ["Davi", "Lara"]);
  assert.deepEqual(matriculadosNaData(TURMA, "2026-09-28").map((p) => p.pessoa), ["Bia", "Davi", "Lara"]);
  assert.deepEqual(matriculadosNaData(TURMA, "2026-10-07").map((p) => p.pessoa), ["Davi", "Lara", "Nina"]);
});

test("as três opções de presença do protótipo viram presente/ausente/justificativa na API", () => {
  const pessoas = [{ pessoa_id: "a" }, { pessoa_id: "b" }, { pessoa_id: "c" }];
  const marcadas = new Map([
    ["a", { opcao: "Presente" }],
    ["b", { opcao: "Ausente" }],
    ["c", { opcao: "Falta justificada", motivo: " Consulta médica " }],
  ]);

  assert.deepEqual(presencasParaApi(pessoas, marcadas), [
    { pessoa_id: "a", presente: true, justificativa: null },
    { pessoa_id: "b", presente: false, justificativa: null },
    { pessoa_id: "c", presente: false, justificativa: "Consulta médica" },
  ]);
});

test("falta justificada exige o motivo", () => {
  const pessoas = [{ pessoa_id: "c", pessoa: "Caio" }];
  const problema = validarChamada({ data: HOJE, conteudo: "x", presencas: new Map([["c", { opcao: "Falta justificada", motivo: " " }]]), pessoas }, HOJE);

  assert.equal(problema, "Informe o motivo da falta justificada de Caio.");
});

test("evidência: só foto ou PDF de até 5 MB", () => {
  assert.equal(validarArquivo({ name: "a.jpg", size: 10, type: "image/jpeg" }), "");
  assert.match(validarArquivo({ name: "a.jpg", size: 6 * 1024 * 1024, type: "image/jpeg" }), /maior que 5 MB/);
  assert.match(validarArquivo({ name: "a.txt", size: 10, type: "text/plain" }), /foto .* ou PDF/);
  assert.match(validarArquivo({ name: "a.jpg", size: 0, type: "image/jpeg" }), /vazio/);
});

// --- Agenda ----------------------------------------------------------------------------

/** Agenda do celular: cada dia com o título e as linhas (turma, horário · local, ação). */
const diasDoCelular = () =>
  [...container.querySelectorAll(".so-celular .agenda-dia")].map((dia) => ({
    titulo: texto(dia.querySelector("h3")),
    itens: [...dia.querySelectorAll(".agenda-item")].map((item) => texto(item)),
  }));
const cabecalhos = () => [...container.querySelectorAll(".so-computador thead th")].map((th) => texto(th));

test("agenda da semana em tabela: Quando, Turma, Educador, Chamada", async () => {
  await fila.adicionarRegistro({ programaId: "p-1", turmaId: "t-1", turma: "Oficina de arte", data: "2026-10-06", conteudo: "x", presencas: [] });

  await abrirAgenda(
    [
      encontro("2026-10-05", { atividades: ["a-1"] }),
      encontro("2026-10-06", { previsto: false }),
      encontro("2026-10-07"),
      encontro("2026-10-09"),
    ],
    { papel: "coordenacao" },
  );

  assert.deepEqual(registro[0], ["obterAgenda", "p-1", { inicio: "2026-10-05", fim: "2026-10-11" }]);
  assert.deepEqual(linhas(), [
    ["seg 05/10 14:00–16:00", "Oficina de arte", "Jéssica Almeida", "Registrada ›"],
    ["ter 06/10 14:00–16:00", "Oficina de arte Fora da agenda da turma", "Jéssica Almeida", "Aguardando sincronização"],
    ["qua 07/10 14:00–16:00", "Oficina de arte", "Jéssica Almeida", "Hoje Fazer chamada"],
    ["sex 09/10 14:00–16:00", "Oficina de arte", "Jéssica Almeida", "Agendada"],
  ]);
  // O encontro já registrado abre a chamada (T-89).
  assert.equal([...container.querySelectorAll(".so-computador a")].find((a) => texto(a) === "Registrada ›").getAttribute("href"), "#/atividades/p-1/encontro/a-1");
});

test("test_tabela_coordenacao_cabecalhos", async () => {
  await abrirAgenda([encontro("2026-10-05"), encontro("2026-10-07"), encontro("2026-10-09")], { papel: "coordenacao" });

  assert.deepEqual(cabecalhos(), ["Quando", "Turma", "Educador", "Chamada"]);
  // Chip "Pendente" só no atrasado.
  const chips = [...container.querySelectorAll(".so-computador .badge")].map((b) => texto(b));
  assert.deepEqual(chips, ["Pendente"]);
  assert.equal(linhas()[0][3], "Pendente Fazer chamada");
  // A Coordenação faz a chamada pela linha, sem botão em destaque.
  const fazer = [...container.querySelectorAll(".so-computador a")].filter((a) => texto(a) === "Fazer chamada");
  assert.equal(fazer.length, 2);
  assert.equal(fazer[0].getAttribute("href"), "#/atividades/p-1/registro/t-1?data=2026-10-05");
  assert.ok(fazer.every((a) => !a.classList.contains("btn")));
  assert.equal(container.querySelector(".btn.primary"), null);
});

test("quem só consulta não vê como fazer a chamada", async () => {
  await abrirAgenda([encontro("2026-10-05"), encontro("2026-10-07")], { podeRegistrar: false, papel: "direcao" });

  assert.deepEqual(linhas().map((l) => l[3]), ["Pendente", "Hoje"]);
  assert.doesNotMatch(texto(), /Fazer chamada/);
  assert.equal(container.querySelector(".btn.primary"), null);
});

test("test_agenda_educador_fazer_chamada_so_hoje_e_atrasado", async () => {
  await abrirAgenda(
    [encontro("2026-10-05"), encontro("2026-10-06", { atividades: ["a-1"] }), encontro("2026-10-07"), encontro("2026-10-09", { turma: "Vôlei", espaco: "Ginásio" })],
    { papel: "educador" },
  );

  assert.deepEqual(diasDoCelular(), [
    { titulo: "seg 05/10", itens: ["Oficina de arte 14:00–16:00 · Ateliê Fazer chamada"] },
    { titulo: "ter 06/10", itens: ["Oficina de arte 14:00–16:00 · Ateliê Registrada ›"] },
    { titulo: "Hoje · qua 07/10", itens: ["Oficina de arte 14:00–16:00 · Ateliê Fazer chamada"] },
    { titulo: "sex 09/10", itens: ["Vôlei 14:00–16:00 · Ginásio Agendada"] },
  ]);
  const fazer = [...container.querySelectorAll(".so-celular a.btn")];
  assert.deepEqual(fazer.map((a) => [texto(a), a.getAttribute("href")]), [
    ["Fazer chamada", "#/atividades/p-1/registro/t-1?data=2026-10-05"],
    ["Fazer chamada", "#/atividades/p-1/registro/t-1?data=2026-10-07"],
  ]);
  const registrada = [...container.querySelectorAll(".so-celular a")].find((a) => texto(a) === "Registrada ›");
  assert.equal(registrada.getAttribute("href"), "#/atividades/p-1/encontro/a-1");
  assert.equal(registrada.classList.contains("btn"), false);
});

test("educador: só um Fazer chamada em destaque, o de hoje; os atrasados em contorno", async () => {
  await abrirAgenda([encontro("2026-10-05"), encontro("2026-10-06"), encontro("2026-10-07")], { papel: "educador" });

  const principais = [...container.querySelectorAll(".btn.primary")];
  assert.equal(principais.length, 1);
  assert.equal(principais[0].getAttribute("href"), "#/atividades/p-1/registro/t-1?data=2026-10-07");
  const contorno = [...container.querySelectorAll(".so-celular a.btn.btn--sec")].map((a) => [texto(a), a.getAttribute("href")]);
  assert.deepEqual(contorno, [
    ["Fazer chamada", "#/atividades/p-1/registro/t-1?data=2026-10-05"],
    ["Fazer chamada", "#/atividades/p-1/registro/t-1?data=2026-10-06"],
  ]);
});

test("educador sem chamada hoje: o destaque vai para o atrasado mais antigo", async () => {
  await abrirAgenda([encontro("2026-10-05"), encontro("2026-10-06"), encontro("2026-10-07", { atividades: ["a-1"] })], { papel: "educador" });

  const principais = [...container.querySelectorAll(".btn.primary")];
  assert.equal(principais.length, 1);
  assert.equal(principais[0].getAttribute("href"), "#/atividades/p-1/registro/t-1?data=2026-10-05");
});

test("fila com recusa do servidor: aviso próprio, separado do esperando internet", async () => {
  await fila.adicionarRegistro({ programaId: "p-1", turmaId: "t-1", turma: "Oficina de arte", data: "2026-10-05", conteudo: "x", presencas: [] });
  respostasDaApi = [new ErroApi(ERROS.FALHA, 400, "Há pessoas na chamada sem matrícula na turma nessa data.")];
  await fila.sincronizar();

  await abrirAgenda([encontro("2026-10-07")], { papel: "educador" });
  let avisosNaTela = [...container.querySelectorAll(".aviso-atencao")].map((a) => texto(a));
  assert.deepEqual(avisosNaTela, ["1 chamada(s) não foram aceitas pelo servidor · Ver detalhes"]);
  assert.ok(container.querySelector('.aviso-atencao a[href="#/sincronizacao"]'));

  container.replaceChildren();
  await fila.adicionarRegistro({ programaId: "p-1", turmaId: "t-1", turma: "Oficina de arte", data: "2026-10-06", conteudo: "x", presencas: [] });
  await abrirAgenda([encontro("2026-10-07")], { papel: "educador" });
  avisosNaTela = [...container.querySelectorAll(".aviso-atencao")].map((a) => texto(a));
  assert.deepEqual(avisosNaTela, [
    "1 chamada(s) salva(s) no celular, esperando internet · Ver fila",
    "1 chamada(s) não foram aceitas pelo servidor · Ver detalhes",
  ]);
});

test("falha de conexão no envio continua como esperando internet", async () => {
  await fila.adicionarRegistro({ programaId: "p-1", turmaId: "t-1", turma: "Oficina de arte", data: "2026-10-05", conteudo: "x", presencas: [] });
  respostasDaApi = [new ErroApi(ERROS.REDE)];
  await fila.sincronizar();

  await abrirAgenda([encontro("2026-10-07")], { papel: "educador" });

  assert.deepEqual([...container.querySelectorAll(".aviso-atencao")].map((a) => texto(a)), ["1 chamada(s) salva(s) no celular, esperando internet · Ver fila"]);
});

test("test_aviso_de_fila_so_com_itens", async () => {
  await abrirAgenda([encontro("2026-10-07")], { papel: "educador" });
  assert.equal(container.querySelector(".aviso-atencao"), null);
  assert.equal(container.querySelector('a[href="#/sincronizacao"]'), null, "sem o link fixo da fila");
  assert.doesNotMatch(texto(), /Fila local de registros/);

  container.replaceChildren();
  await fila.adicionarRegistro({ programaId: "p-1", turmaId: "t-1", turma: "Oficina de arte", data: "2026-10-05", conteudo: "x", presencas: [] });
  await abrirAgenda([encontro("2026-10-07")], { papel: "educador" });

  const aviso = container.querySelector(".aviso-atencao");
  assert.match(texto(aviso), /^1 chamada\(s\) salva\(s\) no celular, esperando internet/);
  assert.ok(aviso.querySelector('a[href="#/sincronizacao"]'));
});

test("trocar de semana consulta o novo período", async () => {
  await abrirAgenda([]);

  botao("Próxima →").click();
  await esperar();

  assert.deepEqual(registro.at(-1), ["obterAgenda", "p-1", { inicio: "2026-10-12", fim: "2026-10-18" }]);
});

test("sem conexão, a agenda vem da última cópia salva no aparelho", async () => {
  await abrirAgenda([encontro("2026-10-07")]);
  container.replaceChildren();

  await abrirAgenda(new ErroApi(ERROS.REDE));

  assert.match(texto(), /Sem conexão: mostrando a agenda salva neste aparelho/);
  assert.equal(linhas().length, 1);
});

test("situação: erro no envio aparece na agenda", () => {
  const naFila = [{ tipo: "atividade", turmaId: "t-1", data: "2026-10-05", situacao: "erro" }];

  assert.equal(situacaoDoEncontro(encontro("2026-10-05"), naFila, HOJE).texto, "Erro no envio");
});

// --- Fazer a chamada: uma página ---------------------------------------------------------

test("test_registro_em_uma_pagina", async () => {
  await abrirRegistro();

  assert.equal(container.querySelector(".stepper"), null);
  assert.deepEqual([...container.querySelectorAll("h2")].map((h) => texto(h)), ["Quem veio?", "O que aconteceu?", "Fotos"]);
  // Cabeçalho com turma, data, horário e local.
  assert.match(texto(container.querySelector(".chamada-cabecalho")), /^Oficina de arte Hoje, 14:00–16:00 · Ateliê$/);
  // Avatar com as iniciais.
  assert.deepEqual([...container.querySelectorAll(".attendance .avatar")].map((a) => a.textContent), ["D", "L", "N"]);
  // Um só destaque: Salvar chamada.
  assert.deepEqual([...container.querySelectorAll(".btn.primary")].map((b) => texto(b)), ["Salvar chamada"]);
});

test("test_tres_botoes_de_presenca_e_motivo_so_em_justificada", async () => {
  await abrirRegistro();
  const linha = container.querySelector('[data-pessoa="pe-davi"]');
  const motivo = container.querySelector('input[name="motivo-pe-davi"]');

  assert.deepEqual([...linha.querySelectorAll("button")].map((b) => texto(b)), ["Veio", "Faltou", "Justif."]);
  assert.equal(motivo.hidden, true);

  marcar("davi", "Justif.");
  assert.equal(motivo.hidden, false);
  assert.equal(botao("Justif.", linha).getAttribute("aria-pressed"), "true");
  assert.equal(botao("Veio", linha).getAttribute("aria-pressed"), "false");

  marcar("davi", "Faltou");
  assert.equal(motivo.hidden, true);

  botao("Todos presentes").click();
  assert.deepEqual(
    [...container.querySelectorAll('[aria-pressed="true"]')].map((b) => texto(b)),
    ["Veio", "Veio", "Veio"],
  );
});

test("test_validar_chamada_mensagens", () => {
  const pessoas = [{ pessoa_id: "a", pessoa: "Ana" }, { pessoa_id: "b", pessoa: "Bruno" }];
  const todas = new Map([["a", { opcao: "Presente" }], ["b", { opcao: "Ausente" }]]);
  const base = { data: HOJE, conteudo: "Roda de conversa", presencas: todas, pessoas };

  assert.equal(validarChamada(base, HOJE), "");
  assert.equal(validarChamada({ ...base, conteudo: "  " }, HOJE), "Informe o conteúdo e as ocorrências do encontro.");
  assert.equal(validarChamada({ ...base, presencas: new Map([["a", { opcao: "Presente" }]]) }, HOJE), "Selecione a presença de todos: falta Bruno.");
  assert.equal(validarChamada({ ...base, data: "2026-10-08" }, HOJE), "A data do encontro não pode estar no futuro.");
  assert.equal(validarChamada({ ...base, data: "" }, HOJE), "Informe a data do encontro.");
  assert.equal(validarChamada({ ...base, pessoas: [] }, HOJE), "Nenhuma pessoa estava matriculada na turma nessa data.");
});

test("salvar confere o que falta e não grava", async () => {
  await abrirRegistro();
  marcar("lara", "Veio");
  marcar("davi", "Justif.");
  await salvar();
  assert.match(texto(), /Selecione a presença de todos: falta Nina/);

  marcar("nina", "Faltou");
  await salvar();
  assert.match(texto(), /Informe o motivo da falta justificada de Davi/);

  marcar("davi", "Justif.", "Consulta médica");
  await salvar();
  assert.match(texto(), /Informe o conteúdo e as ocorrências do encontro/);
  assert.equal((await fila.listar()).length, 0);
});

test("data no futuro: o aviso aparece ao abrir e salvar continua recusando", async () => {
  await abrirRegistro({ data: "2026-10-09" });

  assert.match(texto(container.querySelector("#registro-erro")), /A data do encontro não pode estar no futuro\./);
  preencherTudo();
  await salvar();
  assert.match(texto(container.querySelector("#registro-erro")), /A data do encontro não pode estar no futuro\./);
  assert.equal((await fila.listar()).length, 0);
});

test("data de hoje: nenhum aviso ao abrir", async () => {
  await abrirRegistro();

  assert.equal(texto(container.querySelector("#registro-erro")), "");
});

test("a chamada usa quem estava matriculado na data do encontro", async () => {
  await abrirRegistro({ data: "2026-09-28" });

  assert.deepEqual([...container.querySelectorAll(".attendance .person strong")].map((l) => l.textContent), ["Bia", "Davi", "Lara"]);
  assert.match(texto(container.querySelector(".chamada-cabecalho")), /seg 28\/09\/2026, 14:00–16:00 · Ateliê/);
});

// --- Critério 1: sem conexão, o registro salvo fica na fila local ------------------------

test("sem conexão, Salvar chamada guarda o registro na fila", async () => {
  await abrirRegistro({ online: false });
  assert.match(texto(), /Sem conexão/);
  marcar("lara", "Veio");
  marcar("davi", "Justif.", "Consulta médica");
  marcar("nina", "Faltou");
  preencherConteudo();

  botao("Salvar chamada").click();
  await esperar();
  await esperar();

  const [item] = await fila.listar();
  assert.equal(item.situacao, "pendente");
  assert.equal(item.dados.conteudo, "Pintura com guache");
  assert.equal(item.data, "2026-10-07");
  assert.deepEqual(item.dados.presencas, [
    { pessoa_id: "pe-davi", presente: false, justificativa: "Consulta médica" },
    { pessoa_id: "pe-lara", presente: true, justificativa: null },
    { pessoa_id: "pe-nina", presente: false, justificativa: null },
  ]);
  assert.equal(registro.length, 0, "nada foi para a API");
  assert.deepEqual(avisos, ["Atividade salva no dispositivo."]);
  assert.deepEqual(idas, ["/sincronizacao"]);
});

test("com conexão, Salvar chamada grava na fila e já envia", async () => {
  await abrirRegistro({ online: true });
  preencherTudo();

  await salvar();

  assert.equal(registro[0][0], "registrarAtividade");
  assert.equal((await fila.listar())[0].situacao, "enviado");
  assert.deepEqual(avisos, ["Atividade e chamada registradas. Enviando…"]);
});

test("as fotos escolhidas vão para a fila junto com o encontro", async () => {
  await abrirRegistro();
  preencherTudo();
  const seletor = container.querySelector("input[type=file]");
  const arquivos = [new window.File(["x"], "foto.jpg", { type: "image/jpeg" }), new window.File(["y"], "nota.txt", { type: "text/plain" })];
  Object.defineProperty(seletor, "files", { value: arquivos, configurable: true });
  seletor.dispatchEvent(new window.Event("change"));

  assert.match(texto(), /nota\.txt: envie foto/);
  assert.equal(container.querySelectorAll(".file-item").length, 1);
  await salvar();

  assert.deepEqual((await fila.listar()).map((i) => [i.tipo, i.nome || ""]), [["atividade", ""], ["evidencia", "foto.jpg"]]);
});

test("sem conexão, a lista da turma vem da cópia salva", async () => {
  await abrirRegistro();
  container.replaceChildren();

  await abrirRegistro({ obterTurma: async () => Promise.reject(new ErroApi(ERROS.REDE)) });

  assert.match(texto(), /mostrando a lista da turma salva neste aparelho/);
  assert.equal(container.querySelectorAll(".attendance").length, 3);
});

// --- Fila local: critérios 2 e 3 -----------------------------------------------------------

const REGISTRO = { programaId: "p-1", turmaId: "t-1", turma: "Oficina de arte", data: "2026-10-05", conteudo: "x", presencas: [{ pessoa_id: "pe-lara", presente: true }] };

test("cada registro enviado mostra a confirmação com data e hora", async () => {
  await fila.adicionarRegistro(REGISTRO);
  await fila.sincronizar();

  await mostrarSincronizacao(container, { fila, online: () => true });

  assert.match(texto(), /Fila local 0 registro\(s\) aguardando/);
  assert.deepEqual(linhas(), [["Chamada · Oficina de arte 1 presente(s), 0 ausência(s)", "05/10/2026", "Enviado em 07/10 às 17:32", "—"]]);
  assert.match(texto(cartoes()[0]), /Enviado em 07\/10 às 17:32/);
});

test("na falha, o registro continua na fila com o erro visível e as ações", async () => {
  await fila.adicionarRegistro(REGISTRO);
  respostasDaApi = [new ErroApi(ERROS.FALHA, 400, "Há pessoas na chamada sem matrícula na turma nessa data.")];
  await fila.sincronizar();

  await mostrarSincronizacao(container, { fila, online: () => true });

  const [linha] = linhas();
  assert.equal(linha[2], "Erro no envio Há pessoas na chamada sem matrícula na turma nessa data.");
  assert.equal(linha[3], "Tentar de novo Descartar");
  // No celular, o mesmo erro e as mesmas ações no cartão.
  assert.match(texto(cartoes()[0]), /Erro no envio 1 presente\(s\), 0 ausência\(s\) Há pessoas na chamada sem matrícula na turma nessa data\. Tentar de novo Descartar/);
  assert.match(texto(), /1 registro\(s\) aguardando/);
});

test("tentar de novo envia e a confirmação aparece", async () => {
  await fila.adicionarRegistro(REGISTRO);
  respostasDaApi = [new ErroApi(ERROS.REDE)];
  await fila.sincronizar();
  await mostrarSincronizacao(container, { fila, online: () => true });
  assert.match(texto(), /Será tentado de novo quando a conexão voltar/);

  botao("Tentar de novo").click();
  await esperar();
  await esperar();
  await esperar();

  assert.match(texto(), /Enviado em/);
});

test("sem conexão, sincronizar fica desabilitado e o aviso explica", async () => {
  await fila.adicionarRegistro(REGISTRO);

  await mostrarSincronizacao(container, { fila, online: () => false });

  assert.match(texto(), /Sem conexão\. Os registros ficam guardados neste dispositivo/);
  assert.equal(botao("Sincronizar agora").disabled, true);
  assert.match(texto(), /Aguardando sincronização/);
});

test("sincronizar agora envia e avisa quantos foram", async () => {
  await fila.adicionarRegistro(REGISTRO);
  await mostrarSincronizacao(container, { fila, online: () => true, avisar: (m) => avisos.push(m) });

  botao("Sincronizar agora").click();
  await esperar();
  await esperar();
  await esperar();

  assert.deepEqual(avisos, ["1 registro(s) sincronizado(s)."]);
  assert.match(texto(), /Enviado em/);
});

test("fila vazia: tudo em dia", async () => {
  await mostrarSincronizacao(container, { fila, online: () => true });

  assert.match(texto(), /Tudo em dia Nenhum registro aguardando envio\./);
});

test("evidência espera a chamada e o nome do arquivo entra como texto", async () => {
  await fila.adicionarRegistro({ ...REGISTRO, evidencias: [{ arquivo: new Blob(["x"]), nome: '<img src=x onerror="alert(1)">' }] });

  await mostrarSincronizacao(container, { fila, online: () => false });

  assert.match(texto(), /Aguardando o envio da chamada/);
  assert.equal(container.querySelector("img"), null);
});


// --- Encontro registrado (T-89) --------------------------------------------------------

const ATIVIDADE = {
  id: "a-1",
  registro_id: "r-1",
  programa_id: "p-1",
  turma_id: "t-1",
  turma: "Oficina de arte",
  data: "2026-10-05",
  educador_id: "jessica",
  educador: "Jéssica Almeida",
  conteudo: "Pintura com tinta guache.",
  observacao: "Faltou material de pintura.",
  presentes: 1,
  ausentes: 2,
  chamada: [
    { pessoa_id: "pe-davi", pessoa: "Davi Oliveira", presente: true, justificativa: null },
    { pessoa_id: "pe-lara", pessoa: "Lara Oliveira", presente: false, justificativa: null },
    { pessoa_id: "pe-nina", pessoa: "Nina Souza", presente: false, justificativa: "Consulta médica" },
  ],
  evidencias: [
    { id: "ev-1", registro_id: "re-1", atividade_id: "a-1", programa_id: "p-1", autor_id: "jessica", autor: "Jéssica Almeida", data: "2026-10-05", descricao: "Mural da turma", nome_arquivo: "mural.jpg", content_type: "image/jpeg", tamanho: 204800 },
  ],
};

function apiDoEncontro(extra = {}) {
  return {
    obterAtividade: async (...args) => (registro.push(["obterAtividade", ...args]), ATIVIDADE),
    baixarEvidencia: async (...args) => (registro.push(["baixarEvidencia", ...args]), new window.Blob(["jpg"], { type: "image/jpeg" })),
    ...extra,
  };
}

test("o encontro registrado mostra o conteúdo, a chamada com faltas e motivos, e as evidências", async () => {
  await mostrarEncontro(container, "p-1", "a-1", apiDoEncontro());
  await esperar();

  assert.deepEqual(registro, [["obterAtividade", "p-1", "a-1"]]);
  assert.match(texto(), /Turma Oficina de arte Data seg 05\/10\/2026 Educador Jéssica Almeida Presença 1 presente\(s\), 2 ausência\(s\), 1 justificada\(s\)/);
  assert.match(texto(), /Conteúdo trabalhado Pintura com tinta guache\. Observação Faltou material de pintura\./);
  const chamada = [...container.querySelectorAll("tbody tr")].map((tr) => [...tr.cells].map((td) => texto(td)));
  assert.deepEqual(chamada, [
    ["Davi Oliveira", "Presente", "—"],
    ["Lara Oliveira", "Ausente", "—"],
    ["Nina Souza", "Falta justificada", "Consulta médica"],
  ]);
  assert.equal(container.querySelector("tbody a").getAttribute("href"), "#/pessoas/pe-davi");
  assert.match(texto(), /mural\.jpg Jéssica Almeida · 05\/10\/2026 · 200 KB · Mural da turma/);
});

test("Baixar busca a evidência pela API", async () => {
  const criados = [];
  globalThis.URL.createObjectURL = (blob) => (criados.push(blob), "blob:teste");
  globalThis.URL.revokeObjectURL = () => {};
  await mostrarEncontro(container, "p-1", "a-1", apiDoEncontro());
  await esperar();

  botao("Baixar").click();
  await esperar();

  assert.deepEqual(registro.at(-1), ["baixarEvidencia", "p-1", "ev-1"]);
  assert.equal(criados.length, 1);
});

test("encontro sem evidências avisa, e a direção vê acesso restrito", async () => {
  await mostrarEncontro(container, "p-1", "a-1", apiDoEncontro({ obterAtividade: async () => ({ ...ATIVIDADE, evidencias: [] }) }));
  await esperar();
  assert.match(texto(), /Sem evidências/);

  const negar = async () => {
    throw new ErroApi(ERROS.SEM_PERMISSAO, 403, "Seu perfil não consulta cadastros de pessoas atendidas.");
  };
  await mostrarEncontro(container, "p-1", "a-1", apiDoEncontro({ obterAtividade: negar }));
  await esperar();
  assert.match(texto(), /Acesso restrito/);
  assert.equal(container.querySelector("tbody"), null);
});
