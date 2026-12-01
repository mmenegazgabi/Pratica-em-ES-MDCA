"""Trajetória da pessoa atendida: linha do tempo do cadastro (T-49 · US-03).

Por enquanto a linha do tempo junta o que o cadastro já guarda:

- entrada no programa (cadastro da pessoa);
- responsáveis vinculados depois do cadastro;
- documentos registrados;
- autorizações registradas, revogadas e vencidas (o vencimento entra na data em que a
  autorização deixou de valer, sem nada gravado para isso);
- turmas (US-04): inscrição na lista de espera, matrícula e desligamento com o motivo;
- frequência (US-05, T-89): cada falta e falta justificada (com o motivo), ligada ao
  encontro; as presenças não entram, para a linha do tempo não virar a lista de chamadas;
- alertas de infrequência (US-06): o alerta, cada ação de busca ativa e o encerramento.
  O resultado das ações e a justificativa do encerramento só aparecem para quem
  acompanha os alertas do programa (coordenação, assistência social e administração);
  para o resto da equipe fica só o registro de que houve o contato, como no protótipo.

- rede de proteção (US-08, T-66): cada visita, encaminhamento ou providência de proteção
  e o retorno da rede. A situação, as providências e o retorno só aparecem para quem pode
  ler aquele registro (o nível de sigilo vale registro a registro); para o resto da equipe
  fica só que houve o acompanhamento, sem link, como no protótipo.

- atendimentos técnicos (US-07, T-63): cada atendimento social ou psicológico, na data
  da versão atual. Quem pode ler o registro vê o tipo, as providências e o link; para o
  resto da equipe fica só "Registro técnico restrito", sem conteúdo nem link, como no
  protótipo.
"""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import AbstractSet, Callable, List, Optional

import sqlalchemy as sa
from sqlalchemy.engine import Connection

from Gestao.alertas import TIPOS_DE_ACAO
from Gestao.pessoas import nome_da_familia
from Gestao.rede import SITUACOES, TIPOS as TIPOS_DA_REDE, situacao as situacao_da_rede

CADASTRO = "cadastro"
RESPONSAVEL = "responsavel"
DOCUMENTO = "documento"
AUTORIZACAO = "autorizacao"
MATRICULA = "matricula"
FREQUENCIA = "frequencia"
ALERTA = "alerta"
BUSCA_ATIVA = "busca_ativa"
REDE = "rede"
ATENDIMENTO = "atendimento"

NOMES_DE_AUTORIZACAO = {"uso_de_imagem": "uso de imagem"}
CONTATO_SEM_DETALHES = "Contato de acompanhamento registrado pela equipe técnica."
ENCERRAMENTO_SEM_DETALHES = "Acompanhamento encerrado pela equipe técnica."
REDE_SEM_DETALHES = "Acompanhamento registrado pela equipe técnica."
RETORNO_SEM_DETALHES = "Retorno da rede registrado pela equipe técnica."
ATENDIMENTO_SEM_DETALHES = "Conteúdo disponível apenas ao profissional autorizado."


@dataclass(frozen=True)
class Evento:
    # Data do evento; registros com hora usam a data e hora em que aconteceram.
    data: datetime
    tipo: str
    titulo: str
    descricao: str
    # Frequência: o encontro, para a tela abrir a chamada.
    programa_id: Optional[str] = None
    atividade_id: Optional[str] = None
    # Rede de proteção: o registro, só para quem pode abri-lo.
    registro_rede_id: Optional[str] = None
    # Atendimento técnico: o registro, só para quem pode abri-lo.
    atendimento_id: Optional[str] = None


def _data_br(dia: date) -> str:
    return dia.strftime("%d/%m/%Y")


def _meia_noite(dia: date, fuso) -> datetime:
    return datetime(dia.year, dia.month, dia.day, tzinfo=fuso)


def trajetoria(
    conexao: Connection,
    pessoa_id: str,
    *,
    hoje: Optional[date] = None,
    ve_acompanhamento: bool = False,
    niveis_da_rede_visiveis: AbstractSet[str] = frozenset(),
    le_atendimento: Callable[[str, str], bool] = lambda nivel, profissional: False,
) -> List[Evento]:
    """Eventos da pessoa, do mais recente para o mais antigo. A rota já conferiu o acesso.

    ``ve_acompanhamento``: quem pede acompanha os alertas do programa e vê o resultado das
    ações de busca ativa e a justificativa do encerramento.

    ``niveis_da_rede_visiveis``: níveis de sigilo dos registros da rede de proteção cujo
    conteúdo quem pede pode ler (``equipe_tecnica``, ``sigilo_reforcado``).

    ``le_atendimento(nivel_sigilo, profissional_id)``: se quem pede lê aquele atendimento.
    """
    hoje = hoje or date.today()
    eventos: List[Evento] = []

    cadastro = conexao.execute(
        sa.text(
            """
            SELECT p.criado_em, pr.nome AS programa, n.nome AS nucleo
            FROM pessoas p
            JOIN projetos pr ON pr.id = p.programa_id
            JOIN nucleos_familiares n ON n.id = p.nucleo_familiar_id
            WHERE p.id = :id
            """
        ),
        {"id": pessoa_id},
    ).one()
    eventos.append(
        Evento(
            data=cadastro.criado_em,
            tipo=CADASTRO,
            titulo=f"Cadastro no programa {cadastro.programa}",
            descricao=f"{nome_da_familia(cadastro.nucleo)}.",
        )
    )
    fuso = cadastro.criado_em.tzinfo

    # Responsáveis do próprio cadastro já aparecem nele; aqui só os incluídos depois. O
    # cadastro grava tudo numa transação só, e o now() do Postgres é o mesmo nela toda.
    for r in conexao.execute(
        sa.text(
            """
            SELECT pr.criado_em, r.nome, pr.parentesco, pr.responsavel_legal
            FROM pessoas_responsaveis pr
            JOIN responsaveis r ON r.id = pr.responsavel_id
            WHERE pr.pessoa_id = :id AND pr.criado_em > :cadastro
            """
        ),
        {"id": pessoa_id, "cadastro": cadastro.criado_em},
    ):
        papel = "Responsável legal" if r.responsavel_legal else "Responsável"
        eventos.append(
            Evento(
                data=r.criado_em,
                tipo=RESPONSAVEL,
                titulo=f"{papel} incluído",
                descricao=r.nome + (f" ({r.parentesco})" if r.parentesco else ""),
            )
        )

    for d in conexao.execute(
        sa.text("SELECT criado_em, tipo, nome_arquivo FROM documentos_pessoa WHERE pessoa_id = :id"),
        {"id": pessoa_id},
    ):
        eventos.append(
            Evento(data=d.criado_em, tipo=DOCUMENTO, titulo=f"Documento registrado: {d.tipo}", descricao=d.nome_arquivo)
        )

    for a in conexao.execute(
        sa.text(
            "SELECT criado_em, tipo, valida_de, valida_ate, revogada_em FROM autorizacoes WHERE pessoa_id = :id"
        ),
        {"id": pessoa_id},
    ):
        nome = NOMES_DE_AUTORIZACAO.get(a.tipo, a.tipo)
        eventos.append(
            Evento(
                data=a.criado_em,
                tipo=AUTORIZACAO,
                titulo=f"Autorização de {nome} registrada",
                descricao=f"Válida de {_data_br(a.valida_de)} a {_data_br(a.valida_ate)}.",
            )
        )
        if a.revogada_em is not None:
            eventos.append(
                Evento(
                    data=a.revogada_em,
                    tipo=AUTORIZACAO,
                    titulo=f"Autorização de {nome} revogada",
                    descricao="O uso externo deixa de ser permitido por esta autorização.",
                )
            )
        elif a.valida_ate < hoje:
            eventos.append(
                Evento(
                    data=_meia_noite(a.valida_ate + timedelta(days=1), fuso),
                    tipo=AUTORIZACAO,
                    titulo=f"Autorização de {nome} vencida",
                    descricao=f"Valeu até {_data_br(a.valida_ate)}. Renove para voltar a permitir o uso externo.",
                )
            )

    for m in conexao.execute(
        sa.text(
            """
            SELECT t.nome AS turma, m.inscrito_em, m.data_entrada, m.data_saida, m.motivo_saida
            FROM matriculas m JOIN turmas t ON t.id = m.turma_id
            WHERE m.pessoa_id = :id
            """
        ),
        {"id": pessoa_id},
    ):
        # Quem não entrou no dia da inscrição esperou vaga.
        esperou = m.data_entrada is None or m.data_entrada > m.inscrito_em.astimezone(fuso).date()
        if esperou:
            eventos.append(
                Evento(data=m.inscrito_em, tipo=MATRICULA, titulo=f"Lista de espera da turma {m.turma}", descricao="Inscrição aguardando vaga.")
            )
        if m.data_entrada is not None:
            eventos.append(
                Evento(
                    data=m.inscrito_em if not esperou else _meia_noite(m.data_entrada, fuso),
                    tipo=MATRICULA,
                    titulo=f"Matrícula na turma {m.turma}",
                    descricao="Chamada da lista de espera." if esperou else "Entrada na turma.",
                )
            )
        if m.data_saida is not None:
            eventos.append(
                Evento(
                    data=_meia_noite(m.data_saida, fuso),
                    tipo=MATRICULA,
                    titulo=f"Desligamento da turma {m.turma}",
                    descricao=m.motivo_saida,
                )
            )

    for f in conexao.execute(
        sa.text(
            """
            SELECT a.id, a.programa_id, a.data, t.nome AS turma, c.justificativa
            FROM chamadas c
            JOIN atividades a ON a.id = c.atividade_id
            JOIN turmas t ON t.id = a.turma_id
            WHERE c.pessoa_id = :id AND NOT c.presente
            """
        ),
        {"id": pessoa_id},
    ):
        justificada = bool(f.justificativa)
        eventos.append(
            Evento(
                data=_meia_noite(f.data, fuso),
                tipo=FREQUENCIA,
                titulo=f"{'Falta justificada' if justificada else 'Falta'} na turma {f.turma}",
                descricao=f"Motivo: {f.justificativa}" if justificada else "Ausente no encontro.",
                programa_id=f.programa_id,
                atividade_id=f.id,
            )
        )

    eventos.extend(_eventos_de_alertas(conexao, pessoa_id, fuso, ve_acompanhamento))
    eventos.extend(_eventos_da_rede(conexao, pessoa_id, fuso, hoje, niveis_da_rede_visiveis))
    eventos.extend(_eventos_de_atendimentos(conexao, pessoa_id, fuso, le_atendimento))
    return sorted(eventos, key=lambda e: e.data, reverse=True)


def _eventos_da_rede(
    conexao: Connection, pessoa_id: str, fuso, hoje: date, niveis_visiveis: AbstractSet[str]
) -> List[Evento]:
    eventos: List[Evento] = []
    for r in conexao.execute(
        sa.text(
            """
            SELECT id, tipo, data, prazo_retorno, providencias, nivel_sigilo, criado_em,
                   retorno_em, retorno_relato
            FROM registros_rede WHERE pessoa_id = :id
            """
        ),
        {"id": pessoa_id},
    ):
        le = r.nivel_sigilo in niveis_visiveis
        tipo = TIPOS_DA_REDE.get(r.tipo, r.tipo).lower()
        if le:
            situacao = SITUACOES[situacao_da_rede(r.prazo_retorno, r.retorno_em, hoje)]
            prazo = f" até {_data_br(r.prazo_retorno)}" if r.prazo_retorno and r.retorno_em is None else ""
            descricao = f"{situacao}{prazo}." + (f" Providências: {r.providencias}" if r.providencias else "")
        else:
            descricao = REDE_SEM_DETALHES
        # Como na busca ativa: vale a data informada; registrado no próprio dia, entra na hora.
        no_dia = r.criado_em.astimezone(fuso).date() == r.data
        eventos.append(
            Evento(
                data=r.criado_em if no_dia else _meia_noite(r.data, fuso),
                tipo=REDE,
                titulo=f"Rede de proteção: {tipo}",
                descricao=descricao,
                registro_rede_id=r.id if le else None,
            )
        )
        if r.retorno_em is not None:
            eventos.append(
                Evento(
                    data=_meia_noite(r.retorno_em, fuso),
                    tipo=REDE,
                    titulo=f"Retorno da rede de proteção ({tipo})",
                    descricao=r.retorno_relato if le else RETORNO_SEM_DETALHES,
                    registro_rede_id=r.id if le else None,
                )
            )
    return eventos


def _eventos_de_alertas(conexao: Connection, pessoa_id: str, fuso, ve_acompanhamento: bool) -> List[Evento]:
    eventos: List[Evento] = []
    alertas = conexao.execute(
        sa.text(
            """
            SELECT al.id, t.nome AS turma, al.faltas_consecutivas, al.limite, al.primeira_falta, al.ultima_falta,
                   al.criado_em, al.encerrado_em, al.justificativa_encerramento
            FROM alertas al JOIN turmas t ON t.id = al.turma_id
            WHERE al.pessoa_id = :id
            """
        ),
        {"id": pessoa_id},
    ).all()
    for al in alertas:
        eventos.append(
            Evento(
                data=al.criado_em,
                tipo=ALERTA,
                titulo=f"Alerta de infrequência na turma {al.turma}",
                descricao=(
                    f"{al.faltas_consecutivas} faltas seguidas (limite do programa: {al.limite}), "
                    f"de {_data_br(al.primeira_falta)} a {_data_br(al.ultima_falta)}."
                ),
            )
        )
        if al.encerrado_em is not None:
            eventos.append(
                Evento(
                    data=al.encerrado_em,
                    tipo=ALERTA,
                    titulo=f"Alerta de infrequência encerrado (turma {al.turma})",
                    descricao=al.justificativa_encerramento if ve_acompanhamento else ENCERRAMENTO_SEM_DETALHES,
                )
            )

    if not alertas:
        return eventos
    for ac in conexao.execute(
        sa.text(
            """
            SELECT ac.tipo, ac.data, ac.resultado, ac.criado_em, u.nome AS responsavel
            FROM acoes_busca_ativa ac
            JOIN alertas al ON al.id = ac.alerta_id
            JOIN usuarios u ON u.id = ac.responsavel_id
            WHERE al.pessoa_id = :id
            """
        ),
        {"id": pessoa_id},
    ):
        # A ação vale pela data informada; registrada no próprio dia, entra na hora do registro.
        no_dia = ac.criado_em.astimezone(fuso).date() == ac.data
        eventos.append(
            Evento(
                data=ac.criado_em if no_dia else _meia_noite(ac.data, fuso),
                tipo=BUSCA_ATIVA,
                titulo=f"Busca ativa: {TIPOS_DE_ACAO.get(ac.tipo, ac.tipo).lower()}",
                descricao=f"{ac.resultado} (por {ac.responsavel})" if ve_acompanhamento else CONTATO_SEM_DETALHES,
            )
        )
    return eventos


def _eventos_de_atendimentos(conexao: Connection, pessoa_id: str, fuso, le: Callable[[str, str], bool]) -> List[Evento]:
    eventos: List[Evento] = []
    for a in conexao.execute(
        sa.text(
            """
            SELECT a.id, a.tipo, a.nivel_sigilo, a.profissional_id, v.data, v.providencias
            FROM atendimentos a
            JOIN LATERAL (
                SELECT data, providencias FROM atendimentos_versoes
                WHERE atendimento_id = a.id ORDER BY numero DESC LIMIT 1
            ) v ON true
            WHERE a.pessoa_id = :id
            """
        ),
        {"id": pessoa_id},
    ):
        pode = le(a.nivel_sigilo, a.profissional_id)
        tipo = "psicológico" if a.tipo == "psicologico" else "social"
        eventos.append(
            Evento(
                data=_meia_noite(a.data, fuso),
                tipo=ATENDIMENTO,
                titulo=f"Atendimento {tipo}" if pode else "Registro técnico restrito",
                descricao=(a.providencias or "Atendimento registrado.") if pode else ATENDIMENTO_SEM_DETALHES,
                atendimento_id=a.id if pode else None,
            )
        )
    return eventos
