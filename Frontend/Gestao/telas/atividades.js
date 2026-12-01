// Atividades e frequência, registro em campo e sincronização (T-57 · US-05), ligadas à
// API da T-56 por meio da fila do aparelho (base/fila.js). Seguem o protótipo da E2
// (Design/Gestao), redesenhadas no §7.5 da plataforma: agenda em tabela no computador e
// em lista por dia no celular, chamada em uma página e fila local.
//
// - Agenda: os encontros da semana por programa, com a situação de cada chamada,
//   inclusive as que estão no aparelho esperando envio (aviso amarelo, só quando há).
// - Fazer a chamada: salvar sempre grava na fila; com conexão, a fila envia em seguida.
// - Fila local: cada registro com a confirmação de envio, ou o erro e como resolver.
//
// Sem conexão, a agenda e a lista da turma vêm da última cópia salva no aparelho.

import * as api from "../base/api.js";
import { consultarComCopia } from "../base/copia-local.js";
import { carregarNaTela } from "../base/estados.js";
import { el, secao } from "../base/dom.js";
import { SITUACAO } from "../base/fila.js";
import { hojeIso } from "../base/formulario.js";
import { acoes, aviso as avisoAmarelo } from "../../Shared/visual.js";

const API_PADRAO = {
  listarProgramas: api.listarProgramas,
  obterAgenda: api.obterAgenda,
  obterTurma: api.obterTurma,
  obterAtividade: api.obterAtividade,
  baixarEvidencia: api.baixarEvidencia,
};

// Mesmo limite e mesmos tipos que a API aceita (comprovantes do Financeiro).
export const TAMANHO_MAXIMO = 5 * 1024 * 1024;
const TIPOS_ACEITOS = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"];

const estaOnline = () => globalThis.navigator?.onLine !== false;

// --- Datas (AAAA-MM-DD, sem fuso) ----------------------------------------------------

const comoData = (iso) => {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d));
};
const comoIso = (data) => data.toISOString().slice(0, 10);
export const somarDias = (iso, dias) => comoIso(new Date(comoData(iso).getTime() + dias * 86400000));
/** Segunda-feira da semana de `iso`. */
export const inicioDaSemana = (iso) => somarDias(iso, 1 - (comoData(iso).getUTCDay() || 7));

export const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaDaSemana = (iso) => DIAS[comoData(iso).getUTCDay()];

/** "05/10 às 14:32", no fuso do aparelho. */
export function momento(isoComHora) {
  const d = new Date(isoComHora);
  const dois = (n) => String(n).padStart(2, "0");
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)} às ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

const tamanhoLegivel = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const hora = (h) => String(h || "").slice(0, 5);

// --- Peças do design system (as mesmas classes do protótipo) --------------------------

const badge = (texto, tom = "") => el("span", { class: `badge ${tom}`.trim() }, texto);
const vazio = (titulo, texto) => el("div", { class: "empty" }, el("h2", {}, titulo), el("p", {}, texto));
const aviso = (texto, tom = "") => el("div", { class: `info-box ${tom}`.trim(), role: tom ? "status" : null }, el("span", {}, texto));

/** Iniciais do nome, como o avatar do protótipo. */
const iniciais = (nome) =>
  String(nome || "")
    .split(/\s+/)
    .filter(Boolean)
    .filter((_, i, partes) => i === 0 || i === partes.length - 1)
    .map((p) => p[0].toUpperCase())
    .join("");
const avatar = (nome, tom = "") => el("span", { class: `avatar ${tom}`.trim(), "aria-hidden": "true" }, iniciais(nome));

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

/**
 * Tabela no computador e cartões no celular, como no protótipo. No celular, uma tabela
 * esconderia a coluna da situação atrás da rolagem lateral; os dois formatos ficam na
 * página e o CSS mostra um ou outro (mesmo ponto de quebra do design, 580 px).
 */
function emDoisFormatos(tabelaDoComputador, cartoesDoCelular, contagem) {
  return el(
    "div",
    {},
    el("div", { class: "so-computador" }, tabelaDoComputador),
    el("div", { class: "so-celular" }, el("div", { class: "phone-record-count" }, contagem), el("div", { class: "phone-record-list" }, cartoesDoCelular)),
  );
}

/** Cartão `.phone-record` do protótipo; vira link quando há para onde ir. */
function cartaoDoCelular({ titulo, situacao, meta, inferior = [], href = "", extra = [] }) {
  return el(
    href ? "a" : "div",
    { class: "phone-record", href: href || null },
    el("div", { class: "phone-record-top" }, el("strong", {}, titulo), situacao),
    meta ? el("div", { class: "phone-record-meta" }, meta) : null,
    extra,
    inferior.length ? el("div", { class: "phone-record-bottom" }, inferior.map((t) => el("span", {}, t))) : null,
  );
}

const avisoDeCopia = (copiaDe, o_que) =>
  copiaDe ? aviso(`Sem conexão: mostrando ${o_que} salva neste aparelho em ${momento(copiaDe)}.`, "amber") : null;

/** Encontro já registrado: chamada e evidências (T-89). */
export const rotaDoEncontro = (programaId, atividadeId) =>
  `#/atividades/${encodeURIComponent(programaId)}/encontro/${encodeURIComponent(atividadeId)}`;

export const rotaDoRegistro = (programaId, turmaId, data) =>
  `#/atividades/${encodeURIComponent(programaId)}/registro/${encodeURIComponent(turmaId)}?data=${data}`;

// --- Agenda --------------------------------------------------------------------------

/** Situação de um encontro da agenda, juntando a API e a fila do aparelho. */
export function situacaoDoEncontro(encontro, naFila, hoje) {
  if (encontro.atividades.length) return { texto: "Concluída", tom: "green", registrado: true };
  const local = naFila.filter((i) => i.tipo === "atividade" && i.turmaId === encontro.turma_id && i.data === encontro.data);
  if (local.some((i) => i.situacao === SITUACAO.ENVIADO)) return { texto: "Concluída", tom: "green", registrado: true };
  if (local.some((i) => i.situacao === SITUACAO.ERRO)) return { texto: "Erro no envio", tom: "red", registrado: true };
  if (local.length) return { texto: "Aguardando sincronização", tom: "amber", registrado: true };
  if (encontro.data > hoje) return { texto: "Agendada", tom: "gray", registrado: false };
  return { texto: "Chamada pendente", tom: "amber", registrado: false };
}

const quandoCurto = (iso) => `${diaDaSemana(iso)} ${dataBr(iso).slice(0, 5)}`;

/** O que a agenda precisa de cada encontro: situação, para onde ir e o horário. */
function linhaDaAgenda(programaId, e, naFila, { podeRegistrar, hoje }) {
  const situacao = situacaoDoEncontro(e, naFila, hoje);
  const fazer = podeRegistrar && !situacao.registrado && e.data <= hoje ? rotaDoRegistro(programaId, e.turma_id, e.data) : "";
  // Encontro já gravado na API: abre a chamada e as evidências.
  const detalhe = e.atividades.length ? rotaDoEncontro(programaId, e.atividades[0]) : "";
  return { e, situacao, fazer, detalhe, horario: `${hora(e.hora_inicio)}–${hora(e.hora_fim)}` };
}

/**
 * A chamada do encontro: "Registrada ›" (abre o encontro), a situação na fila do aparelho,
 * "Agendada" no futuro, ou "Hoje" / chip "Pendente" (atrasado) com "Fazer chamada" para
 * quem registra. `botao`: "Fazer chamada" como botão (o educador, no celular): "principal"
 * (verde cheio, um só por tela) ou "contorno"; sem ele, é um link simples, sem destaque.
 */
function chamadaDoEncontro({ e, situacao, fazer, detalhe }, hoje, { botao = "" } = {}) {
  if (detalhe) return el("a", { class: "agenda-registrada", href: detalhe }, "Registrada ›");
  if (situacao.registrado) return badge(situacao.texto, situacao.tom);
  if (e.data > hoje) return el("span", { class: "muted" }, "Agendada");
  if (fazer && botao) return el("a", { class: botao === "principal" ? "btn primary small" : "btn btn--sec small", href: fazer }, "Fazer chamada");
  return el(
    "span",
    { class: "agenda-chamada" },
    e.data < hoje ? badge("Pendente", "amber") : el("span", {}, "Hoje"),
    fazer ? el("a", { href: fazer }, "Fazer chamada") : null,
  );
}

/**
 * Tabela no computador (Quando · Turma · Educador · Chamada) e lista por dia no celular.
 * Os dois formatos ficam na página e o CSS mostra um ou outro (580 px).
 */
function agendaEmDoisFormatos(programaId, encontros, naFila, { podeRegistrar, hoje, educador }) {
  const linhas = encontros.map((e) => linhaDaAgenda(programaId, e, naFila, { podeRegistrar, hoje }));
  const tabelaDoComputador = tabela(
    ["Quando", "Turma", "Educador", "Chamada"],
    linhas.map((linha) =>
      el(
        "tr",
        {},
        el("td", {}, quandoCurto(linha.e.data), el("small", {}, linha.horario)),
        el("td", {}, linha.e.turma, linha.e.previsto ? null : el("small", {}, "Fora da agenda da turma")),
        el("td", {}, linha.e.responsavel),
        el("td", {}, chamadaDoEncontro(linha, hoje)),
      ),
    ),
  );
  // Uma ação principal por tela: a chamada de hoje, ou, sem ela, a atrasada mais antiga.
  const pendentes = linhas.filter((l) => l.fazer);
  const principal = pendentes.find((l) => l.e.data === hoje) || [...pendentes].sort((a, b) => a.e.data.localeCompare(b.e.data))[0];
  const botaoDa = (linha) => (!educador ? "" : linha === principal ? "principal" : "contorno");
  const dias = [...new Set(linhas.map((l) => l.e.data))];
  const listaDoCelular = dias.map((dia) =>
    el(
      "section",
      { class: "agenda-dia" },
      el("h3", {}, dia === hoje ? `Hoje · ${quandoCurto(dia)}` : quandoCurto(dia)),
      linhas
        .filter((l) => l.e.data === dia)
        .map((linha) =>
          el(
            "div",
            { class: "agenda-item" },
            el(
              "div",
              {},
              el("strong", {}, linha.e.turma),
              el("small", {}, `${linha.horario} · ${linha.e.espaco}${linha.e.previsto ? "" : " · fora da agenda da turma"}`),
            ),
            chamadaDoEncontro(linha, hoje, { botao: botaoDa(linha) }),
          ),
        ),
    ),
  );
  return el(
    "div",
    {},
    el("div", { class: "so-computador" }, tabelaDoComputador),
    el("div", { class: "so-celular agenda-dias" }, listaDoCelular),
  );
}

/**
 * Avisos amarelos da fila do aparelho, só quando há o que avisar, com o link para a fila:
 * chamadas esperando envio (pendentes ou com falha de conexão, que é tentada de novo
 * sozinha) e chamadas recusadas pelo servidor (precisam de alguém na fila).
 */
function avisosDaFila(naFila) {
  const chamadas = naFila.filter((i) => i.tipo === "atividade");
  const esperando = chamadas.filter((i) => i.situacao === SITUACAO.PENDENTE || (i.situacao === SITUACAO.ERRO && i.repetir)).length;
  const recusadas = chamadas.filter((i) => i.situacao === SITUACAO.ERRO && !i.repetir).length;
  const comLink = (texto, rotulo) => {
    const caixa = avisoAmarelo(texto);
    caixa.append(" · ", el("a", { href: "#/sincronizacao" }, rotulo));
    return caixa;
  };
  return [
    esperando ? comLink(`${esperando} chamada(s) salva(s) no celular, esperando internet`, "Ver fila") : null,
    recusadas ? comLink(`${recusadas} chamada(s) não foram aceitas pelo servidor`, "Ver detalhes") : null,
  ];
}

/**
 * Encontros da semana do programa escolhido, com a situação de cada chamada.
 * papel: id da plataforma ("educador", "coordenacao"…); o educador tem "Fazer chamada"
 * em destaque na lista do celular. podeRegistrar: quem faz a chamada (educador e
 * coordenação); os demais só consultam.
 */
export function mostrarAgenda(container, { programaInicial = "", podeRegistrar = false, papel = "", fila, hoje = hojeIso(), ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const educador = papel === "educador";
  const conteudo = el("div", {});
  const programa = el("select", { name: "programa", class: "filter-control", "aria-label": "Programa" });
  const periodo = el("strong", { class: "agenda-periodo" });
  let semana = inicioDaSemana(hoje);

  function carregar() {
    const id = programa.value;
    const fim = somarDias(semana, 6);
    periodo.textContent = `${dataBr(semana).slice(0, 5)} a ${dataBr(fim)}`;
    if (!id) return conteudo.replaceChildren(cartao("Agenda", "", vazio("Nenhum programa", "Os encontros das turmas aparecem aqui.")));
    return carregarNaTela(
      conteudo,
      async () => {
        const [agenda, naFila] = await Promise.all([
          consultarComCopia(`agenda:${id}:${semana}`, () => chamadas.obterAgenda(id, { inicio: semana, fim })),
          fila ? fila.listar() : [],
        ]);
        return { ...agenda, naFila };
      },
      ({ dados: encontros, copiaDe, naFila }) =>
        el(
          "div",
          { class: "stack" },
          avisoDeCopia(copiaDe, "a agenda"),
          avisosDaFila(naFila),
          encontros.length
            ? el("section", { class: "card" }, agendaEmDoisFormatos(id, encontros, naFila, { podeRegistrar, hoje, educador }))
            : cartao("Agenda", "", vazio("Nenhum encontro nesta semana", "As turmas do programa não têm encontros previstos neste período.")),
        ),
    );
  }

  const mudarSemana = (dias) => () => {
    semana = somarDias(semana, dias);
    carregar();
  };
  const navegacao = el(
    "div",
    { class: "actions agenda-semana" },
    el("button", { type: "button", class: "btn small", onclick: mudarSemana(-7) }, "← Anterior"),
    periodo,
    el("button", { type: "button", class: "btn small", onclick: mudarSemana(7) }, "Próxima →"),
  );

  programa.addEventListener("change", carregar);
  return carregarNaTela(
    container,
    () => consultarComCopia("programas", () => chamadas.listarProgramas()),
    ({ dados: programas }) => {
      programa.replaceChildren(...programas.map((p) => el("option", { value: p.id }, p.nome)));
      programa.value = programas.some((p) => p.id === programaInicial) ? programaInicial : programas[0]?.id || "";
      queueMicrotask(carregar);
      return el("div", { class: "stack" }, el("div", { class: "toolbar" }, el("div", { class: "filters" }, programa), navegacao), conteudo);
    },
  );
}

// --- Fazer a chamada (uma página) ------------------------------------------------------

// Opções de presença: [opção, rótulo do botão, o que vai para a API]. A falta justificada
// vai para a API como ausência com justificativa, e por isso o motivo é obrigatório.
const PRESENCAS = [
  ["Presente", "Veio", { presente: true }],
  ["Ausente", "Faltou", { presente: false }],
  ["Falta justificada", "Justif.", { presente: false, justificada: true }],
];
const REGRA_DA_PRESENCA = Object.fromEntries(PRESENCAS.map(([opcao, , regra]) => [opcao, regra]));

/** Quem estava matriculado na turma na data do encontro (mesma regra da API). */
export function matriculadosNaData(turma, data) {
  const todas = [...(turma.matriculas || []), ...(turma.desligadas || [])];
  const vistos = new Map();
  for (const m of todas) {
    if (!m.data_entrada || m.data_entrada > data) continue;
    if (m.data_saida && m.data_saida <= data) continue;
    vistos.set(m.pessoa_id, m.pessoa);
  }
  return [...vistos.entries()].map(([pessoa_id, pessoa]) => ({ pessoa_id, pessoa })).sort((a, b) => a.pessoa.localeCompare(b.pessoa, "pt-BR"));
}

const DATA_NO_FUTURO = "A data do encontro não pode estar no futuro.";

/**
 * O primeiro problema que impede salvar a chamada (ou ""), na ordem da página: data,
 * quem veio (todos marcados, motivo da justificada) e o que aconteceu.
 * presencas: Map pessoa_id -> { opcao, motivo }.
 */
export function validarChamada({ data, conteudo, presencas, pessoas }, hoje) {
  if (!data) return "Informe a data do encontro.";
  if (data > hoje) return DATA_NO_FUTURO;
  if (!pessoas.length) return "Nenhuma pessoa estava matriculada na turma nessa data.";
  const semMarcacao = pessoas.filter((p) => !presencas.get(p.pessoa_id)?.opcao);
  if (semMarcacao.length) return `Selecione a presença de todos: falta ${semMarcacao.map((p) => p.pessoa).join(", ")}.`;
  const semMotivo = pessoas.filter((p) => presencas.get(p.pessoa_id).opcao === "Falta justificada" && !presencas.get(p.pessoa_id).motivo?.trim());
  if (semMotivo.length) return `Informe o motivo da falta justificada de ${semMotivo.map((p) => p.pessoa).join(", ")}.`;
  if (!String(conteudo || "").trim()) return "Informe o conteúdo e as ocorrências do encontro.";
  return "";
}

/** Problema com um arquivo de evidência (ou vazio). */
export function validarArquivo(arquivo) {
  if (!arquivo.size) return `${arquivo.name}: arquivo vazio.`;
  if (arquivo.size > TAMANHO_MAXIMO) return `${arquivo.name}: maior que 5 MB.`;
  if (arquivo.type && !TIPOS_ACEITOS.includes(arquivo.type)) return `${arquivo.name}: envie foto (JPG, PNG, WEBP, HEIC) ou PDF.`;
  return "";
}

/** O que vai para a API na chamada, a partir das opções marcadas. */
export function presencasParaApi(pessoas, presencas) {
  return pessoas.map((p) => {
    const { opcao, motivo = "" } = presencas.get(p.pessoa_id);
    const regra = REGRA_DA_PRESENCA[opcao];
    return { pessoa_id: p.pessoa_id, presente: regra.presente, justificativa: regra.justificada ? motivo.trim() : null };
  });
}

/**
 * A chamada do encontro numa página: cabeçalho (turma, data, horário, local), Quem veio?,
 * O que aconteceu?, Fotos (opcional) e o destaque "Salvar chamada". Salvar grava na fila
 * do aparelho; com conexão, a fila envia em seguida.
 */
export function mostrarRegistro(
  container,
  programaId,
  turmaId,
  dataInicial,
  { fila, ir = () => {}, avisar = () => {}, online = estaOnline, hoje = hojeIso(), ...substitutos } = {},
) {
  const chamadas = { ...API_PADRAO, ...substitutos };

  function pagina({ dados: turma, copiaDe }) {
    const t = turma.turma;
    // A data vem da agenda (ou é hoje); uma data no futuro é recusada ao salvar.
    const data = dataInicial || hoje;
    const pessoas = matriculadosNaData(turma, data);
    // Ids próprios: o app.js do protótipo tem tratadores globais para os ids da demonstração.
    const conteudo = el("textarea", { id: "f-conteudo", name: "conteudo", maxlength: 5000, required: true });
    const presencas = new Map();
    const arquivos = [];
    const erro = el("div", { id: "registro-erro", role: "alert" });
    const redesenhos = [];

    const mostrarErro = (texto) => {
      erro.replaceChildren(texto ? el("div", { class: "info-box red" }, el("span", {}, texto)) : "");
    };

    // Quem veio? · três botões por pessoa; com Justif., o campo do motivo.
    function linhaDaPessoa({ pessoa_id, pessoa }) {
      const motivo = el("input", {
        type: "text",
        name: `motivo-${pessoa_id}`,
        class: "attendance-motivo",
        placeholder: "Motivo da falta",
        maxlength: 1000,
        "aria-label": `Motivo da falta de ${pessoa}`,
        hidden: true,
      });
      const botoes = PRESENCAS.map(([opcao, rotulo]) =>
        el(
          "button",
          {
            type: "button",
            class: "seg-opt",
            "aria-pressed": "false",
            onclick: () => {
              presencas.set(pessoa_id, { opcao, motivo: motivo.value });
              redesenhar();
            },
          },
          rotulo,
        ),
      );
      function redesenhar() {
        const atual = presencas.get(pessoa_id)?.opcao || "";
        botoes.forEach((b, i) => b.setAttribute("aria-pressed", String(PRESENCAS[i][0] === atual)));
        motivo.hidden = atual !== "Falta justificada";
      }
      redesenhos.push(redesenhar);
      motivo.addEventListener("input", () => presencas.set(pessoa_id, { ...presencas.get(pessoa_id), motivo: motivo.value }));
      return el(
        "div",
        { class: "attendance", "data-pessoa": pessoa_id },
        el("div", { class: "person" }, avatar(pessoa, "green"), el("strong", {}, pessoa)),
        el("div", { class: "attendance-escolha" }, el("div", { class: "seg", role: "group", "aria-label": `Presença de ${pessoa}` }, botoes), motivo),
      );
    }

    const todosPresentes = () => {
      for (const p of pessoas) presencas.set(p.pessoa_id, { opcao: "Presente", motivo: "" });
      redesenhos.forEach((r) => r());
    };

    // Fotos (opcional)
    const listaDeArquivos = el("div", { id: "registro-evidencias-lista" });
    const montarArquivos = () =>
      listaDeArquivos.replaceChildren(
        ...arquivos.map((arquivo, indice) =>
          el(
            "div",
            { class: "file-item" },
            el("span", {}, arquivo.name, el("small", {}, tamanhoLegivel(arquivo.size))),
            el("button", { type: "button", class: "btn small", onclick: () => (arquivos.splice(indice, 1), montarArquivos()) }, "Remover"),
          ),
        ),
      );
    const seletor = el("input", { id: "registro-evidencias", name: "evidencias", type: "file", multiple: true, accept: "image/*,.pdf", "aria-label": "Adicionar foto ou documento" });
    seletor.addEventListener("change", () => {
      const escolhidos = [...seletor.files];
      arquivos.push(...escolhidos.filter((a) => !validarArquivo(a)));
      seletor.value = "";
      mostrarErro(escolhidos.map(validarArquivo).filter(Boolean).join(" "));
      montarArquivos();
    });

    async function concluir(botao) {
      botao.disabled = true;
      try {
        await fila.adicionarRegistro({
          programaId,
          turmaId,
          turma: t.nome,
          data,
          conteudo: conteudo.value.trim(),
          presencas: presencasParaApi(pessoas, presencas),
          evidencias: arquivos.map((arquivo) => ({ arquivo, nome: arquivo.name })),
        });
      } catch {
        botao.disabled = false;
        return mostrarErro("Não foi possível guardar o registro neste aparelho. Verifique o espaço livre e tente de novo.");
      }
      if (online()) {
        fila.sincronizar();
        avisar("Atividade e chamada registradas. Enviando…");
      } else {
        avisar("Atividade salva no dispositivo.");
      }
      ir("/sincronizacao");
    }

    const barra = acoes({ principal: { rotulo: "Salvar chamada", aoClicar: () => salvar() } });
    const botaoSalvar = barra.querySelector(".btn.primary");

    function salvar() {
      if (botaoSalvar.disabled) return undefined;
      const problema = validarChamada({ data, conteudo: conteudo.value, presencas, pessoas }, hoje);
      if (problema) return mostrarErro(problema);
      mostrarErro("");
      return concluir(botaoSalvar);
    }

    function enviar(evento) {
      evento.preventDefault();
      // O app tem um tratador global de submit para os formulários do protótipo.
      evento.stopPropagation();
      return salvar();
    }

    montarArquivos();
    // Data no futuro: avisa já ao abrir, antes de a pessoa preencher tudo.
    if (data > hoje) mostrarErro(DATA_NO_FUTURO);
    const quando = data === hoje ? "Hoje" : `${diaDaSemana(data)} ${dataBr(data)}`;
    return el(
      "div",
      { class: "stack" },
      avisoDeCopia(copiaDe, "a lista da turma"),
      el(
        "section",
        { class: "card wizard" },
        el(
          "form",
          { id: "registro-encontro", novalidate: true, onsubmit: enviar },
          el(
            "div",
            { class: "form-body" },
            el("div", { class: "chamada-cabecalho" }, el("strong", {}, t.nome), el("small", {}, `${quando}, ${hora(t.hora_inicio)}–${hora(t.hora_fim)} · ${t.espaco}`)),
            erro,
            el(
              "div",
              {},
              el("div", { class: "row-top" }, el("h2", {}, "Quem veio?"), el("button", { type: "button", class: "btn btn--sec small", onclick: todosPresentes }, "Todos presentes")),
              pessoas.length ? pessoas.map(linhaDaPessoa) : vazio("Ninguém matriculado nessa data", "Confira a data do encontro na agenda."),
            ),
            el("div", {}, el("h2", {}, "O que aconteceu?"), el("div", { class: "field" }, el("label", { for: "f-conteudo" }, "Conteúdo e ocorrências"), conteudo)),
            el(
              "div",
              {},
              el("h2", {}, "Fotos"),
              el("p", { class: "muted" }, "Opcional. Até 5 MB por arquivo, fotos ou PDF."),
              el("div", { class: "dropzone" }, el("p", {}, "Adicionar foto ou documento"), seletor),
              listaDeArquivos,
            ),
            online() ? null : aviso("Sem conexão: a chamada fica salva no celular e é enviada quando a internet voltar.", "amber"),
            el("div", { class: "acoes-direita chamada-salvar" }, barra),
          ),
        ),
      ),
    );
  }

  return carregarNaTela(container, () => consultarComCopia(`turma:${programaId}:${turmaId}`, () => chamadas.obterTurma(programaId, turmaId)), pagina);
}

// --- Fila local ----------------------------------------------------------------------

function descreverItem(item) {
  if (item.tipo === "atividade") {
    const presentes = item.dados.presencas.filter((p) => p.presente).length;
    return { titulo: `Chamada · ${item.turma}`, detalhe: `${presentes} presente(s), ${item.dados.presencas.length - presentes} ausência(s)` };
  }
  return { titulo: `Evidência · ${item.nome}`, detalhe: `${item.turma}${item.tamanho ? ` · ${tamanhoLegivel(item.tamanho)}` : ""}` };
}

function situacaoDoItem(item, itens) {
  if (item.situacao === SITUACAO.ENVIADO) return { selo: badge(`Enviado em ${momento(item.enviadoEm)}`, "green"), erro: [] };
  if (item.situacao === SITUACAO.ERRO) {
    return {
      selo: badge("Erro no envio", "red"),
      erro: [
        el("small", { class: "fila-erro", role: "alert" }, item.erro),
        item.repetir ? el("small", { class: "fila-erro-dica" }, "Será tentado de novo quando a conexão voltar.") : null,
      ],
    };
  }
  if (item.tipo === "evidencia") {
    const encontro = itens.find((i) => i.id === item.atividadeRegistroId);
    if (encontro && encontro.situacao !== SITUACAO.ENVIADO) return { selo: badge("Aguardando o envio da chamada", "amber"), erro: [] };
  }
  return { selo: badge("Aguardando sincronização", "amber"), erro: [] };
}

// --- Encontro registrado (T-89) --------------------------------------------------------

/** "Presente", "Ausente" ou "Falta justificada", como no registro. */
export const situacaoDaPresenca = (p) => (p.presente ? "Presente" : p.justificativa ? "Falta justificada" : "Ausente");
const TOM_DA_PRESENCA = { Presente: "green", Ausente: "amber", "Falta justificada": "gray" };

/**
 * Encontro já registrado: registro da atividade, chamada (presentes, ausentes e faltas
 * justificadas com o motivo) e evidências com "Baixar". A API aplica a regra de acesso às
 * pessoas da US-03 (a direção vê acesso restrito) e audita cada download.
 */
export function mostrarEncontro(container, programaId, atividadeId, { avisar = () => {}, ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };

  async function baixar(evidencia, botao) {
    botao.disabled = true;
    try {
      const arquivo = await chamadas.baixarEvidencia(programaId, evidencia.id);
      const endereco = URL.createObjectURL(arquivo);
      const link = el("a", { href: endereco, download: evidencia.nome_arquivo, hidden: true });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(endereco), 60000);
    } catch (e) {
      avisar(e?.detalhe || e?.message || "Não foi possível baixar o arquivo.");
    } finally {
      botao.disabled = false;
    }
  }

  function chamada(a) {
    if (!a.chamada.length) return vazio("Sem chamada", "Ninguém estava matriculado neste encontro.");
    const linhas = a.chamada.map((p) => {
      const situacao = situacaoDaPresenca(p);
      return el(
        "tr",
        {},
        el("td", {}, el("a", { href: `#/pessoas/${encodeURIComponent(p.pessoa_id)}` }, p.pessoa)),
        el("td", {}, badge(situacao, TOM_DA_PRESENCA[situacao])),
        el("td", {}, p.justificativa || "—"),
      );
    });
    return tabela(["Pessoa", "Presença", "Motivo da falta"], linhas);
  }

  function evidencias(a) {
    if (!a.evidencias.length) return vazio("Sem evidências", "Nenhuma foto ou documento foi vinculado a este encontro.");
    return el(
      "div",
      {},
      a.evidencias.map((ev) =>
        el(
          "div",
          { class: "file-item" },
          el(
            "span",
            {},
            ev.nome_arquivo,
            el("small", {}, `${ev.autor} · ${dataBr(ev.data)} · ${tamanhoLegivel(ev.tamanho)}${ev.descricao ? ` · ${ev.descricao}` : ""}`),
          ),
          el("button", { type: "button", class: "btn small", onclick: (e) => baixar(ev, e.currentTarget) }, "Baixar"),
        ),
      ),
    );
  }

  return carregarNaTela(container, () => chamadas.obterAtividade(programaId, atividadeId), (a) => {
    const justificadas = a.chamada.filter((p) => !p.presente && p.justificativa).length;
    const detalhes = [
      ["Turma", a.turma],
      ["Data", `${diaDaSemana(a.data)} ${dataBr(a.data)}`],
      ["Educador", a.educador],
      ["Presença", `${a.presentes} presente(s), ${a.ausentes} ausência(s)${justificadas ? `, ${justificadas} justificada(s)` : ""}`],
    ];
    return el(
      "div",
      { class: "detail-grid" },
      el(
        "div",
        { class: "stack" },
        secao(
          "Registro da atividade",
          a.turma,
          el(
            "div",
            {},
            el("dl", { class: "details" }, detalhes.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v)))),
            el("h3", {}, "Conteúdo trabalhado"),
            el("p", {}, a.conteudo),
            a.observacao ? el("h3", {}, "Observação") : null,
            a.observacao ? el("p", {}, a.observacao) : null,
          ),
        ),
        cartao("Frequência", "Chamada do encontro", chamada(a)),
      ),
      secao("Evidências", "Arquivos vinculados ao encontro; cada download fica registrado", evidencias(a)),
    );
  });
}

/** A fila do aparelho: confirmação de cada envio, erros visíveis e o que fazer. */
export function mostrarSincronizacao(container, { fila, online = estaOnline, avisar = () => {} } = {}) {
  let enviando = false;

  async function agir(fazer, mensagem) {
    enviando = true;
    await desenhar();
    try {
      const resultado = await fazer();
      if (mensagem && resultado) avisar(mensagem(resultado));
    } finally {
      enviando = false;
      await desenhar();
    }
  }

  const sincronizar = () =>
    agir(
      () => fila.sincronizar(),
      (r) => (r.enviados ? `${r.enviados} registro(s) sincronizado(s).` : r.falhas ? "O envio falhou. Veja o erro em cada registro." : "Nenhum registro pendente."),
    );

  function acoesDoItem(item) {
    if (item.situacao !== SITUACAO.ERRO) return [];
    return [
      el("button", { type: "button", class: "btn small", disabled: !online() || enviando, onclick: () => agir(() => fila.tentarDeNovo(item.id)) }, "Tentar de novo"),
      el("button", { type: "button", class: "btn small", onclick: () => agir(() => fila.descartar(item.id)) }, "Descartar"),
    ];
  }

  function filaEmDoisFormatos(itens) {
    // A situação é montada de novo para cada formato: um elemento do DOM só fica num lugar.
    const linhas = itens.map((item) => ({ item, ...descreverItem(item) }));
    const tabelaDoComputador = tabela(
      ["Atividade", "Data", "Situação", ""],
      linhas.map(({ item, titulo, detalhe }) => {
        const { selo, erro } = situacaoDoItem(item, itens);
        return el(
          "tr",
          {},
          el("td", {}, titulo, el("small", {}, detalhe)),
          el("td", {}, dataBr(item.data)),
          el("td", {}, selo, erro),
          el("td", {}, acoesDoItem(item).length ? el("div", { class: "actions" }, acoesDoItem(item)) : "—"),
        );
      }),
    );
    const cartoes = linhas.map(({ item, titulo, detalhe }) => {
      const { selo, erro } = situacaoDoItem(item, itens);
      return cartaoDoCelular({
        titulo,
        situacao: selo,
        meta: detalhe,
        extra: [...erro, acoesDoItem(item).length ? el("div", { class: "actions" }, acoesDoItem(item)) : null],
        inferior: [dataBr(item.data)],
      });
    });
    return emDoisFormatos(tabelaDoComputador, cartoes, `${itens.length} registro(s) no dispositivo`);
  }

  async function desenhar() {
    const itens = await fila.listar();
    const conectado = online();
    const aguardando = itens.filter((i) => i.situacao !== SITUACAO.ENVIADO).length;
    const enviados = itens.length - aguardando;
    container.replaceChildren(
      el(
        "div",
        { class: "stack" },
        conectado
          ? aviso(enviando ? "Sincronizando os registros…" : "Conectado. Os registros são enviados assim que concluídos.")
          : aviso("Sem conexão. Os registros ficam guardados neste dispositivo e são enviados quando a conexão voltar.", "amber"),
        fila.persistente ? null : aviso("Este navegador não guarda a fila: não feche a página antes do envio.", "red"),
        cartao(
          "Fila local",
          `${aguardando} registro(s) aguardando`,
          itens.length ? filaEmDoisFormatos(itens) : vazio("Tudo em dia", "Nenhum registro aguardando envio."),
          el(
            "div",
            { class: "actions" },
            enviados ? el("button", { type: "button", class: "btn small", disabled: enviando, onclick: () => agir(() => fila.limparEnviados()) }, "Limpar enviados") : null,
            el("button", { type: "button", class: "btn primary", disabled: !conectado || enviando || !aguardando, onclick: sincronizar }, "Sincronizar agora"),
          ),
        ),
      ),
    );
  }

  const parar = fila.aoMudar(() => {
    if (!container.isConnected) return parar();
    if (!enviando) desenhar();
  });
  return desenhar();
}
