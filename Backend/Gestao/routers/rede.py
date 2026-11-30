"""Rede de proteção: visitas, encaminhamentos e providências (T-66 · US-08).

Acesso (``Gestao/acesso.py``): a assistência social vinculada ao programa e a
administração acompanham (registram, registram o retorno e abrem tudo); a coordenação
consulta todos os programas sem editar e sem abrir os registros com sigilo reforçado.
Toda negação vai para ``log_auditoria``.

Trilha (US-13): a abertura de um registro, o registro e o retorno geram evento. A
descrição diz só o tipo do item e o programa, sem nome de pessoa nem relato. Listas não
geram evento.
"""

from datetime import date, datetime
from typing import List, Literal, Optional

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.engine import Connection

from Financeiro.autenticacao import exigir_usuario
from Gestao import auditoria, pessoas, rede
from Gestao.acesso import (
    AcessoARede,
    programas_com_rede_visivel,
    programas_que_acompanham_a_rede,
    verificar_acesso_a_rede,
)
from Gestao.banco import obter_conexao
from Gestao.erros import ErroDeCadastro

router = APIRouter(prefix="/gestao", tags=["gestao"])

REDE_REGISTRADA = "rede_registrada"
RETORNO_REDE_REGISTRADO = "retorno_rede_registrado"
CONSULTA_REDE = "consulta_rede"
ALVO = "registro_rede"
NOME_DO_ALVO = "Registro da rede de proteção"

TEXTO_LONGO = Field(default=None, max_length=5000)
TEXTO_CURTO = Field(default=None, max_length=300)


# --- Entradas e saídas ---------------------------------------------------------


class RegistroEntrada(BaseModel):
    pessoa_id: str = Field(min_length=1)
    tipo: Literal["encaminhamento", "visita_domiciliar", "protecao_direitos"]
    data: date
    prazo_retorno: Optional[date] = None
    destino: Optional[str] = TEXTO_CURTO
    participantes: Optional[str] = TEXTO_CURTO
    relato: Optional[str] = TEXTO_LONGO
    providencias: Optional[str] = TEXTO_LONGO


class RetornoEntrada(BaseModel):
    data: date
    relato: Optional[str] = TEXTO_LONGO


class _Saida(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class RegistroSaida(_Saida):
    id: str
    programa_id: str
    pessoa_id: str
    pessoa: str
    nucleo_familiar_id: str
    familia: str
    tipo: str
    tipo_nome: str
    data: date
    prazo_retorno: Optional[date]
    nivel_sigilo: str
    nivel_sigilo_nome: str
    # registrado, aguardando_retorno, retorno_vencido ou concluido (calculada no dia).
    situacao: str
    situacao_nome: str
    retorno_vencido: bool
    responsavel_id: str
    responsavel: str
    criado_em: datetime
    retorno_em: Optional[date]
    # Sem acesso ao conteúdo (coordenação diante de sigilo reforçado), os campos abaixo vêm
    # vazios e ``conteudo_restrito`` vem verdadeiro.
    conteudo_restrito: bool
    destino: Optional[str]
    participantes: Optional[str]
    relato: Optional[str]
    providencias: Optional[str]
    retorno_relato: Optional[str]
    retorno_por: Optional[str]


# --- Apoio ---------------------------------------------------------------------


def _http(erro: ErroDeCadastro) -> HTTPException:
    if erro.codigo or erro.dados:
        return HTTPException(
            status_code=erro.status,
            detail=jsonable_encoder({"codigo": erro.codigo, "mensagem": erro.mensagem, **erro.dados}),
        )
    return HTTPException(status_code=erro.status, detail=erro.mensagem)


def _registrar_evento(conexao: Connection, acesso: AcessoARede, acao: str, registro_id: str) -> None:
    """Evento na trilha com o tipo do item e o programa (ex.: "Registro da rede de proteção · Semear")."""
    programa = conexao.execute(
        sa.text("SELECT nome FROM projetos WHERE id = :id"), {"id": acesso.programa_id}
    ).scalar_one_or_none()
    auditoria.registrar(
        conexao,
        usuario_id=acesso.usuario_id,
        acao=acao,
        alvo_tipo=ALVO,
        alvo_id=registro_id,
        descricao=" · ".join(p for p in (NOME_DO_ALVO, programa) if p),
        detalhes={"programa_id": acesso.programa_id},
    )


def _registro_e_acesso(
    conexao: Connection, usuario_id: str, registro_id: str, requisicao: Request, *, registrar: bool
):
    programa_id = rede.programa_do_registro(conexao, registro_id)
    if programa_id is None:
        raise HTTPException(status_code=404, detail=rede.REGISTRO_NAO_ENCONTRADO)
    registro = rede.obter(conexao, registro_id)
    acesso = verificar_acesso_a_rede(
        conexao,
        usuario_id,
        programa_id,
        registrar=registrar,
        nivel_sigilo=registro.nivel_sigilo,
        alvo_id=registro_id,
        requisicao=requisicao,
    )
    return registro, acesso


# --- Rotas ---------------------------------------------------------------------


@router.get("/rede", response_model=List[RegistroSaida])
def listar_registros(
    requisicao: Request,
    programa_id: Optional[str] = None,
    pessoa_id: Optional[str] = None,
    situacao: Optional[Literal["registrado", "aguardando_retorno", "retorno_vencido", "concluido"]] = None,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> List[rede.RegistroRede]:
    """Registros dos programas que a pessoa consulta; pendentes primeiro, pelo prazo."""
    if pessoa_id:
        programa_da_pessoa = pessoas.programa_da_pessoa(conexao, pessoa_id)
        if programa_da_pessoa is None:
            raise HTTPException(status_code=404, detail="Pessoa não encontrada.")
        programa_id = programa_id or programa_da_pessoa
    if programa_id:
        verificar_acesso_a_rede(conexao, usuario_id, programa_id, requisicao=requisicao)
        programas = [programa_id]
    else:
        programas = programas_com_rede_visivel(conexao, usuario_id)
    return rede.listar(
        conexao,
        programas=programas,
        le_sigilo_reforcado=programas_que_acompanham_a_rede(conexao, usuario_id),
        pessoa_id=pessoa_id,
        situacao_filtro=situacao,
    )


@router.post("/rede", response_model=RegistroSaida, status_code=201)
def registrar(
    dados: RegistroEntrada,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> rede.RegistroRede:
    """Visita, encaminhamento ou proteção de direitos; quem registra é o responsável."""
    programa_id = pessoas.programa_da_pessoa(conexao, dados.pessoa_id)
    if programa_id is None:
        raise HTTPException(status_code=404, detail="Pessoa não encontrada.")
    acesso = verificar_acesso_a_rede(conexao, usuario_id, programa_id, registrar=True, requisicao=requisicao)
    novo = rede.NovoRegistro(
        pessoa_id=dados.pessoa_id,
        tipo=dados.tipo,
        data=dados.data,
        relato=dados.relato or "",
        prazo_retorno=dados.prazo_retorno,
        destino=dados.destino,
        participantes=dados.participantes,
        providencias=dados.providencias,
    )
    try:
        registro = rede.registrar(conexao, novo, responsavel_id=acesso.usuario_id)
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    _registrar_evento(conexao, acesso, REDE_REGISTRADA, registro.id)
    conexao.commit()
    return registro


@router.get("/rede/avisos", response_model=List[RegistroSaida])
def avisos(
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> List[rede.RegistroRede]:
    """Registros da própria pessoa com o retorno vencido (o aviso ao profissional responsável)."""
    return rede.avisos_do_responsavel(
        conexao, usuario_id, programas=programas_que_acompanham_a_rede(conexao, usuario_id)
    )


@router.get("/rede/{registro_id}", response_model=RegistroSaida)
def obter_registro(
    registro_id: str,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> rede.RegistroRede:
    registro, acesso = _registro_e_acesso(conexao, usuario_id, registro_id, requisicao, registrar=False)
    _registrar_evento(conexao, acesso, CONSULTA_REDE, registro_id)
    conexao.commit()
    return registro


@router.post("/rede/{registro_id}/retorno", response_model=RegistroSaida)
def registrar_retorno(
    registro_id: str,
    dados: RetornoEntrada,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> rede.RegistroRede:
    """Retorno da rede: conclui o acompanhamento e tira o registro dos avisos."""
    _, acesso = _registro_e_acesso(conexao, usuario_id, registro_id, requisicao, registrar=True)
    try:
        registro = rede.registrar_retorno(
            conexao, registro_id, data=dados.data, relato=dados.relato, usuario_id=acesso.usuario_id
        )
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    _registrar_evento(conexao, acesso, RETORNO_REDE_REGISTRADO, registro_id)
    conexao.commit()
    return registro
