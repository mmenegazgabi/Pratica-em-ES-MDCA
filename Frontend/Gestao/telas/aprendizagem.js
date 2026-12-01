// Aprendizagem profissional ligada à API da T-69 (T-70 · US-09): contratos de
// aprendizagem, painel de horas e aviso de término.
//
// - Lista: os contratos dos programas que a pessoa consulta, com as horas teóricas e
//   práticas. O contrato a até 60 dias do fim fica em destaque (linha, "termina em N
//   dias" e aviso no topo) e vai para as notificações da coordenação (base/avisos.js).
// - Formulário (novo e edição): vigência, função, carga horária, empresa e supervisor são
//   obrigatórios; o que faltar aparece no formulário antes de enviar.
// - Percurso do aprendiz: horas previstas, realizadas e pendentes, as jornadas
//   registradas e o registro de novas horas.
//
// Quem decide o acesso é a API: a coordenação e a administração cadastram e registram
// horas; a direção e a assistência social só consultam. A tela só esconde os botões de
// quem não gerencia (`podeGerenciar`) e mostra o 403 como acesso restrito.

import * as api from "../base/api.js";
import { ErroApi } from "../base/api.js";
import { carregarNaTela } from "../base/estados.js";
import { el, secao } from "../base/dom.js";
import { abrirFormulario, campo, hojeIso, selecao } from "../base/formulario.js";

const API_PADRAO = {
  listarProgramas: api.listarProgramas,
  listarPessoas: api.listarPessoas,
  listarContratos: api.listarContratos,
  obterContrato: api.obterContrato,
  cadastrarContrato: api.cadastrarContrato,
  editarContrato: api.editarContrato,
  registrarJornada: api.registrarJornada,
  listarEmpresasParceiras: api.listarEmpresasParceiras,
};

export const SITUACOES = [
  ["vigente", "Vigentes"],
  ["a_iniciar", "A iniciar"],
  ["encerrado", "Encerrados"],
];

const TOM_DA_SITUACAO = { vigente: "green", a_iniciar: "gray", encerrado: "gray" };

// Campos obrigatórios, com o nome que aparece na mensagem (os mesmos da API).
export const CAMPOS_OBRIGATORIOS = [
  ["empresa", "a empresa"],
  ["supervisor", "o supervisor"],
  ["funcao", "a função"],
  ["inicio", "o início da vigência"],
  ["fim", "o fim da vigência"],
  ["horas_semanais", "a carga horária semanal"],
  ["horas_teoricas_previstas", "as horas teóricas previstas"],
  ["horas_praticas_previstas", "as horas práticas previstas"],
];

// --- Apoio ---------------------------------------------------------------------------

export const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
const rotaDoContrato = (id) => `#/aprendizagem/${encodeURIComponent(id)}`;
const badge = (texto, tom = "") => el("span", { class: `badge ${tom}`.trim() }, texto);
const vazio = (titulo, texto) => el("div", { class: "empty" }, el("h2", {}, titulo), el("p", {}, texto));
const aviso = (texto, tom = "") => el("div", { class: `info-box ${tom}`.trim(), role: tom === "amber" ? "status" : null }, el("span", {}, texto));
const stat = (rotulo, valor, nota) =>
  el("div", { class: "stat" }, el("div", { class: "stat-top" }, rotulo), el("div", { class: "stat-value" }, valor), el("div", { class: "stat-note" }, nota));

/** 7.5 → "7,5"; 8 → "8" */
export const horas = (n) => (Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(1).replace(".", ","));

/** "termina hoje", "termina amanhã", "termina em 12 dias" */
export function textoDoTermino(dias) {
  if (dias === 0) return "termina hoje";
  if (dias === 1) return "termina amanhã";
  return `termina em ${dias} dias`;
}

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

const vazioOuEspacos = (v) => v === null || v === undefined || String(v).trim() === "";

/**
 * Problema que impede enviar o contrato (ou vazio): os obrigatórios do card, o fim
 * depois do início e as horas maiores que zero (as mesmas regras da API).
 */
export function validarContrato(dados) {
  const faltando = CAMPOS_OBRIGATORIOS.filter(([chave]) => vazioOuEspacos(dados[chave])).map(([, nome]) => nome);
  if (!dados.pessoa_id) faltando.unshift("o aprendiz");
  if (faltando.length) return `Informe ${faltando.join(", ")}.`;
  if (dados.fim <= dados.inicio) return "O fim da vigência deve ser posterior ao início.";
  if (["horas_semanais", "horas_teoricas_previstas", "horas_praticas_previstas"].some((c) => !(Number(dados[c]) > 0))) {
    return "Informe horas maiores que zero.";
  }
  return "";
}

/** Problema que impede registrar as horas (ou vazio). */
export function validarJornada({ data, horas_teoricas, horas_praticas }, contrato, hoje = hojeIso()) {
  const t = Number(horas_teoricas) || 0;
  const p = Number(horas_praticas) || 0;
  if (!data) return "Informe a data das horas.";
  if (t < 0 || p < 0 || t + p <= 0) return "Informe as horas teóricas e/ou práticas realizadas.";
  if (t + p > 24) return "Um dia não passa de 24 horas.";
  if (data > hoje) return "A data das horas não pode estar no futuro.";
  if (contrato && (data < contrato.inicio || data > contrato.fim)) return "A data das horas deve estar dentro da vigência do contrato.";
  return "";
}

const semAcento = (texto) =>
  String(texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Contratos cujo aprendiz, empresa ou função contém o texto buscado (sem acento). */
export function filtrarContratos(contratos, busca) {
  const termo = semAcento(busca).trim();
  if (!termo) return contratos;
  return contratos.filter((c) => [c.pessoa, c.empresa, c.funcao].some((v) => semAcento(v).includes(termo)));
}

const motivoDoErro = (erro) => (erro instanceof ErroApi ? erro.detalhe || erro.message : "Não foi possível salvar. Tente de novo.");

// --- Lista ---------------------------------------------------------------------------

function vigencia(c) {
  const periodo = `${dataBr(c.inicio)} a ${dataBr(c.fim)}`;
  if (c.aviso_de_termino) return [periodo, el("small", { class: "texto-termino" }, textoDoTermino(c.dias_para_terminar))];
  return periodo;
}

const horasDoPainel = (h) => [`${horas(h.realizadas)} / ${h.previstas} h`, el("small", {}, `${horas(h.pendentes)} h pendentes`)];

function linhaDoContrato(c, nomeDoPrograma) {
  return el(
    "tr",
    { class: c.aviso_de_termino ? "linha-termino" : null },
    el("td", {}, el("a", { href: `#/pessoas/${encodeURIComponent(c.pessoa_id)}` }, c.pessoa), el("small", {}, c.funcao)),
    el("td", {}, c.empresa, el("small", {}, `${nomeDoPrograma(c.programa_id)} · supervisão de ${c.supervisor}`)),
    el("td", {}, vigencia(c)),
    el("td", {}, horasDoPainel(c.teoricas)),
    el("td", {}, horasDoPainel(c.praticas)),
    el("td", {}, c.aviso_de_termino ? badge("Encerra em até 60 dias", "amber") : badge(c.situacao_nome, TOM_DA_SITUACAO[c.situacao])),
    el("td", {}, el("a", { class: "btn small", href: rotaDoContrato(c.id) }, "Ver percurso")),
  );
}

function avisoDosTerminos(contratos) {
  const perto = contratos.filter((c) => c.aviso_de_termino).length;
  if (!perto) return null;
  return aviso(
    perto === 1
      ? "1 contrato termina nos próximos 60 dias. Planeje o encerramento ou a renovação com a empresa."
      : `${perto} contratos terminam nos próximos 60 dias. Planeje o encerramento ou a renovação com as empresas.`,
    "amber",
  );
}

/** Contratos de aprendizagem, com filtros de programa e situação e busca. */
export function mostrarAprendizagem(container, { programaInicial = "", ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const lista = el("div", {});
  const busca = el("input", {
    name: "busca",
    type: "search",
    class: "filter-control busca-larga",
    placeholder: "Buscar aprendiz ou empresa",
    "aria-label": "Buscar contrato pelo nome do aprendiz, da empresa ou pela função",
  });
  const programa = el("select", { name: "programa", class: "filter-control", "aria-label": "Programa" });
  const filtroSituacao = el(
    "select",
    { name: "situacao", class: "filter-control", "aria-label": "Situação do contrato" },
    el("option", { value: "" }, "Todas as situações"),
    SITUACOES.map(([valor, rotulo]) => el("option", { value: valor }, rotulo)),
  );
  let carregados = [];
  let nomes = new Map();
  const nomeDoPrograma = (id) => nomes.get(id) || id;

  function mostrarLista() {
    const visiveis = filtrarContratos(carregados, busca.value);
    let corpo;
    if (visiveis.length) {
      corpo = tabela(
        ["Aprendiz", "Empresa", "Vigência", "Horas teóricas", "Horas práticas", "Situação", ""],
        visiveis.map((c) => linhaDoContrato(c, nomeDoPrograma)),
      );
    } else if (carregados.length) {
      corpo = vazio("Nenhum contrato encontrado", "Nenhum aprendiz, empresa ou função com esse nome nos contratos filtrados.");
    } else {
      corpo = vazio("Nenhum contrato", "Os contratos de aprendizagem cadastrados aparecem aqui, com a jornada de cada aprendiz.");
    }
    return [avisoDosTerminos(visiveis), cartao("Contratos de aprendizagem", "Os que terminam antes primeiro", corpo)].filter(Boolean);
  }

  function carregar() {
    return carregarNaTela(
      lista,
      () => chamadas.listarContratos({ programaId: programa.value, situacao: filtroSituacao.value }),
      (contratos) => {
        carregados = contratos;
        return el("div", { class: "stack" }, mostrarLista());
      },
    );
  }

  programa.addEventListener("change", carregar);
  filtroSituacao.addEventListener("change", carregar);
  busca.addEventListener("input", () => lista.firstElementChild?.replaceChildren(...mostrarLista()));
  return carregarNaTela(container, () => chamadas.listarProgramas(), (programas) => {
    nomes = new Map(programas.map((p) => [p.id, p.nome]));
    programa.replaceChildren(el("option", { value: "" }, "Todos os programas"), ...programas.map((p) => el("option", { value: p.id }, p.nome)));
    programa.value = programas.some((p) => p.id === programaInicial) ? programaInicial : "";
    queueMicrotask(carregar);
    return el("div", { class: "stack" }, el("div", { class: "toolbar" }, el("div", { class: "filters" }, programa, filtroSituacao, busca)), lista);
  });
}

// --- Formulário (novo e edição) --------------------------------------------------------

const numero = (nome, { min = 1, max = 10000 } = {}) => el("input", { name: nome, type: "number", min, max, step: 1, inputmode: "numeric" });

/**
 * Cadastro (`contratoId` vazio) ou edição de contrato; ao salvar, abre o percurso.
 * Na edição o aprendiz não muda, como na API.
 */
export function mostrarFormularioDeContrato(container, contratoId = "", { ir = () => {}, avisar = () => {}, ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const editando = Boolean(contratoId);
  const buscar = () =>
    Promise.all([
      editando ? Promise.resolve([]) : chamadas.listarPessoas(),
      chamadas.listarEmpresasParceiras().catch(() => []),
      editando ? chamadas.obterContrato(contratoId) : Promise.resolve(null),
    ]);

  return carregarNaTela(container, buscar, ([pessoas, empresas, atual]) => {
    const pessoa = selecao("pessoa_id", pessoas.map((p) => [p.id, p.programa ? `${p.nome} · ${p.programa}` : p.nome]), { vazio: "Selecione o aprendiz" });
    const sugestoes = el("datalist", { id: "aprendizagem-empresas" }, empresas.map((e) => el("option", { value: e.nome })));
    const entradas = {
      empresa: el("input", { name: "empresa", type: "text", maxlength: 300, list: "aprendizagem-empresas", autocomplete: "off" }),
      supervisor: el("input", { name: "supervisor", type: "text", maxlength: 300 }),
      funcao: el("input", { name: "funcao", type: "text", maxlength: 300 }),
      inicio: el("input", { name: "inicio", type: "date" }),
      fim: el("input", { name: "fim", type: "date" }),
      horas_semanais: numero("horas_semanais", { max: 60 }),
      horas_teoricas_previstas: numero("horas_teoricas_previstas"),
      horas_praticas_previstas: numero("horas_praticas_previstas"),
    };
    if (atual) {
      for (const chave of Object.keys(entradas)) {
        entradas[chave].value = chave.endsWith("previstas") ? atual[chave === "horas_teoricas_previstas" ? "teoricas" : "praticas"].previstas : atual[chave];
      }
    }
    const erro = el("div", { class: "error-message", role: "alert", hidden: true });
    const salvar = el("button", { type: "submit", class: "btn primary" }, "Salvar contrato");

    const ler = () => {
      const dados = Object.fromEntries(
        Object.entries(entradas).map(([chave, entrada]) => [chave, entrada.type === "number" ? (entrada.value === "" ? null : Number(entrada.value)) : entrada.value.trim() || null]),
      );
      return editando ? dados : { pessoa_id: pessoa.value, ...dados };
    };

    const mostrarErro = (texto) => {
      erro.textContent = texto;
      erro.hidden = false;
    };

    async function enviar(evento) {
      evento.preventDefault();
      // O app tem um tratador global de submit para os formulários do protótipo.
      evento.stopPropagation();
      const dados = ler();
      const problema = validarContrato(editando ? { pessoa_id: atual.pessoa_id, ...dados } : dados);
      if (problema) return mostrarErro(problema);
      erro.hidden = true;
      salvar.disabled = true;
      let salvo;
      try {
        salvo = editando ? await chamadas.editarContrato(contratoId, dados) : await chamadas.cadastrarContrato(dados);
      } catch (e) {
        salvar.disabled = false;
        return mostrarErro(motivoDoErro(e));
      }
      avisar(editando ? "Contrato atualizado." : "Contrato cadastrado.");
      ir(`/aprendizagem/${salvo.id}`);
    }

    const voltar = editando ? rotaDoContrato(contratoId) : "#/aprendizagem";
    return el(
      "section",
      { class: "card form-card" },
      el(
        "form",
        { class: "form-body", novalidate: true, onsubmit: enviar },
        erro,
        el(
          "div",
          { class: "form-grid" },
          editando
            ? campo("contrato-pessoa", "Aprendiz", el("input", { type: "text", value: atual.pessoa, disabled: true }), { largo: true, dica: "O aprendiz não muda na edição." })
            : campo("contrato-pessoa", "Aprendiz", pessoa, { largo: true, dica: "O contrato fica no programa do cadastro do aprendiz." }),
          campo("contrato-empresa", "Empresa parceira", entradas.empresa, { dica: "Escolha uma empresa já cadastrada ou escreva o nome de uma nova." }),
          campo("contrato-supervisor", "Supervisor na empresa", entradas.supervisor),
          campo("contrato-funcao", "Função", entradas.funcao),
          campo("contrato-semanais", "Carga horária semanal (h)", entradas.horas_semanais),
          campo("contrato-inicio", "Início da vigência", entradas.inicio),
          campo("contrato-fim", "Fim da vigência", entradas.fim),
          campo("contrato-teoricas", "Horas teóricas previstas", entradas.horas_teoricas_previstas),
          campo("contrato-praticas", "Horas práticas previstas", entradas.horas_praticas_previstas),
          sugestoes,
        ),
        el("div", { class: "acoes-direita acoes-rodape actions" }, el("a", { class: "btn", href: voltar }, "Cancelar"), salvar),
      ),
    );
  });
}

// --- Percurso do aprendiz ----------------------------------------------------------------

function avisoDoContrato(c) {
  if (c.aviso_de_termino) return aviso(`O contrato ${textoDoTermino(c.dias_para_terminar)}, em ${dataBr(c.fim)}. A coordenação recebe este aviso nas notificações.`, "amber");
  if (c.situacao === "encerrado") return aviso(`Contrato encerrado em ${dataBr(c.fim)}.`);
  if (c.situacao === "a_iniciar") return aviso(`O contrato começa em ${dataBr(c.inicio)}.`);
  return null;
}

function painel(c) {
  const restantes = Math.max(0, c.dias_para_terminar);
  return el(
    "div",
    { class: "stats" },
    stat("Horas teóricas", `${horas(c.teoricas.realizadas)} / ${c.teoricas.previstas}`, `${horas(c.teoricas.pendentes)} h pendentes`),
    stat("Horas práticas", `${horas(c.praticas.realizadas)} / ${c.praticas.previstas}`, `${horas(c.praticas.pendentes)} h pendentes`),
    stat("Jornada semanal", `${c.horas_semanais} h`, "formação e prática"),
    stat("Prazo restante", String(restantes), restantes === 1 ? "dia até o encerramento" : "dias até o encerramento"),
  );
}

function detalhes(c) {
  const itens = [
    ["Empresa", c.empresa],
    ["Supervisor", c.supervisor],
    ["Função", c.funcao],
    ["Vigência", `${dataBr(c.inicio)} a ${dataBr(c.fim)}`],
    ["Situação", badge(c.situacao_nome, TOM_DA_SITUACAO[c.situacao])],
    ["Aprendiz", el("a", { href: `#/pessoas/${encodeURIComponent(c.pessoa_id)}` }, c.pessoa)],
  ];
  return el("dl", { class: "details" }, itens.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v))));
}

function jornadas(lista) {
  if (!lista?.length) return vazio("Nenhuma hora registrada", "As horas teóricas e práticas registradas aparecem aqui.");
  return tabela(
    ["Data", "Teóricas", "Práticas", "Registrado por"],
    lista.map((j) =>
      el(
        "tr",
        {},
        el("td", {}, dataBr(j.data), j.observacao ? el("small", {}, j.observacao) : null),
        el("td", {}, `${horas(j.horas_teoricas)} h`),
        el("td", {}, `${horas(j.horas_praticas)} h`),
        el("td", {}, j.registrado_por),
      ),
    ),
  );
}

/** Percurso do aprendiz: painel de horas, contrato, jornadas e o registro de horas. */
export function mostrarContrato(container, contratoId, { podeGerenciar = false, hoje = hojeIso(), avisar = () => {}, ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const recarregar = () => mostrarContrato(container, contratoId, { podeGerenciar, hoje, avisar, ...substitutos });

  function registrarHoras(c) {
    const data = el("input", { name: "data", type: "date", min: c.inicio, max: hoje < c.fim ? hoje : c.fim, required: true });
    data.value = hoje < c.fim ? hoje : c.fim;
    const teoricas = el("input", { name: "horas_teoricas", type: "number", min: 0, max: 24, step: 0.5, inputmode: "decimal" });
    const praticas = el("input", { name: "horas_praticas", type: "number", min: 0, max: 24, step: 0.5, inputmode: "decimal" });
    const observacao = el("textarea", { name: "observacao", rows: 3, maxlength: 2000 });
    const ler = () => ({
      data: data.value,
      horas_teoricas: Number(teoricas.value) || 0,
      horas_praticas: Number(praticas.value) || 0,
      observacao: observacao.value.trim() || null,
    });
    abrirFormulario({
      titulo: `Registrar horas · ${c.pessoa}`,
      aviso: aviso("As horas somam no painel do aprendiz. Informe as teóricas, as práticas ou as duas."),
      campos: [
        campo("jornada-data", "Data", data),
        campo("jornada-teoricas", "Horas teóricas", teoricas),
        campo("jornada-praticas", "Horas práticas", praticas),
        campo("jornada-observacao", "Observação (opcional)", observacao, { largo: true }),
      ],
      botao: "Registrar horas",
      validar: () => validarJornada(ler(), c, hoje),
      enviar: () => chamadas.registrarJornada(contratoId, ler()),
      aoConcluir: () => {
        avisar("Horas registradas no percurso.");
        return recarregar();
      },
    });
  }

  function proximoPasso(c) {
    if (!podeGerenciar) {
      return cartao("Acompanhamento", `Situação: ${c.situacao_nome.toLowerCase()}`, el("p", { class: "muted" }, "Consulta sem edição: a coordenação cadastra o contrato e registra as horas."));
    }
    const podeRegistrar = c.inicio <= hoje;
    return cartao(
      "Próximo passo",
      `Situação: ${c.situacao_nome.toLowerCase()}`,
      el(
        "div",
        {},
        el("p", { class: "muted" }, podeRegistrar ? "Registre as horas de formação e de prática para acompanhar o que falta." : "As horas podem ser registradas a partir do início do contrato."),
        el(
          "div",
          { class: "quick-actions" },
          podeRegistrar ? el("button", { type: "button", class: "btn primary", onclick: () => registrarHoras(c) }, "Registrar horas") : null,
          el("a", { class: "btn", href: `${rotaDoContrato(c.id)}/editar` }, "Editar contrato"),
        ),
      ),
    );
  }

  return carregarNaTela(container, () => chamadas.obterContrato(contratoId), (c) =>
    el(
      "div",
      { class: "stack" },
      avisoDoContrato(c),
      painel(c),
      el(
        "div",
        { class: "detail-grid" },
        el(
          "div",
          { class: "stack" },
          secao(`Percurso de ${c.pessoa}`, `${c.funcao} · ${c.empresa}`, detalhes(c)),
          secao("Horas registradas", "Da mais recente para a mais antiga", jornadas(c.jornadas)),
        ),
        proximoPasso(c),
      ),
    ),
  );
}
