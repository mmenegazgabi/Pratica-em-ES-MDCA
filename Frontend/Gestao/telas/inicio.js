// Início por papel (#/inicio · spec §7.1).
//
// Todos: a saudação com o primeiro nome. Depois, por papel:
// - Coordenação, Educador, Assistente social e Psicólogo: um cartão com a ação principal
//   do papel (sempre presente, mesmo sem pendência) e "Seus programas", uma linha por
//   programa com a barra de metas (GET /gestao/indicadores, mês atual).
// - Administração: o cartão "Nova conta" e, abaixo, as contas aguardando primeiro acesso.
// - Direção: "Exportar relatório", o que resta no orçamento da MDCA (soma dos orçamentos
//   vigentes dos programas ativos) e a tabela Programa · Metas · Restam do orçamento.
//   Sem avisos. Os encerrados ficam em "Ver encerrados".
//
// As pendências não aparecem aqui como lista: ficam no contador do item de menu do papel
// que as resolve. Os destinos dos botões são os mesmos dos itens do menu único.

import * as api from "../base/api.js";
import { carregarNaTela } from "../base/estados.js";
import { el, secao } from "../base/dom.js";
import { hojeIso } from "../base/formulario.js";
import { menuDaPlataforma } from "../../Shared/menu-plataforma.js";
import { barraDeMeta, orcamentoVigente, saudacao, textoDoOrcamento } from "../../Shared/visual.js";
import { rotaDoRegistro, somarDias } from "./atividades.js";

const API_PADRAO = {
  listarProgramas: api.listarProgramas,
  obterIndicadores: api.obterIndicadores,
  obterAgenda: api.obterAgenda,
  listarAlertas: api.listarAlertas,
  listarContas: api.listarContas,
  listarDespesas: api.listarDespesas,
  listarOrcamentosVigentes: api.listarOrcamentosVigentes,
  listarProjetosDoFinanceiro: api.listarProjetosDoFinanceiro,
};

const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
// O encontro atrasado (sem chamada) de até seis dias atrás ainda pede a chamada.
const DIAS_DA_AGENDA = 6;

const plural = (n, um, varios) => (n === 1 ? um : varios);
const dataCurta = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const diaDaSemana = (iso) => DIAS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
const hora = (texto) => String(texto ?? "").slice(0, 5);
const centavos = (valor) => Math.round(Number(valor || 0) * 100);

/** Destino de um item do menu do papel (o mesmo link do menu único). */
function destinoDoMenu(papel, id, reserva) {
  return menuDaPlataforma(papel, { modulo: "gestao" }).find((item) => item.id === id)?.href || reserva;
}

/**
 * Soma dos orçamentos vigentes em `hoje` dos `programasAtivos` (ids ou {id}): um
 * orçamento por programa (o vigente de início mais recente). → { saldo, valor_total }
 */
export function somarVigentes(orcamentos, programasAtivos, hoje) {
  let saldo = 0;
  let total = 0;
  for (const programa of programasAtivos) {
    const id = typeof programa === "string" ? programa : programa.id;
    const vigente = orcamentoVigente(orcamentos, id, hoje);
    if (!vigente) continue;
    saldo += centavos(vigente.saldo);
    total += centavos(vigente.valor_total);
  }
  return { saldo: saldo / 100, valor_total: total / 100 };
}

// --- Cartão de destaque ----------------------------------------------------------------

// Cada papel devolve { texto, botao?: { rotulo, href, contorno? } }; `reserva` é o cartão
// quando a contagem falha (o botão continua lá, para o cartão nunca ficar vazio).
const DESTAQUES = {
  coordenacao: {
    reserva: (papel) => ({ texto: "Despesas aguardando aprovação", botao: revisarDespesas(papel) }),
    async montar({ papel, chamadas }) {
      const n = (await chamadas.listarDespesas(papel, { status: "pendente" })).length;
      const texto = n === 0 ? "Nenhuma despesa aguardando aprovação" : `${n} ${plural(n, "despesa", "despesas")} aguardando aprovação`;
      return { texto, botao: revisarDespesas(papel) };
    },
  },
  educador: {
    reserva: (papel) => ({ texto: "Sua agenda da semana", botao: verAgenda(papel) }),
    async montar({ papel, hoje, chamadas }) {
      const programas = await chamadas.listarProgramas();
      const filtros = { inicio: somarDias(hoje, -DIAS_DA_AGENDA), fim: somarDias(hoje, DIAS_DA_AGENDA) };
      const porPrograma = await Promise.all(
        programas.map(async (p) => (await chamadas.obterAgenda(p.id, filtros)).map((e) => ({ ...e, programa_id: p.id }))),
      );
      const [proximo] = porPrograma
        .flat()
        .filter((e) => !e.atividades?.length)
        .sort((a, b) => a.data.localeCompare(b.data) || String(a.hora_inicio).localeCompare(String(b.hora_inicio)));
      if (!proximo) return { texto: "Nenhum encontro nos próximos dias", botao: verAgenda(papel) };
      const dia = proximo.data === hoje ? "hoje" : `${diaDaSemana(proximo.data)} ${dataCurta(proximo.data)}`;
      const texto = `Próximo encontro: ${proximo.turma} · ${dia} ${hora(proximo.hora_inicio)}`;
      // Hoje ou atrasado: a chamada já pode ser feita. Mais adiante, só a agenda.
      if (proximo.data <= hoje) {
        return { texto, botao: { rotulo: "Fazer chamada", href: rotaDoRegistro(proximo.programa_id, proximo.turma_id, proximo.data) } };
      }
      return { texto, botao: verAgenda(papel) };
    },
  },
  assistente_social: {
    reserva: (papel) => ({ texto: "Alertas abertos", botao: verAlertas(papel) }),
    async montar({ papel, chamadas }) {
      const n = (await chamadas.listarAlertas({ situacao: "aberto" })).length;
      const texto = n === 0 ? "Nenhum alerta aberto" : `${n} ${plural(n, "alerta aberto", "alertas abertos")}`;
      return { texto, botao: verAlertas(papel) };
    },
  },
  // §10: o psicólogo não tem ação principal no Início.
  psicologo: {
    reserva: () => ({ texto: "Seus programas e atividades estão abaixo" }),
    montar: async () => ({ texto: "Seus programas e atividades estão abaixo" }),
  },
  administracao: {
    reserva: (papel) => ({ texto: "Contas aguardando primeiro acesso", botao: novaConta(papel) }),
    async montar({ papel, contasAguardando }) {
      const n = (await contasAguardando()).length;
      const texto = n === 0 ? "Nenhuma conta aguardando primeiro acesso" : `${n} ${plural(n, "conta", "contas")} aguardando primeiro acesso`;
      return { texto, botao: novaConta(papel) };
    },
  },
};

function revisarDespesas(papel) {
  return { rotulo: "Revisar despesas", href: destinoDoMenu(papel, "despesas", "../Financeiro/#/despesas") };
}
function verAgenda(papel) {
  return { rotulo: "Ver agenda", href: destinoDoMenu(papel, "atividades", "#/atividades"), contorno: true };
}
function verAlertas(papel) {
  return { rotulo: "Ver alertas", href: destinoDoMenu(papel, "alertas", "#/alertas") };
}
function novaConta(papel) {
  return { rotulo: "Nova conta", href: destinoDoMenu(papel, "contas", "../Admin/") };
}

// As classes de Shared/visual.js: principal .btn.primary (verde cheio), secundária .btn.btn--sec.
const botao = ({ rotulo, href, contorno }) => el("a", { class: contorno ? "btn btn--sec" : "btn primary", href }, rotulo);

function conteudoDoDestaque({ texto, botao: acao }) {
  return [el("p", { class: "inicio__destaque-texto" }, texto), acao ? botao(acao) : null];
}

function cartaoDeDestaque(papel, contexto) {
  const destaque = DESTAQUES[papel];
  const cartao = el("section", { class: "caixa inicio__destaque", "aria-live": "polite" }, ...conteudoDoDestaque({ ...destaque.reserva(papel), texto: "Carregando…" }));
  destaque
    .montar({ papel, ...contexto })
    .catch(() => destaque.reserva(papel))
    .then((dados) => cartao.replaceChildren(...conteudoDoDestaque(dados)));
  return cartao;
}

// --- Seus programas --------------------------------------------------------------------

function linhasDosProgramas({ programas }) {
  if (!programas.length) return el("p", { class: "muted" }, "Nenhum programa no seu recorte.");
  return el(
    "div",
    { class: "inicio__programas" },
    programas.map(({ programa_id: id, nome, numeros }) =>
      el(
        "a",
        { class: "inicio__programa", href: `#/programas/${encodeURIComponent(id)}` },
        el("span", { class: "inicio__programa-nome" }, nome),
        barraDeMeta(numeros?.percentual_medio_das_metas ?? null, { rotulo: "das metas" }),
      ),
    ),
  );
}

function seusProgramas(chamadas, inicioDoMes) {
  const corpo = el("div", {});
  carregarNaTela(corpo, () => chamadas.obterIndicadores({ inicio: inicioDoMes }), linhasDosProgramas);
  return secao("Seus programas", "", corpo);
}

// --- Administração: contas aguardando primeiro acesso -----------------------------------

const AGUARDANDO = "aguardando_primeiro_acesso";

/** Uma busca só para o cartão e a lista; repetida só depois de falhar. */
function umaVez(buscar) {
  let promessa = null;
  return () =>
    (promessa ||= buscar().catch((erro) => {
      promessa = null;
      throw erro;
    }));
}

function listaDeContas(contas) {
  if (!contas.length) return el("p", { class: "muted" }, "Nenhuma conta aguardando primeiro acesso.");
  return el(
    "ul",
    { class: "inicio__contas" },
    contas.map((c) => el("li", { class: "inicio__conta" }, el("span", { class: "inicio__programa-nome" }, c.nome), c.email ? el("small", {}, c.email) : null)),
  );
}

function contasAguardandoPrimeiroAcesso(contasAguardando) {
  const corpo = el("div", {});
  carregarNaTela(corpo, contasAguardando, listaDeContas);
  return secao("Contas aguardando primeiro acesso", "", corpo);
}

// --- Direção ---------------------------------------------------------------------------

function visaoDaDirecao({ projetos, orcamentos, indicadores }, hoje) {
  const ativos = projetos
    .filter((p) => p.status === "ativo")
    .sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"));
  const metas = Object.fromEntries((indicadores.programas || []).map((p) => [p.programa_id, p.numeros?.percentual_medio_das_metas ?? null]));
  const total = somarVigentes(orcamentos, ativos, hoje);
  const temOrcamento = ativos.some((p) => orcamentoVigente(orcamentos, p.id, hoje));

  return el(
    "div",
    { class: "stack" },
    el(
      "div",
      { class: "inicio__total" },
      el("span", { class: "inicio__total-rotulo" }, "Orçamento da MDCA"),
      // A Direção vê os números sem alertas (§7.1).
      textoDoOrcamento(temOrcamento ? total : null, { semAviso: true }),
    ),
    el(
      "section",
      { class: "card" },
      el(
        "div",
        { class: "table-wrap" },
        el(
          "table",
          {},
          el("thead", {}, el("tr", {}, ["Programa", "Metas", "Restam do orçamento"].map((c) => el("th", { scope: "col" }, c)))),
          el(
            "tbody",
            {},
            ativos.length
              ? ativos.map((p) =>
                  el(
                    "tr",
                    {},
                    el("td", {}, el("a", { class: "inicio__programa-nome", href: `#/programas/${encodeURIComponent(p.id)}` }, p.nome)),
                    el("td", {}, barraDeMeta(metas[p.id] ?? null, { rotulo: "das metas" })),
                    el("td", {}, textoDoOrcamento(orcamentoVigente(orcamentos, p.id, hoje), { semAviso: true })),
                  ),
                )
              : el("tr", {}, el("td", { colspan: 3, class: "muted" }, "Nenhum programa ativo.")),
          ),
        ),
      ),
    ),
    el("a", { class: "text-link", href: "#/programas?situacao=encerrado" }, "Ver encerrados"),
  );
}

function corpoDaDirecao(papel, chamadas, hoje, inicioDoMes) {
  const corpo = el("div", {});
  carregarNaTela(
    corpo,
    async () => {
      const [projetos, orcamentos, indicadores] = await Promise.all([
        chamadas.listarProjetosDoFinanceiro(papel),
        chamadas.listarOrcamentosVigentes(papel, hoje),
        chamadas.obterIndicadores({ inicio: inicioDoMes }),
      ]);
      return { projetos, orcamentos, indicadores };
    },
    (dados) => visaoDaDirecao(dados, hoje),
  );
  return corpo;
}

// --- Tela ------------------------------------------------------------------------------

/**
 * papel: id da plataforma ("coordenacao", "direcao", "educador", "assistente_social",
 * "psicologo", "administracao") · nome: nome da pessoa · hoje: AAAA-MM-DD ·
 * agora: Date (para a saudação) · o resto substitui as chamadas da API (testes).
 */
export function mostrarInicio(container, { papel, nome = "", hoje = hojeIso(), agora = new Date(), ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  const inicioDoMes = `${hoje.slice(0, 7)}-01`;
  const primeiroNome = String(nome).trim().split(/\s+/)[0];
  const titulo = el("h1", {}, `${saudacao(agora.getHours())}${primeiroNome ? `, ${primeiroNome}` : ""}`);

  let partes;
  if (papel === "direcao") {
    const exportar = botao({ rotulo: "Exportar relatório", href: destinoDoMenu(papel, "relatorios", "#/relatorios") });
    partes = [el("div", { class: "inicio__topo" }, titulo, exportar), corpoDaDirecao(papel, chamadas, hoje, inicioDoMes)];
  } else if (papel === "administracao") {
    const contasAguardando = umaVez(async () => (await chamadas.listarContas()).filter((c) => c.situacao === AGUARDANDO));
    partes = [titulo, cartaoDeDestaque(papel, { hoje, chamadas, contasAguardando }), contasAguardandoPrimeiroAcesso(contasAguardando)];
  } else {
    partes = [
      titulo,
      DESTAQUES[papel] ? cartaoDeDestaque(papel, { hoje, chamadas }) : null,
      seusProgramas(chamadas, inicioDoMes),
    ];
  }
  const tela = el("div", { class: "stack inicio" }, ...partes);
  container.replaceChildren(tela);
  return tela;
}
