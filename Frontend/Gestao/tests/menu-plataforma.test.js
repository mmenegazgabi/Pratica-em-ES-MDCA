// Menu único da plataforma: uma lista de itens por papel, a mesma nos três módulos
// (Gestão, Financeiro e Administração). Cada módulo só desenha a lista.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { menuDaPlataforma, papelDaPlataforma, sincronizarPapel } from "../../Shared/menu-plataforma.js";
import { PERFIL_DO_PAPEL, rotaPermitida } from "../base/papeis.js";
import { icone } from "../../Financeiro/base/icones.js";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><body></body>");
globalThis.document = dom.window.document;

const armazem = () => {
  const dados = new Map();
  return {
    getItem: (k) => (dados.has(k) ? dados.get(k) : null),
    setItem: (k, v) => dados.set(k, String(v)),
    removeItem: (k) => dados.delete(k),
    clear: () => dados.clear(),
  };
};
globalThis.localStorage = armazem();
beforeEach(() => localStorage.clear());

const ids = (papel, opcoes = { modulo: "gestao" }) => menuDaPlataforma(papel, opcoes).map((i) => i.id);
const item = (papel, id, opcoes = { modulo: "gestao" }) => menuDaPlataforma(papel, opcoes).find((i) => i.id === id);

test("coordenação: o menu da §5, com os demos no fim", () => {
  assert.deepEqual(ids("coordenacao"), [
    "inicio", "programas", "pessoas", "atividades", "alertas", "despesas", "indicadores", "relatorios", "auditoria",
    "aprendizagem", "importacao",
  ]);
});

test("direção: sem Programas no menu, com o demo de Aprendizagem", () => {
  assert.deepEqual(ids("direcao"), ["inicio", "atividades", "indicadores", "relatorios", "auditoria", "aprendizagem"]);
});

test("educador: Despesas leva à tela do celular", () => {
  assert.deepEqual(ids("educador"), ["inicio", "programas", "pessoas", "atividades", "despesas"]);
  assert.match(item("educador", "despesas").href, /lancamento\/$/);
  assert.equal(item("educador", "despesas").href, "../Financeiro/lancamento/");
});

test("assistente social", () => {
  assert.deepEqual(ids("assistente_social"), ["inicio", "programas", "pessoas", "atividades", "alertas", "indicadores", "aprendizagem"]);
});

test("psicólogo, com o demo de Atendimentos", () => {
  assert.deepEqual(ids("psicologo"), ["inicio", "programas", "pessoas", "atividades", "indicadores", "auditoria", "atendimentos"]);
  assert.equal(item("psicologo", "atendimentos").rotulo, "Atendimentos");
});

test("voluntário financeiro: Início no Financeiro e Despesas", () => {
  assert.deepEqual(ids("voluntario_financeiro"), ["inicio", "despesas"]);
  assert.equal(item("voluntario_financeiro", "inicio").href, "../Financeiro/#/inicio");
  assert.equal(item("voluntario_financeiro", "inicio", { modulo: "financeiro" }).href, "#/inicio");
});

test("administração: tudo da Gestão e Contas, sem Despesas", () => {
  const lista = ids("administracao");
  assert.ok(lista.includes("contas"));
  assert.ok(!lista.includes("despesas"));
  assert.deepEqual(lista, [
    "inicio", "programas", "pessoas", "atividades", "alertas", "indicadores", "relatorios", "auditoria", "contas",
    "aprendizagem", "importacao",
  ]);
  assert.equal(item("administracao", "contas").href, "../Admin/");
  assert.equal(item("administracao", "contas", { modulo: "admin" }).href, "./");
  assert.equal(item("administracao", "inicio", { modulo: "admin" }).href, "../Gestao/#/inicio");
});

test("papel desconhecido não tem menu", () => {
  assert.deepEqual(ids("ninguem"), []);
});

test("Despesas aponta para as telas de hoje até a Task 9", () => {
  assert.equal(item("coordenacao", "despesas").href, "../Financeiro/#/lancamentos");
  assert.equal(item("coordenacao", "despesas", { modulo: "financeiro" }).href, "#/lancamentos");
  assert.equal(item("voluntario_financeiro", "despesas", { modulo: "financeiro" }).href, "#/conciliacao");
});

test("test_href_relativo_ao_modulo", () => {
  assert.equal(item("coordenacao", "inicio", { modulo: "financeiro" }).href, "../Gestao/#/inicio");
  assert.equal(item("coordenacao", "inicio", { modulo: "gestao" }).href, "#/inicio");
  assert.equal(item("coordenacao", "auditoria", { modulo: "financeiro" }).href, "../Gestao/#/auditoria");
});

test("rótulos e ícones de cada item", () => {
  const rotulos = Object.fromEntries(menuDaPlataforma("coordenacao", { modulo: "gestao" }).map((i) => [i.id, [i.rotulo, i.icone]]));
  assert.deepEqual(rotulos, {
    inicio: ["Início", "inicio"],
    programas: ["Programas", "projetos"],
    pessoas: ["Pessoas", "perfil"],
    atividades: ["Atividades", "calendario"],
    alertas: ["Alertas", "sino"],
    despesas: ["Despesas", "lancamentos"],
    indicadores: ["Indicadores", "relatorios"],
    relatorios: ["Relatórios", "baixar"],
    auditoria: ["Auditoria", "auditoria"],
    aprendizagem: ["Aprendizagem", rotulos.aprendizagem[1]],
    importacao: ["Importação e piloto", rotulos.importacao[1]],
  });
  assert.equal(item("administracao", "contas").icone, "perfil");
});

test("todo ícone do menu existe em Financeiro/base/icones.js", () => {
  for (const papel of [...Object.keys(PERFIL_DO_PAPEL), "voluntario_financeiro"]) {
    for (const { icone: nome } of menuDaPlataforma(papel, { modulo: "gestao" })) assert.doesNotThrow(() => icone(nome), `${papel}: ${nome}`);
  }
});

test("marca como ativo só o item da tela aberta, no módulo certo", () => {
  const ativos = (papel, modulo, atual) => menuDaPlataforma(papel, { modulo, atual }).filter((i) => i.ativo).map((i) => i.id);
  assert.deepEqual(ativos("coordenacao", "gestao", "programas"), ["programas"]);
  assert.deepEqual(ativos("coordenacao", "gestao", "turmas"), ["programas"]);
  assert.deepEqual(ativos("coordenacao", "gestao", "rede"), ["alertas"]);
  assert.deepEqual(ativos("psicologo", "gestao", "atendimentos"), ["atendimentos"]);
  assert.deepEqual(ativos("coordenacao", "gestao", "sincronizacao"), ["atividades"]);
  assert.deepEqual(ativos("coordenacao", "financeiro", "lancamentos"), ["despesas"]);
  assert.deepEqual(ativos("coordenacao", "financeiro", "inicio"), []);
  assert.deepEqual(ativos("voluntario_financeiro", "financeiro", "inicio"), ["inicio"]);
  assert.deepEqual(ativos("voluntario_financeiro", "financeiro", "conciliacao"), ["despesas"]);
  assert.deepEqual(ativos("administracao", "admin", "contas"), ["contas"]);
  assert.deepEqual(ativos("coordenacao", "gestao", ""), []);
});

test("test_contador_so_para_quem_resolve", () => {
  const contadores = { alertas: 3, despesas: 2 };
  const comContador = (papel) =>
    menuDaPlataforma(papel, { modulo: "gestao", contadores }).filter((i) => "contador" in i).map((i) => [i.id, i.contador]);
  assert.deepEqual(comContador("direcao"), []);
  assert.deepEqual(comContador("coordenacao"), [["alertas", 3], ["despesas", 2]]);
  assert.deepEqual(comContador("assistente_social"), [["alertas", 3]]);
  assert.deepEqual(comContador("voluntario_financeiro"), [["despesas", 2]]);
  assert.deepEqual(comContador("educador"), []);
  assert.deepEqual(comContador("administracao"), []);
  // Sem a contagem, nenhum item recebe contador.
  assert.ok(menuDaPlataforma("coordenacao", { modulo: "gestao" }).every((i) => !("contador" in i)));
});

test("test_nenhum_item_fora_do_que_rotaPermitida_deixa", () => {
  for (const [papel, perfil] of Object.entries(PERFIL_DO_PAPEL)) {
    for (const i of menuDaPlataforma(papel, { modulo: "gestao" })) {
      if (!i.href.startsWith("#/")) continue; // item de outro módulo
      const secao = i.href.slice(2).split("/")[0];
      assert.equal(rotaPermitida(perfil, secao), true, `${papel}: ${i.id}`);
    }
  }
});

test("papelDaPlataforma traduz o perfil da Gestão", () => {
  assert.equal(papelDaPlataforma("coord"), "coordenacao");
  assert.equal(papelDaPlataforma("admin"), "administracao");
  assert.equal(papelDaPlataforma("x"), null);
});

test("sincronizarPapel grava o papel só no módulo que o tem", () => {
  sincronizarPapel("coordenacao", { para: "financeiro" });
  assert.equal(localStorage.getItem("mdca.financeiro.papel"), "coordenacao");
  sincronizarPapel("direcao", { para: "gestao" });
  assert.equal(localStorage.getItem("mdca.gestao.papel"), "director");
  sincronizarPapel("administracao", { para: "gestao" });
  assert.equal(localStorage.getItem("mdca.gestao.papel"), "admin");
  sincronizarPapel("psicologo", { para: "financeiro" });
  assert.equal(localStorage.getItem("mdca.financeiro.papel"), "coordenacao");
  sincronizarPapel("voluntario_financeiro", { para: "gestao" });
  assert.equal(localStorage.getItem("mdca.gestao.papel"), "admin");
});
