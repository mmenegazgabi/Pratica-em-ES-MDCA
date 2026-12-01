// Cliente único da API para o módulo de Gestão: toda chamada HTTP das telas passa por aqui.
//
// Login único (T-35): a pessoa entra pela página inicial da plataforma (Frontend/index.html),
// que grava a sessão em "mdca.sessao". Toda chamada leva o token dessa sessão, e a API
// sabe quem é a pessoa e quais são os papéis dela. Sem sessão não há chamada: o app
// manda para a página inicial (app.js), como o Financeiro. O código de acesso e o
// usuário digitado na tela, de antes do login, não existem mais.

export const API_PADRAO = "https://pratica-em-es-mdca-547285598829.southamerica-east1.run.app";

// Mesmas chaves da plataforma (Frontend/Shared/plataforma.js); a antiga do Financeiro
// ainda é lida para quem já tinha escolhido outro servidor.
const CHAVE_API = "mdca.api";
const CHAVE_API_ANTIGA = "mdca.financeiro.api";
const CHAVE_SESSAO = "mdca.sessao";
const TEMPO_LIMITE_MS = 15000;
// Texto do 400 da API quando falta o X-Usuario-Id (Financeiro/autenticacao.py).
const FALTA_USUARIO = "Identificação do usuário obrigatória.";

export const ERROS = Object.freeze({
  REDE: "rede",
  SESSAO_EXPIRADA: "sessao_expirada",
  NAO_AUTENTICADO: "nao_autenticado",
  SEM_USUARIO: "sem_usuario",
  SEM_PERMISSAO: "sem_permissao",
  NAO_ENCONTRADO: "nao_encontrado",
  INDISPONIVEL: "indisponivel",
  FALHA: "falha",
});

const MENSAGENS = {
  [ERROS.REDE]: "Não foi possível falar com o servidor. Verifique a conexão e tente de novo.",
  [ERROS.SESSAO_EXPIRADA]: "Sua sessão expirou. Entre de novo para continuar.",
  [ERROS.NAO_AUTENTICADO]: "Informe o código de acesso para carregar estes dados.",
  [ERROS.SEM_USUARIO]: "Informe seu usuário para carregar estes dados.",
  [ERROS.SEM_PERMISSAO]: "Seu perfil não tem acesso a estes dados.",
  [ERROS.NAO_ENCONTRADO]: "Este recurso ainda não está disponível no servidor.",
  [ERROS.INDISPONIVEL]: "O servidor está temporariamente indisponível. Tente de novo em instantes.",
  [ERROS.FALHA]: "O servidor não conseguiu atender o pedido. Tente de novo.",
};

/**
 * Erro de uma chamada; `tipo` é um de ERROS e `detalhe` traz o texto do `detail` da API,
 * quando houver. Quando o `detail` é um objeto ({codigo, mensagem, ...}, como no cadastro
 * de pessoas), `detalhe` é a mensagem e `dados` traz o objeto inteiro.
 */
export class ErroApi extends Error {
  constructor(tipo, status = 0, detalhe = "", dados = null) {
    super(MENSAGENS[tipo] || MENSAGENS[ERROS.FALHA]);
    this.name = "ErroApi";
    this.tipo = tipo;
    this.status = status;
    this.detalhe = detalhe;
    this.dados = dados;
  }
}

function lerDetalhe(corpo) {
  const detail = corpo?.detail;
  if (typeof detail === "string") return { detalhe: detail, dados: null };
  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    return { detalhe: typeof detail.mensagem === "string" ? detail.mensagem : "", dados: detail };
  }
  return { detalhe: "", dados: null };
}

function tipoDoStatus(status, detalhe) {
  if (status === 401) return ERROS.NAO_AUTENTICADO;
  if (status === 400 && detalhe === FALTA_USUARIO) return ERROS.SEM_USUARIO;
  if (status === 403) return ERROS.SEM_PERMISSAO;
  if (status === 404) return ERROS.NAO_ENCONTRADO;
  if (status === 503) return ERROS.INDISPONIVEL;
  return ERROS.FALHA;
}

function ler(chave) {
  try {
    return localStorage.getItem(chave) || "";
  } catch {
    return "";
  }
}

function gravar(chave, valor) {
  try {
    if (valor) localStorage.setItem(chave, valor);
    else localStorage.removeItem(chave);
  } catch {
    /* navegador sem armazenamento: o código vale só até fechar a página */
  }
}

export function urlDaApi() {
  // O endereço só muda pelo campo "Servidor (avançado)". Não o aceitamos pela URL da
  // página: um link malicioso poderia mandar o token de sessão para outro servidor.
  return (ler(CHAVE_API) || ler(CHAVE_API_ANTIGA) || API_PADRAO).replace(/\/+$/, "");
}

/** Troca o servidor da API; vazio ou o endereço padrão voltam para a API publicada. */
export function salvarServidor(api) {
  const endereco = api.trim().replace(/\/+$/, "");
  gravar(CHAVE_API, endereco === API_PADRAO ? "" : endereco);
  gravar(CHAVE_API_ANTIGA, "");
}

/**
 * Sessão do login único ({ token, expira_em, usuario: { id, nome, email, papeis } }),
 * ou `null` sem sessão ou com ela expirada. A tela inicial grava em localStorage
 * ("Manter conectado") ou em sessionStorage.
 */
export function sessaoAtiva() {
  let sessao = null;
  try {
    sessao = JSON.parse(localStorage.getItem(CHAVE_SESSAO) || sessionStorage.getItem(CHAVE_SESSAO) || "null");
  } catch {
    return null;
  }
  if (!sessao?.token || !(new Date(sessao.expira_em) > new Date())) return null;
  return sessao;
}

/** Apaga a sessão do login único deste navegador (sair, ou sessão recusada pela API). */
export function encerrarSessao() {
  try {
    localStorage.removeItem(CHAVE_SESSAO);
    sessionStorage.removeItem(CHAVE_SESSAO);
  } catch {
    /* navegador sem armazenamento */
  }
}

/** Id do usuário da sessão (tabela `usuarios`), ou vazio sem sessão. */
export function usuarioSalvo() {
  return sessaoAtiva()?.usuario?.id || "";
}

/**
 * Chama a API e devolve o corpo JSON (ou `null` sem corpo).
 * Qualquer falha vira `ErroApi`: sem conexão, tempo esgotado ou status de erro.
 */
export async function requisitar(caminho, { metodo = "GET", dados, formulario, arquivo = false, tempoLimite = TEMPO_LIMITE_MS, papel = "" } = {}) {
  const cabecalhos = { Accept: "application/json" };
  // O Financeiro pede o papel em uso (requisitarFinanceiro); a Gestão lê os papéis pelo token.
  if (papel) cabecalhos["X-Papel-Usuario"] = papel;
  const sessao = sessaoAtiva();
  // Sem sessão (nunca entrou ou expirou), nem chama a API: é preciso entrar de novo.
  if (!sessao) throw new ErroApi(ERROS.SESSAO_EXPIRADA, 401, "Entre na plataforma para continuar.");
  // O token diz quem é a pessoa: a API lê os papéis dela no banco.
  cabecalhos.Authorization = `Bearer ${sessao.token}`;
  const opcoes = { method: metodo, headers: cabecalhos };
  if (formulario !== undefined) {
    // Multipart (envio de arquivo): o navegador monta o Content-Type com o separador.
    opcoes.body = formulario;
  } else if (dados !== undefined) {
    cabecalhos["Content-Type"] = "application/json";
    opcoes.body = JSON.stringify(dados);
  }

  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), tempoLimite);
  let resposta;
  let corpo = null;
  try {
    resposta = await fetch(urlDaApi() + caminho, { ...opcoes, signal: controle.signal });
    // Download de arquivo (`arquivo: true`): devolve o Blob; erros continuam em JSON.
    if (arquivo && resposta.ok) return await resposta.blob();
    const texto = await resposta.text();
    if (texto) {
      try {
        corpo = JSON.parse(texto);
      } catch {
        /* resposta sem JSON */
      }
    }
  } catch {
    throw new ErroApi(ERROS.REDE);
  } finally {
    clearTimeout(relogio);
  }

  if (!resposta.ok) {
    const { detalhe, dados } = lerDetalhe(corpo);
    if (sessao && resposta.status === 401) {
      // Token expirado, conta desativada ou login desligado no servidor.
      encerrarSessao();
      throw new ErroApi(ERROS.SESSAO_EXPIRADA, 401, detalhe);
    }
    throw new ErroApi(tipoDoStatus(resposta.status, detalhe), resposta.status, detalhe, dados);
  }
  return corpo;
}

/**
 * Chamada à API do Financeiro pela Gestão (menu único): mesmo cliente e mesma sessão,
 * com o papel em uso em `X-Papel-Usuario`, que o Financeiro exige.
 */
export function requisitarFinanceiro(caminho, { papel, metodo = "GET", dados, formulario, arquivo = false, tempoLimite = TEMPO_LIMITE_MS } = {}) {
  // Sem papel o Financeiro recusa a chamada: é erro de programação, não de rede.
  if (!papel) return Promise.reject(new Error("requisitarFinanceiro precisa do papel em uso."));
  return requisitar(caminho, { papel, metodo, dados, formulario, arquivo, tempoLimite });
}

/** "?a=1&b=2" sem os filtros vazios; "" sem nenhum. */
function consultaDe(filtros = {}) {
  const parametros = new URLSearchParams();
  for (const [chave, valor] of Object.entries(filtros)) {
    if (valor !== undefined && valor !== null && valor !== "") parametros.set(chave, valor);
  }
  const texto = parametros.toString();
  return texto ? `?${texto}` : "";
}

/** Orçamentos vigentes na data `hoje` ("AAAA-MM-DD"). */
export const listarOrcamentosVigentes = (papel, hoje) => requisitarFinanceiro(`/orcamentos${consultaDe({ vigentes_em: hoje })}`, { papel });

/** Despesas (lançamentos) do Financeiro, com os filtros da API. */
export const listarDespesas = (papel, filtros = {}) => requisitarFinanceiro(`/lancamentos${consultaDe(filtros)}`, { papel });

/** Programas como o Financeiro os vê, com a situação (ativo ou encerrado). */
export const listarProjetosDoFinanceiro = (papel) => requisitarFinanceiro("/projetos", { papel });

/** Encerra ("encerrado") ou reabre ("ativo") o programa, pela rota de status do Financeiro. */
export const alterarStatusDoPrograma = (papel, programaId, status) =>
  requisitarFinanceiro(`/projetos/${encodeURIComponent(programaId)}/status`, { papel, metodo: "PATCH", dados: { status } });

/** Novo orçamento do programa: { projeto_id, valor_total, data_inicio, data_fim } (sem categorias). */
export const criarOrcamento = (papel, dados) => requisitarFinanceiro("/orcamentos", { papel, metodo: "POST", dados });

/** Edição do orçamento: valor total e vigência. */
export const editarOrcamento = (papel, orcamentoId, dados) =>
  requisitarFinanceiro(`/orcamentos/${encodeURIComponent(orcamentoId)}`, { papel, metodo: "PATCH", dados });

/** Prestação de contas (PDF ou XLSX) como Blob. */
export const baixarPrestacaoDeContas = (papel, { projeto_id, data_inicio, data_fim, formato } = {}) =>
  requisitarFinanceiro(`/relatorios/prestacao-contas${consultaDe({ projeto_id, data_inicio, data_fim, formato })}`, { papel, arquivo: true });

export const listarProgramas = () => requisitar("/gestao/programas");

// Equipe e espaços do programa (T-39). Ids vão sempre codificados no caminho.
const programa = (id) => `/gestao/programas/${encodeURIComponent(id)}`;

export const listarEquipe = (programaId, { incluirDesligados = false } = {}) =>
  requisitar(`${programa(programaId)}/equipe${incluirDesligados ? "?incluir_desligados=true" : ""}`);

/** dados: { usuario_id, papel_id, data_entrada } (data em AAAA-MM-DD). */
export const vincularProfissional = (programaId, dados) =>
  requisitar(`${programa(programaId)}/equipe`, { metodo: "POST", dados });

export const registrarDesligamento = (programaId, vinculoId, dataSaida) =>
  requisitar(`${programa(programaId)}/equipe/${encodeURIComponent(vinculoId)}/desligamento`, {
    metodo: "PATCH",
    dados: { data_saida: dataSaida },
  });

export const listarEspacos = (programaId) => requisitar(`${programa(programaId)}/espacos`);

/** dados: { nome, capacidade? } */
export const criarEspaco = (programaId, dados) =>
  requisitar(`${programa(programaId)}/espacos`, { metodo: "POST", dados });

// Usuários e papéis da plataforma (T-40).
export const listarUsuarios = () => requisitar("/gestao/usuarios");
/** Contas da plataforma (Administração), com a situação de cada uma. */
export const listarContas = () => requisitar("/admin/usuarios");
export const listarPapeis = () => requisitar("/gestao/papeis");

// Programas e plano de ação (API da T-44; edição da T-45).
export const obterPrograma = (programaId) => requisitar(programa(programaId));

/** dados: { nome, identificador, publico, responsavel, vigencia_inicio, vigencia_fim, descricao? } */
export const cadastrarPrograma = (dados) => requisitar("/gestao/programas", { metodo: "POST", dados });

/** Só os campos enviados mudam; o programa resultante segue as regras do cadastro. */
export const editarPrograma = (programaId, dados) => requisitar(programa(programaId), { metodo: "PATCH", dados });

export const listarObjetivos = (programaId) => requisitar(`${programa(programaId)}/objetivos`);

/** dados: { descricao } */
export const cadastrarObjetivo = (programaId, dados) =>
  requisitar(`${programa(programaId)}/objetivos`, { metodo: "POST", dados });

export const listarAcoes = (programaId) => requisitar(`${programa(programaId)}/acoes`);

/** dados: { objetivo_id, descricao, periodo_inicio, periodo_fim, resultado_esperado, periodicidade } */
export const cadastrarAcao = (programaId, dados) => requisitar(`${programa(programaId)}/acoes`, { metodo: "POST", dados });

/** dados: { acao_id, descricao, valor_planejado, unidade? } */
export const cadastrarMeta = (programaId, dados) => requisitar(`${programa(programaId)}/metas`, { metodo: "POST", dados });

/** dados: { data, valor_realizado, observacao? } */
export const registrarRealizado = (programaId, metaId, dados) =>
  requisitar(`${programa(programaId)}/metas/${encodeURIComponent(metaId)}/registros`, { metodo: "POST", dados });

/** { programa_id, metas: [{ meta_id, descricao, unidade, acao_id, acao, objetivo_id, objetivo, planejado, realizado, percentual }] } */
export const obterPainel = (programaId) => requisitar(`${programa(programaId)}/painel`);

// Indicadores agregados por programa e período (T-72 · US-10).
/**
 * filtros: { programaId?, inicio?, fim? } em AAAA-MM-DD; sem datas, o mês atual.
 * { periodo: { inicio, fim, fechado }, totais: Numeros, programas: [{ programa_id, nome, identificador, numeros }] }
 * Numeros: { pessoas_acompanhadas, encontros_realizados, presencas, ausencias, frequencia,
 *            horas_de_atividades, metas, percentual_medio_das_metas }
 */
export function obterIndicadores({ programaId = "", inicio = "", fim = "" } = {}) {
  const busca = new URLSearchParams();
  if (programaId) busca.set("programa_id", programaId);
  if (inicio) busca.set("inicio", inicio);
  if (fim) busca.set("fim", fim);
  const consulta = busca.toString();
  return requisitar(`/gestao/indicadores${consulta ? `?${consulta}` : ""}`);
}

/**
 * Pendências do período em números (T-91): mesmos filtros de obterIndicadores.
 * { periodo, totais: { chamadas_sem_registro, encontros_sem_evidencia, autorizacoes_de_imagem_vencidas, total }, programas }
 */
export function obterPendencias({ programaId = "", inicio = "", fim = "" } = {}) {
  const busca = new URLSearchParams();
  if (programaId) busca.set("programa_id", programaId);
  if (inicio) busca.set("inicio", inicio);
  if (fim) busca.set("fim", fim);
  const consulta = busca.toString();
  return requisitar(`/gestao/pendencias${consulta ? `?${consulta}` : ""}`);
}

/**
 * Trilha única de auditoria (GET /auditoria): `modulo` = todos, gestao, financeiro ou
 * plataforma; `desde`/`ate` em AAAA-MM-DD; `pagina` e `tamanho`. Vazios ficam de fora.
 * Resposta: { itens, total, pagina, tamanho, escopo } ("proprios" para a Psicologia).
 */
export function listarAuditoria(filtros = {}) {
  const busca = new URLSearchParams();
  for (const [chave, valor] of Object.entries(filtros)) if (valor !== "" && valor !== undefined && valor !== null) busca.set(chave, String(valor));
  const consulta = busca.toString();
  return requisitar(`/auditoria${consulta ? `?${consulta}` : ""}`);
}

// Pessoas atendidas, famílias e autorizações (T-48 · US-03; telas da T-49).
const pessoa = (id) => `/gestao/pessoas/${encodeURIComponent(id)}`;

/** filtros: { programaId?, busca? } */
export function listarPessoas({ programaId = "", busca = "" } = {}) {
  const parametros = new URLSearchParams();
  if (programaId) parametros.set("programa_id", programaId);
  if (busca.trim()) parametros.set("busca", busca.trim());
  const consulta = parametros.toString();
  return requisitar(`/gestao/pessoas${consulta ? `?${consulta}` : ""}`);
}

export const obterPessoa = (id) => requisitar(pessoa(id));
export const obterTrajetoria = (id) => requisitar(`${pessoa(id)}/trajetoria`);

/** dados: { programa_id, nome, data_nascimento, responsaveis } — possíveis duplicados, sem gravar nada. */
export const verificarDuplicidade = (dados) => requisitar("/gestao/pessoas/duplicidades", { metodo: "POST", dados });

/** dados: os da duplicidade e mais núcleo, telefone, observação e confirmar_duplicidade. */
export const cadastrarPessoa = (dados) => requisitar("/gestao/pessoas", { metodo: "POST", dados });

/** dados: { nome, parentesco?, telefone?, responsavel_legal } */
export const incluirResponsavel = (id, dados) => requisitar(`${pessoa(id)}/responsaveis`, { metodo: "POST", dados });

/** dados: { tipo, nome_arquivo, tamanho? } — só os dados do arquivo, que ainda não é enviado. */
/** documento: { tipo, arquivo (File) }. O arquivo vai para o R2; a API guarda a chave (T-88). */
export function registrarDocumento(id, { tipo, arquivo }) {
  const formulario = new FormData();
  formulario.append("tipo", tipo);
  formulario.append("arquivo", arquivo, arquivo.name || "documento");
  return requisitar(`${pessoa(id)}/documentos`, { metodo: "POST", formulario, tempoLimite: 60000 });
}

/** Arquivo do documento (Blob); o download fica na trilha de auditoria. */
export const baixarDocumento = (id, documentoId) =>
  requisitar(`${pessoa(id)}/documentos/${encodeURIComponent(documentoId)}/arquivo`, { arquivo: true, tempoLimite: 60000 });

/** dados: { tipo: "uso_de_imagem", valida_de?, valida_ate, documento_id? } */
export const registrarAutorizacao = (id, dados) => requisitar(`${pessoa(id)}/autorizacoes`, { metodo: "POST", dados });

export const revogarAutorizacao = (id, autorizacaoId) =>
  requisitar(`${pessoa(id)}/autorizacoes/${encodeURIComponent(autorizacaoId)}/revogacao`, { metodo: "POST" });

export const buscarNucleos = (busca = "") =>
  requisitar(`/gestao/nucleos-familiares${busca.trim() ? `?busca=${encodeURIComponent(busca.trim())}` : ""}`);

// Turmas, matrículas e lista de espera (T-52 · US-04; telas da T-53).
const turma = (programaId, turmaId) => `${programa(programaId)}/turmas/${encodeURIComponent(turmaId)}`;

export const listarTurmas = (programaId) => requisitar(`${programa(programaId)}/turmas`);
export const obterTurma = (programaId, turmaId) => requisitar(turma(programaId, turmaId));

/** dados: { nome, espaco_id, responsavel_id, capacidade, dias_semana: [1..7], hora_inicio, hora_fim } */
export const cadastrarTurma = (programaId, dados) => requisitar(`${programa(programaId)}/turmas`, { metodo: "POST", dados });

/** Só os campos enviados mudam. */
export const editarTurma = (programaId, turmaId, dados) => requisitar(turma(programaId, turmaId), { metodo: "PATCH", dados });

/** Matricula se há vaga; com a turma lotada, a resposta vem com situação "espera". */
export const inscreverNaTurma = (programaId, turmaId, pessoaId) =>
  requisitar(`${turma(programaId, turmaId)}/matriculas`, { metodo: "POST", dados: { pessoa_id: pessoaId } });

export const chamarListaDeEspera = (programaId, turmaId) =>
  requisitar(`${turma(programaId, turmaId)}/lista-de-espera/chamada`, { metodo: "POST" });

/** dados: { data_saida, motivo } — os dois obrigatórios. */
export const desligarMatricula = (programaId, turmaId, matriculaId, dados) =>
  requisitar(`${turma(programaId, turmaId)}/matriculas/${encodeURIComponent(matriculaId)}/desligamento`, { metodo: "PATCH", dados });

// Agenda, encontros com chamada e evidências (T-56 · US-05; telas da T-57).
// O envio passa pela fila do aparelho (base/fila.js): o `registro_id` gerado no aparelho
// faz o reenvio responder 200 com o que já estava gravado, sem duplicar.

/** periodo: { inicio, fim } em AAAA-MM-DD. */
export function obterAgenda(programaId, { inicio = "", fim = "" } = {}) {
  const busca = new URLSearchParams();
  if (inicio) busca.set("inicio", inicio);
  if (fim) busca.set("fim", fim);
  const consulta = busca.toString();
  return requisitar(`${programa(programaId)}/agenda${consulta ? `?${consulta}` : ""}`);
}

/** dados: { registro_id, data, conteudo, presencas: [{ pessoa_id, presente, justificativa? }], observacao? } */
export const registrarAtividade = (programaId, turmaId, dados) =>
  requisitar(`${turma(programaId, turmaId)}/atividades`, { metodo: "POST", dados });

export const obterAtividade = (programaId, atividadeId) =>
  requisitar(`${programa(programaId)}/atividades/${encodeURIComponent(atividadeId)}`);

/** Arquivo da evidência (Blob); o download fica na trilha de auditoria (T-89). */
export const baixarEvidencia = (programaId, evidenciaId) =>
  requisitar(`${programa(programaId)}/evidencias/${encodeURIComponent(evidenciaId)}/arquivo`, { arquivo: true, tempoLimite: 60000 });

/** evidencia: { registro_id, arquivo (Blob), nome, data?, descricao? } */
export function enviarEvidencia(programaId, atividadeId, { registro_id, arquivo, nome, data = "", descricao = "" }) {
  const formulario = new FormData();
  formulario.append("registro_id", registro_id);
  if (data) formulario.append("data", data);
  if (descricao) formulario.append("descricao", descricao);
  formulario.append("arquivo", arquivo, nome || "evidencia");
  return requisitar(`${programa(programaId)}/atividades/${encodeURIComponent(atividadeId)}/evidencias`, {
    metodo: "POST",
    formulario,
    // Fotos no 3G levam mais que uma consulta.
    tempoLimite: 60000,
  });
}

// --- Alertas de infrequência e busca ativa (T-59 · US-06; tela da T-60) -----------

/** filtros: { programaId, situacao } (situacao: "aberto" ou "encerrado"). */
export function listarAlertas({ programaId = "", situacao = "" } = {}) {
  const busca = new URLSearchParams();
  if (programaId) busca.set("programa_id", programaId);
  if (situacao) busca.set("situacao", situacao);
  const consulta = busca.toString();
  return requisitar(`/gestao/alertas${consulta ? `?${consulta}` : ""}`);
}

const alerta = (id) => `/gestao/alertas/${encodeURIComponent(id)}`;

export const obterAlerta = (id) => requisitar(alerta(id));

/** dados: { tipo, data, resultado } (tipo: contato_familia, busca_ativa, articulacao_rede ou revisao_contrato). */
export const registrarAcaoDeAlerta = (id, dados) => requisitar(`${alerta(id)}/acoes`, { metodo: "POST", dados });

export const encerrarAlerta = (id, justificativa) =>
  requisitar(`${alerta(id)}/encerramento`, { metodo: "POST", dados: { justificativa } });

// --- Relatório técnico (T-75 · US-11; tela única de Relatórios) -------------------
// Rotas em Backend/Gestao/routers/relatorios.py, com o prefixo /gestao/relatorios-tecnicos.
// pedido: { programa_id, inicio, fim, finalidade ("interna"|"externa"), secoes, evidencias (null = todas) }

const RELATORIO_TECNICO = "/gestao/relatorios-tecnicos";

/** Conteúdo, pendências e evidências do período, sem gerar arquivo nem entrar no histórico. */
export const obterPreviaDoRelatorio = (pedido) => requisitar(`${RELATORIO_TECNICO}/previa`, { metodo: "POST", dados: pedido, tempoLimite: 60000 });

/** Arquivo (Blob) do relatório: { ...pedido, formato: "pdf"|"xlsx" }. A emissão fica no histórico. */
export const exportarRelatorio = ({ formato = "pdf", ...pedido }) =>
  requisitar(`${RELATORIO_TECNICO}/exportacao${consultaDe({ formato })}`, { metodo: "POST", dados: pedido, arquivo: true, tempoLimite: 60000 });

/** Emissões (mais recentes primeiro), dos programas que a pessoa consulta. */
export const listarEmissoes = (programaId = "") => requisitar(`${RELATORIO_TECNICO}/emissoes${consultaDe({ programa_id: programaId })}`);

// --- Atendimentos técnicos (T-63 · US-07; telas da T-64) ----------------------------

/** filtros: { programaId, pessoaId } — sem o relato; `conteudo_restrito` no que não abre. */
export function listarAtendimentos({ programaId = "", pessoaId = "" } = {}) {
  const busca = new URLSearchParams();
  if (programaId) busca.set("programa_id", programaId);
  if (pessoaId) busca.set("pessoa_id", pessoaId);
  const consulta = busca.toString();
  return requisitar(`/gestao/atendimentos${consulta ? `?${consulta}` : ""}`);
}

const atendimento = (id) => `/gestao/atendimentos/${encodeURIComponent(id)}`;

/** Versão atual, histórico de versões e `pode_editar` (a consulta vai para a auditoria). */
export const obterAtendimento = (id) => requisitar(atendimento(id));

/** dados: { pessoa_id, tipo, nivel_sigilo?, data, modalidade, participantes, relato, providencias }. */
export const registrarAtendimento = (dados) => requisitar("/gestao/atendimentos", { metodo: "POST", dados });

/** Edição: uma versão nova e completa { data, modalidade, participantes, relato, providencias }. */
export const editarAtendimento = (id, dados) => requisitar(`${atendimento(id)}/versoes`, { metodo: "POST", dados });

// --- Rede de proteção (T-66 · US-08; tela da T-67) -------------------------------------

/** filtros: { programaId, pessoaId, situacao } (situacao: registrado, aguardando_retorno, retorno_vencido ou concluido). */
export function listarRegistrosDaRede({ programaId = "", pessoaId = "", situacao = "" } = {}) {
  const busca = new URLSearchParams();
  if (programaId) busca.set("programa_id", programaId);
  if (pessoaId) busca.set("pessoa_id", pessoaId);
  if (situacao) busca.set("situacao", situacao);
  const consulta = busca.toString();
  return requisitar(`/gestao/rede${consulta ? `?${consulta}` : ""}`);
}

const registroDaRede = (id) => `/gestao/rede/${encodeURIComponent(id)}`;

/** Registros da própria pessoa com o retorno vencido (o aviso do sino). */
export const listarAvisosDaRede = () => requisitar("/gestao/rede/avisos");

export const obterRegistroDaRede = (id) => requisitar(registroDaRede(id));

/** dados: { pessoa_id, tipo, data, prazo_retorno, destino, participantes, relato, providencias }. */
export const registrarNaRede = (dados) => requisitar("/gestao/rede", { metodo: "POST", dados });

/** dados: { data, relato } — conclui o acompanhamento (uma vez só). */
export const registrarRetornoDaRede = (id, dados) => requisitar(`${registroDaRede(id)}/retorno`, { metodo: "POST", dados });

// --- Aprendizagem profissional (T-69 · US-09; tela da T-70) -------------------------

/** filtros: { programaId, pessoaId, situacao } (situacao: a_iniciar, vigente ou encerrado). */
export function listarContratos({ programaId = "", pessoaId = "", situacao = "" } = {}) {
  const busca = new URLSearchParams();
  if (programaId) busca.set("programa_id", programaId);
  if (pessoaId) busca.set("pessoa_id", pessoaId);
  if (situacao) busca.set("situacao", situacao);
  const consulta = busca.toString();
  return requisitar(`/gestao/aprendizagem/contratos${consulta ? `?${consulta}` : ""}`);
}

const contratoDeAprendizagem = (id) => `/gestao/aprendizagem/contratos/${encodeURIComponent(id)}`;

export const obterContrato = (id) => requisitar(contratoDeAprendizagem(id));

/** dados: { pessoa_id, empresa, supervisor, funcao, inicio, fim, horas_semanais, horas_teoricas_previstas, horas_praticas_previstas }. */
export const cadastrarContrato = (dados) => requisitar("/gestao/aprendizagem/contratos", { metodo: "POST", dados });

/** dados: os mesmos do cadastro, sem pessoa_id (todos de novo). */
export const editarContrato = (id, dados) => requisitar(contratoDeAprendizagem(id), { metodo: "PATCH", dados });

/** dados: { data, horas_teoricas, horas_praticas, observacao } — devolve o painel atualizado. */
export const registrarJornada = (id, dados) => requisitar(`${contratoDeAprendizagem(id)}/jornadas`, { metodo: "POST", dados });

/** Contratos a até 60 dias do fim (o aviso de término da coordenação). */
export const listarAvisosDaAprendizagem = () => requisitar("/gestao/aprendizagem/avisos");

export const listarEmpresasParceiras = () => requisitar("/gestao/aprendizagem/empresas");

// --- Importação de cadastros (T-84 · US-14; tela da T-85) ----------------------------

/** arquivo: { nome_arquivo, conteudo } — o resultado de cada linha, sem gravar nada. */
export const previaDeImportacao = (arquivo) => requisitar("/gestao/importacoes/previa", { metodo: "POST", dados: arquivo });

/** arquivo: { nome_arquivo, conteudo } — grava os cadastros e devolve o resultado da carga. */
export const importarCadastros = (arquivo) => requisitar("/gestao/importacoes", { metodo: "POST", dados: arquivo });

export const listarImportacoes = () => requisitar("/gestao/importacoes");

export const obterImportacao = (id) => requisitar(`/gestao/importacoes/${encodeURIComponent(id)}`);
