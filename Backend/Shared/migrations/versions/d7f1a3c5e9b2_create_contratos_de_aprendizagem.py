"""create contratos de aprendizagem, empresas parceiras e jornadas

Revision ID: d7f1a3c5e9b2
Revises: c6e8a0b2d4f7
Create Date: 2026-11-30 21:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd7f1a3c5e9b2'
down_revision: Union[str, Sequence[str], None] = 'c6e8a0b2d4f7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _preenchido(coluna: str, nome: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(f"length(btrim({coluna})) > 0", name=nome)


def _fk(coluna: str, alvo: str, tabela: str, *, nullable: bool) -> sa.Column:
    nome_alvo = alvo.split(".")[0]
    return sa.Column(
        coluna,
        sa.String(),
        sa.ForeignKey(alvo, name=f"fk_{tabela}_{coluna}_{nome_alvo}"),
        nullable=nullable,
    )


def _criado_em() -> sa.Column:
    return sa.Column("criado_em", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now())


def upgrade() -> None:
    """Upgrade schema."""
    # T-69 · US-09: partner companies of the apprenticeship program. One row per company,
    # whatever the spelling: the unique index ignores case and surrounding spaces.
    op.create_table(
        "empresas_parceiras",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("nome", sa.Text(), nullable=False),
        _criado_em(),
        _preenchido("nome", "ck_empresas_parceiras_nome_preenchido"),
    )
    op.create_index(
        "uq_empresas_parceiras_nome",
        "empresas_parceiras",
        [sa.text("lower(btrim(nome))")],
        unique=True,
    )

    # T-69 · US-09: the apprenticeship contract of a young person with a partner company.
    # Validity, role, weekly workload, company and supervisor are required (card
    # criteria); the expected theoretical and practical hours feed the hours panel. The
    # situation (not started, in force, ended) and the 60-day warning are derived from
    # inicio and fim, not stored.
    op.create_table(
        "contratos_aprendizagem",
        sa.Column("id", sa.String(), primary_key=True),
        # Copied from the person at the time of the contract: the program decides who may see it.
        _fk("programa_id", "projetos.id", "contratos_aprendizagem", nullable=False),
        _fk("pessoa_id", "pessoas.id", "contratos_aprendizagem", nullable=False),
        _fk("empresa_id", "empresas_parceiras.id", "contratos_aprendizagem", nullable=False),
        sa.Column("supervisor", sa.Text(), nullable=False),
        sa.Column("funcao", sa.Text(), nullable=False),
        sa.Column("inicio", sa.Date(), nullable=False),
        sa.Column("fim", sa.Date(), nullable=False),
        sa.Column("horas_semanais", sa.Integer(), nullable=False),
        sa.Column("horas_teoricas_previstas", sa.Integer(), nullable=False),
        sa.Column("horas_praticas_previstas", sa.Integer(), nullable=False),
        _fk("criado_por", "usuarios.id", "contratos_aprendizagem", nullable=False),
        _criado_em(),
        sa.Column("atualizado_em", sa.DateTime(timezone=True), nullable=True),
        _preenchido("supervisor", "ck_contratos_aprendizagem_supervisor_preenchido"),
        _preenchido("funcao", "ck_contratos_aprendizagem_funcao_preenchida"),
        sa.CheckConstraint("fim > inicio", name="ck_contratos_aprendizagem_vigencia_coerente"),
        sa.CheckConstraint("horas_semanais > 0", name="ck_contratos_aprendizagem_horas_semanais_positivas"),
        sa.CheckConstraint(
            "horas_teoricas_previstas > 0 AND horas_praticas_previstas > 0",
            name="ck_contratos_aprendizagem_horas_previstas_positivas",
        ),
    )
    op.create_index("ix_contratos_aprendizagem_programa_id", "contratos_aprendizagem", ["programa_id"])
    op.create_index("ix_contratos_aprendizagem_pessoa_id", "contratos_aprendizagem", ["pessoa_id"])
    # End-of-contract warnings look for the contracts ending in the next 60 days.
    op.create_index("ix_contratos_aprendizagem_fim", "contratos_aprendizagem", ["fim"])

    # T-69 · US-09: hours done (theoretical and/or practical) on a date. The panel adds
    # them up against the expected hours of the contract.
    op.create_table(
        "jornadas_aprendizagem",
        sa.Column("id", sa.String(), primary_key=True),
        _fk("contrato_id", "contratos_aprendizagem.id", "jornadas_aprendizagem", nullable=False),
        sa.Column("data", sa.Date(), nullable=False),
        sa.Column("horas_teoricas", sa.Numeric(5, 1), nullable=False, server_default="0"),
        sa.Column("horas_praticas", sa.Numeric(5, 1), nullable=False, server_default="0"),
        sa.Column("observacao", sa.Text(), nullable=True),
        _fk("registrado_por", "usuarios.id", "jornadas_aprendizagem", nullable=False),
        _criado_em(),
        sa.CheckConstraint(
            "horas_teoricas >= 0 AND horas_praticas >= 0 AND horas_teoricas + horas_praticas > 0",
            name="ck_jornadas_aprendizagem_horas_positivas",
        ),
    )
    op.create_index("ix_jornadas_aprendizagem_contrato_id", "jornadas_aprendizagem", ["contrato_id"])


def downgrade() -> None:
    """Downgrade schema."""
    # Dropping the tables also drops their indexes and constraints.
    op.drop_table("jornadas_aprendizagem")
    op.drop_table("contratos_aprendizagem")
    op.drop_table("empresas_parceiras")
