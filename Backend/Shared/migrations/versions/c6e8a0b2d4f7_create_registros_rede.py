"""create registros da rede de protecao

Revision ID: c6e8a0b2d4f7
Revises: a8c3e5f7b9d1
Create Date: 2026-11-29 11:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c6e8a0b2d4f7'
down_revision: Union[str, Sequence[str], None] = 'a8c3e5f7b9d1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# T-66 · US-08: CHECK instead of a Postgres ENUM so dropping the table leaves no type behind.
TIPOS = ("encaminhamento", "visita_domiciliar", "protecao_direitos")
NIVEIS_DE_SIGILO = ("equipe_tecnica", "sigilo_reforcado")


def _preenchido(coluna: str, nome: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(f"length(btrim({coluna})) > 0", name=nome)


def _em_lista(coluna: str, valores: Sequence[str], nome: str) -> sa.CheckConstraint:
    lista = ", ".join(f"'{v}'" for v in valores)
    return sa.CheckConstraint(f"{coluna} IN ({lista})", name=nome)


def _fk(coluna: str, alvo: str, tabela: str, *, nullable: bool) -> sa.Column:
    nome_alvo = alvo.split(".")[0]
    return sa.Column(
        coluna,
        sa.String(),
        sa.ForeignKey(alvo, name=f"fk_{tabela}_{coluna}_{nome_alvo}"),
        nullable=nullable,
    )


def upgrade() -> None:
    """Upgrade schema."""
    # T-66 · US-08: home visits, referrals to the protection network and rights-protection
    # measures, followed until the network answers. The situation (awaiting answer,
    # overdue, done) is derived from prazo_retorno and retorno_em, not stored: a stored
    # "awaiting" would turn wrong on the day the deadline passes.
    op.create_table(
        "registros_rede",
        sa.Column("id", sa.String(), primary_key=True),
        # Copied from the person at the time of the record: the program decides who may
        # see it, and the family unit is the family bond the visit or referral was about.
        _fk("programa_id", "projetos.id", "registros_rede", nullable=False),
        _fk("pessoa_id", "pessoas.id", "registros_rede", nullable=False),
        _fk("nucleo_familiar_id", "nucleos_familiares.id", "registros_rede", nullable=False),
        sa.Column("tipo", sa.String(), nullable=False),
        sa.Column("data", sa.Date(), nullable=False),
        sa.Column("prazo_retorno", sa.Date(), nullable=True),
        sa.Column("destino", sa.Text(), nullable=True),
        sa.Column("participantes", sa.Text(), nullable=True),
        sa.Column("relato", sa.Text(), nullable=False),
        sa.Column("providencias", sa.Text(), nullable=True),
        sa.Column("nivel_sigilo", sa.String(), nullable=False, server_default="equipe_tecnica"),
        # The professional in charge: who registered it and who is warned when the
        # deadline passes without an answer.
        _fk("responsavel_id", "usuarios.id", "registros_rede", nullable=False),
        sa.Column("retorno_em", sa.Date(), nullable=True),
        sa.Column("retorno_relato", sa.Text(), nullable=True),
        _fk("retorno_por", "usuarios.id", "registros_rede", nullable=True),
        sa.Column(
            "criado_em", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        _em_lista("tipo", TIPOS, "ck_registros_rede_tipo_valido"),
        _em_lista("nivel_sigilo", NIVEIS_DE_SIGILO, "ck_registros_rede_nivel_sigilo_valido"),
        _preenchido("relato", "ck_registros_rede_relato_preenchido"),
        # A possible rights violation always gets reinforced secrecy and a measure.
        sa.CheckConstraint(
            "tipo <> 'protecao_direitos' OR nivel_sigilo = 'sigilo_reforcado'",
            name="ck_registros_rede_violacao_com_sigilo_reforcado",
        ),
        sa.CheckConstraint(
            "tipo <> 'protecao_direitos' OR length(btrim(coalesce(providencias, ''))) > 0",
            name="ck_registros_rede_violacao_com_providencia",
        ),
        # A referral is followed until the network answers, so it needs a deadline.
        sa.CheckConstraint(
            "tipo <> 'encaminhamento' OR prazo_retorno IS NOT NULL",
            name="ck_registros_rede_encaminhamento_com_prazo",
        ),
        sa.CheckConstraint(
            "prazo_retorno IS NULL OR prazo_retorno >= data",
            name="ck_registros_rede_prazo_coerente",
        ),
        # The answer is recorded all at once (date, text and who), never before the record.
        sa.CheckConstraint(
            "(retorno_em IS NULL AND retorno_relato IS NULL AND retorno_por IS NULL)"
            " OR (retorno_em IS NOT NULL AND retorno_em >= data"
            " AND length(btrim(coalesce(retorno_relato, ''))) > 0 AND retorno_por IS NOT NULL)",
            name="ck_registros_rede_retorno_coerente",
        ),
    )
    op.create_index("ix_registros_rede_programa_id", "registros_rede", ["programa_id"])
    op.create_index("ix_registros_rede_pessoa_id", "registros_rede", ["pessoa_id"])
    # Overdue warnings: the open records of one professional, by deadline.
    op.create_index(
        "ix_registros_rede_pendentes_por_responsavel",
        "registros_rede",
        ["responsavel_id", "prazo_retorno"],
        postgresql_where=sa.text("retorno_em IS NULL"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Dropping the table also drops its indexes and constraints.
    op.drop_table("registros_rede")
