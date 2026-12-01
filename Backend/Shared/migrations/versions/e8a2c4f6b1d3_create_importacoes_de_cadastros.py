"""create importacoes de cadastros

Revision ID: e8a2c4f6b1d3
Revises: d7f1a3c5e9b2
Create Date: 2026-12-01 14:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e8a2c4f6b1d3'
down_revision: Union[str, Sequence[str], None] = 'd7f1a3c5e9b2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# T-84 · US-14: CHECK instead of a Postgres ENUM so dropping the table leaves no type behind.
RESULTADOS = ("importado", "importado_com_pendencia", "nao_importado", "ja_cadastrado")
CONFERENCIAS = ("confere", "divergente")


def _em_lista(coluna: str, valores: Sequence[str], nome: str) -> sa.CheckConstraint:
    lista = ", ".join(f"'{v}'" for v in valores)
    return sa.CheckConstraint(f"{coluna} IN ({lista})", name=nome)


def _contagem(nome: str) -> sa.Column:
    return sa.Column(nome, sa.Integer(), nullable=False, server_default="0")


def upgrade() -> None:
    """Upgrade schema."""
    # T-84 · US-14: one batch load of people records from a CSV file (the initial
    # migration of the active records). The totals are compared with the source: every
    # source line ends in exactly one result, which the CHECK enforces.
    op.create_table(
        "importacoes",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("nome_arquivo", sa.Text(), nullable=False),
        sa.Column(
            "usuario_id",
            sa.String(),
            sa.ForeignKey("usuarios.id", name="fk_importacoes_usuario_id_usuarios"),
            nullable=False,
        ),
        sa.Column("criado_em", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        _contagem("total_linhas"),
        _contagem("importados"),
        _contagem("com_pendencia"),
        _contagem("nao_importados"),
        _contagem("ja_cadastrados"),
        # Sample of the created records read back and compared with the source line.
        _contagem("amostra_conferida"),
        _contagem("amostra_divergente"),
        sa.CheckConstraint(
            "total_linhas = importados + com_pendencia + nao_importados + ja_cadastrados",
            name="ck_importacoes_totais_batem_com_a_origem",
        ),
    )

    # One row per source line: what it said, what happened and why.
    op.create_table(
        "importacoes_linhas",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "importacao_id",
            sa.String(),
            sa.ForeignKey("importacoes.id", name="fk_importacoes_linhas_importacao_id_importacoes", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("linha", sa.Integer(), nullable=False),
        # As in the source (text), so a bad date or an unknown program is kept as it came.
        sa.Column("nome", sa.Text(), nullable=True),
        sa.Column("nascimento", sa.Text(), nullable=True),
        sa.Column("responsavel", sa.Text(), nullable=True),
        sa.Column("familia", sa.Text(), nullable=True),
        sa.Column("programa", sa.Text(), nullable=True),
        sa.Column("resultado", sa.String(), nullable=False),
        sa.Column("motivo", sa.Text(), nullable=True),
        sa.Column(
            "pessoa_id",
            sa.String(),
            sa.ForeignKey("pessoas.id", name="fk_importacoes_linhas_pessoa_id_pessoas", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("conferencia", sa.String(), nullable=True),
        sa.UniqueConstraint("importacao_id", "linha", name="uq_importacoes_linhas_linha"),
        _em_lista("resultado", RESULTADOS, "ck_importacoes_linhas_resultado_valido"),
        _em_lista("conferencia", CONFERENCIAS, "ck_importacoes_linhas_conferencia_valida"),
    )
    op.create_index("ix_importacoes_linhas_importacao_id", "importacoes_linhas", ["importacao_id"])


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table("importacoes_linhas")
    op.drop_table("importacoes")
