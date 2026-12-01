// Perfis da Gestão: o que cada rota deixa abrir e o perfil da sessão.
// O menu de cada papel é testado em menu-plataforma.test.js.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { PAPEL_PADRAO, lerPapel, perfilDaSessao, perfisDaSessao, rotaPermitida, salvarPapel } from "../base/papeis.js";

beforeEach(() => {
  const dados = new Map();
  globalThis.localStorage = {
    getItem: (k) => (dados.has(k) ? dados.get(k) : null),
    setItem: (k, v) => dados.set(k, String(v)),
    removeItem: (k) => dados.delete(k),
  };
});

test("Auditoria: coordenação, direção, psicologia e administração; os demais não", () => {
  for (const papel of ["coord", "director", "psych", "admin"]) assert.equal(rotaPermitida(papel, "auditoria"), true, papel);
  for (const papel of ["educator", "social"]) assert.equal(rotaPermitida(papel, "auditoria"), false, papel);
});

test("psicólogo não abre Alertas: o menu dele leva a Atendimentos", () => {
  assert.equal(rotaPermitida("psych", "alertas"), false);
  assert.equal(rotaPermitida("psych", "atendimentos"), true);
});

test("a Direção abre a tela de um programa, mesmo sem Programas no menu", () => {
  assert.equal(rotaPermitida("director", "programas"), true);
});

test("perfil salvo neste aparelho; sem perfil ou inválido, vale a coordenação", () => {
  assert.equal(lerPapel(), PAPEL_PADRAO);

  salvarPapel("psych");
  assert.equal(lerPapel(), "psych");

  localStorage.setItem("mdca.gestao.papel", "hacker");
  assert.equal(lerPapel(), PAPEL_PADRAO);
});

// Login (T-35): perfil a partir dos papéis da sessão.
const sessao = (...papeis) => ({ usuario: { papeis: papeis.map((id) => ({ id, nome: id })) } });

test("os papéis da plataforma viram perfis da Gestão, do mais amplo ao mais restrito", () => {
  assert.deepEqual(perfisDaSessao(sessao("educador", "direcao", "coordenacao")), ["coord", "director", "educator"]);
  assert.deepEqual(perfisDaSessao(sessao("administracao")), ["admin"]);
  assert.deepEqual(perfisDaSessao(sessao("assistente_social", "psicologo")), ["social", "psych"]);
  // Papéis em texto (formato antigo da sessão) também valem.
  assert.deepEqual(perfisDaSessao({ usuario: { papeis: ["coordenacao"] } }), ["coord"]);
});

test("voluntário financeiro e sessão sem papéis não têm perfil na Gestão", () => {
  assert.deepEqual(perfisDaSessao(sessao("voluntario_financeiro")), []);
  assert.equal(perfilDaSessao(sessao("voluntario_financeiro")), null);
  assert.equal(perfilDaSessao({ usuario: {} }), null);
  assert.equal(perfilDaSessao(null), null);
});

test("com login, vale o perfil salvo só se for da pessoa; senão, o mais amplo", () => {
  assert.equal(perfilDaSessao(sessao("coordenacao", "direcao"), "director"), "director");
  assert.equal(perfilDaSessao(sessao("coordenacao", "direcao"), "admin"), "coord");
  assert.equal(perfilDaSessao(sessao("educador"), null), "educator");
});
