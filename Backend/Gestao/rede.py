"""Rede de proteção: visitas, encaminhamentos e providências (US-08, tabela da T-66).

Regras, as mesmas do protótipo da E2:

- **Tipos:** encaminhamento à rede, visita domiciliar e proteção de direitos (possível
  violação de direitos).
- **Sigilo:** proteção de direitos recebe sempre sigilo reforçado; os demais ficam com a
  equipe técnica. O nível vem do tipo, nunca de quem registra.
- **Providência:** obrigatória em proteção de direitos.
- **Prazo de retorno:** obrigatório no encaminhamento, opcional nos demais; não pode ser
  anterior à data do registro.
- **Vínculo familiar:** o registro guarda o programa e o núcleo familiar que a pessoa tem
  na hora do registro.
- **Situação:** calculada, não gravada. Concluído quando há retorno; retorno vencido
  quando o prazo passou sem retorno; aguardando retorno quando ainda está no prazo;
  registrado quando não há prazo.
- **Aviso:** o profissional responsável (quem registrou) é avisado dos seus registros com
  retorno vencido.

As funções não fazem commit: a rota decide quando a operação termina.
"""

import uuid
from dataclasses import dataclass, replace
from datetime import date, datetime
from typing import Iterable, List, Optional

import sqlalchemy as sa
from sqlalchemy.engine import Connection

from Gestao.erros import Conflito, DadosInvalidos, NaoEncontrado
from Gestao.pessoas import nome_da_familia

ENCAMINHAMENTO = "encaminhamento"
VISITA_DOMICILIAR = "visita_domiciliar"
PROTECAO_DE_DIREITOS = "protecao_direitos"
TIPOS = {
    ENCAMINHAMENTO: "Encaminhamento",
    VISITA_DOMICILIAR: "Visita domiciliar",
    PROTECAO_DE_DIREITOS: "Proteção de direitos",
}

EQUIPE_TECNICA = "equipe_tecnica"
SIGILO_REFORCADO = "sigilo_reforcado"
NIVEIS_DE_SIGILO = {EQUIPE_TECNICA: "Equipe técnica", SIGILO_REFORCADO: "Sigilo reforçado"}

REGISTRADO = "registrado"
AGUARDANDO_RETORNO = "aguardando_retorno"
RETORNO_VENCIDO = "retorno_vencido"
CONCLUIDO = "concluido"
SITUACOES = {
    REGISTRADO: "Registrado",
    AGUARDANDO_RETORNO: "Aguardando retorno",
    RETORNO_VENCIDO: "Retorno vencido",
    CONCLUIDO: "Concluído",
}

REGISTRO_NAO_ENCONTRADO = "Registro da rede de proteção não encontrado."


# --- Modelos -------------------------------------------------------------------


@dataclass(frozen=True)
class NovoRegistro:
    pessoa_id: str
    tipo: str
    data: date
    relato: str
    prazo_retorno: Optional[date] = None
    destino: Optional[str] = None
    participantes: Optional[str] = None
    providencias: Optional[str] = None


@dataclass(frozen=True)
class RegistroRede:
    id: str
    programa_id: str
    pessoa_id: str
    pessoa: str
    nucleo_familiar_id: str
    familia: str
    tipo: str
    data: date
    prazo_retorno: Optional[date]
    nivel_sigilo: str
    situacao: str
    responsavel_id: str
    responsavel: str
    criado_em: datetime
    retorno_em: Optional[date]
    # Conteúdo: vazio quando quem consulta só pode saber que o registro existe.
    destino: Optional[str]
    participantes: Optional[str]
    relato: Optional[str]
    providencias: Optional[str]
    retorno_relato: Optional[str]
    retorno_por: Optional[str]
    conteudo_restrito: bool = False

    @property
    def tipo_nome(self) -> str:
        return TIPOS.get(self.tipo, self.tipo)

    @property
    def nivel_sigilo_nome(self) -> str:
        return NIVEIS_DE_SIGILO.get(self.nivel_sigilo, self.nivel_sigilo)

    @property
    def situacao_nome(self) -> str:
        return SITUACOES.get(self.situacao, self.situacao)

    @property
    def retorno_vencido(self) -> bool:
        return self.situacao == RETORNO_VENCIDO

    def sem_conteudo(self) -> "RegistroRede":
        """O registro como aparece para quem não pode ler o conteúdo (só que ele existe)."""
        return replace(
            self,
            destino=None,
            participantes=None,
            relato=None,
            providencias=None,
            retorno_relato=None,
            retorno_por=None,
            conteudo_restrito=True,
        )


# --- Regras ----------------------------------------------------------------------


def nivel_de_sigilo(tipo: str) -> str:
    return SIGILO_REFORCADO if tipo == PROTECAO_DE_DIREITOS else EQUIPE_TECNICA


def situacao(prazo_retorno: Optional[date], retorno_em: Optional[date], hoje: date) -> str:
    if retorno_em is not None:
        return CONCLUIDO
    if prazo_retorno is None:
        return REGISTRADO
    return RETORNO_VENCIDO if prazo_retorno < hoje else AGUARDANDO_RETORNO


def _texto(valor: Optional[str]) -> Optional[str]:
    valor = (valor or "").strip()
    return valor or None


def _validar(dados: NovoRegistro) -> None:
    if dados.tipo not in TIPOS:
        raise DadosInvalidos("Tipo de registro inválido.", codigo="tipo_invalido")
    faltando = []
    if not _texto(dados.relato):
        faltando.append("relato")
    if dados.tipo == ENCAMINHAMENTO and dados.prazo_retorno is None:
        faltando.append("prazo de retorno")
    if dados.tipo == PROTECAO_DE_DIREITOS and not _texto(dados.providencias):
        faltando.append("providência")
    if faltando:
        raise DadosInvalidos(
            f"Registro sem {' e '.join(faltando)}.", codigo="campos_obrigatorios", dados={"campos": faltando}
        )
    if dados.prazo_retorno is not None and dados.prazo_retorno < dados.data:
        raise DadosInvalidos(
            "O prazo de retorno deve ser igual ou posterior à data do registro.", codigo="prazo_invalido"
        )


# --- Consultas -------------------------------------------------------------------

_SELECT = """
    SELECT r.id, r.programa_id, r.pessoa_id, p.nome AS pessoa, r.nucleo_familiar_id, n.nome AS familia,
           r.tipo, r.data, r.prazo_retorno, r.nivel_sigilo, r.responsavel_id, u.nome AS responsavel,
           r.criado_em, r.retorno_em, r.destino, r.participantes, r.relato, r.providencias,
           r.retorno_relato, r.retorno_por
    FROM registros_rede r
    JOIN pessoas p ON p.id = r.pessoa_id
    JOIN nucleos_familiares n ON n.id = r.nucleo_familiar_id
    JOIN usuarios u ON u.id = r.responsavel_id
"""
# Pendentes primeiro (o prazo mais antigo antes), depois os mais recentes.
_ORDEM = " ORDER BY (r.retorno_em IS NULL) DESC, r.prazo_retorno NULLS LAST, r.data DESC, r.criado_em DESC, r.id"


def _montar(linha, hoje: date) -> RegistroRede:
    return RegistroRede(
        id=linha.id,
        programa_id=linha.programa_id,
        pessoa_id=linha.pessoa_id,
        pessoa=linha.pessoa,
        nucleo_familiar_id=linha.nucleo_familiar_id,
        familia=nome_da_familia(linha.familia),
        tipo=linha.tipo,
        data=linha.data,
        prazo_retorno=linha.prazo_retorno,
        nivel_sigilo=linha.nivel_sigilo,
        situacao=situacao(linha.prazo_retorno, linha.retorno_em, hoje),
        responsavel_id=linha.responsavel_id,
        responsavel=linha.responsavel,
        criado_em=linha.criado_em,
        retorno_em=linha.retorno_em,
        destino=linha.destino,
        participantes=linha.participantes,
        relato=linha.relato,
        providencias=linha.providencias,
        retorno_relato=linha.retorno_relato,
        retorno_por=linha.retorno_por,
    )


def programa_do_registro(conexao: Connection, registro_id: str) -> Optional[str]:
    return conexao.execute(
        sa.text("SELECT programa_id FROM registros_rede WHERE id = :id"), {"id": registro_id}
    ).scalar_one_or_none()


def obter(conexao: Connection, registro_id: str, *, hoje: Optional[date] = None) -> RegistroRede:
    linha = conexao.execute(sa.text(_SELECT + " WHERE r.id = :id"), {"id": registro_id}).one_or_none()
    if linha is None:
        raise NaoEncontrado(REGISTRO_NAO_ENCONTRADO)
    return _montar(linha, hoje or date.today())


def listar(
    conexao: Connection,
    *,
    programas: Optional[Iterable[str]],
    le_sigilo_reforcado: Optional[Iterable[str]],
    pessoa_id: Optional[str] = None,
    situacao_filtro: Optional[str] = None,
    hoje: Optional[date] = None,
) -> List[RegistroRede]:
    """Registros dos ``programas`` (``None``: todos).

    ``le_sigilo_reforcado``: programas em que quem consulta lê os registros com sigilo
    reforçado (``None``: todos). Nos outros, esses registros vêm sem o conteúdo.
    """
    hoje = hoje or date.today()
    if programas is not None:
        programas = list(programas)
        if not programas:
            return []
    condicoes, params = [], {}
    if programas is not None:
        condicoes.append("r.programa_id IN :programas")
        params["programas"] = programas
    if pessoa_id:
        condicoes.append("r.pessoa_id = :pessoa")
        params["pessoa"] = pessoa_id
    sql = _SELECT + (" WHERE " + " AND ".join(condicoes) if condicoes else "") + _ORDEM
    consulta = sa.text(sql)
    if programas is not None:
        consulta = consulta.bindparams(sa.bindparam("programas", expanding=True))

    reforcado = None if le_sigilo_reforcado is None else set(le_sigilo_reforcado)
    registros = []
    for linha in conexao.execute(consulta, params):
        registro = _montar(linha, hoje)
        if situacao_filtro and registro.situacao != situacao_filtro:
            continue
        if registro.nivel_sigilo == SIGILO_REFORCADO and reforcado is not None and registro.programa_id not in reforcado:
            registro = registro.sem_conteudo()
        registros.append(registro)
    return registros


def avisos_do_responsavel(
    conexao: Connection, usuario_id: str, *, programas: Optional[Iterable[str]], hoje: Optional[date] = None
) -> List[RegistroRede]:
    """Registros do profissional com o retorno vencido, nos programas que ele ainda acompanha."""
    hoje = hoje or date.today()
    if programas is not None:
        programas = list(programas)
        if not programas:
            return []
    sql = _SELECT + " WHERE r.responsavel_id = :usuario AND r.retorno_em IS NULL AND r.prazo_retorno < :hoje"
    params = {"usuario": usuario_id, "hoje": hoje}
    if programas is not None:
        sql += " AND r.programa_id IN :programas"
        params["programas"] = programas
    consulta = sa.text(sql + _ORDEM)
    if programas is not None:
        consulta = consulta.bindparams(sa.bindparam("programas", expanding=True))
    return [_montar(linha, hoje) for linha in conexao.execute(consulta, params)]


# --- Alterações ------------------------------------------------------------------


def registrar(
    conexao: Connection, dados: NovoRegistro, *, responsavel_id: str, hoje: Optional[date] = None
) -> RegistroRede:
    """Inclui o registro com o programa e o núcleo familiar atuais da pessoa."""
    _validar(dados)
    pessoa = conexao.execute(
        sa.text("SELECT programa_id, nucleo_familiar_id FROM pessoas WHERE id = :id"), {"id": dados.pessoa_id}
    ).one_or_none()
    if pessoa is None:
        raise NaoEncontrado("Pessoa não encontrada.")
    registro_id = str(uuid.uuid4())
    conexao.execute(
        sa.text(
            """
            INSERT INTO registros_rede (
                id, programa_id, pessoa_id, nucleo_familiar_id, tipo, data, prazo_retorno, destino,
                participantes, relato, providencias, nivel_sigilo, responsavel_id
            ) VALUES (
                :id, :programa, :pessoa, :nucleo, :tipo, :data, :prazo, :destino,
                :participantes, :relato, :providencias, :nivel, :responsavel
            )
            """
        ),
        {
            "id": registro_id,
            "programa": pessoa.programa_id,
            "pessoa": dados.pessoa_id,
            "nucleo": pessoa.nucleo_familiar_id,
            "tipo": dados.tipo,
            "data": dados.data,
            "prazo": dados.prazo_retorno,
            "destino": _texto(dados.destino),
            "participantes": _texto(dados.participantes),
            "relato": _texto(dados.relato),
            "providencias": _texto(dados.providencias),
            "nivel": nivel_de_sigilo(dados.tipo),
            "responsavel": responsavel_id,
        },
    )
    return obter(conexao, registro_id, hoje=hoje)


def registrar_retorno(
    conexao: Connection,
    registro_id: str,
    *,
    data: date,
    relato: Optional[str],
    usuario_id: str,
    hoje: Optional[date] = None,
) -> RegistroRede:
    """Registra o retorno da rede e conclui o acompanhamento (uma vez só)."""
    atual = obter(conexao, registro_id, hoje=hoje)
    if atual.retorno_em is not None:
        raise Conflito("O retorno deste registro já foi registrado.", codigo="retorno_ja_registrado")
    if not _texto(relato):
        raise DadosInvalidos("Retorno sem relato.", codigo="campos_obrigatorios", dados={"campos": ["relato"]})
    if data < atual.data:
        raise DadosInvalidos(
            "A data do retorno não pode ser anterior à data do registro.", codigo="data_de_retorno_invalida"
        )
    alterados = conexao.execute(
        sa.text(
            """
            UPDATE registros_rede SET retorno_em = :data, retorno_relato = :relato, retorno_por = :usuario
            WHERE id = :id AND retorno_em IS NULL
            """
        ),
        {"id": registro_id, "data": data, "relato": _texto(relato), "usuario": usuario_id},
    ).rowcount
    # Outra pessoa registrou o retorno entre a leitura e a gravação.
    if alterados == 0:
        raise Conflito("O retorno deste registro já foi registrado.", codigo="retorno_ja_registrado")
    return obter(conexao, registro_id, hoje=hoje)
