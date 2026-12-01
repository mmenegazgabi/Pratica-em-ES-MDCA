// Visual do Financeiro na Gestão (T-00j): o CSS da Gestão não cria cor nem fonte
// próprias; tudo vem das variáveis de ../Financeiro/base/tokens.css
// (plano-identidade-visual-gestao.md, seção 3.1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { aviso, acoes, barraDeMeta, iconeDoIndicador, orcamentoVigente, saudacao, textoDoOrcamento } from "../../Shared/visual.js";

const dom = new JSDOM("<!DOCTYPE html><body></body>");
globalThis.document = dom.window.document;
const R = (v) => `R$\u00a0${v}`;

const css = readFileSync(new URL("../style.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// A única cor literal aceita é a da sombra do diálogo, a mesma do .dialogo do Financeiro.
const SOMBRA_DO_DIALOGO = "rgba(0, 0, 0, .12)";

test("nenhuma cor escrita à mão: só as variáveis do Financeiro", () => {
  const semSombra = css.replace(SOMBRA_DO_DIALOGO, "");
  const cores = semSombra.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|:\s*(white|black)\b|,\s*(white|black)\)/gi) || [];
  assert.deepEqual(cores, []);
});

test("nenhuma fonte própria: a Inter do Financeiro", () => {
  assert.doesNotMatch(css, /@font-face/);
  assert.doesNotMatch(css, /Bitter|General Sans|Neue Montreal/);
  const familias = [...css.matchAll(/font-family\s*:\s*([^;}]+)/g)].map((m) => m[1].trim());
  assert.deepEqual(familias.filter((f) => !/^(var\(--(fonte|font-body|font-heading|serif|sans)\)|inherit)$/.test(f)), []);
});

test("as variáveis da Gestão apontam para as do Financeiro", () => {
  const raiz = css.match(/:root\s*\{([\s\S]*?)\}/)[1];
  const cores = [...raiz.matchAll(/--(color-[\w-]+|green-\d+|cream-\d+|beige-\d+|gray-\d+|logo-\w+|status-\w+)\s*:\s*([^;]+);/g)];
  assert.ok(cores.length > 30);
  assert.deepEqual(cores.filter(([, , valor]) => !/^var\(--[\w-]+\)$/.test(valor.trim())).map(([, nome]) => nome), []);
});

test("nenhum style fixo nas telas: só larguras e alturas que vêm do dado (T-00l)", () => {
  const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  const app = ler("app.js");
  const fixosNoApp = [...app.matchAll(/style="([^"]*)"/g)].map((m) => m[1]).filter((v) => !v.includes("'+"));
  assert.deepEqual(fixosNoApp, []);
  const telas = ["alertas", "atividades", "equipe", "inicio", "pessoas", "plano", "programas", "turmas", "usuarios", "visao-integrada"].map((t) => ler(`telas/${t}.js`)).join("\n");
  // Só valores de CSS (propriedade: valor); `style: "currency"` é opção do Intl.NumberFormat.
  const fixosNasTelas = [...telas.matchAll(/style:\s*"([^"]*)"/g)].map((m) => m[1]).filter((v) => v.includes(":"));
  assert.deepEqual(fixosNasTelas, []);
});

// --- Espaçamento e consistência (T-00m) ------------------------------------------

/** Regras de fora de @media, na ordem do arquivo: [seletores, declarações]. */
function regras(texto) {
  const semMedia = texto.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  return [...semMedia.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].split(",").map((x) => x.trim()), m[2]]);
}

test("caixas, avisos, abas e tabelas não têm margem própria: o espaço vem do contêiner", () => {
  const zero = (v) => v === undefined || /^0(px)?$/.test(v);
  for (const seletor of [".card", ".info-box", ".error-message", ".tabs", ".table-wrap", ".secao"]) {
    // Acompanha a margem de cima e a de baixo na ordem do arquivo (a forma curta muda as
    // duas; margin-top e margin-bottom, só uma). A que vale no fim precisa ser zero.
    let cima;
    let baixo;
    for (const [seletores, corpo] of regras(css)) {
      if (!seletores.includes(seletor)) continue;
      for (const [, propriedade, valor] of corpo.matchAll(/(?:^|;)\s*(margin(?:-top|-bottom)?)\s*:\s*([^;]+)/g)) {
        const partes = valor.trim().split(/\s+/);
        if (propriedade === "margin") [cima, baixo] = [partes[0], partes[2] ?? partes[0]];
        if (propriedade === "margin-top") cima = partes[0];
        if (propriedade === "margin-bottom") baixo = partes[0];
      }
    }
    assert.ok(zero(cima) && zero(baixo), `${seletor} termina com margem ${cima} / ${baixo}`);
  }
});

test("os contêineres de layout dão espaço entre os filhos", () => {
  for (const seletor of [".stack", ".pilha-justa"]) {
    assert.ok(regras(css).some(([seletores, corpo]) => seletores.includes(seletor) && /gap\s*:\s*\d+px/.test(corpo)), seletor);
  }
  assert.match(css, /\.gestao \.principal \.main \{[^}]*gap: \d+px/);
});

test("a parte nova do CSS só usa tamanhos de texto e raios que o Financeiro usa", () => {
  const nova = css.slice(css.indexOf(".btn { gap: 6px;"));
  const tamanhos = new Set([...nova.matchAll(/font(?:-size)?\s*:\s*(?:\d{3}\s+)?([\d.]+)px/g)].map((m) => m[1]));
  const DO_FINANCEIRO = new Set(["10", "10.5", "11", "11.5", "12", "13", "14", "15", "16", "18", "19"]);
  assert.deepEqual([...tamanhos].filter((t) => !DO_FINANCEIRO.has(t)), []);
  const raios = new Set([...nova.matchAll(/border-radius\s*:\s*([\d.]+)px/g)].map((m) => m[1]));
  assert.deepEqual([...raios].filter((r) => !["4", "6", "7", "8", "10"].includes(r)), []);
});

test("foco visível no verde do Financeiro ao navegar pelo teclado", () => {
  assert.match(css, /:focus-visible \{ outline: 2px solid var\(--verde\)/);
});

test("o menu do usuário, no rodapé da barra lateral, abre para cima e não sai da tela", () => {
  const regra = css.match(/\.lateral__usuario \.user-menu\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(regra, /top:\s*auto/);
  assert.match(regra, /bottom:\s*calc\(100% \+ \d+px\)/);
});

// --- Componentes das regras visuais (Shared/visual.js) ---

test("barraDeMeta: barra verde com o texto N% da meta", () => {
  const no = barraDeMeta(40);
  assert.match(no.textContent, /40% da meta/);
  assert.equal(no.querySelector(".barra-meta__preenchimento").style.width, "40%");
});

test("barraDeMeta: largura limitada a 0-100 e rótulo próprio", () => {
  assert.equal(barraDeMeta(130).querySelector(".barra-meta__preenchimento").style.width, "100%");
  assert.equal(barraDeMeta(-5).querySelector(".barra-meta__preenchimento").style.width, "0%");
  assert.match(barraDeMeta(72, { rotulo: "das metas" }).textContent, /72% das metas/);
});

test("barraDeMeta(null): Sem metas cadastradas e nenhuma barra", () => {
  const no = barraDeMeta(null);
  assert.equal(no.textContent, "Sem metas cadastradas");
  assert.equal(no.querySelector(".barra-meta__preenchimento"), null);
  assert.equal(no.querySelector(".barra-meta"), null);
});

test("textoDoOrcamento: saldo positivo escreve Restam X de Y, sem aviso", () => {
  const no = textoDoOrcamento({ valor_total: 22000, saldo: 3100, percentual_consumido: 50 });
  assert.equal(no.textContent, `Restam ${R("3.100,00")} de ${R("22.000,00")}`);
  assert.equal(no.querySelector(".aviso-atencao"), null);
});

test("textoDoOrcamento: saldo negativo vira Passou X do orçamento de Y, nunca Restam negativo", () => {
  const no = textoDoOrcamento({ valor_total: 22000, saldo: -600, percentual_consumido: 102.7 });
  assert.ok(no.textContent.startsWith(`Passou ${R("600,00")} do orçamento de ${R("22.000,00")}`));
  assert.doesNotMatch(no.textContent, /Restam|-600/);
  assert.match(no.querySelector(".aviso-atencao").textContent, /^102% do orçamento já foi usado$/);
});

test("textoDoOrcamento: a partir de 80% aparece o aviso amarelo (floor); 79,9% não", () => {
  const alto = textoDoOrcamento({ valor_total: 22000, saldo: 3100, percentual_consumido: 86.9 });
  assert.equal(alto.querySelector(".aviso-atencao").textContent, "86% do orçamento já foi usado");
  assert.equal(textoDoOrcamento({ valor_total: 100, saldo: 20.1, percentual_consumido: 79.9 }).querySelector(".aviso-atencao"), null);
  assert.ok(textoDoOrcamento({ valor_total: 100, saldo: 20, percentual_consumido: 80 }).querySelector(".aviso-atencao"));
});

test("textoDoOrcamento(null): Sem orçamento vigente; botão Criar orçamento só com podeCriar", () => {
  const sem = textoDoOrcamento(null);
  assert.equal(sem.textContent, "Sem orçamento vigente");
  assert.equal(sem.querySelector("button"), null);
  let criou = 0;
  const com = textoDoOrcamento(null, { podeCriar: true, aoCriar: () => criou++ });
  const botao = com.querySelector("button");
  assert.equal(botao.textContent, "Criar orçamento");
  assert.ok(botao.classList.contains("btn--sec"));
  botao.click();
  assert.equal(criou, 1);
});

const orc = (id, projeto, ini, fim) => ({ id, projeto_id: projeto, data_inicio: ini, data_fim: fim });

test("orcamentoVigente: só os do projeto e dentro da vigência (inclusive as pontas)", () => {
  const lista = [orc("a", "p1", "2026-01-01", "2026-06-30"), orc("b", "p2", "2026-01-01", "2026-12-31"), orc("c", "p1", "2026-07-01", "2026-12-31")];
  assert.equal(orcamentoVigente(lista, "p1", "2026-06-30").id, "a");
  assert.equal(orcamentoVigente(lista, "p1", "2026-07-01").id, "c");
  assert.equal(orcamentoVigente(lista, "p1", "2027-01-01"), null);
  assert.equal(orcamentoVigente([], "p1", "2026-07-01"), null);
});

test("orcamentoVigente: com mais de um vigente (dados legados), o de data_inicio mais recente", () => {
  const lista = [orc("velho", "p1", "2026-01-01", "2026-12-31"), orc("novo", "p1", "2026-05-01", "2026-12-31"), orc("meio", "p1", "2026-03-01", "2026-12-31")];
  assert.equal(orcamentoVigente(lista, "p1", "2026-06-01").id, "novo");
});

test("acoes: só a principal é um botão .btn.primary verde cheio", () => {
  let n = 0;
  const no = acoes({ principal: { rotulo: "Salvar", aoClicar: () => n++ } });
  const botoes = no.querySelectorAll("button");
  assert.equal(botoes.length, 1);
  assert.equal(botoes[0].className, "btn primary");
  botoes[0].click();
  assert.equal(n, 1);
});

test("test_acoes_uma_secundaria_sem_menu", () => {
  const no = acoes({ principal: { rotulo: "Salvar", aoClicar() {} }, secundarias: [{ rotulo: "Cancelar", aoClicar() {} }] });
  const sec = no.querySelector(".btn--sec");
  assert.equal(sec.textContent, "Cancelar");
  assert.equal(sec.className, "btn btn--sec");
  assert.equal(no.querySelectorAll(".btn.primary").length, 1);
  assert.equal(no.querySelector("[aria-haspopup]"), null);
  assert.ok(!no.textContent.includes("⋯"));
});

const montar = (no) => { document.body.append(no); return no; };

test("test_acoes_duas_secundarias_viram_menu", () => {
  const chamadas = [];
  const no = montar(acoes({ secundarias: [{ rotulo: "Editar", aoClicar: () => chamadas.push("e") }, { rotulo: "Excluir", aoClicar: () => chamadas.push("x") }] }));
  assert.equal(no.querySelectorAll(".btn--sec").length, 1, "só o gatilho ⋯; nenhuma secundária solta");
  const gatilho = no.querySelector("[aria-expanded]");
  assert.equal(gatilho.textContent, "⋯");
  assert.equal(no.querySelector(".menu-mais__lista").hidden, true);
  gatilho.click();
  const lista = no.querySelector(".menu-mais__lista");
  assert.equal(lista.hidden, false);
  assert.equal(gatilho.getAttribute("aria-expanded"), "true");
  const itens = [...lista.querySelectorAll("button")];
  assert.deepEqual(itens.map((i) => i.textContent), ["Editar", "Excluir"]);
  itens[1].click();
  assert.deepEqual(chamadas, ["x"]);
  assert.equal(lista.hidden, true);
  no.remove();
});

const menu2 = () => montar(acoes({ secundarias: [{ rotulo: "A", aoClicar() {} }, { rotulo: "B", aoClicar() {} }] }));

test("menu ⋯: Escape fecha e devolve o foco ao gatilho", () => {
  const no = menu2();
  const gatilho = no.querySelector("[aria-expanded]");
  gatilho.click();
  no.querySelector(".menu-mais__item").focus();
  document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(no.querySelector(".menu-mais__lista").hidden, true);
  assert.equal(gatilho.getAttribute("aria-expanded"), "false");
  assert.equal(document.activeElement, gatilho);
  no.remove();
});

test("menu ⋯: clique fora fecha; clique dentro da lista não", () => {
  const no = menu2();
  no.querySelector("[aria-expanded]").click();
  const lista = no.querySelector(".menu-mais__lista");
  lista.click();
  assert.equal(lista.hidden, false);
  document.body.click();
  assert.equal(lista.hidden, true);
  no.remove();
});

test("menu ⋯: abrir um fecha o outro", () => {
  const um = menu2();
  const dois = menu2();
  um.querySelector("[aria-expanded]").click();
  dois.querySelector("[aria-expanded]").click();
  assert.equal(um.querySelector(".menu-mais__lista").hidden, true);
  assert.equal(dois.querySelector(".menu-mais__lista").hidden, false);
  document.body.click();
  um.remove();
  dois.remove();
});

test("barraDeMeta: percentual não numérico vira Sem metas cadastradas; barra tem nome acessível", () => {
  for (const ruim of ["abc", NaN, undefined]) {
    const no = barraDeMeta(ruim);
    assert.equal(no.textContent, "Sem metas cadastradas");
    assert.equal(no.querySelector(".barra-meta"), null);
  }
  assert.equal(barraDeMeta(40).querySelector("[role=progressbar]").getAttribute("aria-label"), "40% da meta");
});

test("orcamentoVigente: compara só AAAA-MM-DD (data_inicio com horário)", () => {
  const lista = [orc("a", "p1", "2026-06-01T00:00:00Z", "2026-12-31T00:00:00Z")];
  assert.equal(orcamentoVigente(lista, "p1", "2026-06-01").id, "a");
  assert.equal(orcamentoVigente(lista, "p1", "2026-12-31").id, "a");
});

test("aviso: texto escrito na classe aviso-atencao", () => {
  const no = aviso("86% do orçamento já foi usado");
  assert.ok(no.classList.contains("aviso-atencao"));
  assert.equal(no.textContent, "86% do orçamento já foi usado");
});

test("iconeDoIndicador: ícone dentro de um quadrado; destaque troca as cores por tokens", () => {
  const sem = iconeDoIndicador("relogio");
  assert.ok(sem.querySelector("svg"));
  assert.ok(!sem.classList.contains("icone-indicador--destaque"));
  assert.ok(iconeDoIndicador("relogio", { destaque: true }).classList.contains("icone-indicador--destaque"));
  const css = readFileSync(new URL("../../Shared/visual.css", import.meta.url), "utf8");
  assert.match(css, /icone-indicador--destaque[^}]*var\(--ativo-fundo\)[^}]*var\(--ativo-texto\)/);
  assert.match(css, /\.icone-indicador\s*\{[^}]*var\(--fundo-suave\)[^}]*var\(--texto-medio\)/);
});

test("visual.css: só variáveis de tokens.css, sem cor escrita à mão", () => {
  const css = readFileSync(new URL("../../Shared/visual.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.deepEqual(css.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) || [], []);
  const tokens = readFileSync(new URL("../../Financeiro/base/tokens.css", import.meta.url), "utf8");
  for (const [, nome] of css.matchAll(/var\((--[\w-]+)\)/g)) assert.ok(tokens.includes(`${nome}:`), nome);
});

test("saudação por hora", () => {
  assert.deepEqual([saudacao(0), saudacao(8), saudacao(11), saudacao(12), saudacao(17), saudacao(18), saudacao(20)], ["Bom dia", "Bom dia", "Bom dia", "Boa tarde", "Boa tarde", "Boa noite", "Boa noite"]);
});

test("textoDoOrcamento com semAviso: o texto do dinheiro sem o aviso amarelo", () => {
  const usado = { valor_total: 22000, saldo: 3100, percentual_consumido: 85.9 };
  assert.ok(textoDoOrcamento(usado).querySelector(".aviso-atencao"));
  const sem = textoDoOrcamento(usado, { semAviso: true });
  assert.equal(sem.querySelector(".aviso-atencao"), null);
  assert.equal(sem.textContent, `Restam ${R("3.100,00")} de ${R("22.000,00")}`);
});

test("botões iguais na Gestão e no Financeiro: .btn.primary cheio e .btn.btn--sec contorno no CSS compartilhado", () => {
  const visual = readFileSync(new URL("../../Shared/visual.css", import.meta.url), "utf8");
  assert.match(visual, /\.btn\.primary \{[^}]*background: var\(--verde\)/);
  assert.match(visual, /\.btn\.btn--sec \{[^}]*background: var\(--fundo\)[^}]*border-color: var\(--borda-campo\)/);
  // Na Gestão, o style.css (carregado depois) mantém o .btn.primary verde.
  assert.match(css, /\.btn\.primary, \.btn\.gold \{[^}]*background: var\(--verde\)/);
});
