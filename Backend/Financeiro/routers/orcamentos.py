import uuid
from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, computed_field, model_validator

if __package__ == "routers":
    from alerta_saldo import (
        NivelAlerta,
        calcular_percentual_consumido,
        calcular_realizado,
        classificar_nivel_alerta,
    )
    import auditoria
    from autenticacao import AcessoFinanceiro, Papel, exigir_acesso_financeiro, exigir_papel, exigir_programa, obter_acesso
    from moeda import formatar_reais
    from orcamento import (
        Orcamento,
        OrcamentoInvalido,
        vigencias_se_cruzam,
    )
    from persistencia import ORCAMENTOS_EM_MEMORIA, obter_repositorio
    from projetos import buscar_projeto, listar_projetos
else:
    from ..alerta_saldo import (
        NivelAlerta,
        calcular_percentual_consumido,
        calcular_realizado,
        classificar_nivel_alerta,
    )
    from .. import auditoria
    from ..autenticacao import AcessoFinanceiro, Papel, exigir_acesso_financeiro, exigir_papel, exigir_programa, obter_acesso
    from ..moeda import formatar_reais
    from ..orcamento import (
        Orcamento,
        OrcamentoInvalido,
        vigencias_se_cruzam,
    )
    from ..persistencia import ORCAMENTOS_EM_MEMORIA, obter_repositorio
    from ..projetos import buscar_projeto, listar_projetos

router = APIRouter(tags=["orcamentos"])

# Orçamentos guardados em memória (sem DATABASE_URL). Com banco, eles vêm das
# tabelas orcamentos e lancamentos (persistencia.py).
_orcamentos: List[Orcamento] = ORCAMENTOS_EM_MEMORIA


MENSAGEM_PERIODO_CRUZADO = (
    "O programa já tem um orçamento nesse período. "
    "Um novo orçamento só pode começar depois do fim do atual."
)


class OrcamentoCreate(BaseModel):
    """Valor total e vigência. Um programa tem um orçamento por vez."""

    model_config = ConfigDict(extra="forbid")

    projeto_id: str
    valor_total: float = Field(allow_inf_nan=False)
    data_inicio: date
    data_fim: date


class OrcamentoEdicao(BaseModel):
    """Edição parcial: o que não vier fica como está."""

    model_config = ConfigDict(extra="forbid")

    valor_total: Optional[float] = Field(None, gt=0, allow_inf_nan=False)
    data_inicio: Optional[date] = None
    data_fim: Optional[date] = None

    @model_validator(mode="after")
    def _algo_para_editar(self):
        if not self.model_fields_set:
            raise ValueError("Informe ao menos um campo para editar.")
        return self


class OrcamentoDetalhe(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    projeto_id: str
    valor_total: float = Field(allow_inf_nan=False)
    data_inicio: date
    data_fim: date
    saldo: float

    # Nome vem do cadastro de projetos; None se o projeto não existir mais.
    projeto_nome: Optional[str] = None

    # T-08 · US-02: indicador de consumo com alerta em 80% e 100%.
    # Calculados a partir de valor_total e saldo para que as telas não
    # precisem repetir a regra dos limiares.
    @computed_field
    @property
    def realizado(self) -> float:
        return calcular_realizado(self.valor_total, self.saldo)

    @computed_field
    @property
    def percentual_consumido(self) -> Optional[float]:
        return calcular_percentual_consumido(self.valor_total, self.realizado)

    @computed_field
    @property
    def nivel_alerta(self) -> NivelAlerta:
        return classificar_nivel_alerta(self.valor_total, self.realizado)


class OrcamentosPaginados(BaseModel):
    itens: List[OrcamentoDetalhe]
    total: int
    pagina: int
    tamanho: int


def autorizar_leitura_projeto(
    projeto_id: str, identidade: AcessoFinanceiro = Depends(exigir_acesso_financeiro)
) -> str:
    # T-33 · US-08: quem só é educador lê apenas os programas em que tem vínculo.
    exigir_programa(identidade, projeto_id)
    return projeto_id


def _buscar_orcamento(repositorio, orcamento_id: str, para_alterar: bool = False) -> Orcamento:
    orcamento = repositorio.buscar_orcamento(orcamento_id, para_alterar=para_alterar)
    if orcamento is None:
        raise HTTPException(status_code=404, detail="Orçamento não encontrado")
    return orcamento


def detalhar(orcamento: Orcamento, nomes_dos_projetos: dict) -> OrcamentoDetalhe:
    detalhe = OrcamentoDetalhe.model_validate(orcamento)
    detalhe.projeto_nome = nomes_dos_projetos.get(orcamento.projeto_id)
    return detalhe


def detalhar_um(orcamento: Orcamento, repositorio) -> OrcamentoDetalhe:
    projeto = buscar_projeto(orcamento.projeto_id, repositorio)
    return detalhar(orcamento, {projeto.id: projeto.nome} if projeto else {})


def _resumo_do_orcamento(orcamento: Orcamento) -> dict:
    """O que a auditoria guarda de um orçamento (para comparar antes e depois)."""
    return {
        "projeto_id": orcamento.projeto_id,
        "valor_total": orcamento.valor_total,
        "data_inicio": orcamento.data_inicio.isoformat(),
        "data_fim": orcamento.data_fim.isoformat(),
    }


def _exigir_periodo_livre(
    repositorio, projeto_id: str, inicio: date, fim: date, ignorar_id: Optional[str] = None
) -> None:
    """409 se a vigência cruza a de outro orçamento do mesmo programa (datas inclusivas)."""
    # A trava do programa vale até o fim da transação (inclui a gravação que vem depois).
    with repositorio.orcamentos_do_programa(projeto_id):
        for outro in repositorio.orcamentos_do_projeto(projeto_id):
            if outro.id == ignorar_id:
                continue
            if vigencias_se_cruzam(inicio, fim, outro.data_inicio, outro.data_fim):
                raise HTTPException(status_code=409, detail=MENSAGEM_PERIODO_CRUZADO)


def _nomes_dos_projetos(repositorio) -> dict:
    return {p.id: p.nome for p in listar_projetos(repositorio)}


@router.get("/orcamentos", response_model=List[OrcamentoDetalhe])
def listar_orcamentos(
    vigentes_em: Optional[date] = Query(
        None,
        description="Se informado, devolve só os orçamentos vigentes nessa data (AAAA-MM-DD).",
    ),
    repositorio=Depends(obter_repositorio),
    identidade: AcessoFinanceiro = Depends(exigir_acesso_financeiro),
) -> List[OrcamentoDetalhe]:
    # Só os orçamentos dos programas que a pessoa vê (T-33).
    orcamentos = [
        o
        for o in repositorio.listar_orcamentos()
        if (vigentes_em is None or o.data_inicio <= vigentes_em <= o.data_fim)
        and identidade.ve_programa(o.projeto_id)
    ]
    orcamentos.sort(key=lambda o: (o.projeto_id, o.data_inicio))
    nomes = _nomes_dos_projetos(repositorio)
    return [detalhar(o, nomes) for o in orcamentos]


@router.post("/orcamentos", response_model=Orcamento, status_code=201)
def criar_orcamento(
    payload: OrcamentoCreate,
    repositorio=Depends(obter_repositorio),
    _papel: Papel = Depends(exigir_papel(Papel.COORDENACAO)),
    identidade: AcessoFinanceiro = Depends(obter_acesso),
) -> Orcamento:
    if payload.valor_total < 0:
        raise HTTPException(
            status_code=400,
            detail="valor_total não pode ser negativo",
        )
    if payload.data_fim < payload.data_inicio:
        raise HTTPException(
            status_code=400,
            detail="data_fim não pode ser anterior a data_inicio",
        )

    if buscar_projeto(payload.projeto_id, repositorio) is None:
        raise HTTPException(
            status_code=400,
            detail="Projeto não encontrado. Cadastre o projeto antes de criar o orçamento.",
        )

    _exigir_periodo_livre(
        repositorio, payload.projeto_id, payload.data_inicio, payload.data_fim
    )

    orcamento = Orcamento(
        id=str(uuid.uuid4()),
        projeto_id=payload.projeto_id,
        valor_total=payload.valor_total,
        data_inicio=payload.data_inicio,
        data_fim=payload.data_fim,
    )
    repositorio.inserir_orcamento(orcamento)
    projeto = buscar_projeto(orcamento.projeto_id, repositorio)
    auditoria.registrar(
        repositorio, identidade, "criar_orcamento",
        alvo_tipo="orcamento", alvo_id=orcamento.id,
        descricao=auditoria.alvo(projeto.nome if projeto else None, f"valor total {formatar_reais(orcamento.valor_total)}"),
        detalhes=_resumo_do_orcamento(orcamento),
    )
    repositorio.confirmar()
    return orcamento


@router.get("/orcamentos/projeto/{projeto_id}", response_model=OrcamentosPaginados)
def listar_orcamentos_do_projeto(
    projeto_id: str = Depends(autorizar_leitura_projeto),
    pagina: int = Query(1, ge=1),
    tamanho: int = Query(10, ge=1, le=100),
    repositorio=Depends(obter_repositorio),
) -> OrcamentosPaginados:
    do_projeto = sorted(
        (o for o in repositorio.listar_orcamentos() if o.projeto_id == projeto_id),
        key=lambda o: o.data_inicio,
        reverse=True,
    )
    inicio = (pagina - 1) * tamanho
    nomes = _nomes_dos_projetos(repositorio)
    return OrcamentosPaginados(
        itens=[detalhar(o, nomes) for o in do_projeto[inicio : inicio + tamanho]],
        total=len(do_projeto),
        pagina=pagina,
        tamanho=tamanho,
    )


@router.get("/orcamentos/{orcamento_id}", response_model=OrcamentoDetalhe)
def obter_orcamento(
    orcamento_id: str,
    repositorio=Depends(obter_repositorio),
    identidade: AcessoFinanceiro = Depends(exigir_acesso_financeiro),
) -> OrcamentoDetalhe:
    orcamento = _buscar_orcamento(repositorio, orcamento_id)
    exigir_programa(identidade, orcamento.projeto_id)
    return detalhar_um(orcamento, repositorio)


@router.patch("/orcamentos/{orcamento_id}", response_model=OrcamentoDetalhe)
def editar_orcamento(
    orcamento_id: str,
    payload: OrcamentoEdicao,
    _papel: Papel = Depends(exigir_papel(Papel.COORDENACAO)),
    repositorio=Depends(obter_repositorio),
    identidade: AcessoFinanceiro = Depends(obter_acesso),
) -> OrcamentoDetalhe:
    """Coordenação edita valor e vigência."""
    orcamento = _buscar_orcamento(repositorio, orcamento_id, para_alterar=True)
    antes = _resumo_do_orcamento(orcamento)
    inicio = payload.data_inicio or orcamento.data_inicio
    fim = payload.data_fim or orcamento.data_fim
    # Datas invertidas são 400 (editar abaixo); o cruzamento só importa com datas válidas.
    mexe_no_periodo = payload.data_inicio is not None or payload.data_fim is not None
    if mexe_no_periodo and fim >= inicio:
        _exigir_periodo_livre(repositorio, orcamento.projeto_id, inicio, fim, ignorar_id=orcamento.id)
    try:
        orcamento.editar(
            valor_total=payload.valor_total,
            data_inicio=payload.data_inicio,
            data_fim=payload.data_fim,
        )
    except OrcamentoInvalido as erro:
        raise HTTPException(status_code=400, detail=str(erro)) from erro
    repositorio.salvar_orcamento(orcamento)
    projeto = buscar_projeto(orcamento.projeto_id, repositorio)
    auditoria.registrar(
        repositorio, identidade, "editar_orcamento",
        alvo_tipo="orcamento", alvo_id=orcamento.id,
        descricao=auditoria.alvo(projeto.nome if projeto else None, f"valor total {formatar_reais(orcamento.valor_total)}"),
        detalhes={"antes": antes, "depois": _resumo_do_orcamento(orcamento)},
    )
    repositorio.confirmar()
    return detalhar_um(orcamento, repositorio)


# As rotas antigas POST /orcamentos/{id}/lancamentos/{id}/aprovar e
# .../reverter-aprovacao (T-07) foram removidas: não pediam login. A aprovação é
# PATCH /lancamentos/{id}/aprovar, que exige o papel de Coordenação ou Direção.
