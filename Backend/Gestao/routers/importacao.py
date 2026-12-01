"""Importação de cadastros com conferência e pendências (T-84 · US-14).

Só a coordenação e a administração importam e consultam as cargas (como no protótipo).
A prévia não grava nada; a importação grava os cadastros, a carga e o resultado de cada
linha, e vai para a trilha de auditoria (sem nomes, só o arquivo e os totais).
"""

from datetime import date, datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.engine import Connection

from Financeiro.autenticacao import exigir_usuario
from Gestao import auditoria, importacao
from Gestao.acesso import verificar_importacao
from Gestao.banco import obter_conexao
from Gestao.erros import ErroDeCadastro

router = APIRouter(prefix="/gestao/importacoes", tags=["gestao"])

IMPORTACAO_REALIZADA = "importacao_realizada"
# Um CSV de cadastros com milhares de linhas cabe com folga.
TAMANHO_MAXIMO = 2_000_000


class ArquivoEntrada(BaseModel):
    nome_arquivo: str = Field(default="cadastros.csv", max_length=300)
    conteudo: str = Field(max_length=TAMANHO_MAXIMO)


class _Saida(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class TotaisSaida(_Saida):
    total_linhas: int
    importados: int
    com_pendencia: int
    nao_importados: int
    ja_cadastrados: int


class LinhaSaida(_Saida):
    linha: int
    nome: Optional[str]
    nascimento: Optional[str]
    responsavel: Optional[str]
    familia: Optional[str]
    programa: Optional[str]
    # importado, importado_com_pendencia, nao_importado ou ja_cadastrado.
    resultado: str
    resultado_nome: str
    motivo: Optional[str]
    pessoa_id: Optional[str] = None
    # confere ou divergente, só nas linhas da amostra conferida.
    conferencia: Optional[str] = None


class PreviaSaida(_Saida):
    colunas: List[str]
    totais: TotaisSaida
    linhas: List[LinhaSaida]


class ImportacaoSaida(_Saida):
    id: str
    nome_arquivo: str
    usuario_id: str
    usuario: str
    criado_em: datetime
    totais: TotaisSaida
    amostra_conferida: int
    amostra_divergente: int
    # Só no detalhe.
    linhas: Optional[List[LinhaSaida]] = None
    divergencias: Optional[List[LinhaSaida]] = None


def _http(erro: ErroDeCadastro) -> HTTPException:
    if erro.codigo or erro.dados:
        return HTTPException(
            status_code=erro.status,
            detail=jsonable_encoder({"codigo": erro.codigo, "mensagem": erro.mensagem, **erro.dados}),
        )
    return HTTPException(status_code=erro.status, detail=erro.mensagem)


@router.post("/previa", response_model=PreviaSaida)
def previa(
    dados: ArquivoEntrada,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> importacao.Previa:
    """O que aconteceria com cada linha, antes de importar. Nada é gravado."""
    verificar_importacao(conexao, usuario_id, requisicao=requisicao)
    try:
        return importacao.previa(conexao, dados.conteudo)
    except ErroDeCadastro as erro:
        raise _http(erro) from erro


@router.post("", response_model=ImportacaoSaida, status_code=201)
def importar(
    dados: ArquivoEntrada,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> importacao.Importacao:
    """Importa os cadastros, registra a carga e confere a amostra com a origem."""
    verificar_importacao(conexao, usuario_id, requisicao=requisicao)
    try:
        carga = importacao.importar(conexao, dados.nome_arquivo, dados.conteudo, usuario_id=usuario_id)
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    t = carga.totais
    auditoria.registrar(
        conexao,
        usuario_id=usuario_id,
        acao=IMPORTACAO_REALIZADA,
        alvo_tipo="importacao",
        alvo_id=carga.id,
        descricao=f"Importação de cadastros · {carga.nome_arquivo} · {t.total_linhas} linhas",
        detalhes={
            "total_linhas": t.total_linhas,
            "importados": t.importados,
            "com_pendencia": t.com_pendencia,
            "nao_importados": t.nao_importados,
            "ja_cadastrados": t.ja_cadastrados,
        },
    )
    conexao.commit()
    return carga


@router.get("", response_model=List[ImportacaoSaida])
def listar(
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> List[importacao.Importacao]:
    """Histórico de cargas, da mais recente para a mais antiga."""
    verificar_importacao(conexao, usuario_id, requisicao=requisicao)
    return importacao.listar(conexao)


@router.get("/{importacao_id}", response_model=ImportacaoSaida)
def obter(
    importacao_id: str,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
) -> importacao.Importacao:
    """A carga com cada linha, a amostra conferida e as divergências."""
    verificar_importacao(conexao, usuario_id, requisicao=requisicao)
    try:
        return importacao.obter(conexao, importacao_id)
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
