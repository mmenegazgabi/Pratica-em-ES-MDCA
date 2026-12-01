"""Cadastro de pessoas atendidas, famílias, responsáveis e autorizações (T-48 · US-03)."""

from datetime import date, datetime
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.engine import Connection

from Financeiro.autenticacao import exigir_usuario
from Financeiro.comprovantes import (
    TAMANHO_MAXIMO_BYTES,
    ArmazenamentoComprovantes,
    ComprovanteInvalido,
    limpar_nome_original,
    validar_comprovante,
)
from Financeiro.routers.comprovantes import obter_armazenamento
from Gestao import auditoria, autorizacoes, pessoas, trajetoria
from Gestao.acesso import (
    AcessoAPessoas,
    acompanha_alertas,
    exigir_cadastro_na_pessoa,
    exigir_consulta_a_pessoa,
    permissao_na_rede,
    permissao_nos_atendimentos,
    programas_com_pessoas_visiveis,
    verificar_acesso_a_pessoas,
)
from Gestao.banco import obter_conexao
from Gestao.erros import ErroDeCadastro

router = APIRouter(prefix="/gestao", tags=["gestao"])

DOWNLOAD_DE_DOCUMENTO = "download_documento"

NOME = Field(min_length=1, max_length=200)
TEXTO_CURTO = Field(default=None, max_length=200)


# --- Entradas --------------------------------------------------------------------


class ResponsavelEntrada(BaseModel):
    """Responsável já cadastrado (``id``) ou novo (``nome``)."""

    id: Optional[str] = Field(default=None, max_length=100)
    nome: Optional[str] = TEXTO_CURTO
    telefone: Optional[str] = Field(default=None, max_length=40)
    parentesco: Optional[str] = Field(default=None, max_length=60)
    responsavel_legal: bool = False

    def para_dominio(self) -> pessoas.NovoResponsavel:
        return pessoas.NovoResponsavel(**self.model_dump())


class DuplicidadeEntrada(BaseModel):
    programa_id: str = Field(min_length=1, max_length=100)
    nome: str = NOME
    data_nascimento: date
    responsaveis: List[ResponsavelEntrada] = Field(default_factory=list, max_length=10)


class PessoaEntrada(DuplicidadeEntrada):
    nucleo_familiar_id: Optional[str] = Field(default=None, max_length=100)
    nucleo_familiar_nome: Optional[str] = TEXTO_CURTO
    telefone: Optional[str] = Field(default=None, max_length=40)
    observacao: Optional[str] = Field(default=None, max_length=2000)
    # Depois do alerta de possível duplicidade, quem cadastra confirma que é outra pessoa.
    confirmar_duplicidade: bool = False


class AutorizacaoEntrada(BaseModel):
    tipo: Literal["uso_de_imagem"]
    valida_ate: date
    valida_de: Optional[date] = None
    documento_id: Optional[str] = Field(default=None, max_length=100)


class UsoDeImagemEntrada(BaseModel):
    pessoa_ids: List[str] = Field(min_length=1, max_length=200)
    # Externo: divulgação, redes, relatórios públicos. Interno não depende de autorização.
    uso: Literal["externo", "interno"] = "externo"


# --- Saídas ------------------------------------------------------------------------


class _Saida(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class NucleoSaida(_Saida):
    id: str
    nome: str


class ResponsavelSaida(_Saida):
    id: str
    nome: str
    telefone: Optional[str]
    parentesco: Optional[str]
    responsavel_legal: bool


class DocumentoSaida(_Saida):
    id: str
    tipo: str
    nome_arquivo: str
    tamanho: Optional[int]
    criado_em: datetime
    # Falso nos documentos registrados antes do envio do arquivo (T-88): não há o que baixar.
    tem_arquivo: bool


class AutorizacaoSaida(_Saida):
    id: str
    tipo: str
    valida_de: date
    valida_ate: date
    documento_id: Optional[str]
    revogada_em: Optional[datetime]
    # vigente, vencida ou revogada (calculada na consulta).
    situacao: str


class PessoaResumoSaida(_Saida):
    id: str
    nome: str
    data_nascimento: date
    programa_id: str
    programa: str
    nucleo_familiar: NucleoSaida
    responsaveis: List[str]
    situacao: str
    autorizacao_imagem: str


class PessoaSaida(_Saida):
    id: str
    nome: str
    data_nascimento: date
    idade: int
    programa_id: str
    programa: str
    nucleo_familiar: NucleoSaida
    telefone: Optional[str]
    observacao: Optional[str]
    situacao: str
    responsaveis: List[ResponsavelSaida]
    documentos: List[DocumentoSaida]
    autorizacoes: List[AutorizacaoSaida]
    # vigente, vencida, revogada ou sem_autorizacao.
    autorizacao_imagem: str


class DuplicadoSaida(_Saida):
    id: str
    nome: str
    data_nascimento: date
    programa_id: str
    programa: str
    responsaveis: List[str]
    motivos: List[str]


class BloqueioSaida(_Saida):
    pessoa_id: str
    nome: str
    motivo: str


class EventoSaida(_Saida):
    data: datetime
    # cadastro, responsavel, documento, autorizacao, matricula, frequencia, alerta, busca_ativa ou rede.
    tipo: str
    titulo: str
    descricao: str
    # Frequência (T-89): o encontro, para a tela abrir a chamada.
    programa_id: Optional[str] = None
    atividade_id: Optional[str] = None
    # Rede de proteção (T-66): o registro, só quando quem consulta pode abri-lo.
    registro_rede_id: Optional[str] = None
    atendimento_id: Optional[str] = None


class UsoDeImagemSaida(BaseModel):
    liberado: bool
    bloqueios: List[BloqueioSaida]


# --- Apoio -------------------------------------------------------------------------


def _http(erro: ErroDeCadastro) -> HTTPException:
    if not erro.dados:
        return HTTPException(status_code=erro.status, detail=erro.mensagem)
    detalhe = {"codigo": erro.codigo, "mensagem": erro.mensagem, **erro.dados}
    return HTTPException(status_code=erro.status, detail=jsonable_encoder(detalhe))


def _cadastro_no_programa(conexao, usuario_id, programa_id, requisicao) -> AcessoAPessoas:
    return verificar_acesso_a_pessoas(
        conexao, usuario_id, programa_id, cadastrar=True, requisicao=requisicao
    )


# --- Rotas -------------------------------------------------------------------------
# Como nas demais rotas de Gestão, o acesso vem antes de qualquer consulta de dados.


@router.get("/pessoas", response_model=List[PessoaResumoSaida])
def listar_pessoas(
    requisicao: Request,
    programa_id: Optional[str] = None,
    busca: str = "",
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
):
    """Pessoas dos programas em que a pessoa usuária atua (administração: todas)."""
    if programa_id:
        verificar_acesso_a_pessoas(conexao, usuario_id, programa_id, cadastrar=False, requisicao=requisicao)
        programas = [programa_id]
    else:
        programas = programas_com_pessoas_visiveis(conexao, usuario_id)
    return pessoas.listar(conexao, programas=programas, busca=busca)


@router.post("/pessoas/duplicidades", response_model=List[DuplicadoSaida])
def verificar_duplicidade(
    dados: DuplicidadeEntrada,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
):
    """Possíveis duplicados de um cadastro ainda não concluído (etapa de revisão)."""
    _cadastro_no_programa(conexao, usuario_id, dados.programa_id, requisicao)
    return pessoas.buscar_duplicidades(
        conexao,
        nome=dados.nome,
        data_nascimento=dados.data_nascimento,
        responsaveis=[r.para_dominio() for r in dados.responsaveis],
    )


@router.post("/pessoas", response_model=PessoaSaida, status_code=201)
def cadastrar_pessoa(
    dados: PessoaEntrada,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
):
    _cadastro_no_programa(conexao, usuario_id, dados.programa_id, requisicao)
    nova = pessoas.NovaPessoa(
        nome=dados.nome,
        data_nascimento=dados.data_nascimento,
        programa_id=dados.programa_id,
        nucleo_familiar_id=dados.nucleo_familiar_id,
        nucleo_familiar_nome=dados.nucleo_familiar_nome,
        responsaveis=[r.para_dominio() for r in dados.responsaveis],
        telefone=dados.telefone,
        observacao=dados.observacao,
    )
    try:
        pessoa, duplicados = pessoas.cadastrar(
            conexao, nova, usuario_id=usuario_id, confirmar_duplicidade=dados.confirmar_duplicidade
        )
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    auditoria.registrar_evento(
        conexao,
        usuario_id=usuario_id,
        acao=auditoria.PESSOA_CADASTRADA,
        alvo_tipo="pessoa",
        alvo_id=pessoa.id,
        programa_id=dados.programa_id,
    )
    if duplicados:
        auditoria.registrar(
            conexao,
            usuario_id=usuario_id,
            acao="duplicidade_confirmada",
            alvo_tipo="pessoa",
            alvo_id=pessoa.id,
            descricao="Cadastro concluído após alerta de possível duplicidade",
            detalhes={"semelhantes": [d.id for d in duplicados]},
        )
    conexao.commit()
    return pessoa


@router.get("/pessoas/{pessoa_id}", response_model=PessoaSaida)
def obter_pessoa(
    pessoa_id: str,
    acesso: AcessoAPessoas = Depends(exigir_consulta_a_pessoa),
    conexao: Connection = Depends(obter_conexao),
):
    pessoa = pessoas.obter(conexao, pessoa_id)
    auditoria.registrar_evento(
        conexao,
        usuario_id=acesso.usuario_id,
        acao=auditoria.CONSULTA_PESSOA,
        alvo_tipo="pessoa",
        alvo_id=pessoa_id,
        programa_id=acesso.programa_id,
    )
    conexao.commit()
    return pessoa


@router.get("/pessoas/{pessoa_id}/trajetoria", response_model=List[EventoSaida])
def obter_trajetoria(
    pessoa_id: str,
    acesso: AcessoAPessoas = Depends(exigir_consulta_a_pessoa),
    conexao: Connection = Depends(obter_conexao),
):
    """Linha do tempo da pessoa, do mais recente para o mais antigo (T-49).

    Inclui os alertas de infrequência e a busca ativa (T-60); o resultado das ações só vai
    para quem acompanha os alertas do programa. Inclui também a rede de proteção (T-66) e
    os atendimentos técnicos (T-63), com o conteúdo de cada registro só para quem pode lê-lo.
    """
    ve = acompanha_alertas(conexao, acesso.usuario_id, acesso.programa_id)
    rede = permissao_na_rede(conexao, acesso.usuario_id, acesso.programa_id)
    atendimentos = permissao_nos_atendimentos(conexao, acesso.usuario_id, acesso.programa_id)
    eventos = trajetoria.trajetoria(
        conexao,
        pessoa_id,
        ve_acompanhamento=ve,
        niveis_da_rede_visiveis=rede.niveis_visiveis,
        le_atendimento=atendimentos.le,
    )
    auditoria.registrar_evento(
        conexao,
        usuario_id=acesso.usuario_id,
        acao=auditoria.CONSULTA_TRAJETORIA,
        alvo_tipo="pessoa",
        alvo_id=pessoa_id,
        programa_id=acesso.programa_id,
    )
    conexao.commit()
    return eventos


@router.post("/pessoas/{pessoa_id}/responsaveis", response_model=PessoaSaida, status_code=201)
def incluir_responsavel(
    pessoa_id: str,
    dados: ResponsavelEntrada,
    acesso: AcessoAPessoas = Depends(exigir_cadastro_na_pessoa),
    conexao: Connection = Depends(obter_conexao),
):
    try:
        pessoa = pessoas.incluir_responsavel(conexao, pessoa_id, dados.para_dominio())
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    auditoria.registrar_evento(
        conexao,
        usuario_id=acesso.usuario_id,
        acao=auditoria.RESPONSAVEL_INCLUIDO,
        alvo_tipo="pessoa",
        alvo_id=pessoa_id,
        programa_id=acesso.programa_id,
    )
    conexao.commit()
    return pessoa


@router.post("/pessoas/{pessoa_id}/documentos", response_model=DocumentoSaida, status_code=201)
async def registrar_documento(
    pessoa_id: str,
    tipo: Optional[str] = Form(None, max_length=60),
    arquivo: UploadFile = File(...),
    acesso: AcessoAPessoas = Depends(exigir_cadastro_na_pessoa),
    conexao: Connection = Depends(obter_conexao),
    armazenamento: ArmazenamentoComprovantes = Depends(obter_armazenamento),
):
    """Envia o arquivo do documento para o R2 e grava o documento com a chave (T-88).

    Mesmas regras das evidências e dos comprovantes: PDF, JPEG ou PNG reconhecidos pelo
    conteúdo, até 5 MB. Tipo não permitido ou acima do limite: 400.
    """
    try:
        tipo = pessoas.validar_tipo_de_documento(tipo)
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    # Lê no máximo 1 byte além do limite, para recusar arquivos grandes sem carregar tudo.
    conteudo = await arquivo.read(TAMANHO_MAXIMO_BYTES + 1)
    try:
        tipo_do_arquivo = validar_comprovante(conteudo)
    except ComprovanteInvalido as erro:
        raise HTTPException(status_code=400, detail=str(erro)) from erro

    chave = pessoas.gerar_chave_documento(tipo_do_arquivo.extensao)
    nome_arquivo = limpar_nome_original(arquivo.filename)
    try:
        armazenamento.salvar(chave, conteudo, tipo_do_arquivo.content_type, nome_arquivo)
    except Exception as erro:
        raise HTTPException(status_code=503, detail="Falha ao salvar o documento.") from erro
    try:
        documento = pessoas.registrar_documento(
            conexao,
            pessoa_id,
            tipo=tipo,
            nome_arquivo=nome_arquivo,
            tamanho=len(conteudo),
            usuario_id=acesso.usuario_id,
            chave_arquivo=chave,
        )
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    auditoria.registrar_evento(
        conexao,
        usuario_id=acesso.usuario_id,
        acao=auditoria.DOCUMENTO_ENVIADO,
        alvo_tipo="documento_pessoa",
        alvo_id=documento.id,
        programa_id=acesso.programa_id,
        detalhes={"pessoa_id": pessoa_id, "tipo": tipo},
    )
    conexao.commit()
    return documento


@router.get("/pessoas/{pessoa_id}/documentos/{documento_id}/arquivo")
def baixar_documento(
    pessoa_id: str,
    documento_id: str,
    acesso: AcessoAPessoas = Depends(exigir_consulta_a_pessoa),
    conexao: Connection = Depends(obter_conexao),
    armazenamento: ArmazenamentoComprovantes = Depends(obter_armazenamento),
) -> Response:
    """Arquivo do documento, para quem vê o cadastro da pessoa. Todo download vai para a auditoria
    (são documentos de crianças e adolescentes); a negação já foi registrada pelo acesso."""
    try:
        documento = pessoas.arquivo_do_documento(conexao, pessoa_id, documento_id)
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    try:
        armazenado = armazenamento.ler(documento.chave_arquivo)
    except Exception as erro:
        raise HTTPException(status_code=503, detail="Falha ao ler o documento.") from erro
    if armazenado is None:
        raise HTTPException(status_code=404, detail="Arquivo do documento não encontrado.")

    auditoria.registrar(
        conexao,
        usuario_id=acesso.usuario_id,
        acao=DOWNLOAD_DE_DOCUMENTO,
        alvo_tipo="documento_pessoa",
        alvo_id=documento_id,
        descricao="Download de documento da pessoa atendida",
        detalhes={"programa_id": acesso.programa_id, "pessoa_id": pessoa_id},
    )
    conexao.commit()
    return Response(
        content=armazenado.conteudo,
        media_type=armazenado.content_type,
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": f'inline; filename="{documento.nome_arquivo}"',
        },
    )


@router.post("/pessoas/{pessoa_id}/autorizacoes", response_model=AutorizacaoSaida, status_code=201)
def registrar_autorizacao(
    pessoa_id: str,
    dados: AutorizacaoEntrada,
    acesso: AcessoAPessoas = Depends(exigir_cadastro_na_pessoa),
    conexao: Connection = Depends(obter_conexao),
):
    try:
        autorizacao = autorizacoes.registrar(
            conexao, pessoa_id, usuario_id=acesso.usuario_id, **dados.model_dump()
        )
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    auditoria.registrar_evento(
        conexao,
        usuario_id=acesso.usuario_id,
        acao=auditoria.AUTORIZACAO_REGISTRADA,
        alvo_tipo="autorizacao",
        alvo_id=autorizacao.id,
        programa_id=acesso.programa_id,
        detalhes={"pessoa_id": pessoa_id, "tipo": autorizacao.tipo},
    )
    conexao.commit()
    return autorizacao


@router.post(
    "/pessoas/{pessoa_id}/autorizacoes/{autorizacao_id}/revogacao", response_model=AutorizacaoSaida
)
def revogar_autorizacao(
    pessoa_id: str,
    autorizacao_id: str,
    acesso: AcessoAPessoas = Depends(exigir_cadastro_na_pessoa),
    conexao: Connection = Depends(obter_conexao),
):
    try:
        autorizacao = autorizacoes.revogar(
            conexao, pessoa_id, autorizacao_id, usuario_id=acesso.usuario_id
        )
    except ErroDeCadastro as erro:
        raise _http(erro) from erro
    auditoria.registrar(
        conexao,
        usuario_id=acesso.usuario_id,
        acao="autorizacao_revogada",
        alvo_tipo="pessoa",
        alvo_id=pessoa_id,
        descricao=f"Autorização de {autorizacao.tipo} revogada",
        detalhes={"autorizacao_id": autorizacao_id},
    )
    conexao.commit()
    return autorizacao


@router.post("/pessoas/uso-de-imagem", response_model=UsoDeImagemSaida)
def verificar_uso_de_imagem(
    dados: UsoDeImagemEntrada,
    requisicao: Request,
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
):
    """Uso externo só com autorização de imagem vigente de cada pessoa (409 senão)."""
    ids = list(dict.fromkeys(dados.pessoa_ids))
    programas = {pid: pessoas.programa_da_pessoa(conexao, pid) for pid in ids}
    inexistentes = [pid for pid, programa in programas.items() if programa is None]
    if inexistentes:
        raise HTTPException(status_code=404, detail="Pessoa não encontrada.")
    for pessoa_id, programa_id in programas.items():
        verificar_acesso_a_pessoas(
            conexao,
            usuario_id,
            programa_id,
            cadastrar=False,
            alvo_tipo="pessoa",
            alvo_id=pessoa_id,
            requisicao=requisicao,
        )
    if dados.uso == "interno":
        return UsoDeImagemSaida(liberado=True, bloqueios=[])
    bloqueios = autorizacoes.verificar_uso_de_imagem(conexao, ids)
    if bloqueios:
        raise HTTPException(
            status_code=409,
            detail=jsonable_encoder(
                {
                    "codigo": "uso_de_imagem_bloqueado",
                    "mensagem": "Uso externo bloqueado: há pessoas sem autorização de imagem vigente. "
                    "Atualize a autorização ou mantenha o material só para uso interno.",
                    "bloqueios": bloqueios,
                }
            ),
        )
    return UsoDeImagemSaida(liberado=True, bloqueios=[])


@router.get("/nucleos-familiares", response_model=List[NucleoSaida])
def buscar_nucleos(
    busca: str = "",
    usuario_id: str = Depends(exigir_usuario),
    conexao: Connection = Depends(obter_conexao),
):
    """Núcleos com alguém nos programas em que a pessoa usuária atua."""
    programas = programas_com_pessoas_visiveis(conexao, usuario_id)
    return pessoas.buscar_nucleos(conexao, programas=programas, busca=busca)
