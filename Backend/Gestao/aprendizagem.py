"""Aprendizagem profissional: contratos, empresas parceiras e jornadas (US-09, T-69).

Regras, as mesmas do protótipo da E2 e dos critérios do card:

- **Contrato:** vigência (início e fim), função, carga horária semanal, empresa parceira e
  supervisor são obrigatórios; as horas teóricas e práticas previstas também, porque o
  painel compara o realizado com elas. O fim vem depois do início.
- **Empresa parceira:** um cadastro por empresa. O contrato informa o nome e a empresa é
  reaproveitada quando já existe (sem diferenciar maiúsculas nem espaços nas pontas).
- **Programa:** o contrato fica no programa que a pessoa tem na hora do cadastro.
- **Jornada:** cada registro soma horas teóricas e/ou práticas numa data, dentro da
  vigência e nunca no futuro.
- **Painel:** horas previstas, realizadas (a soma das jornadas) e pendentes (o que falta,
  nunca negativo), separadas em teóricas e práticas.
- **Situação:** calculada, não gravada: a iniciar, vigente ou encerrado.
- **Aviso de término:** do dia em que faltam 60 dias até o último dia do contrato, ele
  entra nos avisos da coordenação. Com 61 dias, ainda não.

As funções não fazem commit: a rota decide quando a operação termina.
"""

import uuid
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Iterable, List, Optional

import sqlalchemy as sa
from sqlalchemy.engine import Connection

from Gestao.erros import DadosInvalidos, NaoEncontrado

DIAS_DO_AVISO = 60

A_INICIAR = "a_iniciar"
VIGENTE = "vigente"
ENCERRADO = "encerrado"
SITUACOES = {A_INICIAR: "A iniciar", VIGENTE: "Vigente", ENCERRADO: "Encerrado"}

CONTRATO_NAO_ENCONTRADO = "Contrato de aprendizagem não encontrado."

# Nome de cada campo obrigatório, na ordem do formulário (vai para a mensagem e para o
# frontend marcar o campo).
CAMPOS_DO_CONTRATO = {
    "empresa": "empresa",
    "supervisor": "supervisor",
    "funcao": "função",
    "inicio": "início da vigência",
    "fim": "fim da vigência",
    "horas_semanais": "carga horária semanal",
    "horas_teoricas_previstas": "horas teóricas previstas",
    "horas_praticas_previstas": "horas práticas previstas",
}


# --- Modelos -------------------------------------------------------------------


@dataclass(frozen=True)
class DadosDoContrato:
    """O que se informa no cadastro e na edição; ``None`` quando o campo veio vazio."""

    empresa: Optional[str] = None
    supervisor: Optional[str] = None
    funcao: Optional[str] = None
    inicio: Optional[date] = None
    fim: Optional[date] = None
    horas_semanais: Optional[int] = None
    horas_teoricas_previstas: Optional[int] = None
    horas_praticas_previstas: Optional[int] = None


@dataclass(frozen=True)
class Horas:
    previstas: int
    realizadas: float

    @property
    def pendentes(self) -> float:
        return max(0.0, round(self.previstas - self.realizadas, 1))


@dataclass(frozen=True)
class Jornada:
    id: str
    data: date
    horas_teoricas: float
    horas_praticas: float
    observacao: Optional[str]
    registrado_por: str
    criado_em: datetime


@dataclass(frozen=True)
class Contrato:
    id: str
    programa_id: str
    pessoa_id: str
    pessoa: str
    empresa_id: str
    empresa: str
    supervisor: str
    funcao: str
    inicio: date
    fim: date
    horas_semanais: int
    teoricas: Horas
    praticas: Horas
    situacao: str
    # Dias corridos até o fim (negativo depois do fim).
    dias_para_terminar: int
    criado_em: datetime
    jornadas: Optional[List[Jornada]] = None

    @property
    def situacao_nome(self) -> str:
        return SITUACOES.get(self.situacao, self.situacao)

    @property
    def aviso_de_termino(self) -> bool:
        return 0 <= self.dias_para_terminar <= DIAS_DO_AVISO


# --- Regras ----------------------------------------------------------------------


def situacao(inicio: date, fim: date, hoje: date) -> str:
    if hoje < inicio:
        return A_INICIAR
    return ENCERRADO if hoje > fim else VIGENTE


def _texto(valor: Optional[str]) -> Optional[str]:
    valor = (valor or "").strip()
    return valor or None


def _validar_contrato(dados: DadosDoContrato) -> None:
    faltando = [
        nome
        for campo, nome in CAMPOS_DO_CONTRATO.items()
        if (_texto(getattr(dados, campo)) if campo in ("empresa", "supervisor", "funcao") else getattr(dados, campo)) is None
    ]
    if faltando:
        raise DadosInvalidos(
            f"Contrato sem {', '.join(faltando)}.", codigo="campos_obrigatorios", dados={"campos": faltando}
        )
    if dados.fim <= dados.inicio:
        raise DadosInvalidos("O fim da vigência deve ser posterior ao início.", codigo="vigencia_invalida")
    negativos = [
        nome
        for campo, nome in CAMPOS_DO_CONTRATO.items()
        if campo.startswith("horas_") and getattr(dados, campo) <= 0
    ]
    if negativos:
        raise DadosInvalidos(
            f"Informe valores maiores que zero em {', '.join(negativos)}.",
            codigo="horas_invalidas",
            dados={"campos": negativos},
        )


# --- Empresas parceiras -------------------------------------------------------------


def empresa_por_nome(conexao: Connection, nome: str) -> str:
    """Id da empresa com esse nome; cadastra a empresa se ainda não existe."""
    nome = nome.strip()
    conexao.execute(
        sa.text(
            "INSERT INTO empresas_parceiras (id, nome) VALUES (:id, :nome) "
            "ON CONFLICT ((lower(btrim(nome)))) DO NOTHING"
        ),
        {"id": str(uuid.uuid4()), "nome": nome},
    )
    return conexao.execute(
        sa.text("SELECT id FROM empresas_parceiras WHERE lower(btrim(nome)) = lower(:nome)"), {"nome": nome}
    ).scalar_one()


def listar_empresas(conexao: Connection) -> List[dict]:
    return [
        dict(linha._mapping)
        for linha in conexao.execute(sa.text("SELECT id, nome FROM empresas_parceiras ORDER BY lower(nome)"))
    ]


# --- Consultas -------------------------------------------------------------------

_SELECT = """
    SELECT c.id, c.programa_id, c.pessoa_id, p.nome AS pessoa, c.empresa_id, e.nome AS empresa,
           c.supervisor, c.funcao, c.inicio, c.fim, c.horas_semanais,
           c.horas_teoricas_previstas, c.horas_praticas_previstas, c.criado_em,
           coalesce(j.teoricas, 0) AS teoricas_realizadas, coalesce(j.praticas, 0) AS praticas_realizadas
    FROM contratos_aprendizagem c
    JOIN pessoas p ON p.id = c.pessoa_id
    JOIN empresas_parceiras e ON e.id = c.empresa_id
    LEFT JOIN (
        SELECT contrato_id, sum(horas_teoricas) AS teoricas, sum(horas_praticas) AS praticas
        FROM jornadas_aprendizagem GROUP BY contrato_id
    ) j ON j.contrato_id = c.id
"""
# Os que terminam antes primeiro (os encerrados por último), depois pelo nome.
_ORDEM = " ORDER BY (c.fim < :hoje), c.fim, p.nome, c.id"


def _montar(linha, hoje: date, jornadas: Optional[List[Jornada]] = None) -> Contrato:
    return Contrato(
        id=linha.id,
        programa_id=linha.programa_id,
        pessoa_id=linha.pessoa_id,
        pessoa=linha.pessoa,
        empresa_id=linha.empresa_id,
        empresa=linha.empresa,
        supervisor=linha.supervisor,
        funcao=linha.funcao,
        inicio=linha.inicio,
        fim=linha.fim,
        horas_semanais=linha.horas_semanais,
        teoricas=Horas(linha.horas_teoricas_previstas, float(Decimal(linha.teoricas_realizadas))),
        praticas=Horas(linha.horas_praticas_previstas, float(Decimal(linha.praticas_realizadas))),
        situacao=situacao(linha.inicio, linha.fim, hoje),
        dias_para_terminar=(linha.fim - hoje).days,
        criado_em=linha.criado_em,
        jornadas=jornadas,
    )


def programa_do_contrato(conexao: Connection, contrato_id: str) -> Optional[str]:
    return conexao.execute(
        sa.text("SELECT programa_id FROM contratos_aprendizagem WHERE id = :id"), {"id": contrato_id}
    ).scalar_one_or_none()


def _jornadas(conexao: Connection, contrato_id: str) -> List[Jornada]:
    linhas = conexao.execute(
        sa.text(
            """
            SELECT j.id, j.data, j.horas_teoricas, j.horas_praticas, j.observacao, u.nome AS registrado_por, j.criado_em
            FROM jornadas_aprendizagem j JOIN usuarios u ON u.id = j.registrado_por
            WHERE j.contrato_id = :id ORDER BY j.data DESC, j.criado_em DESC
            """
        ),
        {"id": contrato_id},
    )
    return [
        Jornada(
            id=l.id,
            data=l.data,
            horas_teoricas=float(l.horas_teoricas),
            horas_praticas=float(l.horas_praticas),
            observacao=l.observacao,
            registrado_por=l.registrado_por,
            criado_em=l.criado_em,
        )
        for l in linhas
    ]


def obter(conexao: Connection, contrato_id: str, *, hoje: Optional[date] = None) -> Contrato:
    """O contrato com o painel de horas e as jornadas, da mais recente para a mais antiga."""
    hoje = hoje or date.today()
    linha = conexao.execute(sa.text(_SELECT + " WHERE c.id = :id"), {"id": contrato_id}).one_or_none()
    if linha is None:
        raise NaoEncontrado(CONTRATO_NAO_ENCONTRADO)
    return _montar(linha, hoje, _jornadas(conexao, contrato_id))


def _consultar(conexao: Connection, condicoes: List[str], params: dict, programas, hoje: date) -> List[Contrato]:
    if programas is not None:
        programas = list(programas)
        if not programas:
            return []
        condicoes = [*condicoes, "c.programa_id IN :programas"]
        params = {**params, "programas": programas}
    sql = _SELECT + (" WHERE " + " AND ".join(condicoes) if condicoes else "") + _ORDEM
    consulta = sa.text(sql)
    if programas is not None:
        consulta = consulta.bindparams(sa.bindparam("programas", expanding=True))
    return [_montar(linha, hoje) for linha in conexao.execute(consulta, {**params, "hoje": hoje})]


def listar(
    conexao: Connection,
    *,
    programas: Optional[Iterable[str]],
    pessoa_id: Optional[str] = None,
    situacao_filtro: Optional[str] = None,
    hoje: Optional[date] = None,
) -> List[Contrato]:
    """Contratos dos ``programas`` (``None``: todos), com o painel de horas."""
    hoje = hoje or date.today()
    condicoes, params = [], {}
    if pessoa_id:
        condicoes.append("c.pessoa_id = :pessoa")
        params["pessoa"] = pessoa_id
    contratos = _consultar(conexao, condicoes, params, programas, hoje)
    return [c for c in contratos if not situacao_filtro or c.situacao == situacao_filtro]


def avisos_de_termino(
    conexao: Connection, *, programas: Optional[Iterable[str]], hoje: Optional[date] = None
) -> List[Contrato]:
    """Contratos que terminam entre hoje e daqui a 60 dias (o aviso da coordenação)."""
    hoje = hoje or date.today()
    return _consultar(
        conexao,
        ["c.fim >= :hoje", "c.fim - :hoje <= :dias"],
        {"dias": DIAS_DO_AVISO},
        programas,
        hoje,
    )


# --- Alterações ------------------------------------------------------------------


def cadastrar(
    conexao: Connection, pessoa_id: str, dados: DadosDoContrato, *, usuario_id: str, hoje: Optional[date] = None
) -> Contrato:
    """Inclui o contrato no programa atual da pessoa."""
    _validar_contrato(dados)
    programa_id = conexao.execute(
        sa.text("SELECT programa_id FROM pessoas WHERE id = :id"), {"id": pessoa_id}
    ).scalar_one_or_none()
    if programa_id is None:
        raise NaoEncontrado("Pessoa não encontrada.")
    contrato_id = str(uuid.uuid4())
    conexao.execute(
        sa.text(
            """
            INSERT INTO contratos_aprendizagem (
                id, programa_id, pessoa_id, empresa_id, supervisor, funcao, inicio, fim,
                horas_semanais, horas_teoricas_previstas, horas_praticas_previstas, criado_por
            ) VALUES (
                :id, :programa, :pessoa, :empresa, :supervisor, :funcao, :inicio, :fim,
                :semanais, :teoricas, :praticas, :usuario
            )
            """
        ),
        {
            "id": contrato_id,
            "programa": programa_id,
            "pessoa": pessoa_id,
            **_valores(conexao, dados),
            "usuario": usuario_id,
        },
    )
    return obter(conexao, contrato_id, hoje=hoje)


def _valores(conexao: Connection, dados: DadosDoContrato) -> dict:
    return {
        "empresa": empresa_por_nome(conexao, dados.empresa),
        "supervisor": _texto(dados.supervisor),
        "funcao": _texto(dados.funcao),
        "inicio": dados.inicio,
        "fim": dados.fim,
        "semanais": dados.horas_semanais,
        "teoricas": dados.horas_teoricas_previstas,
        "praticas": dados.horas_praticas_previstas,
    }


def editar(conexao: Connection, contrato_id: str, dados: DadosDoContrato, *, hoje: Optional[date] = None) -> Contrato:
    """Troca os dados do contrato (a pessoa e o programa não mudam)."""
    _validar_contrato(dados)
    alterados = conexao.execute(
        sa.text(
            """
            UPDATE contratos_aprendizagem SET
                empresa_id = :empresa, supervisor = :supervisor, funcao = :funcao, inicio = :inicio,
                fim = :fim, horas_semanais = :semanais, horas_teoricas_previstas = :teoricas,
                horas_praticas_previstas = :praticas, atualizado_em = now()
            WHERE id = :id
            """
        ),
        {"id": contrato_id, **_valores(conexao, dados)},
    ).rowcount
    if alterados == 0:
        raise NaoEncontrado(CONTRATO_NAO_ENCONTRADO)
    return obter(conexao, contrato_id, hoje=hoje)


def registrar_jornada(
    conexao: Connection,
    contrato_id: str,
    *,
    data: date,
    horas_teoricas: float,
    horas_praticas: float,
    observacao: Optional[str],
    usuario_id: str,
    hoje: Optional[date] = None,
) -> Contrato:
    """Soma horas teóricas e/ou práticas ao contrato numa data da vigência."""
    hoje = hoje or date.today()
    contrato = obter(conexao, contrato_id, hoje=hoje)
    if horas_teoricas < 0 or horas_praticas < 0 or horas_teoricas + horas_praticas <= 0:
        raise DadosInvalidos("Informe as horas teóricas e/ou práticas realizadas.", codigo="horas_invalidas")
    if max(horas_teoricas, horas_praticas) > 24 or horas_teoricas + horas_praticas > 24:
        raise DadosInvalidos("Um dia não passa de 24 horas.", codigo="horas_invalidas")
    if data > hoje:
        raise DadosInvalidos("A data das horas não pode estar no futuro.", codigo="data_invalida")
    if not contrato.inicio <= data <= contrato.fim:
        raise DadosInvalidos("A data das horas deve estar dentro da vigência do contrato.", codigo="data_invalida")
    conexao.execute(
        sa.text(
            """
            INSERT INTO jornadas_aprendizagem (id, contrato_id, data, horas_teoricas, horas_praticas, observacao, registrado_por)
            VALUES (:id, :contrato, :data, :teoricas, :praticas, :observacao, :usuario)
            """
        ),
        {
            "id": str(uuid.uuid4()),
            "contrato": contrato_id,
            "data": data,
            "teoricas": horas_teoricas,
            "praticas": horas_praticas,
            "observacao": _texto(observacao),
            "usuario": usuario_id,
        },
    )
    return obter(conexao, contrato_id, hoje=hoje)
