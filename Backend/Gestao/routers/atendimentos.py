"""Atendimentos técnicos com sigilo por padrão e versões (T-63 · US-07).

Acesso (``Gestao/acesso.py``): a equipe técnica do programa (assistência social e
psicologia) registra o tipo do próprio papel e lê os registros da equipe técnica; o
registro restrito (todo psicológico) abre só para o profissional que o registrou e para a
administração. A coordenação vê só a lista, sem o conteúdo. Toda negação vai para
``log_auditoria``.

Trilha (US-13, padrão da T-81): a abertura de um atendimento, o registro e cada edição
geram evento, com a descrição "Atendimento · Programa", sem relato nem nome de pessoa.
Listas não geram evento.
"""

from datetime import date, datetime
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.engine import Connection

from Financeiro.autenticacao import exigir_usuario
from Gestao import atendimentos, auditoria, pessoas
from Gestao.acesso import (
    PermissaoNosAtendimentos,
    permissao_nos_atendimentos,
    programas_com_atendimentos_visiveis,
    verificar_acesso_aos_atendimentos,
)
from Gestao.banco import obter_conexao
from Gestao.erros import ErroDeCadastro

router = APIRouter(prefix="/gestao", tags=["gestao"])

ALVO = "atendimento"
TEXTO_CURTO = Field(default=None, max_length=300)
TEXTO_LONGO = Field(default=None, max_length=10000)
Modalidade = Literal["individual", "familiar", "em_grupo"]


# --- Entradas e saídas ---------------------------------------------------------


class VersaoEntrada(BaseModel):
    data: date
    modalidade: Modalidade = "individual"
    participantes: Optional[str] = TEXTO_CURTO
    relato: Optional[str] = TEXTO_LONGO
    providencias: Optional[str] = TEXTO_LONGO

    def dados(self) -> atendimentos.DadosDaVersao:
        return atendimentos.DadosDaVersao(
            data=self.data,
            relato=self.relato or "",
            modalidade=self.modalidade,
            participantes=self.participantes,
            providencias=self.providencias,
        )


class AtendimentoEntrada(VersaoEntrada):
    pessoa_id: str = Field(min_length=1)
    tipo: Literal["social", "psicologico"]
    # Só o social escolhe; o psicológico é sempre restrito.
    nivel_sigilo: Optional[Literal["equipe_tecnica", "restrito"]] = None


class _Saida(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class VersaoSaida(_Saida):
    numero: int
    data: date
    modalidade: str
    modalidade_nome: str
    participantes: Optional[str]
    relato: str
    providencias: Optional[str]
    autor_id: str
    autor: str
    criado_em: datetime


class AtendimentoSaida(_Saida):
    id: str
    programa_id: str
    pessoa_id: Optional[str]
    pessoa: Optional[str]
    nucleo_familiar_id: Optional[str]
    familia: Optional[str]
    tipo: str
    tipo_nome: str
    nivel_sigilo: str
    nivel_sigilo_nome: str
    profissional_id: str
    profissional: str
    criado_em: datetime
    data: date
    modalidade: str
    modalidade_nome: str
    total_de_versoes: int
    atualizado_em: datetime
    # Na lista: verdadeiro quando quem consulta só pode saber que o registro existe.
    conteudo_restrito: bool
    # Só no detalhe.
    atual: Optional[VersaoSaida] = None
    versoes: Optional[List[VersaoSaida]] = None
    # Se quem consulta pode registrar uma nova versão (só no detalhe).
    pode_editar: Optional[bool] = None


class AcessoSaida(BaseModel):
    ocorrido_em: datetime
    usuario_id: Optional[str]
    usuario: Optional[str]
    acao: str
    acao_nome: str


# --- Apoio ---------------------------------------------------------------------


def _http(erro: ErroDeCadastro) -> HTTPException:
    if erro.codigo or erro.dados:
        return HTTPException(
            status_code=erro.status,
            detail=jsonable_encoder({"codigo": erro.codigo, "mensagem": erro.mensagem, **erro.dados}),
        )
    return HTTPException(status_code=erro.status, detail=erro.mensagem)


def _sigilo(conexao: Connection, atendimento_id: str):
    sigilo = atendimentos.sigilo_do_atendimento(conexao, atendimento_id)
    if sigilo is None:
        raise HTTPException(status_code=404, detail=atendimentos.ATENDIMENTO_NAO_ENCONTRADO)
    return sigilo


def _detalhe(atendimento: atendimentos.Atendimento, permissao: PermissaoNosAtendimentos) -> dict:
    saida = AtendimentoSaida.model_validate(atendimento).model_dump()
    saida["pode_editar"] = permissao.edita(atendimento.nivel_sigilo, atendimento.profissional_id)
    return saida


# --- Rotas ---------------------------------------------------------------------


@router.get("/atendimentos", response_model=List[AtendimentoSaida])
def listar_atendimentos(
    requisicao: Request,
    programa_id: Optional[str] = None,
    pessoa_id: Optional[str] = None,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> List[atendimentos.Atendimento]:
    """Atendimentos dos programas que a pessoa vê, os mais recentes primeiro, sem o relato."""
    if pessoa_id:
        programa_da_pessoa = pessoas.programa_da_pessoa(conexao, pessoa_id)
        if programa_da_pessoa is None:
            raise HTTPException(status_code=404, detail="Pessoa não encontrada.")
        programa_id = programa_id or programa_da_pessoa
    if programa_id:
        verificar_acesso_aos_atendimentos(conexao, usuario_id, programa_id, requisicao=requisicao)
        programas = [programa_id]
    else:
        programas = programas_com_atendimentos_visiveis(conexao, usuario_id)
    permissoes = {}

    def le(a: atendimentos.Atendimento) -> bool:
        if a.programa_id not in permissoes:
            permissoes[a.programa_id] = permissao_nos_atendimentos(conexao, usuario_id, a.programa_id)
        return permissoes[a.programa_id].le(a.nivel_sigilo, a.profissional_id)

    return atendimentos.listar(conexao, programas=programas, le=le, pessoa_id=pessoa_id)


@router.post("/atendimentos", response_model=AtendimentoSaida, status_code=201)
def registrar_atendimento(
    dados: AtendimentoEntrada,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> dict:
    """Registra a versão 1; quem registra é o profissional responsável."""
    programa_id = pessoas.programa_da_pessoa(conexao, dados.pessoa_id)
    if programa_id is None:
        raise HTTPException(status_code=404, detail="Pessoa não encontrada.")
    permissao = verificar_acesso_aos_atendimentos(
        conexao, usuario_id, programa_id, registrar_tipo=dados.tipo, requisicao=requisicao
    )
    try:
        atendimento = atendimentos.registrar(
            conexao, dados.pessoa_id, dados.tipo, dados.dados(), nivel_sigilo=dados.nivel_sigilo, profissional_id=usuario_id
        )
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    auditoria.registrar_evento(
        conexao,
        usuario_id=usuario_id,
        acao=auditoria.ATENDIMENTO_REGISTRADO,
        alvo_tipo=ALVO,
        alvo_id=atendimento.id,
        programa_id=programa_id,
    )
    conexao.commit()
    return _detalhe(atendimento, permissao)


@router.get("/atendimentos/{atendimento_id}", response_model=AtendimentoSaida)
def obter_atendimento(
    atendimento_id: str,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> dict:
    """O registro com a versão atual e o histórico de versões; a consulta vai para a trilha."""
    programa_id, nivel, profissional = _sigilo(conexao, atendimento_id)
    permissao = verificar_acesso_aos_atendimentos(
        conexao, usuario_id, programa_id, abrir=(nivel, profissional), alvo_id=atendimento_id, requisicao=requisicao
    )
    atendimento = atendimentos.obter(conexao, atendimento_id)
    auditoria.registrar_evento(
        conexao,
        usuario_id=usuario_id,
        acao=auditoria.CONSULTA_ATENDIMENTO,
        alvo_tipo=ALVO,
        alvo_id=atendimento_id,
        programa_id=programa_id,
    )
    conexao.commit()
    return _detalhe(atendimento, permissao)


@router.post("/atendimentos/{atendimento_id}/versoes", response_model=AtendimentoSaida, status_code=201)
def editar_atendimento(
    atendimento_id: str,
    dados: VersaoEntrada,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> dict:
    """Edição confirmada: uma versão nova; a anterior fica no histórico com autor e horário."""
    programa_id, nivel, profissional = _sigilo(conexao, atendimento_id)
    permissao = verificar_acesso_aos_atendimentos(
        conexao,
        usuario_id,
        programa_id,
        abrir=(nivel, profissional),
        editar=True,
        alvo_id=atendimento_id,
        requisicao=requisicao,
    )
    try:
        atendimento = atendimentos.nova_versao(conexao, atendimento_id, dados.dados(), autor_id=usuario_id)
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    auditoria.registrar_evento(
        conexao,
        usuario_id=usuario_id,
        acao=auditoria.ATENDIMENTO_EDITADO,
        alvo_tipo=ALVO,
        alvo_id=atendimento_id,
        programa_id=programa_id,
        detalhes={"versao": atendimento.total_de_versoes},
    )
    conexao.commit()
    return _detalhe(atendimento, permissao)


@router.get("/atendimentos/{atendimento_id}/acessos", response_model=List[AcessoSaida])
def acessos_ao_atendimento(
    atendimento_id: str,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> List[dict]:
    """Quem consultou, registrou, editou ou tentou abrir este atendimento (só para quem lê o registro)."""
    programa_id, nivel, profissional = _sigilo(conexao, atendimento_id)
    verificar_acesso_aos_atendimentos(
        conexao, usuario_id, programa_id, abrir=(nivel, profissional), alvo_id=atendimento_id, requisicao=requisicao
    )
    return [{**a, "acao_nome": auditoria.ROTULOS.get(a["acao"], a["acao"])} for a in atendimentos.acessos(conexao, atendimento_id)]
