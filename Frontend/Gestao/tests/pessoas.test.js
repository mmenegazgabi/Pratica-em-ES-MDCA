// Pessoas e famílias (T-49 · US-03; redesign §7.6): lista com busca direta, cadastro em uma
// página (duplicidade e responsável legal conferidos ao salvar) e perfil sem abas (jsdom).
import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM('<!DOCTYPE html><body><dialog id="dialog"></dialog></body>', { url: "http://localhost/Gestao/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { ERROS, ErroApi, listarPessoas, requisitar } = await import("../base/api.js");
const { idade, mostrarCadastroDePessoa, mostrarPessoa, mostrarPessoas, novoRascunho, precisaDeResponsavelLegal, validarCadastro } = await import("../telas/pessoas.js");

const HOJE = "2026-11-09";
const PROGRAMAS = [
  { id: "p-1", nome: "Semear" },
  { id: "p-2", nome: "Oficina" },
];
const NUCLEOS = [{ id: "f-oliveira", nome: "Oliveira" }];
const LARA = {
  id: "pe-lara",
  nome: "Lara Oliveira",
  data_nascimento: "2013-05-12",
  idade: 13,
  programa_id: "p-1",
  programa: "Semear",
  nucleo_familiar: { id: "f-oliveira", nome: "Oliveira" },
  telefone: "51 99999-0000",
  observacao: null,
  situacao: "ativo",
  responsaveis: [{ id: "r-marina", nome: "Marina Oliveira", telefone: null, parentesco: "Mãe", responsavel_legal: true }],
  documentos: [
    { id: "d-1", tipo: "Certidão de nascimento", nome_arquivo: "certidao.pdf", tamanho: 1200, criado_em: "2026-03-02T10:00:00Z", tem_arquivo: true },
    { id: "d-0", tipo: "RG", nome_arquivo: "rg.pdf", tamanho: null, criado_em: "2026-01-02T10:00:00Z", tem_arquivo: false },
  ],
  autorizacoes: [{ id: "au-1", tipo: "uso_de_imagem", valida_de: "2026-01-01", valida_ate: "2026-12-31", documento_id: null, revogada_em: null, situacao: "vigente" }],
  autorizacao_imagem: "vigente",
};
const TRAJETORIA = [
  { data: "2026-03-02T10:00:00Z", tipo: "documento", titulo: "Documento registrado: Certidão de nascimento", descricao: "certidao.pdf" },
  { data: "2026-03-01T09:00:00Z", tipo: "cadastro", titulo: "Cadastro no programa Semear", descricao: "Família Oliveira." },
];
const DUPLICADO = { id: "pe-lara", nome: "Lara Oliveira", data_nascimento: "2013-05-12", programa_id: "p-1", programa: "Semear", responsaveis: ["Marina Oliveira"], motivos: ["nascimento", "responsavel"] };

let container;
// Espaçamento e caixas (T-00m): depois de cada teste, o que a tela montou passa pelo
// verificador de layout (nada de caixa dentro de caixa nem blocos sem espaço entre eles).
const { problemasDeLayout } = await import("./ajuda-layout.js");
afterEach(() => {
  if (container) assert.deepEqual(problemasDeLayout(container), []);
});
let registro;
const dialogo = () => document.getElementById("dialog");
const texto = (no = container) => no.textContent.replace(/\s+/g, " ").trim();
const esperar = async () => {
  for (let i = 0; i < 4; i += 1) await new Promise((r) => setTimeout(r, 0));
};
const botao = (rotulo, raiz = document) => [...raiz.querySelectorAll("button")].find((b) => texto(b) === rotulo);
const campo = (nome, raiz = container) => raiz.querySelector(`[name="${nome}"]`);
const preencher = (valores, raiz = container) => {
  for (const [nome, valor] of Object.entries(valores)) {
    const no = campo(nome, raiz);
    if (no.type === "checkbox") no.checked = valor;
    else no.value = valor;
    no.dispatchEvent(new window.Event("change", { bubbles: true }));
  }
};
const enviar = async (form = container.querySelector("form.pessoa-cadastro")) => {
  form.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
  await esperar();
};
const escolherArquivo = (entrada, nome, tamanho, type = "application/pdf") => {
  const arquivo = { name: nome, size: tamanho, type };
  Object.defineProperty(entrada, "files", { value: [arquivo], configurable: true });
  return arquivo;
};
const erroNaTela = () => container.querySelector(".error-message:not([hidden])")?.textContent || "";

function api(extra = {}) {
  const anotar = (nome, resposta) => async (...args) => {
    registro.push([nome, ...args]);
    return typeof resposta === "function" ? resposta(...args) : resposta;
  };
  return {
    listarPessoas: anotar("listarPessoas", []),
    listarProgramas: anotar("listarProgramas", PROGRAMAS),
    buscarNucleos: anotar("buscarNucleos", NUCLEOS),
    verificarDuplicidade: anotar("verificarDuplicidade", []),
    cadastrarPessoa: anotar("cadastrarPessoa", (dados) => ({ ...LARA, id: "pe-nova", nome: dados.nome })),
    registrarDocumento: anotar("registrarDocumento", {}),
    baixarDocumento: anotar("baixarDocumento", new dom.window.Blob(["%PDF-1.4"], { type: "application/pdf" })),
    registrarAutorizacao: anotar("registrarAutorizacao", {}),
    obterPessoa: anotar("obterPessoa", LARA),
    obterTrajetoria: anotar("obterTrajetoria", TRAJETORIA),
    revogarAutorizacao: anotar("revogarAutorizacao", {}),
    incluirResponsavel: anotar("incluirResponsavel", LARA),
    ...extra,
  };
}

beforeEach(() => {
  document.body.replaceChildren(document.createElement("dialog"));
  document.querySelector("dialog").id = "dialog";
  container = document.createElement("div");
  document.body.append(container);
  registro = [];
});

const chamadas = (nome) => registro.filter(([n]) => n === nome).map(([, ...args]) => args);

// --- Cliente da API -------------------------------------------------------------

test("o cliente manda programa e busca só quando informados", async () => {
  localStorage.setItem("mdca.sessao", JSON.stringify({ token: "sessao-de-teste", expira_em: "2999-01-01T00:00:00Z", usuario: { id: "ana", nome: "Ana Martins", papeis: [] } }));
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    return new Response("[]", { status: 200 });
  };
  await listarPessoas();
  await listarPessoas({ programaId: "p 1", busca: " lara " });

  assert.match(urls[0], /\/gestao\/pessoas$/);
  assert.match(urls[1], /\/gestao\/pessoas\?programa_id=p\+1&busca=lara$/);
});

test("erro com detail em objeto guarda a mensagem e os dados (ex.: duplicidade)", async () => {
  localStorage.setItem("mdca.sessao", JSON.stringify({ token: "sessao-de-teste", expira_em: "2999-01-01T00:00:00Z", usuario: { id: "ana", nome: "Ana Martins", papeis: [] } }));
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ detail: { codigo: "possivel_duplicidade", mensagem: "Possível duplicidade.", candidatos: [DUPLICADO] } }), { status: 409 });

  const erro = await requisitar("/gestao/pessoas", { metodo: "POST", dados: {} }).catch((e) => e);

  assert.equal(erro.status, 409);
  assert.equal(erro.detalhe, "Possível duplicidade.");
  assert.equal(erro.dados.candidatos[0].id, "pe-lara");
});

// --- Regras de apoio -------------------------------------------------------------

test("idade em anos completos e regra do responsável legal", () => {
  assert.equal(idade("2008-11-10", HOJE), 17);
  assert.equal(idade("2008-11-09", HOJE), 18);
  assert.equal(precisaDeResponsavelLegal("2013-05-12", [], HOJE), true);
  assert.equal(precisaDeResponsavelLegal("2013-05-12", [{ responsavel_legal: false }], HOJE), true);
  assert.equal(precisaDeResponsavelLegal("2013-05-12", [{ responsavel_legal: true }], HOJE), false);
  assert.equal(precisaDeResponsavelLegal("1990-01-01", [], HOJE), false);
});

// --- Lista (§7.6) -----------------------------------------------------------------

const resumo = (extra = {}) => {
  const { idade: _idade, ...semIdade } = { ...LARA, responsaveis: ["Marina Oliveira"], ...extra };
  return semIdade;
};

test("test_busca_sem_botao: a busca vai à API enquanto se digita (300 ms), sem botão nem seletor de programa", async () => {
  await mostrarPessoas(container, { hoje: HOJE, ...api() });
  await esperar();

  assert.equal(botao("Buscar"), undefined);
  assert.equal(campo("programa"), null);
  assert.equal(container.querySelector("select"), null);
  assert.deepEqual(chamadas("listarProgramas"), []);
  assert.deepEqual(chamadas("listarPessoas"), [[{ busca: "" }]]);
  assert.equal(campo("busca").type, "search");

  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    for (const valor of ["la", "lara"]) {
      campo("busca").value = valor;
      campo("busca").dispatchEvent(new window.Event("input", { bubbles: true }));
    }
    mock.timers.tick(299);
    assert.equal(chamadas("listarPessoas").length, 1);
    mock.timers.tick(1);
    assert.deepEqual(chamadas("listarPessoas"), [[{ busca: "" }], [{ busca: "lara" }]]);
  } finally {
    mock.timers.reset();
  }
  await esperar();
  assert.match(texto(), /Nenhuma pessoa encontrada/);
});

test("test_cabecalhos_da_lista: Pessoa (com a idade embaixo), Programa e Responsável", async () => {
  await mostrarPessoas(container, { hoje: HOJE, ...api({ listarPessoas: async () => [resumo()] }) });
  await esperar();

  assert.deepEqual([...container.querySelectorAll("thead th")].map((th) => texto(th)), ["Pessoa", "Programa", "Responsável"]);
  const [pessoa, programa, responsavel] = container.querySelectorAll("tbody tr td");
  assert.equal(pessoa.querySelector("a").getAttribute("href"), "#/pessoas/pe-lara");
  assert.equal(texto(pessoa.querySelector("a")), "Lara Oliveira");
  assert.equal(texto(pessoa.querySelector("small")), "13 anos");
  assert.equal(texto(programa), "Semear");
  assert.equal(texto(responsavel), "Marina Oliveira");
});

test("test_chip_so_sem_autorizacao: o aviso só aparece quando falta a autorização de imagem", async () => {
  const pessoas = [
    resumo(),
    resumo({ id: "pe-bruno", nome: "Bruno Lima", responsaveis: ["João Lima"], autorizacao_imagem: "vencida" }),
    resumo({ id: "pe-caio", nome: "Caio Ferreira", responsaveis: [], autorizacao_imagem: "sem_autorizacao" }),
  ];
  await mostrarPessoas(container, { hoje: HOJE, ...api({ listarPessoas: async () => pessoas }) });
  await esperar();

  const linhas = [...container.querySelectorAll("tbody tr")];
  assert.doesNotMatch(texto(linhas[0]), /autorização/i);
  assert.equal(texto(linhas[1].cells[2]), "João Lima Sem autorização de imagem");
  assert.equal(texto(linhas[2].cells[2]), "Sem responsável informado Sem autorização de imagem");
  assert.equal(container.querySelectorAll(".badge").length, 2);
});

// --- Cadastro em uma página (§7.6) --------------------------------------------------

async function abrirCadastro(extra = {}, opcoes = {}) {
  const concluidos = [];
  await mostrarCadastroDePessoa(container, { hoje: HOJE, aoConcluir: (...args) => concluidos.push(args), ...opcoes, ...api(extra) });
  await esperar();
  return concluidos;
}

const adulto = (valores = {}) => preencher({ nome: "Pedro Souza", data_nascimento: "1990-04-02", programa_id: "p-1", nucleo_nome: "Souza", ...valores });

test("validarCadastro soma as regras das antigas etapas", () => {
  const ok = { ...novoRascunho("p-1", HOJE), nome: "Pedro", data_nascimento: "1990-04-02", nucleo_nome: "Souza" };
  assert.equal(validarCadastro(ok, HOJE), "");
  assert.equal(validarCadastro({ ...ok, nome: " " }, HOJE), "Informe o nome completo.");
  assert.equal(validarCadastro({ ...ok, data_nascimento: "" }, HOJE), "Informe a data de nascimento.");
  assert.equal(validarCadastro({ ...ok, data_nascimento: "2027-01-01" }, HOJE), "A data de nascimento não pode estar no futuro.");
  assert.equal(validarCadastro({ ...ok, programa_id: "" }, HOJE), "Escolha o programa.");
  assert.equal(validarCadastro({ ...ok, nucleo_nome: "" }, HOJE), "Informe a família.");
  assert.equal(validarCadastro({ ...ok, responsaveis: [{ nome: " ", parentesco: "Mãe", telefone: "", responsavel_legal: true }] }, HOJE), "Informe o nome de cada responsável (ou remova a linha vazia).");
  assert.equal(validarCadastro({ ...ok, data_nascimento: "2013-05-12" }, HOJE), "Pessoa com menos de 18 anos precisa de ao menos um responsável legal.");
  assert.equal(validarCadastro({ ...ok, autorizacao: { registrar: true, valida_de: HOJE, valida_ate: "" } }, HOJE), "Informe até quando a autorização de imagem vale.");
  assert.equal(validarCadastro({ ...ok, autorizacao: { registrar: true, valida_de: HOJE, valida_ate: "2026-01-01" } }, HOJE), "O fim da autorização não pode ser anterior ao início.");
});

test("test_cadastro_uma_pagina: três partes numa página e o destaque Salvar cadastro grava tudo", async () => {
  const concluidos = await abrirCadastro();

  assert.deepEqual([...container.querySelectorAll("form.pessoa-cadastro h3")].map((h) => texto(h)), [
    "Dados pessoais",
    "Família",
    "Documentos e autorização de imagem (pode completar depois)",
  ]);
  assert.equal(container.querySelector(".stepper"), null);
  assert.equal(botao("Continuar"), undefined);
  assert.deepEqual([...container.querySelectorAll(".btn.primary")].map((b) => texto(b)), ["Salvar cadastro"]);

  adulto({ telefone: "51 98888-1111" });
  preencher({ documento_tipo: "CPF" });
  const cpf = escolherArquivo(campo("documento_arquivo"), "cpf.pdf", 2048);
  botao("Adicionar documento").click();
  preencher({ autorizacao_registrar: true, autorizacao_de: "2026-11-09", autorizacao_ate: "2027-11-08" });
  await enviar();

  assert.deepEqual(chamadas("verificarDuplicidade"), [[{ programa_id: "p-1", nome: "Pedro Souza", data_nascimento: "1990-04-02", responsaveis: [] }]]);
  assert.deepEqual(chamadas("cadastrarPessoa"), [
    [
      {
        programa_id: "p-1",
        nome: "Pedro Souza",
        data_nascimento: "1990-04-02",
        responsaveis: [],
        nucleo_familiar_id: null,
        nucleo_familiar_nome: "Souza",
        telefone: "51 98888-1111",
        observacao: null,
        confirmar_duplicidade: false,
      },
    ],
  ]);
  // O arquivo escolhido vai junto, para o armazenamento (T-88).
  assert.deepEqual(chamadas("registrarDocumento"), [["pe-nova", { tipo: "CPF", arquivo: cpf }]]);
  assert.deepEqual(chamadas("registrarAutorizacao"), [["pe-nova", { tipo: "uso_de_imagem", valida_de: "2026-11-09", valida_ate: "2027-11-08" }]]);
  assert.equal(concluidos[0][0].id, "pe-nova");
  assert.deepEqual(concluidos[0][1], []);
});

test("a família nova sugere o sobrenome digitado no nome", async () => {
  await abrirCadastro();
  preencher({ nome: "Pedro Souza" });
  assert.equal(campo("nucleo_nome").value, "Souza");

  preencher({ nucleo_nome: "Silva", nome: "Pedro Souza Lima" });
  assert.equal(campo("nucleo_nome").value, "Silva");
});

test("test_duplicidade_pede_confirmacao_ao_salvar: semelhantes aparecem num aviso e só 'É outra pessoa' libera o envio", async () => {
  const concluidos = await abrirCadastro({ verificarDuplicidade: async () => [DUPLICADO] });
  preencher({ nome: "Lara Oliveira", data_nascimento: "2013-05-12", programa_id: "p-1", nucleo_id: "f-oliveira", responsavel_nome: "Marina Oliveira", responsavel_legal: true });
  await enviar();

  const alerta = container.querySelector(".pessoa-duplicados");
  assert.match(texto(alerta), /Possível duplicidade/);
  assert.match(texto(alerta), /Lara Oliveira · nascimento 12\/05\/2013 · Semear · responsáveis: Marina Oliveira \(mesma data de nascimento e mesmo responsável\)/);
  assert.ok(botao("É outra pessoa", alerta));
  assert.equal(chamadas("cadastrarPessoa").length, 0);

  // Salvar de novo sem a confirmação não envia.
  await enviar();
  assert.equal(chamadas("cadastrarPessoa").length, 0);
  assert.match(erroNaTela(), /Confira os cadastros semelhantes/);

  botao("É outra pessoa").click();
  await esperar();

  assert.equal(chamadas("cadastrarPessoa").length, 1);
  assert.equal(chamadas("cadastrarPessoa")[0][0].confirmar_duplicidade, true);
  assert.equal(chamadas("cadastrarPessoa")[0][0].nucleo_familiar_id, "f-oliveira");
  assert.equal(concluidos.length, 1);
});

test("dados mudaram depois do aviso: confere de novo antes de salvar", async () => {
  const respostas = [[DUPLICADO], []];
  const consultas = [];
  await abrirCadastro({ verificarDuplicidade: async (dados) => (consultas.push(dados), respostas.shift()) });
  adulto({ nome: "Lara Oliveira" });
  await enviar();
  assert.ok(container.querySelector(".pessoa-duplicados:not([hidden])"));

  preencher({ nome: "Lara Souza" });
  await enviar();

  assert.deepEqual(consultas.map((c) => c.nome), ["Lara Oliveira", "Lara Souza"]);
  assert.equal(chamadas("cadastrarPessoa").length, 1);
  assert.equal(chamadas("cadastrarPessoa")[0][0].confirmar_duplicidade, false);
});

test("semelhante cadastrado entre a conferência e o envio (409) volta a pedir 'É outra pessoa'", async () => {
  let tentativas = 0;
  const conflito = new ErroApi(ERROS.FALHA, 409, "Possível duplicidade: confira os cadastros semelhantes antes de concluir.", {
    codigo: "possivel_duplicidade",
    candidatos: [DUPLICADO],
  });
  const concluidos = await abrirCadastro({
    cadastrarPessoa: async (dados) => {
      tentativas += 1;
      if (tentativas === 1) throw conflito;
      return { ...LARA, id: "pe-nova", confirmou: dados.confirmar_duplicidade };
    },
  });
  adulto();
  await enviar();

  assert.match(erroNaTela(), /Possível duplicidade: confira/);
  assert.match(texto(container.querySelector(".pessoa-duplicados")), /Lara Oliveira/);
  assert.equal(concluidos.length, 0);

  botao("É outra pessoa").click();
  await esperar();
  assert.equal(concluidos[0][0].confirmou, true);
});

test("test_menor_sem_responsavel_bloqueia: menor sem responsável legal não é enviado", async () => {
  const concluidos = await abrirCadastro();
  const avisoDoMenor = () => texto(container.querySelector(".pessoa-responsaveis").parentElement.querySelector(".info-box.amber:not([hidden])") || document.createElement("p"));
  assert.equal(avisoDoMenor(), "");
  preencher({ nome: "Lara Oliveira", data_nascimento: "2013-05-12", programa_id: "p-1" });
  assert.equal(avisoDoMenor(), "Menor de 18 anos: marque ao menos um responsável legal.");

  preencher({ nucleo_id: "f-oliveira", responsavel_nome: "Marina Oliveira", responsavel_legal: false });
  await enviar();

  assert.equal(erroNaTela(), "Pessoa com menos de 18 anos precisa de ao menos um responsável legal.");
  assert.equal(chamadas("verificarDuplicidade").length, 0);
  assert.equal(chamadas("cadastrarPessoa").length, 0);

  preencher({ responsavel_legal: true });
  await enviar();
  assert.equal(chamadas("cadastrarPessoa").length, 1);
  assert.equal(concluidos.length, 1);
});

test("se a API recusar por falta de responsável legal, o cadastro não é concluído e o botão volta", async () => {
  const recusa = new ErroApi(ERROS.FALHA, 400, "Informe ao menos um responsável legal para uma pessoa menor de idade.");
  const concluidos = await abrirCadastro({ cadastrarPessoa: async () => Promise.reject(recusa) });
  adulto();
  await enviar();

  assert.match(erroNaTela(), /Informe ao menos um responsável legal/);
  assert.equal(concluidos.length, 0);
  assert.equal(botao("Salvar cadastro").disabled, false);
});

test("falha ao conferir semelhantes não envia e avisa", async () => {
  const concluidos = await abrirCadastro({ verificarDuplicidade: async () => Promise.reject(new ErroApi(ERROS.FALHA, 500, "Fora do ar.")) });
  adulto();
  await enviar();

  assert.match(erroNaTela(), /Não foi possível conferir os cadastros semelhantes: Fora do ar\./);
  assert.equal(chamadas("cadastrarPessoa").length, 0);
  assert.equal(concluidos.length, 0);
});

test("o que falhar depois de criar a pessoa vai como pendência", async () => {
  const concluidos = await abrirCadastro({ registrarAutorizacao: async () => Promise.reject(new ErroApi(ERROS.FALHA, 400, "Data inválida.")) });
  adulto();
  preencher({ autorizacao_registrar: true, autorizacao_ate: "2027-01-01" });
  await enviar();

  assert.deepEqual(concluidos[0][1], ["autorização de imagem (Data inválida.)"]);
});

// --- Perfil sem abas (§7.6) ---------------------------------------------------------

const titulos = (raiz) => [...raiz.querySelectorAll("h2")].map((h) => texto(h));

test("test_perfil_sem_abas_tres_blocos_a_direita: Trajetória à esquerda; Família, Uso de imagem e Documentos à direita", async () => {
  await mostrarPessoa(container, "pe-lara", { hoje: HOJE, ...api() });

  assert.deepEqual(chamadas("obterTrajetoria"), [["pe-lara"]]);
  assert.equal(container.querySelector(".tabs, .tab"), null);
  assert.equal(texto(container.querySelector("h1")), "Lara Oliveira");
  assert.equal(texto(container.querySelector(".pessoa__resumo")), "13 anos · Semear · Família Oliveira · Ativa");

  const [esquerda, direita] = container.querySelector(".detail-grid").children;
  assert.deepEqual(titulos(esquerda), ["Trajetória"]);
  assert.deepEqual(titulos(direita), ["Família", "Uso de imagem", "Documentos"]);

  const itens = [...esquerda.querySelectorAll(".timeline-item")].map((i) => texto(i));
  assert.deepEqual(itens, ["02/03/2026Documento registrado: Certidão de nascimentocertidao.pdf", "01/03/2026Cadastro no programa SemearFamília Oliveira."]);
  assert.match(texto(direita), /Marina Oliveira · Mãe.*Responsável legal.*51 99999-0000/);
  assert.match(texto(direita), /Uso externo de imagem permitido.*01\/01\/2026 a 31\/12\/2026.*Autorização vigente/);
  assert.match(texto(direita), /Certidão de nascimento · certidao\.pdf.*Registrado em 02\/03\/2026/);
  // Consulta: nenhum destaque.
  assert.equal(container.querySelector(".btn.primary"), null);
});

test("endereços antigos das abas abrem o mesmo perfil", async () => {
  await mostrarPessoa(container, "pe-lara", { aba: "documentos", hoje: HOJE, ...api() });
  assert.deepEqual(titulos(container.querySelector(".detail-grid").children[1]), ["Família", "Uso de imagem", "Documentos"]);
  assert.deepEqual(titulos(container.querySelector(".detail-grid").children[0]), ["Trajetória"]);
});

test("trajetória vazia mostra o estado vazio", async () => {
  await mostrarPessoa(container, "pe-lara", { ...api({ obterTrajetoria: async () => [] }) });

  assert.match(texto(), /A trajetória começa aqui/);
});

test("test_menu_mais_so_para_quem_cadastra: ⋯ com as edições; Revogar na linha da autorização vigente", async () => {
  await mostrarPessoa(container, "pe-lara", { hoje: HOJE, ...api() });
  assert.equal(container.querySelector(".menu-mais"), null);
  for (const rotulo of ["Incluir responsável", "Nova autorização", "Registrar documento", "Revogar"]) assert.equal(botao(rotulo), undefined);
  assert.equal(botao("Baixar").disabled, false); // baixar continua para quem vê o cadastro

  await mostrarPessoa(container, "pe-lara", { podeCadastrar: true, hoje: HOJE, ...api() });
  const menu = container.querySelector(".pessoa__topo .menu-mais");
  assert.ok(menu);
  assert.deepEqual([...menu.querySelectorAll(".menu-mais__item")].map((b) => texto(b)), ["Incluir responsável", "Nova autorização", "Registrar documento"]);
  assert.equal(menu.querySelector(".menu-mais__lista").hidden, true);
  menu.querySelector('[aria-label="Mais ações"]').click();
  assert.equal(menu.querySelector(".menu-mais__lista").hidden, false);

  const revogar = botao("Revogar");
  assert.ok(revogar.closest("tr"));
  assert.match(texto(revogar.closest("tr")), /01\/01\/2026 a 31\/12\/2026/);
  assert.equal(container.querySelector(".btn.primary"), null);
});

test("Incluir responsável, pelo ⋯, envia pela API", async () => {
  const avisos = [];
  await mostrarPessoa(container, "pe-lara", { podeCadastrar: true, avisar: (m) => avisos.push(m), ...api() });
  botao("Incluir responsável").click();
  preencher({ nome: "José Oliveira", parentesco: "Avô" }, dialogo());
  await enviar(dialogo().querySelector("form"));

  assert.deepEqual(chamadas("incluirResponsavel"), [["pe-lara", { nome: "José Oliveira", parentesco: "Avô", telefone: null, responsavel_legal: false }]]);
  assert.deepEqual(avisos, ["Responsável incluído."]);
});

test("Nova autorização, pelo ⋯, registra o período", async () => {
  await mostrarPessoa(container, "pe-lara", { podeCadastrar: true, hoje: HOJE, ...api() });
  botao("Nova autorização").click();
  preencher({ valida_ate: "2027-11-08" }, dialogo());
  await enviar(dialogo().querySelector("form"));

  assert.deepEqual(chamadas("registrarAutorizacao"), [["pe-lara", { tipo: "uso_de_imagem", valida_de: HOJE, valida_ate: "2027-11-08" }]]);
});

test("Revogar a autorização vigente", async () => {
  const avisos = [];
  await mostrarPessoa(container, "pe-lara", { podeCadastrar: true, avisar: (m) => avisos.push(m), ...api() });

  botao("Revogar").click();
  await enviar(dialogo().querySelector("form"));

  assert.deepEqual(chamadas("revogarAutorizacao"), [["pe-lara", "au-1"]]);
  assert.deepEqual(avisos, ["Autorização revogada."]);
});

test("documento com arquivo tem Baixar, que busca o arquivo pela API; o antigo, sem arquivo, não", async () => {
  const criados = [];
  globalThis.URL.createObjectURL = (blob) => (criados.push(blob), "blob:teste");
  globalThis.URL.revokeObjectURL = () => {};
  await mostrarPessoa(container, "pe-lara", { podeCadastrar: true, ...api() });

  assert.match(texto(), /RG · rg\.pdf.*Sem arquivo \(registro antigo\)/);
  assert.equal([...container.querySelectorAll("button")].filter((b) => texto(b) === "Baixar").length, 1);

  botao("Baixar").click();
  await esperar();

  assert.deepEqual(chamadas("baixarDocumento"), [["pe-lara", "d-1"]]);
  assert.equal(criados.length, 1);
});

test("registrar documento envia o arquivo e recusa tipo ou tamanho fora do permitido", async () => {
  await mostrarPessoa(container, "pe-lara", { podeCadastrar: true, ...api() });
  botao("Registrar documento").click();
  const form = dialogo().querySelector("form");
  form.querySelector('[name="tipo"]').value = "CPF";

  escolherArquivo(form.querySelector('[name="arquivo"]'), "programa.exe", 100, "application/x-msdownload");
  await enviar(form);
  assert.match(texto(dialogo()), /programa\.exe: envie foto \(JPG, PNG, WEBP, HEIC\) ou PDF\./);

  escolherArquivo(form.querySelector('[name="arquivo"]'), "grande.pdf", 6 * 1024 * 1024);
  await enviar(form);
  assert.match(texto(dialogo()), /grande\.pdf: maior que 5 MB\./);
  assert.deepEqual(chamadas("registrarDocumento"), []);

  const cpf = escolherArquivo(form.querySelector('[name="arquivo"]'), "cpf.pdf", 2048);
  await enviar(form);
  assert.deepEqual(chamadas("registrarDocumento"), [["pe-lara", { tipo: "CPF", arquivo: cpf }]]);
});

test("sem autorização vigente, o uso externo aparece bloqueado e não há Revogar", async () => {
  const vencida = { ...LARA, autorizacao_imagem: "vencida", autorizacoes: [{ ...LARA.autorizacoes[0], valida_ate: "2026-01-31", situacao: "vencida" }] };
  await mostrarPessoa(container, "pe-lara", { podeCadastrar: true, ...api({ obterPessoa: async () => vencida }) });

  assert.match(texto(), /Uso externo de imagem bloqueado/);
  assert.equal(botao("Revogar"), undefined);
});

test("na trajetória, a falta leva ao encontro com a chamada (T-89)", async () => {
  const { linhaDoTempo } = await import("../telas/pessoas.js");
  const linha = linhaDoTempo([
    { data: "2026-10-05T03:00:00Z", tipo: "frequencia", titulo: "Falta na turma Oficina de arte", descricao: "Ausente no encontro.", programa_id: "p-1", atividade_id: "a-1" },
    { data: "2026-03-01T10:00:00Z", tipo: "cadastro", titulo: "Cadastro no programa Semear", descricao: "Família Oliveira.", programa_id: null, atividade_id: null },
  ]);

  const [falta, cadastro] = linha.querySelectorAll(".timeline-item");
  assert.equal(falta.querySelector("h3 a").getAttribute("href"), "#/atividades/p-1/encontro/a-1");
  assert.equal(cadastro.querySelector("h3 a"), null);
});

test("na trajetória, o registro da rede leva ao registro só quando a API manda o id (T-67)", async () => {
  const { linhaDoTempo } = await import("../telas/pessoas.js");
  const linha = linhaDoTempo([
    { data: "2026-11-03T03:00:00Z", tipo: "rede", titulo: "Encaminhamento à rede de proteção", descricao: "Aguardando retorno.", registro_rede_id: "rr-1" },
    { data: "2026-11-02T03:00:00Z", tipo: "rede", titulo: "Registro da rede de proteção", descricao: "Acompanhamento registrado pela equipe técnica.", registro_rede_id: null },
  ]);

  const [comAcesso, semAcesso] = linha.querySelectorAll(".timeline-item");
  assert.equal(comAcesso.querySelector("h3 a").getAttribute("href"), "#/rede/rr-1");
  assert.equal(semAcesso.querySelector("h3 a"), null);
});


test("na trajetória, o atendimento leva ao registro só quando a API manda o id (T-64)", async () => {
  const { linhaDoTempo } = await import("../telas/pessoas.js");
  const linha = linhaDoTempo([
    { data: "2026-11-28T03:00:00Z", tipo: "atendimento", titulo: "Atendimento psicológico", descricao: "Retorno em duas semanas.", atendimento_id: "at-1" },
    { data: "2026-11-27T03:00:00Z", tipo: "atendimento", titulo: "Registro técnico restrito", descricao: "Conteúdo disponível apenas ao profissional autorizado.", atendimento_id: null },
  ]);

  const [comAcesso, semAcesso] = linha.querySelectorAll(".timeline-item");
  assert.equal(comAcesso.querySelector("h3 a").getAttribute("href"), "#/atendimentos/at-1");
  assert.equal(semAcesso.querySelector("h3 a"), null);
});

test("o núcleo familiar aparece como Família, sem repetir a palavra", async () => {
  const { nomeDaFamilia } = await import("../telas/pessoas.js");
  assert.equal(nomeDaFamilia("Oliveira"), "Família Oliveira");
  assert.equal(nomeDaFamilia("Família Ferreira"), "Família Ferreira");
  assert.equal(nomeDaFamilia("familia costa"), "familia costa");
  assert.equal(nomeDaFamilia(""), "");
});

test("no cadastro, o campo se chama Família e a opção nova é Nova família", async () => {
  await abrirCadastro();

  assert.match(texto(container.querySelector('label[for="pessoa-nucleo"]')), /^Família/);
  assert.equal(campo("nucleo_id").options[0].textContent, "Nova família");
  assert.match(texto(container.querySelector('label[for="pessoa-nucleo-nome"]')), /Nome da nova família/);
  assert.doesNotMatch(texto(), /[Nn]úcleo/);
});
