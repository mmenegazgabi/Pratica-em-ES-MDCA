// Painel de indicadores (T-73 · US-10): filtros que mudam tudo junto, período em aberto
// e nenhum dado pessoal na tela (jsdom).
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><body></body>", { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { mostrarIndicadores, mesAtual, mesDescrito } = await import("../telas/indicadores.js");
const { obterIndicadores } = await import("../base/api.js");
const { problemasDeLayout } = await import("./ajuda-layout.js");

const numeros = (extra = {}) => ({
  pessoas_acompanhadas: 2,
  encontros_realizados: 3,
  presencas: 3,
  ausencias: 2,
  frequencia: 60,
  horas_de_atividades: 5.5,
  metas: 2,
  percentual_medio_das_metas: 25,
  ...extra,
});
const PROGRAMAS = [
  { programa_id: "p-2", nome: "Oficina", identificador: "OFICINA", numeros: numeros({ pessoas_acompanhadas: 1, encontros_realizados: 1, presencas: 1, ausencias: 0, frequencia: 100, horas_de_atividades: 1, metas: 0, percentual_medio_das_metas: null }) },
  { programa_id: "p-1", nome: "Semear", identificador: "SEMEAR", numeros: numeros() },
];
const TOTAIS = numeros({ pessoas_acompanhadas: 3, encontros_realizados: 4, presencas: 4, frequencia: 66.7, horas_de_atividades: 6.5 });

function resposta({ programaId = "", inicio = "" } = {}, fechado = true) {
  const mes = inicio ? inicio.slice(0, 7) : "2026-09";
  const programas = programaId ? PROGRAMAS.filter((p) => p.programa_id === programaId) : PROGRAMAS;
  return {
    periodo: { inicio: `${mes}-01`, fim: `${mes}-30`, fechado },
    totais: programaId ? programas[0].numeros : TOTAIS,
    programas,
  };
}

let container;
let consultas;
// Texto dos nós separado por espaço (o textContent cola rótulo e valor dos cartões).
function texto() {
  const andar = document.createTreeWalker(container, window.NodeFilter.SHOW_TEXT);
  const partes = [];
  while (andar.nextNode()) partes.push(andar.currentNode.textContent);
  return partes.join(" ").replace(/\s+/g, " ").trim();
}
const textoDe = (no) => {
  const andar = document.createTreeWalker(no, window.NodeFilter.SHOW_TEXT);
  const partes = [];
  while (andar.nextNode()) partes.push(andar.currentNode.textContent);
  return partes.join(" ").replace(/\s+/g, " ").trim();
};
const esperar = () => new Promise((r) => setTimeout(r, 0));
const campo = (nome) => container.querySelector(`[name="${nome}"]`);
const HOJE = new Date(2026, 8, 15);

function api(responder = (filtros) => resposta(filtros)) {
  return {
    obterIndicadores: async (filtros) => {
      consultas.push(filtros);
      return responder(filtros);
    },
  };
}

async function abrir(opcoes = {}) {
  mostrarIndicadores(container, { hoje: HOJE, ...api(), ...opcoes });
  for (let i = 0; i < 4; i++) await esperar();
}

async function mudar(nome, valor) {
  campo(nome).value = valor;
  campo(nome).dispatchEvent(new window.Event("change", { bubbles: true }));
  for (let i = 0; i < 4; i++) await esperar();
}

beforeEach(() => {
  document.body.replaceChildren();
  container = document.createElement("div");
  document.body.append(container);
  consultas = [];
});

afterEach(() => {
  assert.deepEqual(problemasDeLayout(container), []);
});

test("o cliente da API manda só os filtros informados", async () => {
  localStorage.setItem("mdca.sessao", JSON.stringify({ token: "sessao-de-teste", expira_em: "2999-01-01T00:00:00Z", usuario: { id: "ana", nome: "Ana Martins", papeis: [] } }));
  const chamadas = [];
  globalThis.fetch = async (url) => {
    chamadas.push(url);
    return new Response("{}", { status: 200 });
  };
  await obterIndicadores();
  await obterIndicadores({ programaId: "p 1", inicio: "2026-09-01" });

  assert.match(chamadas[0], /\/gestao\/indicadores$/);
  assert.match(chamadas[1], /\/gestao\/indicadores\?programa_id=p\+1&inicio=2026-09-01$/);
});

test("mês atual e descrição do mês", () => {
  assert.equal(mesAtual(HOJE), "2026-09");
  assert.equal(mesDescrito("2026-09-01"), "setembro de 2026");
});

test("abre no mês atual, com título e o mês escrito", async () => {
  await abrir();

  assert.deepEqual(consultas, [{ programaId: "", inicio: "2026-09-01" }]);
  assert.equal(container.querySelector("h1").textContent, "Indicadores");
  assert.match(texto(), /Setembro de 2026/);
  assert.equal(container.querySelector("button.btn:not(.btn--sec)"), null);
});

test("test_quatro_totais_com_rotulos", async () => {
  await abrir();

  const totais = [...container.querySelectorAll(".indicador-total")];
  assert.equal(totais.length, 4);
  const lidos = totais.map((t) => textoDe(t));
  assert.deepEqual(lidos, ["3 pessoas acompanhadas", "4 encontros realizados", "66,7% de frequência", "6,5 h de atividades"]);
  for (const t of totais) assert.ok(t.querySelector(".icone-indicador--destaque svg"));
});

test("test_um_cartao_por_programa", async () => {
  await abrir();

  const cartoes = [...container.querySelectorAll(".indicador-programa")];
  assert.equal(cartoes.length, 2);
  assert.equal(container.querySelector("h2").textContent, "Por programa");
  const oficina = textoDe(cartoes[0]);
  assert.equal(oficina, "Oficina 1 pessoas 1 encontros 100% frequência 1 h atividades");
  assert.match(cartoes[1].textContent, /Semear/);
  assert.equal(cartoes[1].querySelectorAll(".icone-indicador:not(.icone-indicador--destaque) svg").length, 4);
});

test("test_sem_grafico_sem_metas_sem_filtro", async () => {
  await abrir();

  assert.equal(container.querySelector(".chart, table, .progress, select, input"), null);
  assert.doesNotMatch(texto(), /Metas|Presenças e ausências|Todos os programas/);
});

test("test_setas_mudam_o_mes", async () => {
  await abrir();
  const clicar = async (rotulo) => {
    container.querySelector(`[aria-label="${rotulo}"]`).click();
    for (let i = 0; i < 4; i++) await esperar();
  };

  await clicar("Mês anterior");
  assert.deepEqual(consultas.at(-1), { programaId: "", inicio: "2026-08-01" });
  assert.match(texto(), /Agosto de 2026/);
  assert.match(texto(), /Período fechado: 01\/08\/2026 a 30\/08\/2026/);

  await clicar("Próximo mês");
  assert.deepEqual(consultas.at(-1), { programaId: "", inicio: "2026-09-01" });
  // Não passa do mês atual.
  assert.equal(container.querySelector('[aria-label="Próximo mês"]').disabled, true);
});

test("voltar atravessa a virada de ano (2027-01 para 2026-12)", async () => {
  await abrir({ hoje: new Date(2027, 0, 10) });
  container.querySelector('[aria-label="Mês anterior"]').click();
  for (let i = 0; i < 4; i++) await esperar();

  assert.deepEqual(consultas.at(-1), { programaId: "", inicio: "2026-12-01" });
  assert.match(texto(), /Dezembro de 2026/);
});

test("resposta atrasada do mês anterior não sobrescreve o mês mais novo", async () => {
  const pendentes = {};
  const lenta = {
    obterIndicadores: (filtros) => {
      consultas.push(filtros);
      if (filtros.inicio === "2026-08-01") return new Promise((r) => { pendentes.agosto = () => r(resposta(filtros)); });
      return Promise.resolve(resposta(filtros));
    },
  };
  await abrir(lenta);
  container.querySelector('[aria-label="Mês anterior"]').click(); // agosto: não responde ainda
  container.querySelector('[aria-label="Próximo mês"]').click(); // setembro de novo
  for (let i = 0; i < 4; i++) await esperar();
  pendentes.agosto();
  for (let i = 0; i < 4; i++) await esperar();

  assert.match(texto(), /Setembro de 2026/);
  assert.match(texto(), /Período fechado: 01\/09\/2026 a 30\/09\/2026/);
  assert.doesNotMatch(texto(), /01\/08\/2026/);
});

test("test_sem_emoji", async () => {
  await abrir();

  assert.doesNotMatch(container.textContent, /\p{Extended_Pictographic}/u);
});

test("período em aberto avisa que os números ainda podem mudar", async () => {
  await abrir(api((filtros) => resposta(filtros, false)));

  const aviso = container.querySelector(".indicadores-periodo");
  assert.ok(aviso.classList.contains("em-aberto"));
  assert.match(aviso.textContent, /Período em aberto .*podem mudar/);
});

test("período fechado não tem o aviso de em aberto", async () => {
  await abrir();

  assert.ok(!container.querySelector(".indicadores-periodo").classList.contains("em-aberto"));
  assert.match(texto(), /Período fechado/);
});

test("sem programas no recorte mostra o estado vazio", async () => {
  await abrir(api(() => ({ periodo: { inicio: "2026-09-01", fim: "2026-09-30", fechado: true }, totais: numeros(), programas: [] })));

  assert.match(texto(), /Nenhum programa no seu recorte/);
});

test("a tela não mostra dado pessoal: só números e nomes de programas", async () => {
  await abrir();

  assert.match(texto(), /sem identificar as pessoas atendidas/);
  assert.doesNotMatch(container.innerHTML, /pessoa_id|nascimento|pe-/);
});
