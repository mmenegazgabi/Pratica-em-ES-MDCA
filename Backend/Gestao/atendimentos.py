"""Atendimentos técnicos com sigilo por padrão e versões (US-07, T-63; tabelas da T-62).

Regras, as mesmas do protótipo da E2:

- **Tipo:** social (assistência social) ou psicológico (psicologia). Quem registra só
  registra o tipo do próprio papel (a rota confere).
- **Sigilo:** o psicológico é sempre restrito (só o profissional responsável lê). O social
  fica com a equipe técnica, a não ser que quem registra o marque como restrito.
- **Pessoa e família:** o atendimento é da pessoa de referência e guarda o núcleo
  familiar e o programa que ela tem na hora do registro.
- **Versões:** o registro é a versão 1; cada edição é uma versão nova e completa, com
  autor e horário. A versão anterior nunca muda (o banco barra UPDATE e DELETE).
- **Lista:** mostra que o registro existe (pessoa, tipo, data, profissional, sigilo); o
  relato e as providências só saem no detalhe, para quem pode lê-los.

As funções não fazem commit: a rota decide quando a operação termina.
"""

import uuid
from dataclasses import dataclass, replace
from datetime import date, datetime
from typing import Callable, List, Optional, Tuple

import sqlalchemy as sa
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError

from Gestao.erros import Conflito, DadosInvalidos, NaoEncontrado
from Gestao.pessoas import nome_da_familia

SOCIAL = "social"
PSICOLOGICO = "psicologico"
TIPOS = {SOCIAL: "Social", PSICOLOGICO: "Psicológico"}

EQUIPE_TECNICA = "equipe_tecnica"
RESTRITO = "restrito"
NIVEIS_DE_SIGILO = {EQUIPE_TECNICA: "Equipe técnica", RESTRITO: "Restrito"}

MODALIDADES = {"individual": "Individual", "familiar": "Familiar", "em_grupo": "Em grupo"}

ATENDIMENTO_NAO_ENCONTRADO = "Atendimento não encontrado."


# --- Modelos -------------------------------------------------------------------


@dataclass(frozen=True)
class DadosDaVersao:
    data: date
    relato: str
    modalidade: str = "individual"
    participantes: Optional[str] = None
    providencias: Optional[str] = None


@dataclass(frozen=True)
class Versao:
    numero: int
    data: date
    modalidade: str
    participantes: Optional[str]
    relato: str
    providencias: Optional[str]
    autor_id: str
    autor: str
    criado_em: datetime

    @property
    def modalidade_nome(self) -> str:
        return MODALIDADES.get(self.modalidade, self.modalidade)


@dataclass(frozen=True)
class Atendimento:
    id: str
    programa_id: str
    pessoa_id: Optional[str]
    pessoa: Optional[str]
    nucleo_familiar_id: Optional[str]
    familia: Optional[str]
    tipo: str
    nivel_sigilo: str
    profissional_id: str
    profissional: str
    criado_em: datetime
    # Da versão atual (não são conteúdo: aparecem também na lista).
    data: date
    modalidade: str
    total_de_versoes: int
    atualizado_em: datetime
    # Sem acesso ao conteúdo, ``atual`` e ``versoes`` vêm vazios.
    conteudo_restrito: bool = False
    atual: Optional[Versao] = None
    # Só no detalhe: todas as versões, da mais recente para a mais antiga.
    versoes: Optional[List[Versao]] = None

    @property
    def tipo_nome(self) -> str:
        return TIPOS.get(self.tipo, self.tipo)

    @property
    def nivel_sigilo_nome(self) -> str:
        return NIVEIS_DE_SIGILO.get(self.nivel_sigilo, self.nivel_sigilo)

    @property
    def modalidade_nome(self) -> str:
        return MODALIDADES.get(self.modalidade, self.modalidade)


# --- Regras ----------------------------------------------------------------------


def nivel_de_sigilo(tipo: str, pedido: Optional[str]) -> str:
    """O psicológico é sempre restrito; o social é da equipe técnica, salvo pedido."""
    if tipo not in TIPOS:
        raise DadosInvalidos("Tipo de atendimento inválido.", codigo="tipo_invalido")
    if pedido is not None and pedido not in NIVEIS_DE_SIGILO:
        raise DadosInvalidos("Nível de sigilo inválido.", codigo="sigilo_invalido")
    if tipo == PSICOLOGICO:
        if pedido == EQUIPE_TECNICA:
            raise DadosInvalidos(
                "O atendimento psicológico é sempre restrito ao profissional responsável.", codigo="sigilo_invalido"
            )
        return RESTRITO
    return pedido or EQUIPE_TECNICA


def _texto(valor: Optional[str]) -> Optional[str]:
    valor = (valor or "").strip()
    return valor or None


def _validar_versao(dados: DadosDaVersao, hoje: date) -> None:
    if not _texto(dados.relato):
        raise DadosInvalidos("Atendimento sem relato.", codigo="campos_obrigatorios", dados={"campos": ["relato"]})
    if dados.modalidade not in MODALIDADES:
        raise DadosInvalidos("Modalidade inválida.", codigo="modalidade_invalida")
    if dados.data > hoje:
        raise DadosInvalidos("A data do atendimento não pode estar no futuro.", codigo="data_invalida")


# --- Consultas -------------------------------------------------------------------

_SELECT = """
    SELECT a.id, a.programa_id, a.pessoa_id, p.nome AS pessoa, a.nucleo_familiar_id, n.nome AS familia,
           a.tipo, a.nivel_sigilo, a.profissional_id, u.nome AS profissional, a.criado_em,
           v.numero AS total_de_versoes, v.data, v.modalidade, v.criado_em AS atualizado_em
    FROM atendimentos a
    LEFT JOIN pessoas p ON p.id = a.pessoa_id
    LEFT JOIN nucleos_familiares n ON n.id = a.nucleo_familiar_id
    JOIN usuarios u ON u.id = a.profissional_id
    JOIN LATERAL (
        SELECT numero, data, modalidade, criado_em FROM atendimentos_versoes
        WHERE atendimento_id = a.id ORDER BY numero DESC LIMIT 1
    ) v ON true
"""
# Os mais recentes primeiro.
_ORDEM = " ORDER BY v.data DESC, a.criado_em DESC, a.id"


def _montar(linha) -> Atendimento:
    return Atendimento(
        id=linha.id,
        programa_id=linha.programa_id,
        pessoa_id=linha.pessoa_id,
        pessoa=linha.pessoa,
        nucleo_familiar_id=linha.nucleo_familiar_id,
        familia=nome_da_familia(linha.familia) if linha.familia else None,
        tipo=linha.tipo,
        nivel_sigilo=linha.nivel_sigilo,
        profissional_id=linha.profissional_id,
        profissional=linha.profissional,
        criado_em=linha.criado_em,
        data=linha.data,
        modalidade=linha.modalidade,
        total_de_versoes=linha.total_de_versoes,
        atualizado_em=linha.atualizado_em,
    )


def _versoes(conexao: Connection, atendimento_id: str) -> List[Versao]:
    linhas = conexao.execute(
        sa.text(
            """
            SELECT v.numero, v.data, v.modalidade, v.participantes, v.relato, v.providencias,
                   v.autor_id, u.nome AS autor, v.criado_em
            FROM atendimentos_versoes v JOIN usuarios u ON u.id = v.autor_id
            WHERE v.atendimento_id = :id ORDER BY v.numero DESC
            """
        ),
        {"id": atendimento_id},
    )
    return [Versao(**linha._mapping) for linha in linhas]


def sigilo_do_atendimento(conexao: Connection, atendimento_id: str) -> Optional[Tuple[str, str, str]]:
    """(programa, nível de sigilo, profissional responsável), para decidir o acesso."""
    linha = conexao.execute(
        sa.text("SELECT programa_id, nivel_sigilo, profissional_id FROM atendimentos WHERE id = :id"),
        {"id": atendimento_id},
    ).one_or_none()
    return tuple(linha) if linha else None


def obter(conexao: Connection, atendimento_id: str) -> Atendimento:
    """O atendimento com a versão atual e todas as versões (quem chama já conferiu o acesso)."""
    linha = conexao.execute(sa.text(_SELECT + " WHERE a.id = :id"), {"id": atendimento_id}).one_or_none()
    if linha is None:
        raise NaoEncontrado(ATENDIMENTO_NAO_ENCONTRADO)
    versoes = _versoes(conexao, atendimento_id)
    return replace(_montar(linha), atual=versoes[0], versoes=versoes)


def listar(
    conexao: Connection,
    *,
    programas: Optional[List[str]],
    le: Callable[[Atendimento], bool],
    pessoa_id: Optional[str] = None,
) -> List[Atendimento]:
    """Atendimentos dos ``programas`` (``None``: todos), sem o relato.

    ``le(atendimento)`` diz se quem consulta pode abrir o registro; os outros vêm com
    ``conteudo_restrito``.
    """
    if programas is not None and not programas:
        return []
    condicoes, params = [], {}
    if programas is not None:
        condicoes.append("a.programa_id IN :programas")
        params["programas"] = list(programas)
    if pessoa_id:
        condicoes.append("a.pessoa_id = :pessoa")
        params["pessoa"] = pessoa_id
    consulta = sa.text(_SELECT + (" WHERE " + " AND ".join(condicoes) if condicoes else "") + _ORDEM)
    if programas is not None:
        consulta = consulta.bindparams(sa.bindparam("programas", expanding=True))
    resultado = []
    for linha in conexao.execute(consulta, params):
        atendimento = _montar(linha)
        resultado.append(replace(atendimento, conteudo_restrito=not le(atendimento)))
    return resultado


def acessos(conexao: Connection, atendimento_id: str) -> List[dict]:
    """Consultas, registro, edições e tentativas negadas deste atendimento (da trilha)."""
    linhas = conexao.execute(
        sa.text(
            """
            SELECT l.ocorrido_em, l.usuario_id, u.nome AS usuario, l.acao
            FROM log_auditoria l LEFT JOIN usuarios u ON u.id = l.usuario_id
            WHERE l.alvo_tipo = 'atendimento' AND l.alvo_id = :id
            ORDER BY l.ocorrido_em DESC, l.id DESC
            """
        ),
        {"id": atendimento_id},
    )
    return [dict(linha._mapping) for linha in linhas]


# --- Alterações ------------------------------------------------------------------


def _inserir_versao(conexao: Connection, atendimento_id: str, numero: int, dados: DadosDaVersao, autor_id: str) -> None:
    conexao.execute(
        sa.text(
            """
            INSERT INTO atendimentos_versoes (id, atendimento_id, numero, data, modalidade, participantes, relato, providencias, autor_id)
            VALUES (:id, :atendimento, :numero, :data, :modalidade, :participantes, :relato, :providencias, :autor)
            """
        ),
        {
            "id": str(uuid.uuid4()),
            "atendimento": atendimento_id,
            "numero": numero,
            "data": dados.data,
            "modalidade": dados.modalidade,
            "participantes": _texto(dados.participantes),
            "relato": _texto(dados.relato),
            "providencias": _texto(dados.providencias),
            "autor": autor_id,
        },
    )


def registrar(
    conexao: Connection,
    pessoa_id: str,
    tipo: str,
    dados: DadosDaVersao,
    *,
    nivel_sigilo: Optional[str],
    profissional_id: str,
    hoje: Optional[date] = None,
) -> Atendimento:
    """Inclui o atendimento (versão 1) com o programa e a família atuais da pessoa."""
    nivel = nivel_de_sigilo(tipo, nivel_sigilo)
    _validar_versao(dados, hoje or date.today())
    pessoa = conexao.execute(
        sa.text("SELECT programa_id, nucleo_familiar_id FROM pessoas WHERE id = :id"), {"id": pessoa_id}
    ).one_or_none()
    if pessoa is None:
        raise NaoEncontrado("Pessoa não encontrada.")
    atendimento_id = str(uuid.uuid4())
    conexao.execute(
        sa.text(
            """
            INSERT INTO atendimentos (id, programa_id, pessoa_id, nucleo_familiar_id, tipo, nivel_sigilo, profissional_id)
            VALUES (:id, :programa, :pessoa, :nucleo, :tipo, :nivel, :profissional)
            """
        ),
        {
            "id": atendimento_id,
            "programa": pessoa.programa_id,
            "pessoa": pessoa_id,
            "nucleo": pessoa.nucleo_familiar_id,
            "tipo": tipo,
            "nivel": nivel,
            "profissional": profissional_id,
        },
    )
    _inserir_versao(conexao, atendimento_id, 1, dados, profissional_id)
    return obter(conexao, atendimento_id)


def nova_versao(
    conexao: Connection, atendimento_id: str, dados: DadosDaVersao, *, autor_id: str, hoje: Optional[date] = None
) -> Atendimento:
    """Edição confirmada: uma versão nova e completa; as anteriores ficam como estão."""
    _validar_versao(dados, hoje or date.today())
    numero = conexao.execute(
        sa.text("SELECT max(numero) FROM atendimentos_versoes WHERE atendimento_id = :id"), {"id": atendimento_id}
    ).scalar_one()
    if numero is None:
        raise NaoEncontrado(ATENDIMENTO_NAO_ENCONTRADO)
    try:
        with conexao.begin_nested():
            _inserir_versao(conexao, atendimento_id, numero + 1, dados, autor_id)
    except IntegrityError as erro:
        # Outra pessoa salvou uma versão entre a leitura e a gravação.
        raise Conflito(
            "Outra edição foi salva agora há pouco. Abra o atendimento de novo para ver a versão atual.",
            codigo="versao_concorrente",
        ) from erro
    return obter(conexao, atendimento_id)
