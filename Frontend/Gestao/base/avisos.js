// Avisos reais para a equipe no botão de notificações e na Visão geral:
//
// - alertas de infrequência abertos (T-90 · US-06), da API da T-59, cada um levando ao
//   acompanhamento da T-60 (#/alertas/{id});
// - retornos vencidos da rede de proteção (T-67 · US-08), de GET /gestao/rede/avisos, que
//   só traz os registros de quem os registrou, cada um levando ao registro (#/rede/{id});
// - contratos de aprendizagem a até 60 dias do fim (T-70 · US-09), de
//   GET /gestao/aprendizagem/avisos, para a coordenação, cada um levando ao percurso.
//
// A tela é desenhada de forma síncrona (render do protótipo), então os avisos ficam
// guardados aqui: `abertos()` devolve o que já chegou e `atualizar()` busca de novo em
// segundo plano, chamando `aoMudar` só quando a lista mudou (sem laço de redesenho).
// Perfis que não acompanham não chamam a API. Sem conexão ou com erro, os avisos só não
// aparecem: o resto da tela segue normal.

/** Alerta da API no formato dos avisos do protótipo (título, descrição e destino). */
export const comoAviso = (a) => ({
  id: a.id,
  title: a.titulo,
  description: a.descricao,
  type: "Infrequência",
  status: "Em aberto",
  person: a.pessoa_id,
  programa: a.programa_id,
  date: String(a.criado_em || "").slice(0, 10),
  link: `/alertas/${a.id}`,
  origem: "api",
});

const dataBr = (iso) => String(iso || "").slice(0, 10).split("-").reverse().join("/");

/** Registro da rede com o retorno vencido no formato dos avisos (o aviso de prazo da US-08). */
export const comoAvisoDaRede = (r) => ({
  id: r.id,
  title: "Retorno da rede em atraso",
  description: `${r.tipo_nome} de ${String(r.pessoa || "").split(" ")[0]}${r.destino ? ` (${r.destino})` : ""} aguarda retorno desde ${dataBr(r.prazo_retorno)}.`,
  type: "Rede de proteção",
  status: "Em aberto",
  person: r.pessoa_id,
  programa: r.programa_id,
  date: String(r.prazo_retorno || "").slice(0, 10),
  link: `/rede/${r.id}`,
  origem: "api",
});

/** Contrato a até 60 dias do fim no formato dos avisos (o aviso de término da US-09). */
export const comoAvisoDaAprendizagem = (c) => ({
  id: c.id,
  title: "Contrato próximo do encerramento",
  description: `O contrato de ${String(c.pessoa || "").split(" ")[0]}${c.empresa ? ` (${c.empresa})` : ""} termina em ${dataBr(c.fim)}.`,
  type: "Aprendizagem",
  status: "Em aberto",
  person: c.pessoa_id,
  programa: c.programa_id,
  date: String(c.fim || "").slice(0, 10),
  link: `/aprendizagem/${c.id}`,
  origem: "api",
});

const DOS_ALERTAS = {
  converter: comoAviso,
  manter: (a) => a.situacao === "aberto",
  assinatura: (a) => `${a.id}:${a.faltas_consecutivas}`,
};

/** Opções de `criarAvisos` para os contratos de aprendizagem perto do fim. */
export const DA_APRENDIZAGEM = {
  converter: comoAvisoDaAprendizagem,
  manter: (c) => c.aviso_de_termino === true,
  assinatura: (c) => `${c.id}:${c.fim}`,
};

/** Opções de `criarAvisos` para os retornos vencidos da rede de proteção. */
export const DA_REDE = {
  converter: comoAvisoDaRede,
  manter: (r) => r.retorno_vencido === true,
  assinatura: (r) => `${r.id}:${r.situacao}`,
};

/**
 * listar: () => Promise<alertas abertos da API>
 * podeAcompanhar: () => boolean (perfil atual acompanha alertas)
 * aoMudar: () => void (redesenhar a tela)
 * converter, manter, assinatura: o formato do aviso, o que fica na lista e o que conta
 *   como mudança (padrão: alertas de infrequência; `DA_REDE` para a rede de proteção)
 */
export function criarAvisos({ listar, podeAcompanhar, aoMudar = () => {}, agora = () => Date.now(), validade = 60000, ...formato }) {
  const { converter, manter, assinatura } = { ...DOS_ALERTAS, ...formato };
  const chave = (lista) => lista.map(assinatura).join("|");
  let alertas = [];
  let buscadoEm = -Infinity;
  let buscando = null;
  let perfilDaBusca = null;

  function abertos() {
    return podeAcompanhar() ? alertas.map(converter) : [];
  }

  /** Busca de novo se passou da validade, se o perfil mudou ou se `forcar`. */
  function atualizar({ forcar = false, perfil = "" } = {}) {
    if (!podeAcompanhar()) {
      const mudou = alertas.length > 0;
      alertas = [];
      perfilDaBusca = perfil;
      if (mudou) aoMudar();
      return Promise.resolve();
    }
    const vencido = agora() - buscadoEm >= validade || perfil !== perfilDaBusca;
    if (buscando || (!forcar && !vencido)) return buscando || Promise.resolve();
    perfilDaBusca = perfil;
    buscadoEm = agora();
    buscando = listar()
      .then((lista) => {
        const anterior = chave(alertas);
        alertas = Array.isArray(lista) ? lista.filter(manter) : [];
        if (chave(alertas) !== anterior) aoMudar();
      })
      .catch(() => {
        // Sem conexão ou sem permissão: mantém o que já tinha e tenta na próxima vez.
        buscadoEm = -Infinity;
      })
      .finally(() => {
        buscando = null;
      });
    return buscando;
  }

  return { abertos, atualizar };
}
