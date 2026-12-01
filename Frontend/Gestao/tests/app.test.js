// Aplicação inteira no jsdom: menu lateral, Início por papel (§7.1),
// Programas pela API, troca de módulo e menu por perfil.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8").replace(/<script[\s\S]*?<\/script>/, "");
// Console silenciado: o jsdom não implementa window.scrollTo, que o app chama a cada navegação.
// Navegações para fora da página (ex.: ../Admin/) não existem no jsdom: ficam anotadas aqui.
const console_ = new VirtualConsole();
const navegacoes = [];
console_.on("jsdomError", (e) => {
  if (/navigation/.test(e.message)) navegacoes.push(e.message);
});
const dom = new JSDOM(html, { url: "http://localhost/Gestao/#/inicio", virtualConsole: console_ });
const { window } = dom;
Object.assign(globalThis, {
  window,
  document: window.document,
  location: window.location,
  localStorage: window.localStorage,
  sessionStorage: window.sessionStorage,
  DOMParser: window.DOMParser,
});

const chamadas = [];
const RESPOSTAS = [
  [/\/atividades\/a-1$/, { id: "a-1", turma: "Oficina de arte", data: "2026-11-05", educador: "Jéssica", conteudo: "Pintura.", observacao: null, presentes: 0, ausentes: 1, chamada: [{ pessoa_id: "pe-lara", pessoa: "Lara Oliveira", presente: false, justificativa: null }], evidencias: [] }],
  [/\/equipe(\?|$)/, [{ id: "v-1", usuario_id: "ana", nome: "Ana Martins", papel_id: "coordenacao", papel: "Coordenação", data_entrada: "2025-01-10", data_saida: null, ativo: true }]],
  [/\/espacos$/, []],
  [/\/gestao\/usuarios$/, [{ id: "ana", nome: "Ana Martins", email: null, ativo: true, papeis: [], vinculos: [] }]],
  [/\/gestao\/programas$/, [{ id: "p-1", nome: "Semear" }]],
  [/\/gestao\/programas\/p-1$/, { id: "p-1", nome: "Semear", responsavel: "Ana Martins", vigencia_fim: "2026-12-31", status: "ativo" }],
  [/\/gestao\/programas\/p-1\/painel$/, { programa_id: "p-1", metas: [] }],
  [/\/gestao\/programas\/p-1\/turmas$/, [{ id: "t-9", programa_id: "p-1", nome: "Oficina de arte", espaco: "Ateliê", responsavel: "Jéssica", capacidade: 2, ativas: 2, em_espera: 1, vagas_livres: 0, dias_semana: [1, 3], hora_inicio: "14:00:00", hora_fim: "16:00:00" }]],
  [/\/gestao\/alertas(\?situacao=aberto)?$/, [{ id: "al-9", descricao: "4 faltas seguidas na turma Oficina de arte.", titulo: "Lara Oliveira precisa de um contato", programa_id: "p-1", pessoa_id: "pe-lara", pessoa: "Lara Oliveira", turma: "Oficina de arte", responsavel: "Patrícia Souza", situacao: "aberto", faltas_consecutivas: 3, limite: 3, primeira_falta: "2026-11-03", ultima_falta: "2026-11-05", criado_em: "2026-11-05T18:00:00Z" }]],
  [/\/gestao\/indicadores/, { periodo: { inicio: "2026-11-01", fim: "2026-11-30", fechado: false }, totais: { pessoas_acompanhadas: 3, encontros_realizados: 4, presencas: 9, ausencias: 3, frequencia: 75, horas_de_atividades: 8, metas: 1, percentual_medio_das_metas: 63.3 }, programas: [{ programa_id: "p-1", nome: "Semear", identificador: "SEMEAR", numeros: { pessoas_acompanhadas: 3, encontros_realizados: 4, presencas: 9, ausencias: 3, frequencia: 75, horas_de_atividades: 8, metas: 1, percentual_medio_das_metas: 63.3 } }] }],
  [/\/gestao\/pendencias/, { periodo: { inicio: "2026-11-01", fim: "2026-11-30", fechado: false }, totais: { chamadas_sem_registro: 2, encontros_sem_evidencia: 1, autorizacoes_de_imagem_vencidas: 0, total: 3 }, programas: [] }],
  [/\/gestao\/atendimentos(\?|$)/, [{ id: "at-9", programa_id: "p-1", pessoa_id: "pe-lara", pessoa: "Lara Oliveira", familia: "Família Oliveira", tipo: "psicologico", tipo_nome: "Psicológico", nivel_sigilo: "restrito", nivel_sigilo_nome: "Restrito", profissional_id: "rafael", profissional: "Rafael Nunes", data: "2026-11-28", modalidade: "individual", modalidade_nome: "Individual", total_de_versoes: 1, conteudo_restrito: true, atual: null, versoes: null }]],
  [/\/gestao\/rede\/avisos$/, [{ id: "r-9", programa_id: "p-1", pessoa_id: "pe-lara", pessoa: "Lara Oliveira", tipo_nome: "Encaminhamento", destino: "CRAS de referência", prazo_retorno: "2026-11-27", situacao: "retorno_vencido", retorno_vencido: true }]],
  [/\/gestao\/rede(\?|$)/, [{ id: "r-9", programa_id: "p-1", pessoa_id: "pe-lara", pessoa: "Lara Oliveira", familia: "Oliveira", tipo: "encaminhamento", tipo_nome: "Encaminhamento", data: "2026-11-01", prazo_retorno: "2026-11-27", situacao: "retorno_vencido", situacao_nome: "Retorno vencido", retorno_vencido: true, conteudo_restrito: false, destino: "CRAS de referência" }]],
  [/\/gestao\/aprendizagem\/avisos$/, [{ id: "c-9", programa_id: "p-1", pessoa_id: "pe-lara", pessoa: "Lara Oliveira", empresa: "Cooperativa Amanhã", fim: "2026-12-31", dias_para_terminar: 30, aviso_de_termino: true }]],
  [/\/gestao\/aprendizagem\/contratos(\?|$)/, [{ id: "c-9", programa_id: "p-1", pessoa_id: "pe-lara", pessoa: "Lara Oliveira", empresa: "Cooperativa Amanhã", supervisor: "Paulo Ribeiro", funcao: "Aprendiz de atendimento", inicio: "2026-02-01", fim: "2026-12-31", horas_semanais: 20, teoricas: { previstas: 400, realizadas: 300, pendentes: 100 }, praticas: { previstas: 800, realizadas: 600, pendentes: 200 }, situacao: "vigente", situacao_nome: "Vigente", dias_para_terminar: 30, aviso_de_termino: true }]],
  [/\/gestao\/pessoas$/, [{ id: "pe-lara", nome: "Lara Oliveira", data_nascimento: "2013-05-12", programa_id: "p-1", programa: "Semear", nucleo_familiar: { id: "f-1", nome: "Oliveira" }, responsaveis: [], situacao: "ativo", autorizacao_imagem: "vigente" }]],
];
globalThis.fetch = async (url, opcoes = {}) => {
  chamadas.push({ url, ...opcoes });
  const corpo = RESPOSTAS.find(([padrao]) => padrao.test(url))?.[1] ?? [];
  return new Response(JSON.stringify(corpo), { status: 200 });
};
// Login único (T-35): a sessão da plataforma, gravada pela página inicial.
// Com o login, a pessoa só troca entre os próprios perfis: os testes de troca precisam
// dos três papéis. Coordenação fica salva para o app abrir nela.
const SESSAO = { token: "sessao-de-teste", expira_em: "2999-01-01T00:00:00Z", usuario: { id: "ana", nome: "Ana Martins", email: "ana@mdca.test", papeis: ["coordenacao", "direcao", "administracao"] } };
localStorage.setItem("mdca.sessao", JSON.stringify(SESSAO));
localStorage.setItem("mdca.gestao.papel", "coord");

await import("../app.js");

const $ = (s) => document.querySelector(s);
const esperar = () => new Promise((r) => setTimeout(r, 20));
// Barra lateral com as classes do Financeiro (T-00k): .lateral, .lateral__item.
const menu = () => [...document.querySelectorAll(".lateral .lateral__item > span:first-of-type")].map((s) => s.textContent);
async function irPara(hash) {
  window.location.hash = hash;
  await esperar();
}

test("abre no Início da coordenação, com o menu único da plataforma e sem o aviso de demonstração", async () => {
  await esperar();
  assert.match($("#main h1").textContent, /^(Bom dia|Boa tarde|Boa noite), Ana$/);
  // Menu único (Shared/menu-plataforma.js): uma lista só, sem grupos, com os ícones do Financeiro.
  assert.equal(document.querySelectorAll(".lateral .lateral__grupo").length, 0);
  assert.deepEqual(menu(), ["Início", "Programas", "Pessoas", "Atividades", "Acompanhamento", "Despesas", "Indicadores", "Relatórios", "Auditoria", "Aprendizagem", "Importação"]);
  assert.ok($('.lateral__item[href="#/inicio"] svg.icone'));
  assert.equal($('.lateral__item[aria-current="page"] span').textContent, "Início");
  assert.equal($(".demo-banner"), null);
  const urls = chamadas.map((c) => c.url.replace(/^https?:\/\/[^/]+/, ""));
  assert.ok(urls.some((u) => u.startsWith("/gestao/indicadores?inicio=")));
  const despesas = chamadas.find((c) => c.url.includes("/lancamentos?status=pendente"));
  assert.equal(despesas.headers["X-Papel-Usuario"], "coordenacao");
  // Uma ação principal: Revisar despesas, para o mesmo destino do item Despesas do menu.
  const principal = [...document.querySelectorAll("#main .btn:not(.btn--sec)")];
  assert.deepEqual(principal.map((b) => b.textContent), ["Revisar despesas"]);
  assert.equal(principal[0].getAttribute("href"), $('.lateral__item[href^="../Financeiro/"]').getAttribute("href"));
  assert.match($("#main").textContent, /Seus programas/);
  assert.equal($('#main a[href="#/programas/p-1"]').textContent.includes("Semear"), true);
});

test("sem sino nem listas de alertas no Início: o contador fica só no item Acompanhamento (T-90)", async () => {
  await irPara("#/inicio");
  await esperar();

  assert.equal($('.lateral__item[href="#/inicio"] .lateral__contador'), null);
  const contador = $('.lateral__item[href="#/alertas"] .lateral__contador');
  assert.equal(contador.hidden, false);
  assert.match(contador.textContent, /^\d+$/);
  assert.equal(document.querySelector("#main .priority-item"), null);
  assert.equal($('[data-action="notifications"]'), null);
  assert.doesNotMatch($("#main").textContent, /Pontos de atenção|Precisam do seu olhar/);
  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/alertas?situacao=aberto")));
});

test("Programas carrega pela API, sem o aviso de demonstração", async () => {
  await irPara("#/programas");

  await esperar();
  const lista = chamadas.findLast((c) => c.url.endsWith("/gestao/programas"));
  assert.equal(lista.headers.Authorization, "Bearer sessao-de-teste");
  assert.equal($("#tela-api .inicio__programa-nome").textContent, "Semear");
  assert.equal($(".demo-banner"), null);
  assert.equal($('.lateral__item[aria-current="page"] span').textContent, "Programas");
});

test("Equipe e espaços de um programa do cadastro carrega pela API, com a sessão do login", async () => {
  chamadas.length = 0;
  await irPara("#/programas/p-1/equipe");

  const urls = chamadas.map((c) => c.url.replace(/^https?:\/\/[^/]+/, ""));
  assert.ok(urls.includes("/gestao/programas/p-1/equipe?incluir_desligados=true"));
  assert.ok(urls.includes("/gestao/programas/p-1/espacos"));
  // Quem chama vem do token da sessão; não há mais código de acesso nem X-Usuario-Id.
  assert.ok(chamadas.every((c) => c.headers.Authorization === "Bearer sessao-de-teste" && !("X-Usuario-Id" in c.headers)));
  assert.equal($("#tela-api tbody strong").textContent, "Ana Martins");
  assert.equal($("#main .subtitle").textContent, "Semear");
  assert.equal($(".demo-banner"), null);
});

test("o menu do usuário mostra a conta da sessão, sem formulário de usuário", () => {
  assert.match($(".api-user").textContent, /Conectado como Ana Martins \(ana@mdca\.test\)/);
  assert.equal(document.querySelector('[data-action="api-user"]'), null);
});

test("detalhe de programa fictício do protótipo continua na demonstração", async () => {
  await irPara("#/programas/p1");

  assert.ok($(".demo-banner"));
  assert.equal($("#tela-api"), null);
});

test("Pessoas e famílias carrega pela API; pessoas fictícias do protótipo seguem na demonstração", async () => {
  chamadas.length = 0;
  await irPara("#/pessoas");

  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/pessoas")));
  assert.equal($("#tela-api tbody a").textContent, "Lara Oliveira");
  assert.equal($(".demo-banner"), null);

  await irPara("#/pessoas/u1");
  assert.ok($(".demo-banner"));
  assert.equal($("#tela-api"), null);
});

test("#/integracao leva a Programas (a Visão integrada virou a tela do programa)", async () => {
  await irPara("#/integracao");
  await esperar();
  assert.equal(window.location.hash, "#/programas");

  await irPara("#/integracao/p-1");
  await esperar();
  assert.equal(window.location.hash, "#/programas/p-1");
});

test("programa do cadastro real abre a tela única, sem abas, com metas e os links de destino", async () => {
  await irPara("#/programas");
  chamadas.length = 0;
  await irPara("#/programas/p-1");
  await esperar();

  assert.equal($(".demo-banner"), null);
  assert.equal($("#main .tabs"), null);
  assert.ok($("#tela-api .programa"));
  assert.deepEqual(
    [...document.querySelectorAll("#main .programa__links a")].map((a) => a.getAttribute("href")),
    ["#/programas/p-1/turmas", "#/programas/p-1/equipe", "#/programas/p-1/sobre"],
  );
  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/programas/p-1/painel")));
  const orcamentos = chamadas.find((c) => c.url.includes("/orcamentos?vigentes_em="));
  assert.equal(orcamentos.headers["X-Papel-Usuario"], "coordenacao");
});

test("plano e metas fica como tela de destino, com o caminho de volta ao programa", async () => {
  await irPara("#/programas/p-1/plano");

  assert.equal($("#main h1").textContent, "Plano e metas");
  assert.equal($("#main .tabs"), null);
  assert.ok($('#main a[href="#/programas/p-1"]'));

  await irPara("#/programas/p-1/sobre");
  await esperar();
  assert.equal($("#main h1").textContent, "Sobre o programa");
});

test("as Turmas de um programa real ficam dentro do programa, sem trocar de programa", async () => {
  chamadas.length = 0;
  await irPara("#/programas/p-1/turmas");
  await esperar();

  assert.equal($(".demo-banner"), null);
  assert.equal($("#main h1").textContent, "Turmas");
  assert.equal($("#main .tabs"), null);
  // O programa já está definido pela página: não há seletor de programa.
  assert.equal($('#tela-api select[name="programa"]'), null);
  assert.ok(chamadas.some((c) => c.url.includes("/gestao/programas/p-1/turmas")));
});

test("a antiga Visão integrada de um programa leva à tela do programa", async () => {
  await irPara("#/programas/p-1/integrada");
  await esperar();
  assert.equal(window.location.hash, "#/programas/p-1");
});

test("Novo programa abre o formulário ligado à API, com sugestões no Responsável", async () => {
  await irPara("#/programas/novo");

  assert.equal($(".demo-banner"), null);
  assert.ok($('#tela-api form [name="identificador"]'));
  assert.equal($('#tela-api [name="responsavel"]').getAttribute("list"), "f-programa-responsaveis");
});

test("#/turmas sem programa leva a Programas: turmas só dentro do programa", async () => {
  await irPara("#/turmas");
  await esperar();
  assert.equal(window.location.hash, "#/programas");
  assert.equal($('#main .tabs a[href="#/turmas"]'), null);
});

test("Turmas carrega pela API por programa; turmas fictícias do protótipo seguem na demonstração", async () => {
  chamadas.length = 0;
  await irPara("#/turmas/p-1");
  await esperar();

  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/programas/p-1/turmas")));
  assert.equal($("#tela-api .turma-linha a").textContent, "Oficina de arte");
  assert.match($("#tela-api .turma-linha").textContent, /Lotada · 1 na espera/);
  assert.equal($(".demo-banner"), null);

  await irPara("#/turmas/t1");
  assert.ok($(".demo-banner"));
  assert.equal($("#tela-api"), null);
});

test("Alertas e busca ativa carrega pela API; alertas fictícios do protótipo seguem na demonstração", async () => {
  chamadas.length = 0;
  await irPara("#/alertas");
  await esperar();

  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/alertas?situacao=aberto")));
  assert.match($("#tela-api .alerta-item").textContent, /Lara Oliveira.*3 faltas seguidas · Oficina de arte/);
  assert.equal($("#tela-api .alerta-item").getAttribute("href"), "#/alertas/al-9");
  assert.equal($(".demo-banner"), null);

  chamadas.length = 0;
  await irPara("#/alertas/al-9");
  await esperar();
  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/alertas/al-9")));

  await irPara("#/alertas/al1");
  assert.ok($(".demo-banner"));
  assert.equal($("#tela-api"), null);
});

test("Relatórios abre a tela única pela API, sem o relatório de demonstração", async () => {
  chamadas.length = 0;
  await irPara("#/relatorios");
  await esperar();

  assert.equal($("#main h1").textContent, "Relatórios");
  assert.equal($(".demo-banner"), null);
  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/relatorios-tecnicos/emissoes")));
  assert.deepEqual([...document.querySelectorAll("#main .btn.primary")].map((b) => b.textContent), ["Gerar relatório"]);
});

test("encontro registrado abre pela API, com a chamada (T-89)", async () => {
  chamadas.length = 0;
  await irPara("#/atividades/p-1/encontro/a-1");
  await esperar();

  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/programas/p-1/atividades/a-1")));
  assert.equal($("#main h1").textContent, "Encontro registrado");
  assert.equal($(".demo-banner"), null);
});

test("nenhuma tela do protótipo tem caixa dentro de caixa nem blocos encostados (T-00m)", async () => {
  const { problemasDeLayout } = await import("./ajuda-layout.js");
  const rotas = [
    "#/inicio", "#/programas/p1", "#/programas/p1/plano", "#/turmas/t1", "#/pessoas/u1", "#/pessoas/u1/familia",
    "#/pessoas/u1/documentos", "#/atividades/a1", "#/alertas/al2", "#/atendimentos", "#/rede", "#/aprendizagem",
    "#/indicadores", "#/relatorios", "#/auditoria", "#/importacao", "#/sincronizacao", "#/guia", "#/mapa", "#/plataforma",
  ];
  const problemas = [];
  for (const rota of rotas) {
    await irPara(rota);
    for (const p of problemasDeLayout($("#main") || document.body)) problemas.push(`${rota}: ${p}`);
  }
  assert.deepEqual(problemas, []);
  await irPara("#/inicio");
});

test("sem seletor de módulo: o Financeiro está no próprio menu, e o logo leva ao menu inicial", () => {
  assert.equal($(".lateral__modulos"), null);
  // Até a Task 9, Despesas da coordenação abre os Lançamentos de hoje.
  assert.equal($('.lateral__item[href="../Financeiro/#/despesas"]')?.textContent, "Despesas");
  assert.equal(localStorage.getItem("mdca.financeiro.papel"), "coordenacao");
  assert.equal($(".lateral .lateral__marca").getAttribute("href"), "../");
});

test("trocar de perfil muda o menu e fica salvo neste aparelho", async () => {
  await irPara("#/inicio");
  assert.equal(menu().includes("Pessoas"), true);

  $('[data-action="persona:director"]').click();
  await esperar();

  assert.equal(localStorage.getItem("mdca.gestao.papel"), "director");
  assert.deepEqual(menu(), ["Início", "Atividades", "Indicadores", "Relatórios", "Auditoria", "Aprendizagem"]);
  // O papel em uso aqui passa a valer no Financeiro.
  assert.equal(localStorage.getItem("mdca.financeiro.papel"), "direcao");
});

test("rota fora do perfil mostra acesso restrito", async () => {
  await irPara("#/pessoas");

  assert.equal($("#main h1").textContent, "Acesso restrito");
});

test("#/usuarios leva à Administração (Contas), sem chamar a API da Gestão", async () => {
  chamadas.length = 0;
  navegacoes.length = 0;
  await irPara("#/usuarios");

  assert.equal(navegacoes.length, 1);
  assert.equal(chamadas.filter((c) => c.url.endsWith("/gestao/usuarios")).length, 0);
});

test("na administração, o menu tem tudo da Gestão e Contas, sem Despesas", async () => {
  await irPara("#/inicio");
  $('[data-action="persona:admin"]').click();
  await esperar();

  assert.deepEqual(menu(), ["Início", "Programas", "Pessoas", "Atividades", "Acompanhamento", "Indicadores", "Relatórios", "Auditoria", "Contas", "Aprendizagem", "Importação"]);
  assert.equal($('.lateral__item[href="../Admin/"] span').textContent, "Contas");
});

test("Atendimentos carrega pela API: a coordenação vê só a lista, sem abrir nem registrar (T-64)", async () => {
  await irPara("#/inicio");
  $('[data-action="persona:coord"]').click();
  await esperar();
  chamadas.length = 0;
  await irPara("#/atendimentos");
  await esperar();

  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/atendimentos")));
  assert.match($("#tela-api tbody tr").textContent, /Lara Oliveira.*Psicológico.*Rafael Nunes.*Somente o profissional responsável/);
  assert.equal($('#tela-api tbody a[href^="#/atendimentos/"]'), null);
  assert.equal($('#main a[href="#/atendimentos/novo"]'), null);
  assert.equal($(".demo-banner"), null);
  await irPara("#/atendimentos/novo");
  assert.equal($("#main h1").textContent, "Acesso restrito");

  // Os registros fictícios do protótipo seguem na demonstração.
  await irPara("#/atendimentos/r1");
  assert.ok($(".demo-banner"));
  assert.equal($("#tela-api"), null);
});

test("Rede de proteção carrega pela API; o registro fictício do protótipo segue na demonstração (T-67)", async () => {
  await irPara("#/inicio");
  $('[data-action="persona:coord"]').click();
  await esperar();
  chamadas.length = 0;
  await irPara("#/rede");
  await esperar();

  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/rede")));
  assert.equal($("#tela-api tbody tr").className, "linha-vencida");
  assert.equal($(".demo-banner"), null);
  // A coordenação consulta sem registrar: sem o botão de novo registro e sem os avisos da rede.
  assert.equal($('#main a[href="#/rede/novo"]'), null);
  assert.ok(!chamadas.some((c) => c.url.endsWith("/gestao/rede/avisos")));
  await irPara("#/rede/novo");
  assert.equal($("#main h1").textContent, "Acesso restrito");

  await irPara("#/rede/e1");
  assert.ok($(".demo-banner"));
  assert.equal($("#tela-api"), null);
});

test("na administração, os retornos vencidos da rede vêm da API e a administração registra na rede (T-67)", async () => {
  await irPara("#/inicio");
  $('[data-action="persona:admin"]').click();
  await esperar();
  await irPara("#/inicio");
  await esperar();

  // Quem acompanha a rede busca os retornos vencidos (o contador do item Acompanhamento da
  // assistente social, spec §5); a administração não tem contador no menu.
  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/rede/avisos")));

  await irPara("#/rede");
  await esperar();
  assert.ok($('#main a[href="#/rede/novo"]'));
});

test("Aprendizagem carrega pela API e o contrato perto do fim vira contador no item Aprendizagem da coordenação (T-70)", async () => {
  await irPara("#/inicio");
  $('[data-action="persona:coord"]').click();
  await esperar();
  await irPara("#/inicio");
  await esperar();

  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/aprendizagem/avisos")));
  // Pendência como contador no item de quem resolve (spec §5): o contrato conta em
  // Aprendizagem, não em Acompanhamento.
  const contador = $('.lateral__item[href*="aprendizagem"] .lateral__contador');
  assert.equal(contador.hidden, false);
  assert.equal(contador.textContent, "1");

  chamadas.length = 0;
  await irPara("#/aprendizagem");
  await esperar();
  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/aprendizagem/contratos")));
  assert.equal($("#tela-api tbody tr").className, "linha-termino");
  assert.ok($('#main a[href="#/aprendizagem/novo"]'));
  assert.equal($(".demo-banner"), null);

  await irPara("#/aprendizagem/c1");
  assert.ok($(".demo-banner"));
  assert.equal($("#tela-api"), null);
});

test("a direção consulta a Aprendizagem sem cadastrar e sem os avisos de término (T-70)", async () => {
  await irPara("#/inicio");
  $('[data-action="persona:director"]').click();
  await esperar();
  chamadas.length = 0;
  await irPara("#/aprendizagem");
  await esperar();

  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/aprendizagem/contratos")));
  assert.equal($('#main a[href="#/aprendizagem/novo"]'), null);
  assert.ok(!chamadas.some((c) => c.url.endsWith("/gestao/aprendizagem/avisos")));
  await irPara("#/aprendizagem/novo");
  assert.equal($("#main h1").textContent, "Acesso restrito");
});

test("Importação pela API, só com a carga e o histórico, sem o piloto (T-85)", async () => {
  await irPara("#/inicio");
  $('[data-action="persona:coord"]').click();
  await esperar();
  await irPara("#/importacao");

  assert.equal($("#main h1").textContent, "Importação");
  assert.deepEqual([...document.querySelectorAll("#main .tab")].map((a) => a.textContent), ["Carga de dados", "Histórico de cargas"]);
  assert.ok($('#tela-api input[type="file"]'));
  assert.equal($(".demo-banner"), null);
  assert.doesNotMatch($("#main").textContent, /[Pp]iloto/);

  chamadas.length = 0;
  await irPara("#/importacao/historico");
  await esperar();
  assert.ok(chamadas.some((c) => c.url.endsWith("/gestao/importacoes")));
  assert.equal($("#main .tab.active").textContent, "Histórico de cargas");
});
