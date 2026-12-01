// Sessão do Financeiro = sessão da plataforma (login único) + papel em uso neste navegador.

import { CHAVE_PAPEL_FINANCEIRO, lerSessao as lerSessaoDaPlataforma, temPapel } from "../../Shared/plataforma.js";

export const PAPEIS = {
  coordenacao: "Coordenação",
  direcao: "Diretoria",
  voluntario_financeiro: "Voluntário financeiro",
  educador: "Educador",
};

/** Papéis do Financeiro que a pessoa da sessão tem, na ordem de PAPEIS. */
export function papeisDoFinanceiro(sessaoPlataforma) {
  return Object.keys(PAPEIS).filter((papel) => temPapel(sessaoPlataforma, papel));
}

let papelFixo = null; // só em memória: o app do celular usa "educador" sem mexer no papel salvo do computador

/** Faz lerSessao() usar `papel` (se a pessoa o tiver) nesta página, sem gravar nada. */
export function usarPapelFixo(papel) {
  papelFixo = PAPEIS[papel] ? papel : null;
}

function papelSalvo() {
  try {
    return localStorage.getItem(CHAVE_PAPEL_FINANCEIRO);
  } catch {
    return null;
  }
}

/**
 * {papel, nome, usuarioId} da pessoa logada, ou null sem sessão da plataforma.
 * Papel: o escolhido (se ainda for da pessoa), senão o único do Financeiro, senão null.
 */
export function lerSessao() {
  const sessao = lerSessaoDaPlataforma();
  if (!sessao) return null;
  const papeis = papeisDoFinanceiro(sessao);
  const salvo = papelFixo || papelSalvo();
  const papel = papeis.includes(salvo) ? salvo : papeis.length === 1 ? papeis[0] : null;
  return { papel, nome: String(sessao.usuario.nome || ""), usuarioId: String(sessao.usuario.id || "") };
}

export function escolherPapel(papel) {
  if (!PAPEIS[papel]) return;
  try {
    localStorage.setItem(CHAVE_PAPEL_FINANCEIRO, papel);
  } catch {
    /* navegador sem armazenamento: a escolha não fica salva */
  }
}

export function esquecerPapel() {
  try {
    localStorage.removeItem(CHAVE_PAPEL_FINANCEIRO);
  } catch {
    /* navegador sem armazenamento */
  }
}

/** "marcos-vieira" → "Marcos Vieira"; vazio → "". */
export function nomeDoAutor(autorId) {
  return String(autorId || "")
    .split("-")
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join(" ");
}

/** Nome de quem lançou: o da conta (`autor_nome`, da API) ou, sem conta, montado do id. */
export function nomeDeQuemLancou(lancamento) {
  return lancamento?.autor_nome || nomeDoAutor(lancamento?.autor_id);
}

// Telas que cada papel abre no Financeiro: só para a permissão de rota (base/rotas.js).
// O menu é o único da plataforma (Shared/menu-plataforma.js). A Direção não tem Despesas:
// quem aprova é a Coordenação (spec §6).
const TELAS_DO_PAPEL = {
  coordenacao: ["inicio", "despesas"],
  direcao: ["inicio"],
  voluntario_financeiro: ["inicio", "despesas"],
};

export function telasDoPapel(papel) {
  return [...(TELAS_DO_PAPEL[papel] || [])];
}
