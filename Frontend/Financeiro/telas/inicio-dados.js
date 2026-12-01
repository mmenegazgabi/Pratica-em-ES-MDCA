// Início do voluntário financeiro e contador de Despesas no menu (sem DOM, testável no Node).

const A_APROVAR = (l) => l.status === "pendente";
const A_CONCILIAR = (l) => l.status === "aprovado" && l.conciliado === false;

/** Início do voluntário: quantas despesas aprovadas faltam conciliar e se já há extrato importado. */
export function resumoDoVoluntario({ lancamentos = [], extrato = [] } = {}) {
  return { aConciliar: lancamentos.filter(A_CONCILIAR).length, semExtrato: extrato.length === 0 };
}

// Contador do item Despesas no menu: só a pendência que o papel resolve ali
// (coordenação aprova, voluntário concilia).
const PENDENCIA_DO_MENU = {
  coordenacao: A_APROVAR,
  voluntario_financeiro: A_CONCILIAR,
};

/** Número do contador de Despesas no menu do `papel` (0 para quem não tem contador). */
export function contagemDoMenu(papel, { lancamentos = [] } = {}) {
  const pendente = PENDENCIA_DO_MENU[papel];
  return pendente ? lancamentos.filter(pendente).length : 0;
}
