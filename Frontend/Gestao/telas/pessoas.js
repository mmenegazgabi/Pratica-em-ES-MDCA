// Pessoas e famílias ligadas à API da T-48 (T-49 · US-03; redesign §7.6): lista com busca
// direta, cadastro numa página só e perfil da pessoa sem abas (trajetória à esquerda;
// família, uso de imagem e documentos à direita).
//
// Quem decide o acesso é a API: lista só os programas em que a pessoa usuária atua,
// e cadastro e alterações só para coordenação e serviço social do programa (e a
// administração). Os botões aparecem conforme o perfil, e uma recusa da API aparece
// na própria tela.
//
// O cadastro confere duas regras ao salvar, e a API confere de novo:
// - **possível duplicidade:** consulta a API e, se houver semelhantes, mostra a lista num
//   aviso e só envia depois da confirmação explícita "É outra pessoa";
// - **responsável legal:** menor de 18 anos sem responsável legal não é enviado.
//
// Documentos (T-88): o arquivo vai para o armazenamento privado (R2) e pode ser baixado por
// quem vê o cadastro; cada download fica na trilha de auditoria. Registros antigos, de
// antes do envio do arquivo, aparecem sem "Baixar".

import * as api from "../base/api.js";
import { ErroApi } from "../base/api.js";
import { carregarNaTela } from "../base/estados.js";
import { el, secao } from "../base/dom.js";
import { abrirFormulario, campo, hojeIso, selecao } from "../base/formulario.js";
import { validarArquivo } from "./atividades.js";
import { acoes } from "../../Shared/visual.js";

const API_PADRAO = {
  listarPessoas: api.listarPessoas,
  listarProgramas: api.listarProgramas,
  obterPessoa: api.obterPessoa,
  obterTrajetoria: api.obterTrajetoria,
  verificarDuplicidade: api.verificarDuplicidade,
  cadastrarPessoa: api.cadastrarPessoa,
  incluirResponsavel: api.incluirResponsavel,
  registrarDocumento: api.registrarDocumento,
  baixarDocumento: api.baixarDocumento,
  registrarAutorizacao: api.registrarAutorizacao,
  revogarAutorizacao: api.revogarAutorizacao,
  buscarNucleos: api.buscarNucleos,
};

export const MAIORIDADE = 18;
export const TIPOS_DE_DOCUMENTO = ["Certidão de nascimento", "Documento de identidade", "CPF", "Comprovante de residência", "Cartão de vacinação", "Outro"];

const IMAGEM = {
  vigente: ["Autorização vigente", "green"],
  vencida: ["Autorização vencida", "amber"],
  revogada: ["Autorização revogada", "amber"],
  sem_autorizacao: ["Sem autorização", "gray"],
};
const MOTIVOS = { nascimento: "mesma data de nascimento", responsavel: "mesmo responsável" };

// --- Apoio ---------------------------------------------------------------------------

/** Como o núcleo familiar aparece na tela: "Oliveira" → "Família Oliveira", sem repetir
 * a palavra para quem já escreveu "Família …". Na API o nome segue como foi digitado. */
export function nomeDaFamilia(nome) {
  const texto = String(nome || "");
  const primeira = texto.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().split(/\s+/)[0];
  if (!texto.trim() || primeira === "familia") return texto;
  return `Família ${texto.trim()}`;
}

export const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");

/** Idade em anos completos na data `hoje` (AAAA-MM-DD). */
export function idade(nascimento, hoje = hojeIso()) {
  const [a, m, d] = nascimento.split("-").map(Number);
  const [ha, hm, hd] = hoje.split("-").map(Number);
  return ha - a - (hm < m || (hm === m && hd < d) ? 1 : 0);
}

export const precisaDeResponsavelLegal = (nascimento, responsaveis, hoje = hojeIso()) =>
  Boolean(nascimento) && idade(nascimento, hoje) < MAIORIDADE && !responsaveis.some((r) => r.responsavel_legal);

const badge = (texto, tom = "") => el("span", { class: `badge ${tom}`.trim() }, texto);
const imagem = (situacao) => badge(...(IMAGEM[situacao] || IMAGEM.sem_autorizacao));
const vazio = (titulo, texto) => el("div", { class: "empty" }, el("h2", {}, titulo), el("p", {}, texto));
const aviso = (texto, tom = "") => el("div", { class: `info-box ${tom}`.trim() }, el("span", {}, texto));
const motivoDoErro = (erro) => (erro instanceof ErroApi ? erro.detalhe || erro.message : "Não foi possível salvar. Tente de novo.");

function tabela(cabecalhos, linhas) {
  return el(
    "div",
    { class: "table-wrap" },
    el("table", {}, el("thead", {}, el("tr", {}, cabecalhos.map((c) => el("th", { scope: "col" }, c)))), el("tbody", {}, linhas)),
  );
}

function detalhes(pares) {
  return el(
    "dl",
    { class: "details" },
    pares.map(([rotulo, valor]) => el("div", {}, el("dt", {}, rotulo), el("dd", {}, valor || "Não informado"))),
  );
}

const entrada = (nome, tipo = "text", valor = "", extras = {}) => {
  const no = el("input", { name: nome, type: tipo, ...extras });
  no.value = valor ?? "";
  return no;
};

// --- Lista ---------------------------------------------------------------------------

const ESPERA_DA_BUSCA = 300;

function linhaDaPessoa(p, hoje) {
  const anos = p.idade ?? (p.data_nascimento ? idade(String(p.data_nascimento).slice(0, 10), hoje) : null);
  return el(
    "tr",
    {},
    el(
      "td",
      {},
      el("a", { class: "activity-title", href: `#/pessoas/${encodeURIComponent(p.id)}` }, p.nome),
      anos === null ? null : el("small", {}, `${anos} anos`),
    ),
    el("td", {}, p.programa),
    el(
      "td",
      {},
      p.responsaveis.join(", ") || "Sem responsável informado",
      // O aviso só aparece quando falta: autorização vigente não precisa de etiqueta.
      p.autorizacao_imagem !== "vigente" ? [" ", badge("Sem autorização de imagem", "amber")] : null,
    ),
  );
}

export function tabelaDePessoas(pessoas, { filtrado = false, hoje = hojeIso() } = {}) {
  if (!pessoas.length) {
    return el(
      "section",
      { class: "card" },
      filtrado
        ? vazio("Nenhuma pessoa encontrada", "Tente outro nome.")
        : vazio("Nenhuma pessoa cadastrada", "As pessoas atendidas pelos programas em que você atua aparecem aqui."),
    );
  }
  return el("section", { class: "card" }, tabela(["Pessoa", "Programa", "Responsável"], pessoas.map((p) => linhaDaPessoa(p, hoje))));
}

/**
 * Lista com busca direta: cada mudança no campo consulta a API depois de 300 ms sem
 * digitar (sem botão "Buscar"). A API já só devolve os programas de quem consulta.
 */
export function mostrarPessoas(container, { hoje = hojeIso(), ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const resultado = el("div", {});
  const busca = entrada("busca", "search", "", { class: "filter-control", placeholder: "Buscar pelo nome", "aria-label": "Buscar pessoa pelo nome" });
  let espera = null;

  function consultar() {
    clearTimeout(espera);
    const termo = busca.value.trim();
    // Cada consulta desenha num bloco próprio: uma resposta atrasada cai num bloco que
    // já saiu da tela e não troca o resultado da busca mais nova.
    const alvo = el("div", {});
    resultado.replaceChildren(alvo);
    return carregarNaTela(alvo, () => chamadas.listarPessoas({ busca: termo }), (pessoas) => tabelaDePessoas(pessoas, { filtrado: Boolean(termo), hoje }));
  }

  busca.addEventListener("input", () => {
    clearTimeout(espera);
    espera = setTimeout(consultar, ESPERA_DA_BUSCA);
  });
  const barra = el(
    "form",
    {
      class: "toolbar pessoas-filtros",
      role: "search",
      novalidate: true,
      // Enter busca na hora; o app tem um tratador global de submit para o protótipo.
      onsubmit: (evento) => {
        evento.preventDefault();
        evento.stopPropagation();
        consultar();
      },
    },
    el("div", { class: "filters" }, busca),
  );
  container.replaceChildren(el("div", { class: "stack" }, barra, resultado));
  return consultar();
}

// --- Cadastro em uma página ----------------------------------------------------------

// Mesmos tipos e limite das evidências (T-56) e dos comprovantes do Financeiro.
const ACEITOS = "image/*,.pdf";
const AVISO_DO_ARQUIVO = "Foto (JPG, PNG, WEBP, HEIC) ou PDF, até 5 MB. O arquivo fica guardado com acesso restrito à equipe do programa.";
const MENOR_SEM_RESPONSAVEL = "Pessoa com menos de 18 anos precisa de ao menos um responsável legal.";

export function novoRascunho(programaId = "", hoje = hojeIso()) {
  return {
    nome: "",
    data_nascimento: "",
    programa_id: programaId,
    telefone: "",
    observacao: "",
    nucleo_id: "",
    nucleo_nome: "",
    responsaveis: [],
    documentos: [],
    autorizacao: { registrar: false, valida_de: hoje, valida_ate: "" },
    duplicados: null,
    confirmou: false,
  };
}

/** Corpo do POST /gestao/pessoas (e, sem os extras, do POST de duplicidades). */
export function corpoDoCadastro(r) {
  const responsaveis = r.responsaveis.map((x) => ({
    nome: x.nome.trim(),
    parentesco: x.parentesco.trim() || null,
    telefone: x.telefone.trim() || null,
    responsavel_legal: x.responsavel_legal,
  }));
  return {
    programa_id: r.programa_id,
    nome: r.nome.trim(),
    data_nascimento: r.data_nascimento,
    responsaveis,
    nucleo_familiar_id: r.nucleo_id || null,
    nucleo_familiar_nome: r.nucleo_id ? null : r.nucleo_nome.trim(),
    telefone: r.telefone.trim() || null,
    observacao: r.observacao.trim() || null,
    confirmar_duplicidade: Boolean(r.duplicados?.length && r.confirmou),
  };
}

/** O que a consulta de duplicidade recebe: programa, nome, nascimento e responsáveis. */
function consultaDeDuplicidade(r) {
  const { programa_id, nome, data_nascimento, responsaveis } = corpoDoCadastro(r);
  return { programa_id, nome, data_nascimento, responsaveis };
}

/** Primeiro problema que impede salvar o cadastro (ou vazio): as regras das antigas etapas, somadas. */
export function validarCadastro(r, hoje = hojeIso()) {
  if (!r.nome.trim()) return "Informe o nome completo.";
  if (!r.data_nascimento) return "Informe a data de nascimento.";
  if (r.data_nascimento > hoje) return "A data de nascimento não pode estar no futuro.";
  if (!r.programa_id) return "Escolha o programa.";
  if (!r.nucleo_id && !r.nucleo_nome.trim()) return "Informe a família.";
  if (r.responsaveis.some((x) => !x.nome.trim())) return "Informe o nome de cada responsável (ou remova a linha vazia).";
  if (precisaDeResponsavelLegal(r.data_nascimento, r.responsaveis, hoje)) return MENOR_SEM_RESPONSAVEL;
  if (r.autorizacao.registrar) {
    if (!r.autorizacao.valida_ate) return "Informe até quando a autorização de imagem vale.";
    if (r.autorizacao.valida_de && r.autorizacao.valida_ate < r.autorizacao.valida_de) return "O fim da autorização não pode ser anterior ao início.";
  }
  return "";
}

const parte = (titulo, campos, nota = "") =>
  el("section", { class: "pessoa-cadastro__parte" }, el("h3", {}, titulo, nota ? el("span", { class: "muted" }, ` ${nota}`) : null), el("div", { class: "form-grid" }, campos));

/**
 * Cadastro numa página: Dados pessoais, Família e Documentos e autorização de imagem.
 * "Salvar cadastro" valida, confere duplicidade e só então envia. `aoConcluir(pessoa,
 * pendencias)` recebe a pessoa criada e o que não pôde ser gravado depois dela
 * (documentos, autorização), para avisar.
 */
export function mostrarCadastroDePessoa(container, { programaInicial = "", aoConcluir = () => {}, hoje = hojeIso(), ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const r = novoRascunho(programaInicial, hoje);
  // Chave da consulta que gerou `r.duplicados`: se nome, nascimento, programa ou
  // responsáveis mudarem, a conferência é refeita antes de enviar.
  let conferida = null;
  let salvando = false;

  const erro = el("div", { class: "error-message", role: "alert", hidden: true });
  function mostrarErro(texto) {
    erro.textContent = texto;
    erro.hidden = !texto;
    if (texto) erro.scrollIntoView?.({ block: "nearest" });
  }

  const salvar = el("button", { type: "submit", class: "btn primary" }, "Salvar cadastro");
  const outraPessoa = el("button", { type: "button", class: "btn btn--sec", onclick: () => { r.confirmou = true; enviar(); } }, "É outra pessoa");
  const duplicidade = el("div", { class: "info-box amber pessoa-duplicados", role: "alert", hidden: true });
  function desenharDuplicidade() {
    duplicidade.hidden = !r.duplicados?.length;
    if (duplicidade.hidden) return duplicidade.replaceChildren();
    duplicidade.replaceChildren(
      el(
        "div",
        {},
        el("strong", {}, "Possível duplicidade"),
        el("p", {}, "Já existe cadastro parecido. Confira antes de salvar:"),
        el(
          "ul",
          {},
          r.duplicados.map((d) =>
            el(
              "li",
              {},
              `${d.nome} · nascimento ${dataBr(d.data_nascimento)} · ${d.programa}`,
              d.responsaveis.length ? ` · responsáveis: ${d.responsaveis.join(", ")}` : "",
              ` (${d.motivos.map((m) => MOTIVOS[m] || m).join(" e ")})`,
            ),
          ),
        ),
        el("p", {}, "Se conferiu e trata-se de outra pessoa, confirme para salvar."),
        outraPessoa,
      ),
    );
    duplicidade.scrollIntoView?.({ block: "nearest" });
  }

  function formulario(programas, nucleos) {
    // --- Dados pessoais
    const nome = entrada("nome", "text", r.nome, { required: true, autocomplete: "off" });
    const nascimento = entrada("data_nascimento", "date", r.data_nascimento, { required: true, max: hoje });
    const programa = selecao("programa_id", programas.map((p) => [p.id, p.nome]));
    programa.value = r.programa_id;
    const telefone = entrada("telefone", "tel", r.telefone);
    const observacao = el("textarea", { name: "observacao", rows: 3 });
    observacao.value = r.observacao;

    // --- Família
    const nucleo = el(
      "select",
      { name: "nucleo_id" },
      el("option", { value: "" }, "Nova família"),
      nucleos.map((n) => el("option", { value: n.id }, nomeDaFamilia(n.nome))),
    );
    const nomeDoNucleo = entrada("nucleo_nome", "text", "");
    const campoNome = campo("pessoa-nucleo-nome", "Nome da nova família", nomeDoNucleo, { dica: "Por exemplo, o sobrenome: Oliveira." });
    const alternarNucleo = () => (campoNome.hidden = Boolean(nucleo.value));
    nucleo.addEventListener("change", alternarNucleo);
    alternarNucleo();
    // Sugere o sobrenome digitado até a pessoa escrever outro nome de família.
    let nucleoEscrito = false;
    const escreveu = () => (nucleoEscrito = Boolean(nomeDoNucleo.value.trim()));
    nomeDoNucleo.addEventListener("input", escreveu);
    nomeDoNucleo.addEventListener("change", escreveu);
    nome.addEventListener("change", () => {
      if (!nucleoEscrito) nomeDoNucleo.value = nome.value.trim().split(/\s+/).at(-1) || "";
    });

    const lista = el("div", { class: "pessoa-responsaveis wide" });
    const linhas = [];
    function linha(resp) {
      const nomeResp = entrada("responsavel_nome", "text", resp.nome, { "aria-label": "Nome do responsável" });
      const parentesco = entrada("responsavel_parentesco", "text", resp.parentesco, { "aria-label": "Parentesco", placeholder: "Parentesco" });
      const telefoneResp = entrada("responsavel_telefone", "tel", resp.telefone, { "aria-label": "Telefone do responsável", placeholder: "Telefone" });
      const legal = el("input", { type: "checkbox", name: "responsavel_legal", "aria-label": "Responsável legal" });
      legal.checked = resp.responsavel_legal;
      const item = { ler: () => ({ nome: nomeResp.value, parentesco: parentesco.value, telefone: telefoneResp.value, responsavel_legal: legal.checked }) };
      const no = el(
        "div",
        { class: "pessoa-responsavel" },
        nomeResp,
        parentesco,
        telefoneResp,
        el("label", { class: "check-row" }, legal, " Responsável legal"),
        el("button", { type: "button", class: "btn small", onclick: () => { linhas.splice(linhas.indexOf(item), 1); no.remove(); } }, "Remover"),
      );
      linhas.push(item);
      lista.append(no);
    }
    linha({ nome: "", parentesco: "", telefone: "", responsavel_legal: true });
    const adicionar = el("button", { type: "button", class: "btn small", onclick: () => linha({ nome: "", parentesco: "", telefone: "", responsavel_legal: false }) }, "+ Adicionar responsável");
    const avisoDoMenor = aviso("Menor de 18 anos: marque ao menos um responsável legal.", "amber");
    const conferirIdade = () => (avisoDoMenor.hidden = !(nascimento.value && nascimento.value <= hoje && idade(nascimento.value, hoje) < MAIORIDADE));
    nascimento.addEventListener("change", conferirIdade);
    nascimento.addEventListener("input", conferirIdade);
    conferirIdade();

    // --- Documentos e autorização de imagem
    const documentos = el("div", { class: "wide" });
    function desenharDocumentos() {
      documentos.replaceChildren(
        ...r.documentos.map((d, i) =>
          el(
            "div",
            { class: "file-item" },
            el("span", {}, `${d.tipo} · ${d.nome_arquivo}`),
            el("button", { type: "button", class: "btn small", onclick: () => { r.documentos.splice(i, 1); desenharDocumentos(); } }, "Remover"),
          ),
        ),
      );
    }
    const tipo = selecao("documento_tipo", TIPOS_DE_DOCUMENTO.map((t) => [t, t]), { vazio: "Tipo do documento" });
    const arquivo = el("input", { type: "file", name: "documento_arquivo", accept: ACEITOS, "aria-label": "Arquivo do documento" });
    const incluir = el(
      "button",
      {
        type: "button",
        class: "btn small",
        onclick: () => {
          const escolhido = arquivo.files?.[0];
          if (!tipo.value || !escolhido) return mostrarErro("Escolha o tipo e o arquivo do documento.");
          const problema = validarArquivo(escolhido);
          if (problema) return mostrarErro(problema);
          mostrarErro("");
          r.documentos.push({ tipo: tipo.value, nome_arquivo: escolhido.name, tamanho: escolhido.size, arquivo: escolhido });
          arquivo.value = "";
          tipo.value = "";
          desenharDocumentos();
        },
      },
      "Adicionar documento",
    );
    const registrar = el("input", { type: "checkbox", name: "autorizacao_registrar" });
    const de = entrada("autorizacao_de", "date", r.autorizacao.valida_de);
    const ate = entrada("autorizacao_ate", "date", r.autorizacao.valida_ate);
    const datas = el("div", { class: "form-grid wide" }, campo("pessoa-autorizacao-de", "Válida a partir de", de), campo("pessoa-autorizacao-ate", "Válida até", ate));
    const alternarDatas = () => (datas.hidden = !registrar.checked);
    registrar.addEventListener("change", alternarDatas);
    alternarDatas();

    function ler() {
      Object.assign(r, {
        nome: nome.value,
        data_nascimento: nascimento.value,
        programa_id: programa.value,
        telefone: telefone.value,
        observacao: observacao.value,
        nucleo_id: nucleo.value,
        nucleo_nome: nucleo.value ? "" : nomeDoNucleo.value,
        // Linhas totalmente vazias são ignoradas; meio preenchidas a validação recusa.
        responsaveis: linhas.map((l) => l.ler()).filter((x) => x.nome.trim() || x.parentesco.trim() || x.telefone.trim()),
        autorizacao: { registrar: registrar.checked, valida_de: de.value, valida_ate: ate.value },
      });
    }

    const partes = [
      parte("Dados pessoais", [
        campo("pessoa-nome", "Nome completo", nome, { largo: true }),
        campo("pessoa-nascimento", "Data de nascimento", nascimento),
        campo("pessoa-programa", "Programa", programa),
        campo("pessoa-telefone", "Telefone de contato", telefone),
        campo("pessoa-observacao", "Observação cadastral", observacao, { largo: true }),
      ]),
      parte("Família", [
        campo("pessoa-nucleo", "Família", nucleo, { dica: nucleos.length ? "Irmãos ficam na mesma família: escolha uma já cadastrada ou crie uma nova." : "" }),
        campoNome,
        el("div", { class: "field wide" }, el("span", { class: "field-label" }, "Responsáveis"), avisoDoMenor, lista, adicionar),
      ]),
      parte(
        "Documentos e autorização de imagem",
        [
          el("div", { class: "field wide" }, el("span", { class: "field-label" }, "Documentos"), aviso(AVISO_DO_ARQUIVO), documentos, el("div", { class: "pessoa-documento" }, tipo, arquivo, incluir)),
          el("label", { class: "check-row wide" }, registrar, " Registrar autorização de uso de imagem"),
          datas,
        ],
        "(pode completar depois)",
      ),
    ];
    return { ler, partes };
  }

  let ler = () => {};

  async function enviar() {
    if (salvando) return;
    ler();
    const problema = validarCadastro(r, hoje);
    if (problema) return mostrarErro(problema);
    salvando = true;
    salvar.disabled = true;
    outraPessoa.disabled = true;
    try {
      await conferirESalvar();
    } finally {
      salvando = false;
      salvar.disabled = false;
      outraPessoa.disabled = false;
    }
  }

  async function conferirESalvar() {
    const consulta = consultaDeDuplicidade(r);
    const chave = JSON.stringify(consulta);
    if (chave !== conferida) {
      r.duplicados = null;
      r.confirmou = false;
      desenharDuplicidade();
      try {
        r.duplicados = await chamadas.verificarDuplicidade(consulta);
      } catch (e) {
        return mostrarErro(`Não foi possível conferir os cadastros semelhantes: ${motivoDoErro(e)}`);
      }
      conferida = chave;
      desenharDuplicidade();
      if (r.duplicados.length) return mostrarErro("");
    }
    if (r.duplicados.length && !r.confirmou) return mostrarErro('Confira os cadastros semelhantes. Se for outra pessoa, use "É outra pessoa".');
    mostrarErro("");

    let pessoa;
    try {
      pessoa = await chamadas.cadastrarPessoa(corpoDoCadastro(r));
    } catch (e) {
      // Alguém cadastrou um semelhante entre a conferência e o envio: a API devolve a lista.
      if (e instanceof ErroApi && e.dados?.codigo === "possivel_duplicidade") {
        r.duplicados = e.dados.candidatos || [];
        r.confirmou = false;
        desenharDuplicidade();
      }
      return mostrarErro(motivoDoErro(e));
    }
    const pendencias = [];
    for (const documento of r.documentos) {
      try {
        await chamadas.registrarDocumento(pessoa.id, { tipo: documento.tipo, arquivo: documento.arquivo });
      } catch (e) {
        pendencias.push(`documento ${documento.tipo} (${motivoDoErro(e)})`);
      }
    }
    if (r.autorizacao.registrar) {
      try {
        await chamadas.registrarAutorizacao(pessoa.id, { tipo: "uso_de_imagem", valida_de: r.autorizacao.valida_de || null, valida_ate: r.autorizacao.valida_ate });
      } catch (e) {
        pendencias.push(`autorização de imagem (${motivoDoErro(e)})`);
      }
    }
    aoConcluir(pessoa, pendencias);
  }

  function desenhar(programas, nucleos) {
    const form = formulario(programas, nucleos);
    ler = form.ler;
    const pagina = el(
      "section",
      { class: "card form-card" },
      el(
        "form",
        {
          class: "pessoa-cadastro",
          novalidate: true,
          onsubmit: (evento) => {
            evento.preventDefault();
            // O app tem um tratador global de submit para os formulários do protótipo.
            evento.stopPropagation();
            return enviar();
          },
        },
        el("div", { class: "form-body" }, ...form.partes, duplicidade, erro),
        el("div", { class: "form-actions" }, el("a", { class: "btn btn--sec", href: "#/pessoas" }, "Cancelar"), salvar),
      ),
    );
    queueMicrotask(() => pagina.querySelector("input, select, textarea")?.focus());
    return pagina;
  }

  return carregarNaTela(
    container,
    () => Promise.all([chamadas.listarProgramas(), chamadas.buscarNucleos().catch(() => [])]),
    ([programas, nucleos]) => {
      if (!r.programa_id && programas.length === 1) r.programa_id = programas[0].id;
      return desenhar(programas, nucleos);
    },
  );
}

// --- Perfil da pessoa ----------------------------------------------------------------

function linkDoEvento(e) {
  if (e.atividade_id && e.programa_id) {
    return el("a", { href: `#/atividades/${encodeURIComponent(e.programa_id)}/encontro/${encodeURIComponent(e.atividade_id)}` }, e.titulo);
  }
  if (e.registro_rede_id) return el("a", { href: `#/rede/${encodeURIComponent(e.registro_rede_id)}` }, e.titulo);
  if (e.atendimento_id) return el("a", { href: `#/atendimentos/${encodeURIComponent(e.atendimento_id)}` }, e.titulo);
  return e.titulo;
}

export function linhaDoTempo(eventos) {
  if (!eventos.length) return vazio("A trajetória começa aqui.", "Nenhum registro ainda.");
  return el(
    "div",
    { class: "timeline" },
    eventos.map((e) =>
      el(
        "div",
        { class: `timeline-item timeline-item--${e.tipo}` },
        el("small", {}, dataBr(e.data)),
        // Faltas (T-89) levam ao encontro, com a chamada completa; registros da rede de
        // proteção (T-67) e atendimentos (T-64) levam ao registro, só para quem pode
        // abri-lo (a API manda o id).
        el("h3", {}, linkDoEvento(e)),
        el("p", {}, e.descricao),
      ),
    ),
  );
}

const situacaoDaPessoa = (situacao) => (situacao === "ativo" ? "Ativa" : String(situacao || "").replace(/^./, (c) => c.toUpperCase()));
const nada = (texto) => el("p", { class: "muted" }, texto);

/**
 * Perfil da pessoa, sem abas: Trajetória à esquerda; Família, Uso de imagem e Documentos
 * à direita. Quem cadastra (`podeCadastrar`) tem as edições no menu "⋯" e o "Revogar" na
 * linha da autorização vigente. Os endereços antigos das abas abrem esta mesma página.
 */
export function mostrarPessoa(container, pessoaId, { podeCadastrar = false, avisar = () => {}, hoje = hojeIso(), ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const recarregar = () => mostrarPessoa(container, pessoaId, { podeCadastrar, avisar, hoje, ...substitutos });
  const concluir = (mensagem) => {
    avisar(mensagem);
    return recarregar();
  };

  function incluirResponsavel() {
    const nome = entrada("nome", "text", "", { required: true });
    const parentesco = entrada("parentesco");
    const telefone = entrada("telefone", "tel");
    const legal = el("input", { type: "checkbox", name: "responsavel_legal" });
    abrirFormulario({
      titulo: "Incluir responsável",
      campos: [
        campo("resp-nome", "Nome", nome, { largo: true }),
        campo("resp-parentesco", "Parentesco", parentesco),
        campo("resp-telefone", "Telefone", telefone),
        el("label", { class: "check-row wide" }, legal, " Responsável legal"),
      ],
      validar: () => (nome.value.trim() ? "" : "Informe o nome do responsável."),
      enviar: () => chamadas.incluirResponsavel(pessoaId, { nome: nome.value.trim(), parentesco: parentesco.value.trim() || null, telefone: telefone.value.trim() || null, responsavel_legal: legal.checked }),
      aoConcluir: () => concluir("Responsável incluído."),
    });
  }

  /** Baixa o arquivo com o token (um link simples não levaria a identificação). */
  async function baixar(d, botao) {
    botao.disabled = true;
    try {
      const arquivo = await chamadas.baixarDocumento(pessoaId, d.id);
      const endereco = URL.createObjectURL(arquivo);
      const link = el("a", { href: endereco, download: d.nome_arquivo, hidden: true });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(endereco), 60000);
    } catch (e) {
      avisar(motivoDoErro(e));
    } finally {
      botao.disabled = false;
    }
  }

  function linhaDoDocumento(d) {
    return el(
      "div",
      { class: "file-item" },
      el("span", {}, `${d.tipo} · ${d.nome_arquivo}`, el("small", {}, `Registrado em ${dataBr(d.criado_em)}`)),
      d.tem_arquivo
        ? el("button", { type: "button", class: "btn small", onclick: (ev) => baixar(d, ev.currentTarget) }, "Baixar")
        : el("small", {}, "Sem arquivo (registro antigo)"),
    );
  }

  function registrarDocumento() {
    const tipo = selecao("tipo", TIPOS_DE_DOCUMENTO.map((t) => [t, t]));
    const arquivo = el("input", { type: "file", name: "arquivo", accept: ACEITOS });
    abrirFormulario({
      titulo: "Registrar documento",
      aviso: aviso(AVISO_DO_ARQUIVO),
      campos: [campo("doc-tipo", "Tipo", tipo), campo("doc-arquivo", "Arquivo", arquivo)],
      validar: () => (!tipo.value ? "Escolha o tipo do documento." : !arquivo.files?.[0] ? "Escolha o arquivo." : validarArquivo(arquivo.files[0])),
      enviar: () => chamadas.registrarDocumento(pessoaId, { tipo: tipo.value, arquivo: arquivo.files[0] }),
      aoConcluir: () => concluir("Documento registrado."),
    });
  }

  function registrarAutorizacao() {
    const de = entrada("valida_de", "date", hoje);
    const ate = entrada("valida_ate", "date", "", { required: true });
    abrirFormulario({
      titulo: "Nova autorização de uso de imagem",
      campos: [campo("aut-de", "Válida a partir de", de), campo("aut-ate", "Válida até", ate)],
      validar: () => (!ate.value ? "Informe até quando a autorização vale." : de.value && ate.value < de.value ? "O fim não pode ser anterior ao início." : ""),
      enviar: () => chamadas.registrarAutorizacao(pessoaId, { tipo: "uso_de_imagem", valida_de: de.value || null, valida_ate: ate.value }),
      aoConcluir: () => concluir("Autorização registrada."),
    });
  }

  function revogar(autorizacao) {
    abrirFormulario({
      titulo: "Revogar autorização de uso de imagem",
      aviso: aviso(`A autorização válida até ${dataBr(autorizacao.valida_ate)} deixa de valer agora. O uso externo de imagem fica bloqueado até uma nova autorização.`, "amber"),
      campos: [],
      botao: "Revogar",
      enviar: () => chamadas.revogarAutorizacao(pessoaId, autorizacao.id),
      aoConcluir: () => concluir("Autorização revogada."),
    });
  }

  function topo(p) {
    const anos = p.idade ?? idade(String(p.data_nascimento).slice(0, 10), hoje);
    // As edições de hoje, só para quem cadastra. Não há edição dos dados pessoais pela API.
    const menu = podeCadastrar
      ? acoes({
          secundarias: [
            { rotulo: "Incluir responsável", aoClicar: incluirResponsavel },
            { rotulo: "Nova autorização", aoClicar: registrarAutorizacao },
            { rotulo: "Registrar documento", aoClicar: registrarDocumento },
          ],
        })
      : null;
    return el(
      "div",
      { class: "pessoa__topo" },
      el(
        "div",
        {},
        el("h1", {}, p.nome),
        el("small", { class: "pessoa__resumo" }, `${anos} anos · ${p.programa} · ${nomeDaFamilia(p.nucleo_familiar.nome)} · ${situacaoDaPessoa(p.situacao)}`),
      ),
      menu,
    );
  }

  function familia(p) {
    return el(
      "div",
      { class: "pilha-justa" },
      p.responsaveis.length
        ? el(
            "ul",
            { class: "pessoa__lista" },
            p.responsaveis.map((x) => {
              const sobre = [x.responsavel_legal ? "Responsável legal" : "", x.telefone || ""].filter(Boolean).join(" · ");
              return el("li", {}, el("strong", {}, x.nome), x.parentesco ? ` · ${x.parentesco}` : "", sobre ? el("small", {}, sobre) : null);
            }),
          )
        : nada("Nenhum responsável informado."),
      detalhes([
        ["Telefone de contato", p.telefone],
        ["Observação cadastral", p.observacao],
      ]),
    );
  }

  function usoDeImagem(p) {
    const vigente = p.autorizacao_imagem === "vigente";
    return el(
      "div",
      { class: "pilha-justa" },
      aviso(vigente ? "Uso externo de imagem permitido." : "Uso externo de imagem bloqueado: não há autorização vigente. O uso interno não depende dela.", vigente ? "" : "amber"),
      p.autorizacoes.length
        ? tabela(
            ["Validade", "Situação", ""],
            p.autorizacoes.map((a) =>
              el(
                "tr",
                {},
                el("td", {}, `${dataBr(a.valida_de)} a ${dataBr(a.valida_ate)}`),
                el("td", {}, imagem(a.situacao)),
                el(
                  "td",
                  {},
                  a.situacao === "vigente" && podeCadastrar
                    ? el("button", { type: "button", class: "btn small", onclick: () => revogar(a) }, "Revogar")
                    : a.revogada_em
                      ? el("small", {}, `Revogada em ${dataBr(a.revogada_em)}`)
                      : "",
                ),
              ),
            ),
          )
        : null,
    );
  }

  const documentos = (p) => (p.documentos.length ? el("div", {}, p.documentos.map(linhaDoDocumento)) : nada("Nenhum documento registrado."));

  return carregarNaTela(
    container,
    () => Promise.all([chamadas.obterPessoa(pessoaId), chamadas.obterTrajetoria(pessoaId)]),
    ([p, eventos]) =>
      el(
        "div",
        { class: "stack pessoa" },
        topo(p),
        el(
          "div",
          { class: "detail-grid pessoa__colunas" },
          secao("Trajetória", "", linhaDoTempo(eventos)),
          el(
            "div",
            { class: "stack" },
            secao("Família", "", familia(p)),
            secao("Uso de imagem", "", usoDeImagem(p)),
            secao("Documentos", "Arquivos com acesso restrito; cada download fica registrado", documentos(p)),
          ),
        ),
      ),
  );
}
