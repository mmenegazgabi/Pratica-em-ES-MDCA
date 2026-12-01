"""Aprendizagem profissional: contratos, jornadas e aviso de término (T-69 · US-09).

Acesso (``Gestao/acesso.py``): a coordenação e a administração cadastram e editam os
contratos e registram as horas; a direção consulta todos os programas e a assistência
social, os programas em que tem vínculo. Toda negação vai para ``log_auditoria``.

Trilha (US-13): o cadastro e a edição do contrato e o registro de horas geram evento. A
descrição diz só o tipo do item e o programa, sem nome de pessoa.
"""

from datetime import date, datetime
from typing import List, Literal, Optional

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.engine import Connection

from Financeiro.autenticacao import exigir_usuario
from Gestao import aprendizagem, auditoria, pessoas
from Gestao.acesso import (
    Acesso,
    programas_com_aprendizagem_visivel,
    recebe_avisos_da_aprendizagem,
    verificar_acesso_a_aprendizagem,
)
from Gestao.banco import obter_conexao
from Gestao.erros import ErroDeCadastro

router = APIRouter(prefix="/gestao/aprendizagem", tags=["gestao"])

CONTRATO_CADASTRADO = "contrato_aprendizagem_cadastrado"
CONTRATO_EDITADO = "contrato_aprendizagem_editado"
JORNADA_REGISTRADA = "jornada_aprendizagem_registrada"
ALVO = "contrato_aprendizagem"
NOME_DO_ALVO = "Contrato de aprendizagem"

TEXTO_CURTO = Field(default=None, max_length=300)


# --- Entradas e saídas ---------------------------------------------------------


class ContratoEdicao(BaseModel):
    # Opcionais aqui para a API responder 400 com a lista do que faltou (critério do card),
    # em vez do 422 genérico.
    empresa: Optional[str] = TEXTO_CURTO
    supervisor: Optional[str] = TEXTO_CURTO
    funcao: Optional[str] = TEXTO_CURTO
    inicio: Optional[date] = None
    fim: Optional[date] = None
    horas_semanais: Optional[int] = Field(default=None, le=60)
    horas_teoricas_previstas: Optional[int] = Field(default=None, le=10000)
    horas_praticas_previstas: Optional[int] = Field(default=None, le=10000)

    def dados(self) -> aprendizagem.DadosDoContrato:
        return aprendizagem.DadosDoContrato(**self.model_dump())


class ContratoEntrada(ContratoEdicao):
    pessoa_id: str = Field(min_length=1)

    def dados(self) -> aprendizagem.DadosDoContrato:
        return aprendizagem.DadosDoContrato(**self.model_dump(exclude={"pessoa_id"}))


class JornadaEntrada(BaseModel):
    data: date
    horas_teoricas: float = Field(default=0, ge=0)
    horas_praticas: float = Field(default=0, ge=0)
    observacao: Optional[str] = Field(default=None, max_length=2000)


class _Saida(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class HorasSaida(_Saida):
    previstas: int
    realizadas: float
    pendentes: float


class JornadaSaida(_Saida):
    id: str
    data: date
    horas_teoricas: float
    horas_praticas: float
    observacao: Optional[str]
    registrado_por: str
    criado_em: datetime


class ContratoSaida(_Saida):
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
    teoricas: HorasSaida
    praticas: HorasSaida
    # a_iniciar, vigente ou encerrado (calculada no dia).
    situacao: str
    situacao_nome: str
    dias_para_terminar: int
    # Do dia em que faltam 60 dias até o último dia do contrato.
    aviso_de_termino: bool
    criado_em: datetime
    # Só no detalhe (GET /contratos/{id} e respostas de alteração).
    jornadas: Optional[List[JornadaSaida]] = None


class EmpresaSaida(BaseModel):
    id: str
    nome: str


# --- Apoio ---------------------------------------------------------------------


def _http(erro: ErroDeCadastro) -> HTTPException:
    if erro.codigo or erro.dados:
        return HTTPException(
            status_code=erro.status,
            detail=jsonable_encoder({"codigo": erro.codigo, "mensagem": erro.mensagem, **erro.dados}),
        )
    return HTTPException(status_code=erro.status, detail=erro.mensagem)


def _registrar_evento(conexao: Connection, acesso: Acesso, acao: str, contrato_id: str) -> None:
    """Evento na trilha com o tipo do item e o programa (ex.: "Contrato de aprendizagem · Aprendiz")."""
    programa = conexao.execute(
        sa.text("SELECT nome FROM projetos WHERE id = :id"), {"id": acesso.programa_id}
    ).scalar_one_or_none()
    auditoria.registrar(
        conexao,
        usuario_id=acesso.usuario_id,
        acao=acao,
        alvo_tipo=ALVO,
        alvo_id=contrato_id,
        descricao=" · ".join(p for p in (NOME_DO_ALVO, programa) if p),
        detalhes={"programa_id": acesso.programa_id},
    )


def _acesso_ao_contrato(
    conexao: Connection, usuario_id: str, contrato_id: str, requisicao: Request, *, gerenciar: bool
) -> Acesso:
    programa_id = aprendizagem.programa_do_contrato(conexao, contrato_id)
    if programa_id is None:
        raise HTTPException(status_code=404, detail=aprendizagem.CONTRATO_NAO_ENCONTRADO)
    return verificar_acesso_a_aprendizagem(
        conexao, usuario_id, programa_id, gerenciar=gerenciar, alvo_id=contrato_id, requisicao=requisicao
    )


# --- Rotas ---------------------------------------------------------------------


@router.get("/contratos", response_model=List[ContratoSaida])
def listar_contratos(
    requisicao: Request,
    programa_id: Optional[str] = None,
    pessoa_id: Optional[str] = None,
    situacao: Optional[Literal["a_iniciar", "vigente", "encerrado"]] = None,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> List[aprendizagem.Contrato]:
    """Contratos dos programas que a pessoa consulta, com o painel de horas de cada um."""
    if pessoa_id:
        programa_da_pessoa = pessoas.programa_da_pessoa(conexao, pessoa_id)
        if programa_da_pessoa is None:
            raise HTTPException(status_code=404, detail="Pessoa não encontrada.")
        programa_id = programa_id or programa_da_pessoa
    if programa_id:
        verificar_acesso_a_aprendizagem(conexao, usuario_id, programa_id, requisicao=requisicao)
        programas = [programa_id]
    else:
        programas = programas_com_aprendizagem_visivel(conexao, usuario_id)
    return aprendizagem.listar(conexao, programas=programas, pessoa_id=pessoa_id, situacao_filtro=situacao)


@router.post("/contratos", response_model=ContratoSaida, status_code=201)
def cadastrar_contrato(
    dados: ContratoEntrada,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> aprendizagem.Contrato:
    programa_id = pessoas.programa_da_pessoa(conexao, dados.pessoa_id)
    if programa_id is None:
        raise HTTPException(status_code=404, detail="Pessoa não encontrada.")
    acesso = verificar_acesso_a_aprendizagem(conexao, usuario_id, programa_id, gerenciar=True, requisicao=requisicao)
    try:
        contrato = aprendizagem.cadastrar(conexao, dados.pessoa_id, dados.dados(), usuario_id=acesso.usuario_id)
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    _registrar_evento(conexao, acesso, CONTRATO_CADASTRADO, contrato.id)
    conexao.commit()
    return contrato


@router.get("/avisos", response_model=List[ContratoSaida])
def avisos(
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> List[aprendizagem.Contrato]:
    """Contratos a até 60 dias do fim: o aviso de término, para a coordenação."""
    if not recebe_avisos_da_aprendizagem(conexao, usuario_id):
        return []
    return aprendizagem.avisos_de_termino(conexao, programas=programas_com_aprendizagem_visivel(conexao, usuario_id))


@router.get("/empresas", response_model=List[EmpresaSaida])
def listar_empresas(
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> List[dict]:
    """Empresas parceiras já cadastradas (sugestões no formulário do contrato)."""
    if programas_com_aprendizagem_visivel(conexao, usuario_id) == []:
        return []
    return aprendizagem.listar_empresas(conexao)


@router.get("/contratos/{contrato_id}", response_model=ContratoSaida)
def obter_contrato(
    contrato_id: str,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> aprendizagem.Contrato:
    _acesso_ao_contrato(conexao, usuario_id, contrato_id, requisicao, gerenciar=False)
    return aprendizagem.obter(conexao, contrato_id)


@router.patch("/contratos/{contrato_id}", response_model=ContratoSaida)
def editar_contrato(
    contrato_id: str,
    dados: ContratoEdicao,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> aprendizagem.Contrato:
    """Troca os dados do contrato; todos os campos obrigatórios vêm de novo."""
    acesso = _acesso_ao_contrato(conexao, usuario_id, contrato_id, requisicao, gerenciar=True)
    try:
        contrato = aprendizagem.editar(conexao, contrato_id, dados.dados())
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    _registrar_evento(conexao, acesso, CONTRATO_EDITADO, contrato_id)
    conexao.commit()
    return contrato


@router.post("/contratos/{contrato_id}/jornadas", response_model=ContratoSaida, status_code=201)
def registrar_jornada(
    contrato_id: str,
    dados: JornadaEntrada,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> aprendizagem.Contrato:
    """Horas teóricas e/ou práticas realizadas numa data; devolve o painel atualizado."""
    acesso = _acesso_ao_contrato(conexao, usuario_id, contrato_id, requisicao, gerenciar=True)
    try:
        contrato = aprendizagem.registrar_jornada(
            conexao,
            contrato_id,
            data=dados.data,
            horas_teoricas=dados.horas_teoricas,
            horas_praticas=dados.horas_praticas,
            observacao=dados.observacao,
            usuario_id=acesso.usuario_id,
        )
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    _registrar_evento(conexao, acesso, JORNADA_REGISTRADA, contrato_id)
    conexao.commit()
    return contrato
