// Rede de proteção ligada à API da T-66 (T-67 · US-08): visitas, encaminhamentos e
// providências de proteção, com o retorno da rede.
//
// - Lista: os registros dos programas que a pessoa consulta, pendentes primeiro. O
//   encaminhamento com o retorno vencido recebe destaque (linha, situação e aviso no topo).
// - Novo registro: a possível violação de direitos só é enviada com a providência, e o
//   encaminhamento só com o prazo de retorno (as mesmas regras da API).
// - Detalhe: o acompanhamento e, para quem acompanha a rede, o registro do retorno.
//
// Quem decide o acesso é a API: a coordenação consulta sem editar e, nos registros com
// sigilo reforçado, vê só que eles existem (`conteudo_restrito`). A tela só esconde os
// botões de quem não registra (`podeRegistrar`) e mostra o 403 como acesso restrito.

import * as api from "../base/api.js";
import { ErroApi } from "../base/api.js";
import { carregarNaTela } from "../base/estados.js";
import { el, secao } from "../base/dom.js";
import { abrirFormulario, campo, hojeIso, selecao } from "../base/formulario.js";

const API_PADRAO = {
  listarProgramas: api.listarProgramas,
  listarPessoas: api.listarPessoas,
  listarRegistrosDaRede: api.listarRegistrosDaRede,
  obterRegistroDaRede: api.obterRegistroDaRede,
  registrarNaRede: api.registrarNaRede,
  registrarRetornoDaRede: api.registrarRetornoDaRede,
};

export const TIPOS = [
  ["encaminhamento", "Encaminhamento"],
  ["visita_domiciliar", "Visita domiciliar"],
  ["protecao_direitos", "Proteção de direitos"],
];

export const SITUACOES = [
  ["retorno_vencido", "Retorno vencido"],
  ["aguardando_retorno", "Aguardando retorno"],
  ["registrado", "Registrado"],
  ["concluido", "Concluído"],
];

const TOM_DA_SITUACAO = { retorno_vencido: "red", aguardando_retorno: "amber", registrado: "gray", concluido: "green" };

// --- Apoio ---------------------------------------------------------------------------

export const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
const rotaDoRegistro = (id) => `#/rede/${encodeURIComponent(id)}`;
const badge = (texto, tom = "") => el("span", { class: `badge ${tom}`.trim() }, texto);
const vazio = (titulo, texto) => el("div", { class: "empty" }, el("h2", {}, titulo), el("p", {}, texto));
const aviso = (texto, tom = "") => el("div", { class: `info-box ${tom}`.trim(), role: tom === "red" ? "alert" : null }, el("span", {}, texto));
const situacao = (r) => badge(r.situacao_nome, TOM_DA_SITUACAO[r.situacao]);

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

/** Dias entre o prazo e hoje (0 no próprio dia). */
export function diasDeAtraso(prazo, hoje = hojeIso()) {
  if (!prazo) return 0;
  const dia = (iso) => Date.UTC(...String(iso).slice(0, 10).split("-").map((n, i) => Number(n) - (i === 1 ? 1 : 0)));
  return Math.max(0, Math.round((dia(hoje) - dia(prazo)) / 86400000));
}

/** "vencido há 3 dias" */
export function textoDoAtraso(prazo, hoje = hojeIso()) {
  const dias = diasDeAtraso(prazo, hoje);
  return dias === 1 ? "vencido há 1 dia" : `vencido há ${dias} dias`;
}

/**
 * Problema que impede enviar o registro (ou vazio). As regras da API: relato sempre;
 * prazo de retorno no encaminhamento; providência na proteção de direitos; o prazo não
 * vem antes da data.
 */
export function validarRegistro({ pessoa_id, tipo, data, prazo_retorno, relato, providencias }) {
  const faltando = [
    !pessoa_id && "a pessoa",
    !tipo && "o tipo",
    !data && "a data",
    !String(relato || "").trim() && "o relato",
    tipo === "encaminhamento" && !prazo_retorno && "o prazo de retorno",
  ].filter(Boolean);
  if (faltando.length) return `Informe ${faltando.join(", ")}.`;
  if (tipo === "protecao_direitos" && !String(providencias || "").trim()) {
    return "Possível violação de direitos: registre a providência tomada antes de salvar.";
  }
  if (prazo_retorno && prazo_retorno < data) return "O prazo de retorno não pode ser anterior à data do registro.";
  return "";
}

/** Problema que impede registrar o retorno (ou vazio). */
export function validarRetorno({ data, relato }, dataDoRegistro = "") {
  const faltando = [!data && "a data", !String(relato || "").trim() && "o relato"].filter(Boolean);
  if (faltando.length) return `Informe ${faltando.join(" e ")} do retorno.`;
  if (dataDoRegistro && data < dataDoRegistro) return "A data do retorno não pode ser anterior à data do registro.";
  return "";
}

const semAcento = (texto) =>
  String(texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Registros cuja pessoa, família, tipo ou destino contém o texto buscado (sem acento). */
export function filtrarRegistros(registros, busca) {
  const termo = semAcento(busca).trim();
  if (!termo) return registros;
  return registros.filter((r) => [r.pessoa, r.familia, r.tipo_nome, r.destino].some((v) => semAcento(v).includes(termo)));
}

const motivoDoErro = (erro) => (erro instanceof ErroApi ? erro.detalhe || erro.message : "Não foi possível salvar. Tente de novo.");

// --- Lista ---------------------------------------------------------------------------

function prazo(r, hoje) {
  if (!r.prazo_retorno) return "Sem prazo";
  if (r.retorno_vencido) return [dataBr(r.prazo_retorno), el("small", { class: "texto-vencido" }, textoDoAtraso(r.prazo_retorno, hoje))];
  if (r.retorno_em) return [dataBr(r.prazo_retorno), el("small", {}, `retorno em ${dataBr(r.retorno_em)}`)];
  return dataBr(r.prazo_retorno);
}

function linhaDoRegistro(r, { nomeDoPrograma, podeRegistrar, hoje }) {
  const acao = r.conteudo_restrito
    ? el("span", { class: "muted", title: "Só a assistência social do programa abre este registro" }, "Sigilo reforçado")
    : el("a", { class: "btn small", href: rotaDoRegistro(r.id) }, podeRegistrar && r.situacao !== "concluido" ? "Acompanhar" : "Consultar");
  return el(
    "tr",
    { class: r.retorno_vencido ? "linha-vencida" : null },
    el("td", {}, el("a", { href: `#/pessoas/${encodeURIComponent(r.pessoa_id)}` }, r.pessoa), el("small", {}, r.familia)),
    el("td", {}, r.tipo_nome, el("small", {}, `${dataBr(r.data)} · ${nomeDoPrograma(r.programa_id)}`)),
    el("td", {}, r.conteudo_restrito ? "Conteúdo restrito" : r.destino || "—"),
    el("td", {}, prazo(r, hoje)),
    el("td", {}, situacao(r)),
    el("td", {}, acao),
  );
}

/** Aviso do topo com os retornos vencidos da lista (o destaque do critério da T-67). */
function avisoDosVencidos(registros) {
  const vencidos = registros.filter((r) => r.retorno_vencido).length;
  if (!vencidos) return null;
  return aviso(
    vencidos === 1
      ? "1 registro com o retorno da rede vencido. Cobre o retorno ou registre o que a rede respondeu."
      : `${vencidos} registros com o retorno da rede vencido. Cobre o retorno ou registre o que a rede respondeu.`,
    "red",
  );
}

/** Registros da rede que a pessoa consulta, com filtros de programa e situação e busca. */
export function mostrarRede(container, { podeRegistrar = false, programaInicial = "", hoje = hojeIso(), ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const lista = el("div", {});
  const busca = el("input", {
    name: "busca",
    type: "search",
    class: "filter-control rede-busca",
    placeholder: "Buscar pessoa ou local",
    "aria-label": "Buscar registro da rede pelo nome da pessoa, da família ou pelo destino",
  });
  const programa = el("select", { name: "programa", class: "filter-control", "aria-label": "Programa" });
  const filtroSituacao = el(
    "select",
    { name: "situacao", class: "filter-control", "aria-label": "Situação do acompanhamento" },
    el("option", { value: "" }, "Todas as situações"),
    SITUACOES.map(([valor, rotulo]) => el("option", { value: valor }, rotulo)),
  );
  let carregados = [];
  let nomes = new Map();
  const nomeDoPrograma = (id) => nomes.get(id) || id;

  function mostrarLista() {
    const visiveis = filtrarRegistros(carregados, busca.value);
    let corpo;
    if (visiveis.length) {
      corpo = tabela(
        ["Pessoa", "Tipo", "Destino / local", "Prazo de retorno", "Situação", ""],
        visiveis.map((r) => linhaDoRegistro(r, { nomeDoPrograma, podeRegistrar, hoje })),
      );
    } else if (carregados.length) {
      corpo = vazio("Nenhum registro encontrado", "Nenhuma pessoa, família ou destino com esse nome nos registros filtrados.");
    } else {
      corpo = vazio("Nenhum registro", "Visitas, encaminhamentos e providências de proteção aparecem aqui.");
    }
    return [avisoDosVencidos(visiveis), cartao("Visitas, encaminhamentos e providências", "Vencidos e pendentes primeiro", corpo)];
  }

  function carregar() {
    return carregarNaTela(
      lista,
      () => chamadas.listarRegistrosDaRede({ programaId: programa.value, situacao: filtroSituacao.value }),
      (registros) => {
        carregados = registros;
        return el("div", { class: "stack" }, mostrarLista());
      },
    );
  }

  programa.addEventListener("change", carregar);
  filtroSituacao.addEventListener("change", carregar);
  busca.addEventListener("input", () => lista.firstElementChild?.replaceChildren(...mostrarLista().filter(Boolean)));
  return carregarNaTela(container, () => chamadas.listarProgramas(), (programas) => {
    nomes = new Map(programas.map((p) => [p.id, p.nome]));
    programa.replaceChildren(el("option", { value: "" }, "Todos os programas"), ...programas.map((p) => el("option", { value: p.id }, p.nome)));
    programa.value = programas.some((p) => p.id === programaInicial) ? programaInicial : "";
    queueMicrotask(carregar);
    return el("div", { class: "stack" }, el("div", { class: "toolbar" }, el("div", { class: "filters" }, programa, filtroSituacao, busca)), lista);
  });
}

// --- Novo registro -------------------------------------------------------------------

const DICAS_DO_TIPO = {
  encaminhamento: "Encaminhamento: o prazo de retorno é obrigatório. Vencido o prazo sem retorno, você recebe o aviso.",
  visita_domiciliar: "Visita domiciliar: registre quem participou e o que foi observado.",
  protecao_direitos: "Possível violação de direitos: o registro recebe sigilo reforçado e só é salvo com a providência tomada.",
};

/** Formulário de um novo registro da rede; ao salvar, abre o registro criado. */
export function mostrarNovoRegistro(container, { pessoaInicial = "", hoje = hojeIso(), ir = () => {}, avisar = () => {}, ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };

  return carregarNaTela(container, () => chamadas.listarPessoas(), (pessoas) => {
    const pessoa = selecao(
      "pessoa_id",
      pessoas.map((p) => [p.id, p.programa ? `${p.nome} · ${p.programa}` : p.nome]),
      { vazio: "Selecione a pessoa" },
    );
    pessoa.value = pessoas.some((p) => p.id === pessoaInicial) ? pessoaInicial : "";
    const tipo = selecao("tipo", TIPOS);
    tipo.value = "encaminhamento";
    const data = el("input", { name: "data", type: "date", required: true });
    data.value = hoje;
    const prazoRetorno = el("input", { name: "prazo_retorno", type: "date" });
    const destino = el("input", { name: "destino", type: "text", maxlength: 300 });
    const participantes = el("input", { name: "participantes", type: "text", maxlength: 300 });
    const relato = el("textarea", { name: "relato", rows: 5, required: true, maxlength: 5000 });
    const providencias = el("textarea", { name: "providencias", rows: 4, maxlength: 5000 });
    const dica = aviso(DICAS_DO_TIPO.encaminhamento);
    const erro = el("div", { class: "error-message", role: "alert", hidden: true });
    const salvar = el("button", { type: "submit", class: "btn primary" }, "Salvar registro");
    const rotuloDoPrazo = el("label", { for: "rede-prazo" }, "Prazo de retorno");
    const rotuloDaProvidencia = el("label", { for: "rede-providencias" }, "Providências");

    function aoMudarTipo() {
      const t = tipo.value;
      dica.className = `info-box${t === "protecao_direitos" ? " amber" : ""}`;
      dica.replaceChildren(el("span", {}, DICAS_DO_TIPO[t] || ""));
      rotuloDoPrazo.textContent = t === "encaminhamento" ? "Prazo de retorno (obrigatório)" : "Prazo de retorno (opcional)";
      rotuloDaProvidencia.textContent = t === "protecao_direitos" ? "Providências (obrigatório)" : "Providências";
      prazoRetorno.required = t === "encaminhamento";
      providencias.required = t === "protecao_direitos";
    }
    tipo.addEventListener("change", aoMudarTipo);
    aoMudarTipo();

    const ler = () => ({
      pessoa_id: pessoa.value,
      tipo: tipo.value,
      data: data.value,
      prazo_retorno: prazoRetorno.value || null,
      destino: destino.value.trim() || null,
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
      const problema = validarRegistro(dados);
      if (problema) return mostrarErro(problema);
      erro.hidden = true;
      salvar.disabled = true;
      let registro;
      try {
        registro = await chamadas.registrarNaRede(dados);
      } catch (e) {
        salvar.disabled = false;
        return mostrarErro(motivoDoErro(e));
      }
      avisar("Registro da rede salvo.");
      ir(`/rede/${registro.id}`);
    }

    const comRotulo = (id, rotulo, entrada, { largo = false } = {}) => {
      entrada.id = id;
      return el("div", { class: largo ? "field wide" : "field" }, rotulo, entrada);
    };

    return el(
      "section",
      { class: "card form-card" },
      el(
        "form",
        { class: "form-body", novalidate: true, onsubmit: enviar },
        dica,
        erro,
        el(
          "div",
          { class: "form-grid" },
          campo("rede-pessoa", "Pessoa atendida", pessoa, { dica: "O registro fica no programa e na família da pessoa." }),
          campo("rede-tipo", "Tipo de registro", tipo),
          campo("rede-data", "Data", data),
          comRotulo("rede-prazo", rotuloDoPrazo, prazoRetorno),
          campo("rede-destino", "Destino ou local", destino, { dica: "Serviço da rede (CRAS, CREAS, Conselho Tutelar…) ou endereço da visita." }),
          campo("rede-participantes", "Participantes da visita ou ação", participantes),
          campo("rede-relato", "Situação e relato", relato, { largo: true }),
          comRotulo("rede-providencias", rotuloDaProvidencia, providencias, { largo: true }),
        ),
        el("div", { class: "acoes-direita acoes-rodape actions" }, el("a", { class: "btn", href: "#/rede" }, "Cancelar"), salvar),
      ),
    );
  });
}

// --- Detalhe -------------------------------------------------------------------------

function avisoDoRegistro(r, hoje) {
  if (r.situacao === "concluido") return aviso(`Retorno registrado em ${dataBr(r.retorno_em)}. Acompanhamento concluído.`);
  if (r.retorno_vencido) return aviso(`O retorno da rede venceu em ${dataBr(r.prazo_retorno)} (${textoDoAtraso(r.prazo_retorno, hoje)}).`, "red");
  if (r.tipo === "protecao_direitos") return aviso("Registro com sigilo reforçado: só a assistência social do programa abre o conteúdo.", "amber");
  if (r.prazo_retorno) return aviso(`Acompanhe o retorno até ${dataBr(r.prazo_retorno)}.`);
  return null;
}

function detalhes(r) {
  const itens = [
    ["Pessoa", el("a", { href: `#/pessoas/${encodeURIComponent(r.pessoa_id)}` }, r.pessoa)],
    ["Família", r.familia],
    ["Tipo", r.tipo_nome],
    ["Data", dataBr(r.data)],
    ["Destino / local", r.destino || "Não informado"],
    ["Participantes", r.participantes || "Não informado"],
    ["Prazo de retorno", r.prazo_retorno ? dataBr(r.prazo_retorno) : "Sem prazo"],
    ["Situação", situacao(r)],
    ["Responsável", r.responsavel],
    ["Sigilo", r.nivel_sigilo_nome],
  ];
  return el("dl", { class: "details" }, itens.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v))));
}

const paragrafo = (texto) => el("p", { class: "texto-do-registro" }, texto);

/** Detalhe do registro da rede, com o registro do retorno para quem acompanha. */
export function mostrarRegistroDaRede(container, registroId, { podeRegistrar = false, hoje = hojeIso(), avisar = () => {}, ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const recarregar = () => mostrarRegistroDaRede(container, registroId, { podeRegistrar, hoje, avisar, ...substitutos });

  function registrarRetorno(r) {
    const data = el("input", { name: "data", type: "date", min: String(r.data).slice(0, 10), max: hoje, required: true });
    data.value = hoje;
    const relato = el("textarea", { name: "relato", rows: 4, required: true, maxlength: 5000 });
    const ler = () => ({ data: data.value, relato: relato.value.trim() });
    abrirFormulario({
      titulo: `Registrar retorno · ${r.pessoa}`,
      aviso: aviso("O retorno conclui o acompanhamento e não pode ser desfeito. Ele entra na trajetória da pessoa, com o seu nome."),
      campos: [campo("retorno-data", "Data do retorno", data), campo("retorno-relato", "O que a rede respondeu", relato, { largo: true })],
      botao: "Registrar retorno",
      validar: () => validarRetorno(ler(), String(r.data).slice(0, 10)),
      enviar: () => chamadas.registrarRetornoDaRede(registroId, ler()),
      aoConcluir: () => {
        avisar("Retorno registrado. Acompanhamento concluído.");
        return recarregar();
      },
    });
  }

  function proximoPasso(r) {
    if (r.situacao === "concluido") {
      return cartao(
        "Retorno da rede",
        `Em ${dataBr(r.retorno_em)}`,
        paragrafo(r.retorno_relato || "—"),
      );
    }
    if (!podeRegistrar) {
      return cartao("Próximo passo", `Situação: ${r.situacao_nome.toLowerCase()}`, el("p", { class: "muted" }, "Consulta sem edição: o retorno é registrado pela assistência social do programa."));
    }
    return cartao(
      "Próximo passo",
      `Situação: ${r.situacao_nome.toLowerCase()}`,
      el(
        "div",
        {},
        el("p", { class: "muted" }, "Quando a rede responder, registre o retorno. O acompanhamento fica concluído e sai dos avisos."),
        el("div", { class: "quick-actions" }, el("button", { type: "button", class: "btn primary", onclick: () => registrarRetorno(r) }, "Registrar retorno")),
      ),
    );
  }

  return carregarNaTela(container, () => chamadas.obterRegistroDaRede(registroId), (r) =>
    el(
      "div",
      { class: "stack" },
      avisoDoRegistro(r, hoje),
      el(
        "div",
        { class: "detail-grid" },
        el(
          "div",
          { class: "stack" },
          secao(`${r.tipo_nome} · ${r.pessoa}`, `Registrado em ${dataBr(r.data)} por ${r.responsavel}`, detalhes(r)),
          secao("Situação e relato", "", paragrafo(r.relato || "—")),
          r.providencias || r.tipo === "protecao_direitos" ? secao("Providências", "", paragrafo(r.providencias || "—")) : null,
        ),
        proximoPasso(r),
      ),
    ),
  );
}
