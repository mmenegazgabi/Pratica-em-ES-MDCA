// Atendimentos técnicos ligados à API da T-63 (T-64 · US-07): lista, registro, atendimento
// (sigiloso ou não) com histórico de versões e lista de acessos.
//
// - Lista: os atendimentos dos programas que a pessoa vê. O que ela não pode abrir aparece
//   só como existência (pessoa, tipo, data, profissional), sem relato e sem link.
// - Registro e edição: o tipo vem do papel (assistência social → social, psicologia →
//   psicológico); o psicológico é sempre restrito. Cada edição salva uma versão nova.
// - Atendimento: relato e providências da versão atual, histórico de versões com autor e
//   horário e os acessos ao registro (consultas, edições e tentativas negadas).
//
// Quem decide o acesso é a API; a tela só esconde os botões de quem não registra e mostra
// o 403 como acesso restrito.

import * as api from "../base/api.js";
import { ErroApi } from "../base/api.js";
import { carregarNaTela } from "../base/estados.js";
import { el, secao } from "../base/dom.js";
import { campo, hojeIso, selecao } from "../base/formulario.js";

const API_PADRAO = {
  listarProgramas: api.listarProgramas,
  listarPessoas: api.listarPessoas,
  listarAtendimentos: api.listarAtendimentos,
  obterAtendimento: api.obterAtendimento,
  registrarAtendimento: api.registrarAtendimento,
  editarAtendimento: api.editarAtendimento,
  listarAcessosAoAtendimento: api.listarAcessosAoAtendimento,
};

export const MODALIDADES = [
  ["individual", "Individual"],
  ["familiar", "Familiar"],
  ["em_grupo", "Em grupo"],
];

/** Tipo de atendimento que cada perfil registra (o mesmo da API). */
export const TIPO_DO_PERFIL = { social: "social", psych: "psicologico" };
const NOME_DO_TIPO = { social: "Social", psicologico: "Psicológico" };

// --- Apoio ---------------------------------------------------------------------------

export const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "");
const rotaDoAtendimento = (id) => `#/atendimentos/${encodeURIComponent(id)}`;
const badge = (texto, tom = "") => el("span", { class: `badge ${tom}`.trim() }, texto);
const vazio = (titulo, texto) => el("div", { class: "empty" }, el("h2", {}, titulo), el("p", {}, texto));
const aviso = (texto, tom = "") => el("div", { class: `info-box ${tom}`.trim() }, el("span", {}, texto));
const paragrafo = (texto) => el("p", { class: "texto-do-registro" }, texto);

function cartao(titulo, subtitulo, corpo) {
  return el(
    "section",
    { class: "card" },
    el("div", { class: "card-head" }, el("div", {}, el("h2", {}, titulo), subtitulo ? el("small", {}, subtitulo) : null)),
    el("div", { class: "card-body" }, corpo),
  );
}

function tabela(cabecalhos, linhas) {
  return el(
    "div",
    { class: "table-wrap" },
    el("table", {}, el("thead", {}, el("tr", {}, cabecalhos.map((c) => el("th", { scope: "col" }, c)))), el("tbody", {}, linhas)),
  );
}

/** Por que o registro não abre: o restrito é do profissional responsável. */
export const motivoDoSigilo = (a) => (a.nivel_sigilo === "restrito" ? "Somente o profissional responsável" : "Restrito à equipe técnica");

/** Problema que impede salvar (ou vazio): pessoa (no registro), data, relato e data no passado. */
export function validarAtendimento({ pessoa_id, data, relato }, { novo = true, hoje = hojeIso() } = {}) {
  const faltando = [novo && !pessoa_id && "a pessoa", !data && "a data", !String(relato || "").trim() && "o relato técnico"].filter(Boolean);
  if (faltando.length) return `Informe ${faltando.join(", ")}.`;
  if (data > hoje) return "A data do atendimento não pode estar no futuro.";
  return "";
}

const semAcento = (texto) =>
  String(texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Atendimentos cuja pessoa, tipo ou profissional contém o texto buscado (sem acento). */
export function filtrarAtendimentos(atendimentos, busca) {
  const termo = semAcento(busca).trim();
  if (!termo) return atendimentos;
  return atendimentos.filter((a) => [a.pessoa, a.tipo_nome, a.profissional].some((v) => semAcento(v).includes(termo)));
}

const motivoDoErro = (erro) => (erro instanceof ErroApi ? erro.detalhe || erro.message : "Não foi possível salvar. Tente de novo.");

// --- Lista ---------------------------------------------------------------------------

function linhaDoAtendimento(a, nomeDoPrograma) {
  return el(
    "tr",
    {},
    el("td", {}, a.pessoa_id ? el("a", { href: `#/pessoas/${encodeURIComponent(a.pessoa_id)}` }, a.pessoa) : a.familia || "—", el("small", {}, nomeDoPrograma(a.programa_id))),
    el("td", {}, a.tipo_nome, el("small", {}, a.modalidade_nome)),
    el("td", {}, dataBr(a.data), a.total_de_versoes > 1 ? el("small", {}, `${a.total_de_versoes} versões`) : null),
    el("td", {}, a.profissional),
    el("td", {}, badge(a.nivel_sigilo_nome, a.conteudo_restrito ? "amber" : "green")),
    el(
      "td",
      {},
      a.conteudo_restrito
        ? el("span", { class: "muted" }, motivoDoSigilo(a))
        : el("a", { class: "btn small", href: rotaDoAtendimento(a.id) }, "Abrir registro"),
    ),
  );
}

/** Atendimentos que a pessoa vê, com filtro de programa e busca. */
export function mostrarAtendimentos(container, { programaInicial = "", ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const lista = el("div", {});
  const busca = el("input", {
    name: "busca",
    type: "search",
    class: "filter-control busca-larga",
    placeholder: "Buscar pessoa ou profissional",
    "aria-label": "Buscar atendimento pela pessoa, pelo tipo ou pelo profissional",
  });
  const programa = el("select", { name: "programa", class: "filter-control", "aria-label": "Programa" });
  let carregados = [];
  let nomes = new Map();
  const nomeDoPrograma = (id) => nomes.get(id) || id;

  function mostrarLista() {
    const visiveis = filtrarAtendimentos(carregados, busca.value);
    let corpo;
    if (visiveis.length) {
      corpo = tabela(["Pessoa", "Atendimento", "Data", "Profissional", "Acesso", ""], visiveis.map((a) => linhaDoAtendimento(a, nomeDoPrograma)));
    } else if (carregados.length) {
      corpo = vazio("Nenhum atendimento encontrado", "Nenhuma pessoa, tipo ou profissional com esse nome.");
    } else {
      corpo = vazio("Nenhum atendimento", "Os atendimentos sociais e psicológicos registrados aparecem aqui.");
    }
    return cartao("Atendimentos técnicos", "Os mais recentes primeiro; o conteúdo abre conforme o sigilo de cada registro", corpo);
  }

  function carregar() {
    return carregarNaTela(lista, () => chamadas.listarAtendimentos({ programaId: programa.value }), (atendimentos) => {
      carregados = atendimentos;
      return mostrarLista();
    });
  }

  programa.addEventListener("change", carregar);
  busca.addEventListener("input", () => lista.replaceChildren(mostrarLista()));
  return carregarNaTela(container, () => chamadas.listarProgramas(), (programas) => {
    nomes = new Map(programas.map((p) => [p.id, p.nome]));
    programa.replaceChildren(el("option", { value: "" }, "Todos os programas"), ...programas.map((p) => el("option", { value: p.id }, p.nome)));
    programa.value = programas.some((p) => p.id === programaInicial) ? programaInicial : "";
    queueMicrotask(carregar);
    return el("div", { class: "stack" }, el("div", { class: "toolbar" }, el("div", { class: "filters" }, programa, busca)), lista);
  });
}

// --- Registro e edição ------------------------------------------------------------------

/**
 * Registro (`atendimentoId` vazio, com o `tipo` do perfil) ou edição (nova versão, com a
 * versão atual preenchida). Ao salvar, abre o atendimento.
 */
export function mostrarFormularioDeAtendimento(
  container,
  atendimentoId = "",
  { tipo = "social", pessoaInicial = "", hoje = hojeIso(), ir = () => {}, avisar = () => {}, ...substitutos } = {},
) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const editando = Boolean(atendimentoId);
  const buscar = () => (editando ? chamadas.obterAtendimento(atendimentoId).then((a) => [[], a]) : chamadas.listarPessoas().then((p) => [p, null]));

  return carregarNaTela(container, buscar, ([pessoas, atual]) => {
    const tipoDoRegistro = atual ? atual.tipo : tipo;
    const pessoa = selecao("pessoa_id", pessoas.map((p) => [p.id, p.programa ? `${p.nome} · ${p.programa}` : p.nome]), { vazio: "Selecione a pessoa" });
    pessoa.value = pessoas.some((p) => p.id === pessoaInicial) ? pessoaInicial : "";
    const data = el("input", { name: "data", type: "date", max: hoje, required: true });
    data.value = hoje;
    const modalidade = selecao("modalidade", MODALIDADES);
    modalidade.value = atual?.atual?.modalidade || "individual";
    const participantes = el("input", { name: "participantes", type: "text", maxlength: 300 });
    participantes.value = atual?.atual?.participantes || "";
    const relato = el("textarea", { name: "relato", rows: 6, required: true, maxlength: 10000 });
    relato.value = atual?.atual?.relato || "";
    const providencias = el("textarea", { name: "providencias", rows: 3, maxlength: 10000 });
    providencias.value = atual?.atual?.providencias || "";
    // Só o social escolhe o sigilo; o psicológico é sempre restrito.
    const sigilo = selecao("nivel_sigilo", [["equipe_tecnica", "Equipe técnica (assistência social e psicologia do programa)"], ["restrito", "Restrito (só eu)"]]);
    sigilo.value = "equipe_tecnica";
    const erro = el("div", { class: "error-message", role: "alert", hidden: true });
    const salvar = el("button", { type: "submit", class: "btn primary" }, editando ? "Salvar nova versão" : "Registrar atendimento");

    const ler = () => ({
      ...(editando ? {} : { pessoa_id: pessoa.value, tipo: tipoDoRegistro, ...(tipoDoRegistro === "social" ? { nivel_sigilo: sigilo.value } : {}) }),
      data: data.value,
      modalidade: modalidade.value,
      participantes: participantes.value.trim() || null,
      relato: relato.value.trim(),
      providencias: providencias.value.trim() || null,
    });

    const mostrarErro = (texto) => {
      erro.textContent = texto;
      erro.hidden = false;
    };

    async function enviar(evento) {
      evento.preventDefault();
      // O app tem um tratador global de submit para os formulários do protótipo.
      evento.stopPropagation();
      const dados = ler();
      const problema = validarAtendimento(dados, { novo: !editando, hoje });
      if (problema) return mostrarErro(problema);
      erro.hidden = true;
      salvar.disabled = true;
      let salvo;
      try {
        salvo = editando ? await chamadas.editarAtendimento(atendimentoId, dados) : await chamadas.registrarAtendimento(dados);
      } catch (e) {
        salvar.disabled = false;
        return mostrarErro(motivoDoErro(e));
      }
      avisar(editando ? "Nova versão salva. A anterior continua no histórico." : "Atendimento registrado com o sigilo definido.");
      ir(`/atendimentos/${salvo.id}`);
    }

    const explicacao = tipoDoRegistro === "psicologico"
      ? "Atendimento psicológico: o registro é restrito a você. Ninguém da equipe lê o conteúdo; a coordenação vê só que ele existe."
      : "Atendimento social: a assistência social e a psicologia do programa leem o registro, a não ser que você o marque como restrito.";
    const somenteLeitura = (id, rotulo, valor, dica) => campo(id, rotulo, el("input", { type: "text", value: valor, disabled: true }), { dica });
    const voltar = editando ? rotaDoAtendimento(atendimentoId) : "#/atendimentos";

    return el(
      "section",
      { class: "card form-card" },
      el(
        "form",
        { class: "form-body", novalidate: true, onsubmit: enviar },
        aviso(editando ? "Salvar cria uma versão nova. A versão anterior continua no histórico, com o autor e o horário." : explicacao),
        erro,
        el(
          "div",
          { class: "form-grid" },
          editando
            ? somenteLeitura("atendimento-pessoa", "Pessoa de referência", atual.pessoa || atual.familia || "—", "A pessoa não muda na edição.")
            : campo("atendimento-pessoa", "Pessoa de referência", pessoa, { dica: "O atendimento fica no programa e na família da pessoa." }),
          somenteLeitura("atendimento-tipo", "Tipo de atendimento", NOME_DO_TIPO[tipoDoRegistro], "Definido pelo seu perfil."),
          campo("atendimento-data", "Data", data),
          campo("atendimento-modalidade", "Modalidade", modalidade),
          !editando && tipoDoRegistro === "social"
            ? campo("atendimento-sigilo", "Nível de sigilo", sigilo)
            : somenteLeitura("atendimento-sigilo", "Nível de sigilo", atual ? atual.nivel_sigilo_nome : "Restrito", atual ? "Definido no registro." : "Definido pelo tipo de atendimento."),
          campo("atendimento-participantes", "Participantes adicionais / família", participantes),
          campo("atendimento-relato", "Relato técnico", relato, { largo: true }),
          campo("atendimento-providencias", "Providências / próximos passos", providencias, { largo: true }),
        ),
        el("div", { class: "acoes-direita acoes-rodape actions" }, el("a", { class: "btn", href: voltar }, "Cancelar"), salvar),
      ),
    );
  });
}

// --- Atendimento -------------------------------------------------------------------------

function historico(versoes) {
  return el(
    "div",
    { class: "timeline" },
    versoes.map((v, i) =>
      el(
        "div",
        { class: "timeline-item" },
        el("small", {}, i === 0 ? `Versão atual · ${dataBr(v.criado_em)} às ${hora(v.criado_em)}` : `Versão ${v.numero} · salva em ${dataBr(v.criado_em)} às ${hora(v.criado_em)}`),
        el("h3", {}, v.autor),
        el("p", {}, `${dataBr(v.data)} · ${v.modalidade_nome}`),
        i === 0 ? null : paragrafo(v.relato),
      ),
    ),
  );
}

function tabelaDeAcessos(acessos) {
  if (!acessos.length) return vazio("Nenhum acesso registrado", "As consultas a este registro aparecem aqui.");
  return tabela(
    ["Data e horário", "Usuário", "Operação"],
    acessos.map((a) =>
      el(
        "tr",
        {},
        el("td", {}, dataBr(a.ocorrido_em), el("small", {}, hora(a.ocorrido_em))),
        el("td", {}, a.usuario || a.usuario_id || "—"),
        el("td", {}, badge(a.acao_nome, a.acao === "acesso_negado" ? "red" : "gray")),
      ),
    ),
  );
}

/** O atendimento: relato atual, histórico de versões e acessos ao registro. */
export function mostrarAtendimento(container, atendimentoId, { ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const acessos = el("div", {});

  return carregarNaTela(container, () => chamadas.obterAtendimento(atendimentoId), (a) => {
    // A consulta acabou de entrar na trilha: os acessos vêm depois, já com ela.
    queueMicrotask(() => carregarNaTela(acessos, () => chamadas.listarAcessosAoAtendimento(atendimentoId), tabelaDeAcessos));
    const atual = a.atual;
    return el(
      "div",
      { class: "stack" },
      aviso(
        a.nivel_sigilo === "restrito"
          ? "Registro restrito: só o profissional responsável lê o conteúdo. A consulta é registrada na trilha de auditoria."
          : "Acesso autorizado para este perfil. A consulta é registrada na trilha de auditoria.",
        a.nivel_sigilo === "restrito" ? "amber" : "",
      ),
      el(
        "div",
        { class: "detail-grid" },
        el(
          "div",
          { class: "stack" },
          secao(
            `Atendimento ${a.tipo_nome.toLowerCase()} · ${a.pessoa || a.familia || ""}`.trim(),
            `${dataBr(atual.data)} · ${atual.modalidade_nome} · ${a.nivel_sigilo_nome} · ${a.profissional}`,
            el(
              "div",
              { class: "registro-tecnico" },
              el("h3", {}, "Relato técnico"),
              paragrafo(atual.relato),
              el("h3", {}, "Providências"),
              paragrafo(atual.providencias || "—"),
              atual.participantes ? [el("h3", {}, "Participantes"), paragrafo(atual.participantes)] : null,
            ),
            a.pode_editar ? el("a", { class: "btn small", href: `${rotaDoAtendimento(a.id)}/editar` }, "Editar registro") : null,
          ),
          secao("Histórico de versões", "Alterações preservam os registros anteriores", historico(a.versoes)),
        ),
        el("div", { class: "acessos-do-registro" }, cartao("Acessos a este registro", "Consultas e alterações registradas na trilha de auditoria", acessos)),
      ),
    );
  });
}
