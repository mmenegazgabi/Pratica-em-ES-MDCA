// Programas do cadastro canônico (ARQ-02), ligados à API da T-44 (T-45 · US-02):
// lista, cadastro, edição e "Sobre o programa". A tela de um programa fica em programa.js.
//
// O programa é o mesmo registro que o Financeiro usa em orçamentos e lançamentos; o
// identificador é o código compartilhado entre os dois módulos. Os botões de cadastro e
// edição só aparecem para quem gerencia, mas quem decide é a API: uma recusa (400, 403,
// 409…) aparece no próprio formulário. Programa novo: coordenação e administração
// (T-87).
//
// O Responsável é texto livre, mas sugere os nomes dos usuários ativos enquanto se digita
// (T-87): quem não tem conta continua podendo ser escrito, e se a lista não carregar (403
// para quem não pode ver os usuários, ou falha de rede) o campo funciona sem sugestões.

import * as api from "../base/api.js";
import { ErroApi } from "../base/api.js";
import { carregarNaTela } from "../base/estados.js";
import { el, secao } from "../base/dom.js";
import { campo, hojeIso } from "../base/formulario.js";
import { barraDeMeta } from "../../Shared/visual.js";

const API_PADRAO = {
  listarProgramas: api.listarProgramas,
  obterPrograma: api.obterPrograma,
  cadastrarPrograma: api.cadastrarPrograma,
  editarPrograma: api.editarPrograma,
  listarUsuarios: api.listarUsuarios,
  obterIndicadores: api.obterIndicadores,
};

export const dataBr = (iso) => (iso ? String(iso).split("-").reverse().join("/") : "—");
export const vigencia = (inicio, fim) => (inicio || fim ? `${dataBr(inicio)} a ${dataBr(fim)}` : "—");
const linkPrograma = (id, sufixo = "") => `#/programas/${encodeURIComponent(id)}${sufixo}`;

// --- Lista (§7.2) -----------------------------------------------------------------
// Uma linha por programa no formato de "Seus programas" do Início (nome + barra das
// metas do mês). `situacao` = "ativo" (padrão) ou "encerrado"; programas antigos sem
// situação contam como ativos. A Coordenação tem o destaque "Novo programa".

const situacaoDe = (p) => (p.status === "encerrado" ? "encerrado" : "ativo");

function linhaDoPrograma(p, metas) {
  return el(
    "a",
    { class: "inicio__programa", href: linkPrograma(p.id) },
    el("span", { class: "inicio__programa-nome" }, p.nome),
    // Sem os indicadores (falha na consulta), a linha fica só com o nome.
    metas ? barraDeMeta(metas.get(p.id) ?? null, { rotulo: "das metas" }) : null,
  );
}

export function listaDeProgramas(programas, { papel = "", situacao = "ativo", indicadores = null } = {}) {
  const encerrados = situacao === "encerrado";
  const daqui = (programas || []).filter((p) => situacaoDe(p) === (encerrados ? "encerrado" : "ativo"));
  const metas = indicadores ? new Map((indicadores.programas || []).map((p) => [p.programa_id, p.numeros?.percentual_medio_das_metas ?? null])) : null;
  const novo = papel === "coordenacao" && !encerrados ? el("a", { class: "btn primary", href: "#/programas/novo" }, "Novo programa") : null;
  const corpo = daqui.length
    ? el("div", { class: "inicio__programas" }, daqui.map((p) => linhaDoPrograma(p, metas)))
    : el("p", { class: "muted" }, encerrados ? "Nenhum programa encerrado." : "Nenhum programa cadastrado.");
  // A Direção vê os ativos no Início (não tem Programas no menu).
  const outra = encerrados
    ? el("a", { class: "text-link", href: papel === "direcao" ? "#/inicio" : "#/programas" }, "Ver ativos")
    : el("a", { class: "text-link", href: "#/programas?situacao=encerrado" }, "Ver encerrados");
  return el("div", { class: "stack" }, secao(encerrados ? "Encerrados" : "Ativos", "", corpo, novo), outra);
}

export function mostrarProgramas(
  container,
  { papel = "", situacao = "ativo", hoje = hojeIso(), buscar, listarProgramas = API_PADRAO.listarProgramas, obterIndicadores = API_PADRAO.obterIndicadores } = {},
) {
  const listar = buscar || listarProgramas;
  return carregarNaTela(
    container,
    async () => {
      const programas = await listar();
      if (!programas?.length) return { programas: [], indicadores: null };
      const indicadores = await obterIndicadores({ inicio: `${hoje.slice(0, 7)}-01` }).catch(() => null);
      return { programas, indicadores };
    },
    ({ programas, indicadores }) => listaDeProgramas(programas, { papel, situacao, indicadores }),
  );
}

// --- Cadastro e edição ----------------------------------------------------------

const OBRIGATORIOS = [
  ["nome", "nome"],
  ["identificador", "identificador"],
  ["publico", "público"],
  ["responsavel", "responsável"],
  ["vigencia_inicio", "início da vigência"],
  ["vigencia_fim", "fim da vigência"],
];

const juntar = (itens) => (itens.length === 1 ? itens[0] : `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`);

/** Mensagem que bloqueia o envio, ou "" quando os dados podem ir para a API. */
export function validarPrograma(dados) {
  const faltam = OBRIGATORIOS.filter(([chave]) => !String(dados[chave] ?? "").trim()).map(([, rotulo]) => rotulo);
  if (faltam.length) return `Preencha ${juntar(faltam)}.`;
  if (dados.vigencia_fim < dados.vigencia_inicio) return "O fim da vigência não pode ser anterior ao início.";
  return "";
}

function entrada(tipo, nome, valor, extra = {}) {
  const no = el(tipo === "textarea" ? "textarea" : "input", { name: nome, ...(tipo === "textarea" ? {} : { type: tipo }), ...extra });
  no.value = valor ?? "";
  return no;
}

/** Formulário de página para cadastrar (sem `programa`) ou editar um programa. */
/** Sugestões do Responsável: nomes dos usuários ativos, em ordem, sem repetição. */
export function nomesParaSugestao(usuarios) {
  const nomes = (usuarios || []).filter((u) => u.ativo !== false && u.nome).map((u) => u.nome.trim());
  return [...new Set(nomes)].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

function sugerirResponsaveis(lista, listarUsuarios) {
  // Sem esperar: o formulário já aparece e as sugestões chegam quando a API responder.
  Promise.resolve()
    .then(() => listarUsuarios())
    .then((usuarios) => lista.replaceChildren(...nomesParaSugestao(usuarios).map((nome) => el("option", { value: nome }))))
    .catch(() => {});
}

export function formularioDePrograma({
  programa = null,
  salvar,
  aoSalvar,
  cancelarPara = "#/programas",
  listarUsuarios = API_PADRAO.listarUsuarios,
}) {
  const p = programa || {};
  const sugestoes = el("datalist", { id: "f-programa-responsaveis" });
  const campos = {
    nome: entrada("text", "nome", p.nome, { maxlength: 200, autocomplete: "off" }),
    identificador: entrada("text", "identificador", p.identificador, { maxlength: 50, autocomplete: "off", autocapitalize: "characters" }),
    publico: entrada("text", "publico", p.publico, { maxlength: 500 }),
    responsavel: entrada("text", "responsavel", p.responsavel, { maxlength: 200, list: "f-programa-responsaveis", autocomplete: "off" }),
    vigencia_inicio: entrada("date", "vigencia_inicio", p.vigencia_inicio),
    vigencia_fim: entrada("date", "vigencia_fim", p.vigencia_fim),
    descricao: entrada("textarea", "descricao", p.descricao, { maxlength: 2000, rows: 3 }),
  };
  const aviso = el("div", { class: "error-message", role: "alert", hidden: true });
  const enviarBotao = el("button", { type: "submit", class: "btn primary" }, programa ? "Salvar alterações" : "Salvar programa");

  function mostrarAviso(texto) {
    aviso.textContent = texto;
    aviso.hidden = false;
    aviso.scrollIntoView?.({ block: "nearest" });
  }

  async function enviar(evento) {
    evento.preventDefault();
    // O app tem um tratador global de submit para os formulários do protótipo.
    evento.stopPropagation();
    const dados = Object.fromEntries(Object.entries(campos).map(([chave, no]) => [chave, no.value.trim()]));
    const problema = validarPrograma(dados);
    if (problema) return mostrarAviso(problema);
    if (!dados.descricao) dados.descricao = null;
    aviso.hidden = true;
    enviarBotao.disabled = true;
    try {
      aoSalvar(await salvar(dados));
    } catch (erro) {
      enviarBotao.disabled = false;
      mostrarAviso(erro instanceof ErroApi ? erro.detalhe || erro.message : "Não foi possível salvar. Tente de novo.");
    }
  }

  const formulario = el(
    "section",
    { class: "card form-card" },
    el(
      "form",
      { novalidate: true, onsubmit: enviar },
      el(
        "div",
        { class: "form-body" },
        aviso,
        el(
          "div",
          { class: "form-grid" },
          campo("f-programa-nome", "Nome do programa", campos.nome),
          campo("f-programa-identificador", "Identificador", campos.identificador, {
            dica: "Código único compartilhado com o Financeiro (ex.: SCFV).",
          }),
          campo("f-programa-publico", "Público atendido", campos.publico, { largo: true }),
          campo("f-programa-responsavel", "Responsável", campos.responsavel, {
            dica: "Escolha um usuário da lista ou escreva o nome de quem não tem conta.",
          }),
          el("div", { class: "field" }),
          campo("f-programa-inicio", "Início da vigência", campos.vigencia_inicio),
          campo("f-programa-fim", "Fim da vigência", campos.vigencia_fim),
          campo("f-programa-descricao", "Descrição (opcional)", campos.descricao, { largo: true }),
        ),
      ),
      el(
        "div",
        { class: "form-actions" },
        el("a", { class: "btn", href: cancelarPara }, "Cancelar"),
        enviarBotao,
      ),
      sugestoes,
    ),
  );
  sugerirResponsaveis(sugestoes, listarUsuarios);
  return formulario;
}

export function mostrarCadastroDePrograma(
  container,
  { cadastrar = API_PADRAO.cadastrarPrograma, listarUsuarios = API_PADRAO.listarUsuarios, ir, avisar = () => {} } = {},
) {
  container.replaceChildren(
    formularioDePrograma({
      salvar: cadastrar,
      listarUsuarios,
      aoSalvar: (programa) => {
        avisar(`Programa ${programa.nome} cadastrado.`);
        ir(`/programas/${programa.id}`);
      },
    }),
  );
}

export function mostrarEdicaoDePrograma(
  container,
  programaId,
  {
    obter = API_PADRAO.obterPrograma,
    editar = API_PADRAO.editarPrograma,
    listarUsuarios = API_PADRAO.listarUsuarios,
    ir,
    avisar = () => {},
  } = {},
) {
  return carregarNaTela(
    container,
    () => obter(programaId),
    (programa) =>
      formularioDePrograma({
        programa,
        salvar: (dados) => editar(programaId, dados),
        listarUsuarios,
        cancelarPara: linkPrograma(programaId),
        aoSalvar: (salvo) => {
          avisar("Alterações salvas.");
          ir(`/programas/${salvo.id}`);
        },
      }),
  );
}

// --- Detalhe: dados do programa ---------------------------------------------------

function sobre(p) {
  const itens = [
    ["Identificador", p.identificador ? el("code", {}, p.identificador) : "—"],
    ["Público", p.publico || "—"],
    ["Responsável", p.responsavel || "—"],
    ["Vigência", vigencia(p.vigencia_inicio, p.vigencia_fim)],
    ["Situação", p.status === "encerrado" ? "Encerrado" : "Ativo"],
  ];
  return el(
    "div",
    {},
    p.descricao ? el("p", {}, p.descricao) : null,
    el("dl", { class: "details" }, itens.map(([rotulo, valor]) => el("div", {}, el("dt", {}, rotulo), el("dd", {}, valor)))),
  );
}

export function mostrarPrograma(container, programaId, { podeGerenciar: _podeGerenciar, avisar: _avisar, ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  // Vagas ofertadas e convênios saíram do programa: a capacidade fica nas turmas.
  return carregarNaTela(
    container,
    () => chamadas.obterPrograma(programaId),
    (programa) => el("div", { class: "stack" }, secao("Sobre o programa", programa.nome, sobre(programa))),
  );
}
