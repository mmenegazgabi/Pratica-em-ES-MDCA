"""Categorias de despesa: uma lista só para a instituição, mantida pela Coordenação.

O orçamento não divide mais o dinheiro por categoria, mas toda despesa continua
precisando de uma, escolhida desta lista. Com banco, a lista fica na tabela
``categorias_despesa``; sem banco, em ``CATEGORIAS_EM_MEMORIA``.
"""

from typing import List

CATEGORIAS_PADRAO: tuple[str, ...] = ("Alimentação", "Material", "Transporte", "Serviços", "Outros")
TAMANHO_MAXIMO = 60

# Lista em memória (sem DATABASE_URL). Os testes a restauram com ``restaurar_memoria``.
CATEGORIAS_EM_MEMORIA: List[str] = list(CATEGORIAS_PADRAO)


class CategoriaInvalida(ValueError):
    pass


def normalizar(nome: str) -> str:
    """Tira os espaços das pontas; recusa nome vazio, com "/" ou com mais de 60 caracteres."""
    nome = nome.strip()
    if not nome:
        raise CategoriaInvalida("Informe o nome da categoria.")
    if len(nome) > TAMANHO_MAXIMO:
        raise CategoriaInvalida(f"O nome da categoria deve ter no máximo {TAMANHO_MAXIMO} caracteres.")
    if "/" in nome:
        raise CategoriaInvalida('O nome da categoria não pode ter a barra "/".')
    return nome


def restaurar_memoria() -> None:
    CATEGORIAS_EM_MEMORIA[:] = CATEGORIAS_PADRAO
