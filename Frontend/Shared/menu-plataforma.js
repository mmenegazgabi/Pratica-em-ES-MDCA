// Menu único da plataforma: a mesma lista de itens por papel nos três módulos (Gestão,
// Financeiro e Administração). Cada módulo só desenha a lista; o item de outro módulo
// leva direto para ele, e o papel em uso passa junto (sincronizarPapel).
// Como sempre, o menu só esconde telas: quem protege os dados é a API.

import { PERFIL_DO_PAPEL, salvarPapel } from "../Gestao/base/papeis.js";
import { PAPEIS as PAPEIS_DO_FINANCEIRO, escolherPapel } from "../Financeiro/base/sessao.js";

// Pasta de cada módulo, a partir da raiz do Frontend.
const PASTA = { gestao: "Gestao/", financeiro: "Financeiro/", admin: "Admin/" };

const gestao = (secao, ativoEm = [secao]) => ({ modulo: "gestao", caminho: `#/${secao}`, ativoEm });

// Despesas: a tela única do Financeiro (#/despesas); o educador usa a do celular.
// `ativoEm`: telas do Financeiro em que o item fica marcado.
const DESPESAS_DO_PAPEL = {
  coordenacao: { modulo: "financeiro", caminho: "#/despesas", ativoEm: ["despesas"] },
  voluntario_financeiro: { modulo: "financeiro", caminho: "#/despesas", ativoEm: ["despesas"] },
  educador: { modulo: "financeiro", caminho: "lancamento/", ativoEm: [] }, // tela do celular, sem menu
};

// id → rótulo, ícone (Financeiro/base/icones.js) e destino {modulo, caminho, ativoEm}.
const ITENS = {
  inicio: { rotulo: "Início", icone: "inicio", destino: () => gestao("inicio") },
  programas: { rotulo: "Programas", icone: "projetos", destino: () => gestao("programas", ["programas", "turmas", "projetos", "integracao"]) },
  pessoas: { rotulo: "Pessoas", icone: "perfil", destino: () => gestao("pessoas") },
  atividades: { rotulo: "Atividades", icone: "calendario", destino: () => gestao("atividades", ["atividades", "sincronizacao"]) },
  alertas: { rotulo: "Acompanhamento", icone: "sino", destino: () => gestao("alertas", ["alertas", "atendimentos", "rede"]) },
  despesas: { rotulo: "Despesas", icone: "lancamentos", destino: (papel) => DESPESAS_DO_PAPEL[papel] },
  indicadores: { rotulo: "Indicadores", icone: "relatorios", destino: () => gestao("indicadores") },
  relatorios: { rotulo: "Relatórios", icone: "baixar", destino: () => gestao("relatorios") },
  auditoria: { rotulo: "Auditoria", icone: "auditoria", destino: () => gestao("auditoria") },
  contas: { rotulo: "Contas", icone: "perfil", destino: () => ({ modulo: "admin", caminho: "", ativoEm: ["contas"] }) },
  // Telas de demonstração, nos menus onde aparecem hoje.
  aprendizagem: { rotulo: "Aprendizagem", icone: "lancamentos", destino: () => gestao("aprendizagem") },
  importacao: { rotulo: "Importação", icone: "importar", destino: () => gestao("importacao") },
  atendimentos: { rotulo: "Atendimentos", icone: "sino", destino: () => gestao("atendimentos", ["atendimentos", "rede"]) },
};

// Menu de cada papel (spec §5, "Menu de cada papel"), com os demos no fim.
const MENU_DO_PAPEL = {
  coordenacao: ["inicio", "programas", "pessoas", "atividades", "alertas", "despesas", "indicadores", "relatorios", "auditoria", "aprendizagem", "importacao"],
  direcao: ["inicio", "atividades", "indicadores", "relatorios", "auditoria", "aprendizagem"],
  educador: ["inicio", "programas", "pessoas", "atividades", "despesas"],
  assistente_social: ["inicio", "programas", "pessoas", "atividades", "alertas", "indicadores", "aprendizagem"],
  psicologo: ["inicio", "programas", "pessoas", "atividades", "indicadores", "auditoria", "atendimentos"],
  // O voluntário não tem a Gestão: o Início dele é o do Financeiro.
  voluntario_financeiro: ["inicio", "despesas"],
  // Tudo da Gestão + Contas. Sem itens do Financeiro: a API do Financeiro não aceita a Administração.
  administracao: ["inicio", "programas", "pessoas", "atividades", "alertas", "indicadores", "relatorios", "auditoria", "contas", "aprendizagem", "importacao"],
};

// Início do voluntário: o do Financeiro (a tela de hoje; a Task 6 a reescreve).
const INICIO_DO_VOLUNTARIO = { modulo: "financeiro", caminho: "#/inicio", ativoEm: ["inicio"] };

// Pendência só como contador no item do papel que a resolve.
const CONTADOR_DO_PAPEL = {
  coordenacao: ["alertas", "despesas", "aprendizagem"], // despesas: aguardando aprovação; aprendizagem: contratos a até 60 dias do fim
  assistente_social: ["alertas"],
  voluntario_financeiro: ["despesas"], // despesas: a conciliar
};

function destinoDoItem(id, papel) {
  if (id === "inicio" && papel === "voluntario_financeiro") return INICIO_DO_VOLUNTARIO;
  return ITENS[id].destino(papel);
}

/** Endereço do destino visto de dentro do `modulo` atual. */
function hrefPara({ modulo, caminho }, moduloAtual) {
  if (modulo === moduloAtual) return caminho || "./";
  return `../${PASTA[modulo]}${caminho}`;
}

/**
 * Itens do menu de `papel` (id da plataforma: "coordenacao"…), vistos do `modulo`
 * ("gestao", "financeiro" ou "admin"). `atual` é a seção (Gestão), a tela (Financeiro)
 * ou "contas" (Administração) aberta. `contadores` ({alertas?, despesas?, aprendizagem?}) só aparecem
 * nos itens do papel que resolve a pendência.
 * Cada item: {id, rotulo, href, ativo, icone, contador?}.
 */
export function menuDaPlataforma(papel, { modulo, atual = "", contadores = {} } = {}) {
  let marcado = false;
  return (MENU_DO_PAPEL[papel] || []).map((id) => {
    const destino = destinoDoItem(id, papel);
    const ativo = !marcado && destino.modulo === modulo && destino.ativoEm.includes(atual);
    if (ativo) marcado = true;
    const item = { id, rotulo: ITENS[id].rotulo, href: hrefPara(destino, modulo), ativo, icone: ITENS[id].icone };
    const contador = contadores[id];
    if ((CONTADOR_DO_PAPEL[papel] || []).includes(id) && Number.isFinite(contador)) item.contador = contador;
    return item;
  });
}

/** Perfil da Gestão ("coord") → papel da plataforma ("coordenacao"); null se não houver. */
export function papelDaPlataforma(perfil) {
  return Object.keys(PERFIL_DO_PAPEL).find((papel) => PERFIL_DO_PAPEL[papel] === perfil) || null;
}

/**
 * Grava o papel em uso no módulo `para` ("gestao" ou "financeiro"), para o item de outro
 * módulo abrir com o mesmo papel. Só quando esse módulo tem o papel; a escolha do módulo
 * atual fica como está.
 */
export function sincronizarPapel(papel, { para } = {}) {
  if (para === "financeiro" && PAPEIS_DO_FINANCEIRO[papel]) escolherPapel(papel);
  if (para === "gestao" && PERFIL_DO_PAPEL[papel]) salvarPapel(PERFIL_DO_PAPEL[papel]);
}
