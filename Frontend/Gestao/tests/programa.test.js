// Tela única do programa (§7.2): metas à esquerda, dinheiro à direita, links embaixo e as
// ações de cada papel; e a lista de Programas no formato de "Seus programas" (jsdom).
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM('<!DOCTYPE html><body><dialog id="dialog"></dialog></body>', { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { mostrarTelaDoPrograma } = await import("../telas/programa.js");
const { mostrarProgramas } = await import("../telas/programas.js");
const { validarOrcamento } = await import("../../Financeiro/telas/orcamento-dialogo.js");
const { problemasDeLayout } = await import("./ajuda-layout.js");

const HOJE = "2026-11-18";
const PROGRAMA = {
  id: "p-1",
  nome: "Esporte na Praça",
  identificador: "ESP",
  publico: "Crianças",
  responsavel: "Marcos Silva",
  vigencia_inicio: "2026-01-01",
  vigencia_fim: "2026-12-31",
  descricao: null,
  status: "ativo",
};
const META = (id, descricao, percentual) => ({ meta_id: id, acao_id: "a-1", descricao, planejado: 100, realizado: percentual, percentual, unidade: "pessoas" });
const PAINEL = { programa_id: "p-1", metas: [META("m-1", "Atendimentos", 40), META("m-2", "Oficinas", 80), META("m-3", "Visitas às famílias", 35)] };
const ORCAMENTO = { id: "o-1", projeto_id: "p-1", valor_total: 22000, saldo: 3100, realizado: 18900, percentual_consumido: 85.9, data_inicio: "2026-01-01", data_fim: "2026-12-31" };
const DESPESA = (id, descricao, categoria, data, valor, extra = {}) => ({
  id,
  orcamento_id: "o-1",
  projeto_id: "p-1",
  valor,
  descricao,
  categoria,
  data_despesa: data,
  status: "aprovado",
  aprovado_em: `${data}T12:00:00Z`,
  ...extra,
});
const DESPESAS = [
  DESPESA("l-1", "Bolas e coletes", "Material", "2026-11-13", 340),
  DESPESA("l-2", "Lanche da oficina", "Alimentação", "2026-11-10", 86),
  DESPESA("l-3", "Transporte", "Transporte", "2026-11-01", 50),
  DESPESA("l-4", "Tintas", "Material", "2026-10-20", 40),
  DESPESA("l-5", "Água", "Alimentação", "2026-10-10", 12),
  DESPESA("l-6", "Mais antiga", "Material", "2026-09-01", 9),
  DESPESA("l-7", "De outro programa", "Material", "2026-11-14", 99, { projeto_id: "p-2", orcamento_id: "o-2" }),
];

let container;
let registro;
let avisos;
let destinos;
afterEach(() => {
  if (container) assert.deepEqual(problemasDeLayout(container), []);
});
beforeEach(() => {
  document.body.replaceChildren(Object.assign(document.createElement("dialog"), { id: "dialog" }));
  container = document.createElement("div");
  document.body.append(container);
  registro = [];
  avisos = [];
  destinos = [];
});

const texto = (no = container) => no.textContent.replace(/\s+/g, " ").trim();
const esperar = () => new Promise((r) => setTimeout(r, 0));
const botoes = (seletor) => [...container.querySelectorAll(seletor)];
const porTexto = (seletor, rotulo, raiz = document) => [...raiz.querySelectorAll(seletor)].find((b) => b.textContent === rotulo);

function api({ programa = PROGRAMA, painel = PAINEL, orcamentos = [ORCAMENTO], despesas = DESPESAS } = {}) {
  const anotar = (nome, resposta) => async (...args) => {
    registro.push([nome, ...args]);
    return typeof resposta === "function" ? resposta(...args) : resposta;
  };
  return {
    hoje: HOJE,
    avisar: (m) => avisos.push(m),
    ir: (d) => destinos.push(d),
    obterPrograma: anotar("obterPrograma", () => ({ ...programa })),
    obterPainel: anotar("obterPainel", painel),
    listarOrcamentosVigentes: anotar("listarOrcamentosVigentes", orcamentos),
    listarDespesas: anotar("listarDespesas", despesas),
    alterarStatusDoPrograma: anotar("alterarStatusDoPrograma", (_p, id, status) => ({ id, status })),
    criarOrcamento: anotar("criarOrcamento", (_p, dados) => ({ id: "o-9", ...dados })),
    editarOrcamento: anotar("editarOrcamento", (_p, id, dados) => ({ id, ...dados })),
    registrarRealizado: anotar("registrarRealizado", {}),
  };
}

const abrir = (papel, opcoes = {}) => mostrarTelaDoPrograma(container, "p-1", { papel, ...api(opcoes) });
// Confirma o diálogo de Encerrar/Reabrir (base/formulario.js), conferindo o texto.
async function confirmarDialogo(padrao) {
  const dialogo = document.getElementById("dialog");
  assert.match(texto(dialogo), padrao);
  dialogo.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true }));
  await esperar();
  await esperar();
}
const h2s = () => botoes("h2").map((h) => h.textContent);
const itensDoMais = () => botoes(".menu-mais__item").map((b) => b.textContent);

test("test_coordenacao_ve_metas_orcamento_e_despesas", async () => {
  await abrir("coordenacao");

  assert.equal(container.querySelector("h1").textContent, "Esporte na Praça");
  assert.match(texto(), /Ativo até 12\/2026 · Responsável: Marcos Silva/);
  assert.deepEqual(h2s(), ["Metas", "Restam do orçamento", "Últimas despesas aprovadas"]);

  // Uma linha por meta, com a barra verde e o "N% da meta"; o link de registrar em cada uma.
  const metas = botoes(".programa__meta");
  assert.equal(metas.length, 3);
  assert.match(texto(metas[0]), /Atendimentos.*40% da meta/);
  assert.ok(metas[0].querySelector(".barra-meta"));
  assert.equal(botoes(".programa__meta button.text-link").filter((b) => b.textContent === "Registrar realizado").length, 3);

  // Dinheiro escrito, com o aviso de 80%.
  assert.match(texto().replace(/ /g, " "), /Restam R\$ 3\.100,00 de R\$ 22\.000,00/);
  assert.match(texto(), /85% do orçamento já foi usado/);

  // Até 5 despesas aprovadas do programa, as mais recentes primeiro.
  const despesas = botoes(".programa__despesa");
  assert.equal(despesas.length, 5);
  assert.match(texto(despesas[0]).replace(/ /g, " "), /^Bolas e coletes\s*Material · 13\/11\s*R\$ 340,00$/);
  assert.doesNotMatch(texto(), /De outro programa|Mais antiga/);
  const [, papel, filtros] = registro.find(([n]) => n === "listarDespesas");
  assert.equal(papel, "coordenacao");
  assert.equal(filtros.status, "aprovado");

  // Links abaixo do título, no cabeçalho (antes de Metas).
  assert.ok(document.querySelector(".programa__topo .programa__links"), "links no cabeçalho");
  const links = botoes(".programa__links a").map((a) => [a.textContent, a.getAttribute("href")]);
  assert.deepEqual(links, [
    ["Turmas", "#/programas/p-1/turmas"],
    ["Equipe e espaços", "#/programas/p-1/equipe"],
    ["Sobre o programa", "#/programas/p-1/sobre"],
  ]);
  // Sem destaque: nenhum botão verde cheio.
  assert.equal(botoes(".btn:not(.btn--sec)").length, 0);
});

test("test_coordenacao_tem_menu_mais_com_4_acoes", async () => {
  await abrir("coordenacao");

  assert.equal(botoes(".menu-mais").length, 1);
  assert.deepEqual(itensDoMais(), ["Editar programa", "Editar plano e metas", "Editar orçamento", "Encerrar programa"]);

  porTexto(".menu-mais__item", "Editar programa", container).click();
  porTexto(".menu-mais__item", "Editar plano e metas", container).click();
  assert.deepEqual(destinos, ["/programas/p-1/editar", "/programas/p-1/plano"]);
});

test("coordenação edita o orçamento vigente: valor e vigência, sem categorias", async () => {
  await abrir("coordenacao");
  porTexto(".menu-mais__item", "Editar orçamento", container).click();

  const dialogo = document.querySelector("dialog.dialogo");
  assert.ok(dialogo);
  assert.equal(dialogo.querySelector("#orc-valor").value, "22000");
  assert.equal(dialogo.querySelector("#orc-categoria"), null);
  assert.doesNotMatch(texto(dialogo), /[Cc]ategoria/);
  dialogo.querySelector("#orc-valor").value = "25000";
  dialogo.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true }));
  await esperar();
  await esperar();

  const [, papel, id, dados] = registro.find(([n]) => n === "editarOrcamento");
  assert.equal(papel, "coordenacao");
  assert.equal(id, "o-1");
  assert.deepEqual(dados, { valor_total: 25000, data_inicio: "2026-01-01", data_fim: "2026-12-31" });
  assert.deepEqual(avisos, ["Orçamento salvo."]);
});

test("coordenação: Registrar realizado abre o diálogo do plano e registra na meta", async () => {
  await abrir("coordenacao");
  botoes(".programa__meta button.text-link")[1].click();

  const dialogo = document.getElementById("dialog");
  assert.match(texto(dialogo), /Registrar realizado/);
  dialogo.querySelector("#f-registro-valor").value = "5";
  dialogo.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true }));
  await esperar();
  await esperar();

  const [, programa, meta, dados] = registro.find(([n]) => n === "registrarRealizado");
  assert.equal(programa, "p-1");
  assert.equal(meta, "m-2");
  assert.equal(dados.valor_realizado, 5);
  assert.deepEqual(avisos, ["Realizado registrado."]);
});

test("coordenação encerra pelo ⋯ e a tela recarrega", async () => {
  await abrir("coordenacao");
  porTexto(".menu-mais__item", "Encerrar programa", container).click();
  await confirmarDialogo(/Encerrar Esporte na Praça\? Ele sai das listas de programas ativos\. Dá para reabrir depois\./);

  const [, papel, id, status] = registro.find(([n]) => n === "alterarStatusDoPrograma");
  assert.deepEqual([papel, id, status], ["coordenacao", "p-1", "encerrado"]);
  assert.deepEqual(avisos, ["Programa encerrado."]);
  assert.equal(registro.filter(([n]) => n === "obterPrograma").length, 2);
});

test("test_direcao_sem_destaque_com_um_contorno", async () => {
  await abrir("direcao");

  assert.equal(botoes(".btn:not(.btn--sec)").length, 0);
  const contornos = botoes(".btn--sec");
  assert.equal(contornos.length, 1);
  assert.equal(contornos[0].textContent, "Encerrar programa");
  assert.equal(container.querySelector(".menu-mais"), null);
  // Ela só consulta: sem "Registrar realizado"; vê o dinheiro e as despesas.
  assert.doesNotMatch(texto(), /Registrar realizado/);
  assert.deepEqual(h2s(), ["Metas", "Restam do orçamento", "Últimas despesas aprovadas"]);

  contornos[0].click();
  await confirmarDialogo(/Encerrar Esporte na Praça\?/);
  const [, papel, id, status] = registro.find(([n]) => n === "alterarStatusDoPrograma");
  assert.deepEqual([papel, id, status], ["direcao", "p-1", "encerrado"]);
});

test("direção: programa encerrado mostra Encerrado e Reabrir programa", async () => {
  await abrir("direcao", { programa: { ...PROGRAMA, status: "encerrado" } });

  assert.match(texto(), /Encerrado · Responsável: Marcos Silva/);
  assert.doesNotMatch(texto(), /Ativo até/);
  const [contorno] = botoes(".btn--sec");
  assert.equal(contorno.textContent, "Reabrir programa");
  contorno.click();
  await confirmarDialogo(/Reabrir Esporte na Praça\? Ele volta para as listas de programas ativos\./);
  assert.equal(registro.find(([n]) => n === "alterarStatusDoPrograma")[3], "ativo");
  assert.deepEqual(avisos, ["Programa reaberto."]);
});

test("Cancelar no diálogo de encerrar não muda nada", async () => {
  await abrir("direcao");
  botoes(".btn--sec")[0].click();
  const dialogo = document.getElementById("dialog");
  porTexto("button", "Cancelar", dialogo).click();
  await esperar();

  assert.equal(registro.some(([n]) => n === "alterarStatusDoPrograma"), false);
  assert.deepEqual(avisos, []);
  assert.equal(dialogo.querySelector("form"), null);
});

test("falha ao encerrar fica no diálogo, sem aviso de sucesso", async () => {
  const chamadas = api();
  chamadas.alterarStatusDoPrograma = async () => {
    const { ErroApi, ERROS } = await import("../base/api.js");
    throw new ErroApi(ERROS.SEM_PERMISSAO, 403, "Sem permissão.");
  };
  await mostrarTelaDoPrograma(container, "p-1", { papel: "direcao", ...chamadas });
  botoes(".btn--sec")[0].click();
  await confirmarDialogo(/Encerrar/);
  assert.match(texto(document.getElementById("dialog")), /Sem permissão\./);
  assert.deepEqual(avisos, []);
});

test("administração: Registrar realizado e o ⋯ com as edições da Gestão, sem dinheiro", async () => {
  await abrir("administracao");

  assert.deepEqual(h2s(), ["Metas"]);
  assert.doesNotMatch(texto(), /R\$|orçamento/i);
  assert.equal(registro.some(([n]) => ["listarOrcamentosVigentes", "listarDespesas"].includes(n)), false);
  assert.equal(botoes(".programa__meta button.text-link").filter((b) => b.textContent === "Registrar realizado").length, 3);
  assert.deepEqual(itensDoMais(), ["Editar programa", "Editar plano e metas"]);
  assert.equal(botoes(".btn:not(.btn--sec)").length, 0);
  porTexto(".menu-mais__item", "Editar plano e metas", container).click();
  assert.deepEqual(destinos, ["/programas/p-1/plano"]);
});

test("o título da página é o nome do programa", async () => {
  await abrir("educador");
  assert.equal(document.title, "MDCA · Esporte na Praça");
});

test("test_educador_ve_restam_sem_despesas", async () => {
  await abrir("educador");

  assert.match(texto().replace(/ /g, " "), /Restam R\$ 3\.100,00 de R\$ 22\.000,00/);
  assert.doesNotMatch(texto(), /Últimas despesas aprovadas/);
  assert.equal(registro.some(([n]) => n === "listarDespesas"), false);
  assert.equal(container.querySelector(".btn"), null);
  assert.equal(container.querySelector(".menu-mais"), null);
  assert.doesNotMatch(texto(), /Registrar realizado/);
});

test("test_social_e_psicologo_sem_dinheiro", async () => {
  for (const papel of ["assistente_social", "psicologo"]) {
    registro = [];
    await abrir(papel);

    assert.doesNotMatch(texto(), /R\$/, papel);
    assert.doesNotMatch(texto(), /orçamento|despesas/i, papel);
    assert.deepEqual(h2s(), ["Metas"], papel);
    // Nem chama o Financeiro: a API dele não aceita esses papéis.
    assert.equal(registro.some(([n]) => ["listarOrcamentosVigentes", "listarDespesas"].includes(n)), false, papel);
    assert.equal(container.querySelector(".btn"), null, papel);
    assert.equal(botoes(".programa__meta").length, 3, papel);
  }
});

test("test_sem_orcamento_vigente", async () => {
  // Orçamento que já acabou: não conta como vigente.
  const vencido = { ...ORCAMENTO, data_inicio: "2025-01-01", data_fim: "2025-12-31" };
  await abrir("coordenacao", { orcamentos: [vencido] });

  assert.match(texto(), /Sem orçamento vigente/);
  assert.doesNotMatch(texto(), /Restam R\$/);
  const criar = porTexto("button.btn--sec", "Criar orçamento", container);
  assert.ok(criar);
  // Sem orçamento, "Editar orçamento" sai do ⋯ (fica "Criar orçamento"), e o ⋯ continua com 3.
  assert.deepEqual(itensDoMais(), ["Editar programa", "Editar plano e metas", "Encerrar programa"]);

  criar.click();
  const dialogo = document.querySelector("dialog.dialogo");
  dialogo.querySelector("#orc-valor").value = "10000";
  dialogo.querySelector("#orc-inicio").value = "2026-11-01";
  dialogo.querySelector("#orc-fim").value = "2027-10-31";
  dialogo.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true }));
  await esperar();
  await esperar();

  const [, papel, dados] = registro.find(([n]) => n === "criarOrcamento");
  assert.equal(papel, "coordenacao");
  assert.deepEqual(dados, { projeto_id: "p-1", valor_total: 10000, data_inicio: "2026-11-01", data_fim: "2027-10-31" });
  assert.deepEqual(avisos, ["Orçamento salvo."]);
});

test("sem orçamento vigente, Direção e Educador só leem 'Sem orçamento vigente'", async () => {
  for (const papel of ["direcao", "educador"]) {
    await abrir(papel, { orcamentos: [] });
    assert.match(texto(), /Sem orçamento vigente/, papel);
    assert.equal(porTexto("button", "Criar orçamento", container), undefined, papel);
  }
});

test("409 ao criar orçamento aparece no diálogo", async () => {
  const chamadas = api({ orcamentos: [] });
  chamadas.criarOrcamento = async () => {
    const { ErroApi, ERROS } = await import("../base/api.js");
    throw new ErroApi(ERROS.FALHA, 409, "O programa já tem um orçamento nesse período.");
  };
  await mostrarTelaDoPrograma(container, "p-1", { papel: "coordenacao", ...chamadas });
  porTexto("button", "Criar orçamento", container).click();
  const dialogo = document.querySelector("dialog.dialogo");
  dialogo.querySelector("#orc-valor").value = "10";
  dialogo.querySelector("#orc-inicio").value = "2026-11-01";
  dialogo.querySelector("#orc-fim").value = "2026-11-30";
  dialogo.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true }));
  await esperar();
  await esperar();

  assert.ok(dialogo.isConnected);
  assert.match(texto(dialogo), /já tem um orçamento nesse período/);
});

test("orçamento estourado: 'Passou', nunca 'Restam R$ -'", async () => {
  await abrir("coordenacao", { orcamentos: [{ ...ORCAMENTO, saldo: -600, percentual_consumido: 102.7 }] });
  assert.match(texto().replace(/ /g, " "), /Passou R\$ 600,00 do orçamento de R\$ 22\.000,00/);
  assert.match(texto(), /102% do orçamento já foi usado/);
  assert.doesNotMatch(texto(), /Restam R\$ -/);
});

test("programa sem metas mostra 'Sem metas cadastradas', sem barra", async () => {
  await abrir("educador", { painel: { programa_id: "p-1", metas: [] } });
  assert.match(texto(), /Sem metas cadastradas/);
  assert.equal(container.querySelector(".barra-meta"), null);
});

test("falha no Financeiro não derruba as metas", async () => {
  const chamadas = api();
  chamadas.listarOrcamentosVigentes = async () => {
    throw new Error("rede");
  };
  await mostrarTelaDoPrograma(container, "p-1", { papel: "coordenacao", ...chamadas });
  assert.equal(botoes(".programa__meta").length, 3);
  assert.match(texto(), /Não foi possível carregar o orçamento/);
});

test("validarOrcamento: valor, início e fim; sem categorias", () => {
  assert.deepEqual(validarOrcamento({ valor_total: "10", data_inicio: "2026-01-01", data_fim: "2026-12-31" }), {});
  const erros = validarOrcamento({ valor_total: "0", data_inicio: "2026-02-01", data_fim: "2026-01-01" });
  assert.deepEqual(Object.keys(erros).sort(), ["data_fim", "valor_total"]);
});

// --- Lista ----------------------------------------------------------------------------

const PROGRAMAS = [
  { id: "p-1", nome: "Esporte na Praça", status: "ativo" },
  { id: "p-2", nome: "Arte antiga", status: "encerrado" },
  { id: "p-3", nome: "Semear", status: "ativo" },
];
const INDICADORES = {
  programas: [
    { programa_id: "p-1", nome: "Esporte na Praça", numeros: { percentual_medio_das_metas: 51.7 } },
    { programa_id: "p-2", nome: "Arte antiga", numeros: { percentual_medio_das_metas: 90 } },
    { programa_id: "p-3", nome: "Semear", numeros: { percentual_medio_das_metas: null } },
  ],
};
const lista = (opcoes) =>
  mostrarProgramas(container, { hoje: HOJE, listarProgramas: async () => PROGRAMAS, obterIndicadores: async () => INDICADORES, ...opcoes });

test("lista dos ativos no formato de 'Seus programas'; coordenação com o destaque Novo programa", async () => {
  await lista({ papel: "coordenacao" });

  const linhas = botoes("a.inicio__programa");
  assert.deepEqual(linhas.map((a) => a.getAttribute("href")), ["#/programas/p-1", "#/programas/p-3"]);
  assert.match(texto(linhas[0]), /Esporte na Praça.*51% das metas/);
  assert.match(texto(linhas[1]), /Semear.*Sem metas cadastradas/);
  const destaque = botoes(".btn.primary");
  assert.deepEqual(destaque.map((b) => b.textContent), ["Novo programa"]);
  assert.equal(destaque[0].getAttribute("href"), "#/programas/novo");
  assert.equal(porTexto("a", "Ver encerrados", container).getAttribute("href"), "#/programas?situacao=encerrado");
});

test("demais papéis: lista sem destaque", async () => {
  for (const papel of ["educador", "assistente_social", "psicologo"]) {
    await lista({ papel });
    assert.equal(botoes(".btn.primary").length, 0, papel);
    assert.equal(botoes("a.inicio__programa").length, 2, papel);
  }
});

test("test_lista_direcao_encerrados", async () => {
  await lista({ papel: "direcao", situacao: "encerrado" });

  const linhas = botoes("a.inicio__programa");
  assert.deepEqual(linhas.map((a) => a.getAttribute("href")), ["#/programas/p-2"]);
  assert.match(texto(), /Encerrados/);
  assert.equal(botoes(".btn.primary").length, 0);
  // A Direção volta ao Início, onde estão os ativos.
  assert.equal(porTexto("a", "Ver ativos", container).getAttribute("href"), "#/inicio");
});

test("lista dos encerrados vazia", async () => {
  await mostrarProgramas(container, { papel: "coordenacao", situacao: "encerrado", listarProgramas: async () => [PROGRAMAS[0]], obterIndicadores: async () => INDICADORES });
  assert.match(texto(), /Nenhum programa encerrado/);
  assert.equal(botoes(".btn.primary").length, 0);
});
