"""lista unica de categorias de despesa

Revision ID: a1d3c5e7f9b2
Revises: c6e8a0b2d4f7
Create Date: 2026-11-30 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a1d3c5e7f9b2'
down_revision: Union[str, Sequence[str], None] = 'c6e8a0b2d4f7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Copiada de Financeiro/categorias.py: uma migration não importa código da aplicação.
CATEGORIAS_PADRAO = ("Alimentação", "Material", "Transporte", "Serviços", "Outros")


def upgrade() -> None:
    """Upgrade schema."""
    # Uma lista só para a instituição, mantida pela Coordenação. Começa com o padrão e
    # com todo nome já usado em orçamentos e lançamentos, para que nenhum lançamento
    # antigo fique com categoria fora da lista.
    tabela = op.create_table(
        "categorias_despesa",
        sa.Column("nome", sa.Text(), nullable=False),
        sa.Column(
            "criada_em", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.PrimaryKeyConstraint("nome", name="pk_categorias_despesa"),
    )
    op.bulk_insert(tabela, [{"nome": nome} for nome in CATEGORIAS_PADRAO])
    op.execute(
        """
        INSERT INTO categorias_despesa (nome)
        SELECT DISTINCT nome FROM (
            SELECT unnest(categorias) AS nome FROM orcamentos
            UNION
            SELECT categoria AS nome FROM lancamentos
        ) AS usados
        WHERE btrim(nome) <> ''
        ON CONFLICT (nome) DO NOTHING
        """
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table("categorias_despesa")
