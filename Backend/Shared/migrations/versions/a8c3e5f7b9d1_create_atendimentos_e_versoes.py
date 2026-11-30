"""create atendimentos tecnicos e versoes

Revision ID: a8c3e5f7b9d1
Revises: f2b4d6e8a1c3
Create Date: 2026-11-29 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a8c3e5f7b9d1'
down_revision: Union[str, Sequence[str], None] = 'f2b4d6e8a1c3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# T-62 · US-07: CHECK instead of a Postgres ENUM so dropping the table leaves no type behind.
TIPOS = ("social", "psicologico")
NIVEIS_DE_SIGILO = ("equipe_tecnica", "restrito")
MODALIDADES = ("individual", "familiar", "em_grupo")


def _preenchido(coluna: str, nome: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(f"length(btrim({coluna})) > 0", name=nome)


def _em_lista(coluna: str, valores: Sequence[str], nome: str) -> sa.CheckConstraint:
    lista = ", ".join(f"'{v}'" for v in valores)
    return sa.CheckConstraint(f"{coluna} IN ({lista})", name=nome)


def _criado_em() -> sa.Column:
    return sa.Column(
        "criado_em", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
    )


def _fk(coluna: str, alvo: str, tabela: str, *, nullable: bool, ondelete: str = None) -> sa.Column:
    nome_alvo = alvo.split(".")[0]
    return sa.Column(
        coluna,
        sa.String(),
        sa.ForeignKey(alvo, name=f"fk_{tabela}_{coluna}_{nome_alvo}", ondelete=ondelete),
        nullable=nullable,
    )


def upgrade() -> None:
    """Upgrade schema."""
    # T-62 · US-07: what never changes in a technical record. Who it is about (a person, a
    # family or both), the program, the kind of record, its secrecy level and the
    # professional in charge. The content lives in atendimentos_versoes.
    op.create_table(
        "atendimentos",
        sa.Column("id", sa.String(), primary_key=True),
        _fk("programa_id", "projetos.id", "atendimentos", nullable=False),
        _fk("pessoa_id", "pessoas.id", "atendimentos", nullable=True),
        _fk("nucleo_familiar_id", "nucleos_familiares.id", "atendimentos", nullable=True),
        sa.Column("tipo", sa.String(), nullable=False),
        # Restricted unless stated otherwise: the safe side for a sensitive record.
        sa.Column("nivel_sigilo", sa.String(), nullable=False, server_default="restrito"),
        _fk("profissional_id", "usuarios.id", "atendimentos", nullable=False),
        _criado_em(),
        _em_lista("tipo", TIPOS, "ck_atendimentos_tipo_valido"),
        _em_lista("nivel_sigilo", NIVEIS_DE_SIGILO, "ck_atendimentos_nivel_sigilo_valido"),
        sa.CheckConstraint(
            "num_nonnulls(pessoa_id, nucleo_familiar_id) >= 1",
            name="ck_atendimentos_pessoa_ou_familia",
        ),
        # A psychological record is always restricted to its professional.
        sa.CheckConstraint(
            "tipo <> 'psicologico' OR nivel_sigilo = 'restrito'",
            name="ck_atendimentos_psicologico_restrito",
        ),
    )
    op.create_index("ix_atendimentos_programa_id", "atendimentos", ["programa_id"])
    op.create_index("ix_atendimentos_pessoa_id", "atendimentos", ["pessoa_id"])
    op.create_index("ix_atendimentos_nucleo_familiar_id", "atendimentos", ["nucleo_familiar_id"])

    # Each save is a new full version (number 1 is the original record); the current one
    # is the highest number. Versions are never changed or removed, so an edit keeps the
    # previous text with its author and time.
    op.create_table(
        "atendimentos_versoes",
        sa.Column("id", sa.String(), primary_key=True),
        _fk("atendimento_id", "atendimentos.id", "atendimentos_versoes", nullable=False),
        sa.Column("numero", sa.Integer(), nullable=False),
        sa.Column("data", sa.Date(), nullable=False),
        sa.Column("modalidade", sa.String(), nullable=False, server_default="individual"),
        sa.Column("participantes", sa.Text(), nullable=True),
        sa.Column("relato", sa.Text(), nullable=False),
        sa.Column("providencias", sa.Text(), nullable=True),
        _fk("autor_id", "usuarios.id", "atendimentos_versoes", nullable=False),
        _criado_em(),
        sa.UniqueConstraint("atendimento_id", "numero", name="uq_atendimentos_versoes_numero"),
        sa.CheckConstraint("numero >= 1", name="ck_atendimentos_versoes_numero_positivo"),
        _em_lista("modalidade", MODALIDADES, "ck_atendimentos_versoes_modalidade_valida"),
        _preenchido("relato", "ck_atendimentos_versoes_relato_preenchido"),
    )
    # Append-only, like log_auditoria. TRUNCATE (test cleanup) does not fire row triggers.
    op.execute(
        """
        CREATE FUNCTION atendimentos_versoes_somente_inclusao() RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'atendimentos_versoes aceita apenas inclusões';
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER tg_atendimentos_versoes_somente_inclusao
        BEFORE UPDATE OR DELETE ON atendimentos_versoes
        FOR EACH ROW EXECUTE FUNCTION atendimentos_versoes_somente_inclusao()
        """
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Dropping a table also drops its indexes, constraints and triggers.
    op.drop_table("atendimentos_versoes")
    op.execute("DROP FUNCTION atendimentos_versoes_somente_inclusao()")
    op.drop_table("atendimentos")
