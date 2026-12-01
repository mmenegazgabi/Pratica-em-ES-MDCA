// Início: monta as pendências de cada papel (sem DOM, testável no Node).
import { nomeDoAutor } from "../base/sessao.js";
import { diasDesde, formatarData, formatarMoeda, somarReais, tempoRelativo } from "../base/formatar.js";

const LIMITE_DIAS_ABERTO = 7;

function porData(campo) {
  return (a, b) => String(a[campo] ?? "").localeCompare(String(b[campo] ?? ""));
}

function nomeDoProjeto(orcamentos, lancamento) {
  const orcamento = orcamentos.find((o) => o.id === lancamento.orcamento_id);
  return orcamento?.projeto_nome || lancamento.projeto_id;
}

function rotuloDaDespesa(l) {
  const autor = nomeDoAutor(l.autor_id);
  return autor ? `${l.categoria} · ${autor}` : l.categoria;
}

function aguardandoAprovacao({ lancamentos, orcamentos }, agora) {
  const itens = lancamentos
    .filter((l) => l.status === "pendente")
    .sort(porData("criado_em"))
    .map((l) => ({
      rotulo: rotuloDaDespesa(l),
      detalhe: `Projeto ${nomeDoProjeto(orcamentos, l)} · enviada ${tempoRelativo(l.criado_em, agora)}`,
      valor: l.valor,
      acao: { rotulo: "Analisar", rota: `#/lancamentos?status=pendente&abrir=${encodeURIComponent(l.id)}` },
    }));
  return { titulo: "Despesas aguardando aprovação", itens };
}

function alertasDeOrcamento({ orcamentos }) {
  const itens = orcamentos
    .filter((o) => o.nivel_alerta === "atencao" || o.nivel_alerta === "estourado")
    .map((o) => ({
      rotulo: o.nivel_alerta === "estourado" ? `${o.projeto_nome} estourou o orçamento` : `${o.projeto_nome} passou de 80% do orçamento`,
      detalhe:
        o.saldo >= 0
          ? `Restam ${formatarMoeda(o.saldo)} até ${formatarData(o.data_fim)}`
          : `Passou ${formatarMoeda(-o.saldo)} do orçado · vigência até ${formatarData(o.data_fim)}`,
      valor: o.percentual_consumido,
      nivel: o.nivel_alerta,
      acao: { rotulo: "Ver projeto", rota: `#/projetos/${encodeURIComponent(o.id)}` },
    }));
  return { titulo: "Alertas de orçamento", itens };
}

function aprovadosSemConciliacao({ lancamentos, orcamentos }, agora) {
  const itens = lancamentos
    .filter((l) => l.status === "aprovado" && l.conciliado === false)
    .sort(porData("aprovado_em"))
    .map((l) => {
      const projeto = nomeDoProjeto(orcamentos, l);
      const dias = l.aprovado_em ? diasDesde(l.aprovado_em, agora) : 0;
      return {
        rotulo: rotuloDaDespesa(l),
        detalhe: dias > LIMITE_DIAS_ABERTO ? `Projeto ${projeto} · aberto há ${dias} dias` : `Projeto ${projeto}`,
        valor: l.valor,
        acao: { rotulo: "Conciliar", rota: "#/conciliacao" },
      };
    });
  return { titulo: "Aprovados sem conciliação", itens };
}

const DIAS_PARA_PRESTACAO = 30;

function hojeISO(agora) {
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(agora.getDate()).padStart(2, "0")}`;
}

/** Orçamentos que terminaram ou terminam em até 30 dias: hora da prestação de contas. */
function prestacoesAGerar({ orcamentos }, agora) {
  const hoje = hojeISO(agora);
  const limite = hojeISO(new Date(agora.getTime() + DIAS_PARA_PRESTACAO * 86400000));
  const itens = orcamentos
    .filter((o) => o.data_fim <= limite)
    .sort(porData("data_fim"))
    .map((o) => ({
      rotulo: `Prestação de contas · ${o.projeto_nome || o.projeto_id}`,
      detalhe: o.data_fim < hoje ? `Vigência terminou em ${formatarData(o.data_fim)}` : `Vigência termina em ${formatarData(o.data_fim)}`,
      valor: o.realizado,
      acao: { rotulo: "Gerar", rota: `#/relatorios?orcamento=${encodeURIComponent(o.id)}` },
    }));
  return { titulo: "Prestações de contas a gerar", coluna: "Executado", itens };
}

const SECOES_POR_PAPEL = {
  coordenacao: [aguardandoAprovacao, alertasDeOrcamento],
  direcao: [alertasDeOrcamento, prestacoesAGerar],
  voluntario_financeiro: [aprovadosSemConciliacao],
};

export function montarPendencias(papel, dados, agora = new Date()) {
  const secoes = (SECOES_POR_PAPEL[papel] || []).map((montar) => montar(dados, agora)).filter((s) => s.itens.length > 0);
  return { total: secoes.reduce((soma, s) => soma + s.itens.length, 0), secoes };
}

// Contador do item Despesas no menu: só a pendência que o papel resolve ali
// (coordenação aprova, voluntário concilia). Alertas de orçamento ficam fora.
const SECAO_DO_CONTADOR = {
  coordenacao: aguardandoAprovacao,
  voluntario_financeiro: aprovadosSemConciliacao,
};

/** Número do contador de Despesas no menu do `papel` (0 para quem não tem contador). */
export function contagemDoMenu(papel, dados, agora = new Date()) {
  const montar = SECAO_DO_CONTADOR[papel];
  return montar ? montar(dados, agora).itens.length : 0;
}

/** Painel da direção (GET /dashboard/projetos): ativos primeiro, por nome, e o total. */
export function painelDaDirecao(resumo) {
  const linhas = [...resumo].sort((a, b) => (a.status === "encerrado") - (b.status === "encerrado") || String(a.nome).localeCompare(String(b.nome), "pt-BR"));
  const total = (campo) => somarReais(linhas.map((l) => l[campo]));
  return { linhas, total: { orcado: total("orcado"), realizado: total("realizado"), saldo: total("saldo") } };
}
