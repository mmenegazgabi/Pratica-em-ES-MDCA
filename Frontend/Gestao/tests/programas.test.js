// Tela de Programas: estados de carregando, lista, vazio, erro e acesso restrito (jsdom).
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><body></body>", { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { API_PADRAO, ERROS, ErroApi, urlDaApi } = await import("../base/api.js");
const { mostrarProgramas } = await import("../telas/programas.js");

let container;
// Espaçamento e caixas (T-00m): depois de cada teste, o que a tela montou passa pelo
// verificador de layout (nada de caixa dentro de caixa nem blocos sem espaço entre eles).
const { problemasDeLayout } = await import("./ajuda-layout.js");
afterEach(() => {
  if (container) assert.deepEqual(problemasDeLayout(container), []);
});
const texto = () => container.textContent.replace(/\s+/g, " ").trim();
const enviar = (form) => form.dispatchEvent(new window.Event("submit", { cancelable: true }));
const esperar = () => new Promise((r) => setTimeout(r, 0));

function adiado() {
  let resolver, rejeitar;
  const promessa = new Promise((ok, falha) => ((resolver = ok), (rejeitar = falha)));
  return { promessa, resolver, rejeitar };
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  container = document.createElement("div");
  document.body.append(container);
});

test("mostra Carregando enquanto a API não responde", async () => {
  const resposta = adiado();
  const pronto = mostrarProgramas(container, { buscar: () => resposta.promessa });

  assert.ok(container.querySelector('[role="status"]'));
  assert.match(texto(), /Carregando/);

  resposta.resolver([]);
  await pronto;
  assert.equal(container.querySelector('[role="status"]'), null);
});

test("lista os programas ativos na ordem da API, uma linha por programa", async () => {
  await mostrarProgramas(container, {
    buscar: async () => [
      { id: "p-2", nome: "Casa de Convivência", status: "ativo" },
      { id: "p-1", nome: "Semear" },
    ],
    obterIndicadores: async () => ({ programas: [{ programa_id: "p-2", numeros: { percentual_medio_das_metas: 40 } }] }),
  });

  const linhas = [...container.querySelectorAll("a.inicio__programa")].map((a) => a.textContent);
  // Programa antigo, sem situação, conta como ativo.
  assert.deepEqual(linhas, ["Casa de Convivência40% das metas", "SemearSem metas cadastradas"]);
});

test("cada programa abre a sua tela, com o id codificado", async () => {
  await mostrarProgramas(container, { buscar: async () => [{ id: "p 1/x", nome: "Semear" }], obterIndicadores: async () => ({ programas: [] }) });

  const links = [...container.querySelectorAll("a.inicio__programa")].map((a) => a.getAttribute("href"));
  assert.deepEqual(links, ["#/programas/p%201%2Fx"]);
});

test("o destaque Novo programa só aparece para a coordenação", async () => {
  await mostrarProgramas(container, { papel: "educador", buscar: async () => [] });
  assert.equal(container.querySelector('a[href="#/programas/novo"]'), null);

  await mostrarProgramas(container, { papel: "coordenacao", buscar: async () => [] });
  assert.ok(container.querySelector('a.btn.primary[href="#/programas/novo"]'));
});

test("sem os indicadores, a lista continua com os nomes", async () => {
  await mostrarProgramas(container, { buscar: async () => [{ id: "p-1", nome: "Semear" }], obterIndicadores: async () => Promise.reject(new Error("x")) });
  assert.equal(container.querySelector("a.inicio__programa").textContent, "Semear");
});

test("nome vindo da API entra como texto, nunca como HTML", async () => {
  await mostrarProgramas(container, { buscar: async () => [{ id: "p-1", nome: '<img src=x onerror="alert(1)">' }], obterIndicadores: async () => ({ programas: [] }) });

  assert.equal(container.querySelector("img"), null);
  assert.equal(container.querySelector(".inicio__programa-nome").textContent, '<img src=x onerror="alert(1)">');
});

test("sem programas mostra o estado vazio", async () => {
  await mostrarProgramas(container, { buscar: async () => [] });

  assert.match(texto(), /Nenhum programa cadastrado/);
  assert.equal(container.querySelector("a.inicio__programa"), null);
});

test("sem sessão do login único, manda entrar pela plataforma, sem pedir código", async () => {
  for (const erro of [new ErroApi(ERROS.SESSAO_EXPIRADA, 401, "Entre na plataforma para continuar."), new ErroApi(ERROS.NAO_AUTENTICADO, 401)]) {
    await mostrarProgramas(container, { buscar: async () => Promise.reject(erro) });

    assert.match(texto(), /Sessão encerrada/);
    const entrar = container.querySelector("a.btn");
    assert.equal(entrar.textContent, "Entrar de novo");
    assert.equal(entrar.getAttribute("href"), "../");
    assert.equal(container.querySelector("form"), null);
    assert.equal(container.querySelector("#f-codigo-acesso"), null);
  }
});

test("perfil sem permissão (403) mostra acesso restrito sem pedir código", async () => {
  await mostrarProgramas(container, { buscar: async () => Promise.reject(new ErroApi(ERROS.SEM_PERMISSAO, 403)) });

  assert.match(texto(), /Acesso restrito/);
  assert.match(texto(), /Seu perfil não tem acesso/);
  assert.equal(container.querySelector("form"), null);
});

test("erro do servidor mostra a mensagem e o detalhe, e tenta de novo", async () => {
  let chamadas = 0;
  const buscar = async () => {
    chamadas += 1;
    if (chamadas === 1) throw new ErroApi(ERROS.INDISPONIVEL, 503, "Banco de dados indisponível");
    return [];
  };
  await mostrarProgramas(container, { buscar });

  assert.match(texto(), /Não foi possível carregar/);
  assert.match(texto(), /Banco de dados indisponível/);

  container.querySelector("button").click();
  await esperar();

  assert.equal(chamadas, 2);
  assert.match(texto(), /Nenhum programa cadastrado/);
});

test("rota ainda não publicada (404) não mostra o 'Not Found' do servidor", async () => {
  await mostrarProgramas(container, { buscar: async () => Promise.reject(new ErroApi(ERROS.NAO_ENCONTRADO, 404, "Not Found")) });

  assert.match(texto(), /ainda não está disponível/);
  assert.doesNotMatch(texto(), /Not Found/);
});

test("na tela de erro, o servidor avançado fica fechado quando é o padrão", async () => {
  await mostrarProgramas(container, { buscar: async () => Promise.reject(new ErroApi(ERROS.REDE)) });

  assert.equal(container.querySelector("details").open, false);
  assert.equal(container.querySelector("#f-servidor-api").value, API_PADRAO);
});

test("na tela de erro, dá para voltar do servidor local para a API publicada", async () => {
  localStorage.setItem("mdca.api", "http://localhost:8000");
  let chamadas = 0;
  const buscar = async () => {
    chamadas += 1;
    if (chamadas === 1) throw new ErroApi(ERROS.NAO_ENCONTRADO, 404, "Not Found");
    return [];
  };
  await mostrarProgramas(container, { buscar });

  assert.equal(container.querySelector("details").open, true);
  const servidor = container.querySelector("#f-servidor-api");
  assert.equal(servidor.value, "http://localhost:8000");

  servidor.value = "";
  enviar(container.querySelector("form"));
  await esperar();

  assert.equal(chamadas, 2);
  assert.equal(localStorage.getItem("mdca.api"), null);
  assert.equal(urlDaApi(), API_PADRAO);
  assert.match(texto(), /Nenhum programa cadastrado/);
});

test("falha inesperada vira o erro genérico", async () => {
  await mostrarProgramas(container, { buscar: async () => Promise.reject(new TypeError("quebrou")) });

  assert.match(texto(), /Não foi possível carregar/);
  assert.doesNotMatch(texto(), /quebrou/);
});

test("resposta que chega depois de sair da tela não mexe em nada", async () => {
  const resposta = adiado();
  const pronto = mostrarProgramas(container, { buscar: () => resposta.promessa });
  container.remove();

  resposta.resolver([{ id: "p-1", nome: "Semear" }]);
  await pronto;

  assert.equal(container.querySelector("a.inicio__programa"), null);
});
