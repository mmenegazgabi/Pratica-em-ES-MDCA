"""Categorias de despesa da instituição.

GET    /categorias         -> a lista, em ordem alfabética
POST   /categorias         -> inclui uma categoria (só a Coordenação)
DELETE /categorias/{nome}  -> retira da lista (só a Coordenação); lançamentos que já
                              usam a categoria continuam como estão
"""

from typing import List

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel

if __package__ == "routers":
    import auditoria
    from autenticacao import AcessoFinanceiro, Papel, exigir_papel, obter_acesso
    from categorias import CategoriaInvalida, normalizar
    from persistencia import obter_repositorio
else:
    from .. import auditoria
    from ..autenticacao import AcessoFinanceiro, Papel, exigir_papel, obter_acesso
    from ..categorias import CategoriaInvalida, normalizar
    from ..persistencia import obter_repositorio

router = APIRouter(tags=["categorias"])


class CategoriaEntrada(BaseModel):
    nome: str


@router.get("/categorias", response_model=List[str])
def listar_categorias(
    repositorio=Depends(obter_repositorio),
    _papel: Papel = Depends(
        exigir_papel(Papel.COORDENACAO, Papel.DIRECAO, Papel.VOLUNTARIO_FINANCEIRO, Papel.EDUCADOR)
    ),
) -> List[str]:
    return repositorio.listar_categorias()


@router.post("/categorias", response_model=str, status_code=201)
def incluir_categoria(
    payload: CategoriaEntrada,
    repositorio=Depends(obter_repositorio),
    _papel: Papel = Depends(exigir_papel(Papel.COORDENACAO)),
    identidade: AcessoFinanceiro = Depends(obter_acesso),
) -> str:
    try:
        nome = normalizar(payload.nome)
        repositorio.incluir_categoria(nome)
    except CategoriaInvalida as erro:
        raise HTTPException(status_code=400, detail=str(erro)) from erro
    auditoria.registrar(
        repositorio, identidade, "incluir_categoria",
        alvo_tipo="categoria", alvo_id=nome, descricao=nome,
    )
    repositorio.confirmar()
    return nome


@router.delete("/categorias/{nome}", status_code=204)
def retirar_categoria(
    nome: str,
    repositorio=Depends(obter_repositorio),
    _papel: Papel = Depends(exigir_papel(Papel.COORDENACAO)),
    identidade: AcessoFinanceiro = Depends(obter_acesso),
) -> Response:
    if nome not in repositorio.listar_categorias():
        raise HTTPException(status_code=404, detail="Categoria não encontrada")
    repositorio.retirar_categoria(nome)
    auditoria.registrar(
        repositorio, identidade, "retirar_categoria",
        alvo_tipo="categoria", alvo_id=nome, descricao=nome,
    )
    repositorio.confirmar()
    return Response(status_code=204)
