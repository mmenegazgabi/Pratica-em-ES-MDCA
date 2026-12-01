// Turmas e matrículas ligadas à API da T-52 (T-53 · US-04): lista de turmas do programa,
// cadastro e edição, e a tela de uma turma com participantes e fila de espera em colunas
// separadas, matrícula e desligamento.
//
// Regras que aparecem na tela (a API confere de novo):
// - turma lotada: a inscrição entra na lista de espera, mostrada em ordem; quando abre
//   vaga, a coordenação chama o próximo da fila;
// - desligamento: data e motivo obrigatórios no formulário;
// - conflito de horário: a inscrição é salva, e o aviso aparece para a coordenação na
//   própria tela e em cada matrícula em conflito.
//
// Os botões de alteração só aparecem para quem gerencia o programa; quem decide é a API.

import * as api from "../base/api.js";
import { ErroApi } from "../base/api.js";
import { carregarNaTela } from "../base/estados.js";
import { el } from "../base/dom.js";
import { acoes } from "../../Shared/visual.js";
import { abrirFormulario, campo, hojeIso, selecao } from "../base/formulario.js";

const API_PADRAO = {
  listarProgramas: api.listarProgramas,
  listarTurmas: api.listarTurmas,
  obterTurma: api.obterTurma,
  cadastrarTurma: api.cadastrarTurma,
  editarTurma: api.editarTurma,
  listarEspacos: api.listarEspacos,
  listarEquipe: api.listarEquipe,
  listarPessoas: api.listarPessoas,
  inscreverNaTurma: api.inscreverNaTurma,
  chamarListaDeEspera: api.chamarListaDeEspera,
  desligarMatricula: api.desligarMatricula,
};

export const DIAS = [
  [1, "seg"],
  [2, "ter"],
  [3, "qua"],
  [4, "qui"],
  [5, "sex"],
  [6, "sáb"],
  [7, "dom"],
];

// --- Apoio ---------------------------------------------------------------------------

export const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
const hora = (h) => String(h || "").slice(0, 5);

/** "seg e qua · 14:00–16:00" */
export function horario(t) {
  const nomes = DIAS.filter(([n]) => t.dias_semana.includes(n)).map(([, nome]) => nome);
  const dias = nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0] || "";
  return `${dias} · ${hora(t.hora_inicio)}–${hora(t.hora_fim)}`;
}

const rotaDaTurma = (programaId, turmaId, sufixo = "") =>
  `#/turmas/${encodeURIComponent(programaId)}/${encodeURIComponent(turmaId)}${sufixo}`;
const badge = (texto, tom = "") => el("span", { class: `badge ${tom}`.trim() }, texto);
const vazio = (titulo, texto) => el("div", { class: "empty" }, el("h2", {}, titulo), el("p", {}, texto));
const aviso = (texto, tom = "") => el("div", { class: `info-box ${tom}`.trim(), role: tom === "amber" ? "alert" : null }, el("span", {}, texto));
const motivoDoErro = (erro) => (erro instanceof ErroApi ? erro.detalhe || erro.message : "Não foi possível salvar. Tente de novo.");

function cartao(titulo, subtitulo, corpo, acao = null) {
  return el(
    "section",
    { class: "card" },
    el("div", { class: "card-head" }, el("div", {}, el("h2", {}, titulo), subtitulo ? el("small", {}, subtitulo) : null), acao),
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

const entrada = (nome, tipo = "text", valor = "", extras = {}) => {
  const no = el("input", { name: nome, type: tipo, ...extras });
  no.value = valor ?? "";
  return no;
};

/** Texto do aviso de conflito de horário para a coordenação. */
export function textoDoConflito(pessoa, conflitos) {
  const turmas = conflitos.map((c) => `${c.turma} (${horario(c)})`).join("; ");
  return `Conflito de horário: ${pessoa} já está ativa(o) em ${turmas}.`;
}

// --- Lista ---------------------------------------------------------------------------

const irPadrao = (caminho) => {
  location.hash = `#${caminho}`;
};

/** "seg e qua, 14:00–16:00" (a mesma frase de `horario`, com vírgula antes da hora). */
const diasEHora = (t) => horario(t).replace(" · ", ", ");

/** "18 de 20 vagas" ou "Lotada · N na espera". */
export function textoDasVagas(t) {
  if (t.vagas_livres > 0) return `${t.ativas} de ${t.capacidade} vagas`;
  return t.em_espera ? `Lotada · ${t.em_espera} na espera` : "Lotada";
}

function linhaDaTurma(programaId, t) {
  return el(
    "li",
    { class: "turma-linha" },
    el(
      "div",
      {},
      el("a", { class: "activity-title", href: rotaDaTurma(programaId, t.id) }, t.nome),
      el("small", {}, `${diasEHora(t)} · ${t.responsavel}`),
    ),
    el("span", { class: t.vagas_livres > 0 ? "turma-vagas" : "turma-vagas turma-vagas--lotada" }, textoDasVagas(t)),
  );
}

/** Turmas de um programa (a lista só existe dentro do programa). */
export function mostrarTurmas(container, { programaInicial = "", podeGerenciar = false, ir = irPadrao, ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const id = programaInicial;
  const nova = podeGerenciar && id ? acoes({ principal: { rotulo: "Nova turma", aoClicar: () => ir(`/turmas/${encodeURIComponent(id)}/nova`) } }) : null;
  return carregarNaTela(container, () => chamadas.listarTurmas(id), (turmas) =>
    el(
      "div",
      { class: "stack" },
      nova ? el("div", { class: "acoes-direita actions" }, nova) : null,
      turmas.length
        ? el("section", { class: "card" }, el("ul", { class: "turma-lista" }, turmas.map((t) => linhaDaTurma(id, t))))
        : vazio("Nenhuma turma neste programa", podeGerenciar ? "Crie a primeira turma." : "As turmas do programa aparecem aqui."),
    ),
  );
}

// --- Cadastro e edição ---------------------------------------------------------------

/** Problema que impede salvar (ou vazio). */
export function validarTurma(d) {
  const faltando = [
    ["nome", "o nome"],
    ["espaco_id", "o local"],
    ["responsavel_id", "o responsável"],
    ["capacidade", "as vagas"],
    ["hora_inicio", "o início"],
    ["hora_fim", "o término"],
  ]
    .filter(([chave]) => !d[chave])
    .map(([, rotulo]) => rotulo);
  if (!d.dias_semana.length) faltando.push("os dias da semana");
  if (faltando.length) return `Informe ${faltando.join(", ")}.`;
  if (!(d.capacidade > 0)) return "A turma precisa de ao menos uma vaga.";
  if (d.hora_fim <= d.hora_inicio) return "O horário de término precisa ser depois do início.";
  return "";
}

function responsaveisPossiveis(equipe) {
  const vistos = new Map();
  for (const v of equipe.filter((v) => v.ativo)) if (!vistos.has(v.usuario_id)) vistos.set(v.usuario_id, `${v.nome} · ${v.papel}`);
  return [...vistos.entries()];
}

/** Cadastro (sem `turmaId`) ou edição de uma turma do programa. */
export function mostrarCadastroDeTurma(container, programaId, { turmaId = "", ir = () => {}, avisar = () => {}, ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const voltar = turmaId ? rotaDaTurma(programaId, turmaId) : `#/turmas/${encodeURIComponent(programaId)}`;

  function formulario([espacos, equipe, atual]) {
    const t = atual?.turma || {};
    const nome = entrada("nome", "text", t.nome, { maxlength: 200, autocomplete: "off" });
    const espaco = selecao("espaco_id", espacos.map((e) => [e.id, e.capacidade ? `${e.nome} (${e.capacidade} lugares)` : e.nome]));
    espaco.value = t.espaco_id || "";
    const responsavel = selecao("responsavel_id", responsaveisPossiveis(equipe));
    responsavel.value = t.responsavel_id || "";
    const capacidade = entrada("capacidade", "number", t.capacidade, { min: 1 });
    const inicio = entrada("hora_inicio", "time", hora(t.hora_inicio));
    const fim = entrada("hora_fim", "time", hora(t.hora_fim));
    const dias = DIAS.map(([n, rotulo]) => {
      const caixa = el("input", { type: "checkbox", name: "dias_semana", value: String(n) });
      caixa.checked = (t.dias_semana || []).includes(n);
      return el("label", { class: "check-row turma-dia" }, caixa, ` ${rotulo}`);
    });
    const erro = el("div", { class: "error-message", role: "alert", hidden: true });
    const salvar = el("button", { type: "submit", class: "btn primary" }, turmaId ? "Salvar alterações" : "Salvar turma");

    async function enviar(evento) {
      evento.preventDefault();
      // O app tem um tratador global de submit para os formulários do protótipo.
      evento.stopPropagation();
      const dados = {
        nome: nome.value.trim(),
        espaco_id: espaco.value,
        responsavel_id: responsavel.value,
        capacidade: Number(capacidade.value) || 0,
        dias_semana: dias.map((d) => d.querySelector("input")).filter((c) => c.checked).map((c) => Number(c.value)),
        hora_inicio: inicio.value,
        hora_fim: fim.value,
      };
      const problema = validarTurma(dados);
      if (problema) {
        erro.textContent = problema;
        erro.hidden = false;
        return;
      }
      erro.hidden = true;
      salvar.disabled = true;
      try {
        const salva = turmaId ? await chamadas.editarTurma(programaId, turmaId, dados) : await chamadas.cadastrarTurma(programaId, dados);
        avisar(turmaId ? "Alterações salvas." : `Turma ${salva.nome} criada.`);
        ir(`/turmas/${encodeURIComponent(programaId)}/${encodeURIComponent(salva.id)}`);
      } catch (e) {
        salvar.disabled = false;
        erro.textContent = motivoDoErro(e);
        erro.hidden = false;
      }
    }

    const semEquipe = !responsaveisPossiveis(equipe).length;
    const semLocal = !espacos.length;
    return el(
      "section",
      { class: "card form-card" },
      el(
        "form",
        { class: "turma-cadastro", novalidate: true, onsubmit: enviar },
        el(
          "div",
          { class: "form-body" },
          semLocal ? aviso("Este programa ainda não tem espaços. Cadastre um local na aba Equipe e espaços do programa.", "amber") : null,
          semEquipe ? aviso("Este programa ainda não tem equipe ativa para ser responsável. Vincule alguém na aba Equipe e espaços.", "amber") : null,
          erro,
          el(
            "div",
            { class: "form-grid" },
            campo("turma-nome", "Nome da turma", nome, { largo: true }),
            campo("turma-local", "Local", espaco),
            campo("turma-responsavel", "Responsável", responsavel, { dica: "Só quem tem vínculo ativo na equipe do programa." }),
            campo("turma-vagas", "Vagas", capacidade),
            el("fieldset", { class: "field wide turma-dias" }, el("legend", {}, "Dias da semana"), el("div", { class: "turma-dias__lista" }, dias)),
            campo("turma-inicio", "Início", inicio),
            campo("turma-fim", "Término", fim),
          ),
        ),
        el("div", { class: "form-actions" }, el("a", { class: "btn", href: voltar }, "Cancelar"), salvar),
      ),
    );
  }

  return carregarNaTela(
    container,
    () =>
      Promise.all([
        chamadas.listarEspacos(programaId),
        chamadas.listarEquipe(programaId),
        turmaId ? chamadas.obterTurma(programaId, turmaId) : Promise.resolve(null),
      ]),
    formulario,
  );
}

// --- Detalhe da turma ----------------------------------------------------------------

/** Uma turma: cabeçalho, participantes e fila de espera lado a lado, e os desligados sob demanda. */
export function mostrarTurma(
  container,
  programaId,
  turmaId,
  { podeGerenciar = false, avisar = () => {}, ir = irPadrao, avisoInicial = null, hoje = hojeIso(), ...substitutos } = {},
) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const recarregar = (avisoNovo = null) => mostrarTurma(container, programaId, turmaId, { podeGerenciar, avisar, ir, avisoInicial: avisoNovo, hoje, ...substitutos });

  function concluirInscricao(inscricao) {
    const m = inscricao.matricula;
    const texto =
      m.situacao === "espera"
        ? `Turma lotada: ${m.pessoa} entrou na lista de espera (posição ${m.posicao_espera}).`
        : `${m.pessoa} matriculada(o) na turma.`;
    avisar(texto);
    return recarregar(inscricao.conflitos.length ? textoDoConflito(m.pessoa, inscricao.conflitos) : null);
  }

  async function inscrever(detalhe, gatilho) {
    if (gatilho) gatilho.disabled = true;
    let pessoas;
    try {
      pessoas = await chamadas.listarPessoas({ programaId });
    } catch (e) {
      avisar(motivoDoErro(e));
      return;
    } finally {
      if (gatilho) gatilho.disabled = false;
    }
    const emAberto = new Set([...detalhe.matriculas, ...detalhe.lista_de_espera].map((m) => m.pessoa_id));
    const disponiveis = pessoas.filter((p) => !emAberto.has(p.id));
    const pessoa = selecao("pessoa_id", disponiveis.map((p) => [p.id, p.nome]));
    const lotada = detalhe.turma.vagas_livres <= 0;
    abrirFormulario({
      titulo: `Inscrever em ${detalhe.turma.nome}`,
      aviso: lotada
        ? aviso("A turma está lotada: a pessoa entra na lista de espera, na ordem de inscrição.", "amber")
        : disponiveis.length
          ? null
          : aviso("Todas as pessoas do programa já estão nesta turma ou na lista de espera."),
      campos: [campo("matricula-pessoa", "Pessoa do programa", pessoa, { largo: true })],
      botao: lotada ? "Colocar na lista de espera" : "Matricular",
      validar: () => (pessoa.value ? "" : "Escolha a pessoa."),
      enviar: () => chamadas.inscreverNaTurma(programaId, turmaId, pessoa.value),
      aoConcluir: concluirInscricao,
    });
  }

  function desligar(m) {
    const data = entrada("data_saida", "date", hoje, { required: true });
    const motivo = el("textarea", { name: "motivo", rows: 3, required: true, maxlength: 1000 });
    const naEspera = m.situacao === "espera";
    abrirFormulario({
      titulo: naEspera ? `Tirar ${m.pessoa} da lista de espera` : `Desligar ${m.pessoa}`,
      aviso: aviso("O registro continua no histórico da turma e na trajetória da pessoa."),
      campos: [campo("desligamento-data", "Data", data), campo("desligamento-motivo", "Motivo", motivo, { largo: true })],
      botao: naEspera ? "Tirar da fila" : "Registrar desligamento",
      validar: () => {
        const faltando = [!data.value && "a data", !motivo.value.trim() && "o motivo"].filter(Boolean);
        return faltando.length ? `Informe ${faltando.join(" e ")} do desligamento.` : "";
      },
      enviar: () => chamadas.desligarMatricula(programaId, turmaId, m.id, { data_saida: data.value, motivo: motivo.value.trim() }),
      aoConcluir: () => {
        avisar(naEspera ? "Retirada(o) da lista de espera." : "Desligamento registrado.");
        return recarregar(null);
      },
    });
  }

  async function chamarProximo(botaoChamar) {
    botaoChamar.disabled = true;
    try {
      const inscricao = await chamadas.chamarListaDeEspera(programaId, turmaId);
      avisar(`${inscricao.matricula.pessoa} saiu da lista de espera e entrou na turma.`);
      return recarregar(inscricao.conflitos.length ? textoDoConflito(inscricao.matricula.pessoa, inscricao.conflitos) : null);
    } catch (e) {
      botaoChamar.disabled = false;
      avisar(motivoDoErro(e));
    }
  }

  const botao = (texto, acao, extra = {}) =>
    podeGerenciar ? el("button", { type: "button", class: "btn small", onclick: (ev) => acao(ev.currentTarget), ...extra }, texto) : null;

  function participantes(d) {
    const t = d.turma;
    const vagas = `${t.ativas} de ${t.capacidade} vagas${t.vagas_livres > 0 ? "" : " · turma lotada"}`;
    return el(
      "section",
      { class: "card turma-participantes" },
      el("div", { class: "card-head" }, el("div", {}, el("h2", {}, "Participantes"), el("small", {}, vagas))),
      el(
        "div",
        { class: "card-body" },
        d.matriculas.length
          ? el(
              "ul",
              { class: "turma-pessoas" },
              d.matriculas.map((m) =>
                el(
                  "li",
                  {},
                  el(
                    "div",
                    {},
                    el("strong", {}, m.pessoa),
                    el("small", {}, `Entrou em ${dataBr(m.data_entrada)}`),
                    m.conflitos.length ? badge(`Conflito com ${m.conflitos.map((c) => c.turma).join(", ")}`, "amber") : null,
                  ),
                  botao("Desligar", () => desligar(m)),
                ),
              ),
            )
          : vazio("Nenhuma matrícula ativa", "Inscreva as pessoas do programa nesta turma."),
      ),
    );
  }

  function fila(d) {
    if (!d.lista_de_espera.length) return null;
    const n = d.lista_de_espera.length;
    const primeiro = d.lista_de_espera[0];
    const chamar = d.turma.vagas_livres > 0 ? botao(`Chamar ${primeiro.pessoa.split(" ")[0]}`, chamarProximo, { class: "btn btn--sec small" }) : null;
    return el(
      "section",
      { class: "fila-de-espera" },
      el("h2", {}, "Fila de espera"),
      el("p", { class: "muted" }, `${n} ${n === 1 ? "pessoa aguardando vaga" : "pessoas aguardando vaga"}, em ordem de inscrição`),
      el(
        "ol",
        { class: "fila-lista" },
        d.lista_de_espera.map((m) =>
          el("li", {}, el("span", { class: "posicao" }, String(m.posicao_espera)), el("span", { class: "fila-nome" }, m.pessoa), botao("Tirar da fila", () => desligar(m))),
        ),
      ),
      chamar,
    );
  }

  function desligados(d) {
    return el(
      "section",
      { class: "card" },
      el("div", { class: "card-head" }, el("h2", {}, "Desligados")),
      el(
        "div",
        { class: "card-body" },
        tabela(
          ["Pessoa", "Entrada", "Saída", "Motivo"],
          d.desligadas.map((m) => el("tr", {}, el("td", {}, m.pessoa), el("td", {}, dataBr(m.data_entrada)), el("td", {}, dataBr(m.data_saida)), el("td", {}, m.motivo_saida))),
        ),
      ),
    );
  }

  function conteudo(d) {
    const t = d.turma;
    const principal = { rotulo: "Inscrever pessoa", aoClicar: (ev) => inscrever(d, ev?.currentTarget) };
    const editar = { rotulo: "Editar turma", aoClicar: () => ir(`/turmas/${encodeURIComponent(programaId)}/${encodeURIComponent(turmaId)}/editar`) };
    const cabecalho = el(
      "section",
      { class: "turma-resumo resumo-linha" },
      el(
        "div",
        {},
        el("h2", {}, t.nome),
        el("p", { class: "muted" }, `${diasEHora(t)} · ${t.espaco} · ${t.responsavel}`),
      ),
      podeGerenciar ? acoes({ principal, secundarias: [editar] }) : null,
    );
    const lugarDosDesligados = el("div", {});
    const ver = d.desligadas.length
      ? el(
          "button",
          {
            type: "button",
            class: "link-acao",
            "aria-expanded": "false",
            onclick: (ev) => {
              const aberto = lugarDosDesligados.childElementCount > 0;
              lugarDosDesligados.replaceChildren(...(aberto ? [] : [desligados(d)]));
              ev.currentTarget.setAttribute("aria-expanded", String(!aberto));
            },
          },
          `Ver desligados (${d.desligadas.length})`,
        )
      : null;
    return el(
      "div",
      { class: "stack" },
      avisoInicial ? aviso(avisoInicial, "amber") : null,
      cabecalho,
      el("div", { class: "turma-colunas" }, participantes(d), fila(d)),
      ver,
      lugarDosDesligados,
    );
  }

  return carregarNaTela(container, () => chamadas.obterTurma(programaId, turmaId), conteudo);
}
