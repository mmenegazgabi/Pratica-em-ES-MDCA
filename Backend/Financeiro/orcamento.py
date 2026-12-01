import math
import threading
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from decimal import Decimal
from enum import Enum
from typing import Optional

if __package__:
    from .alerta_saldo import _em_centavos
    from .moeda import formatar_reais
else:
    from alerta_saldo import _em_centavos
    from moeda import formatar_reais


class StatusLancamento(Enum):
    APROVADO = "aprovado"
    PENDENTE = "pendente"
    REJEITADO = "rejeitado"


class LancamentoNaoEncontrado(ValueError):
    pass


class AprovacaoInvalida(ValueError):
    pass


class LancamentoInvalido(ValueError):
    """Dados do lançamento não batem com o orçamento (T-12)."""


class ConciliacaoInvalida(ValueError):
    """Lançamento não pode ser conciliado no estado atual (T-21)."""


class OrcamentoInvalido(ValueError):
    """Valor total ou vigência do orçamento inválidos."""


def vigencias_se_cruzam(
    a_inicio: date, a_fim: date, b_inicio: date, b_fim: date
) -> bool:
    """Duas vigências se cruzam se têm algum dia em comum (datas inclusivas)."""
    return a_inicio <= b_fim and b_inicio <= a_fim


@dataclass
class Lancamento:
    valor: float
    status: StatusLancamento
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    # T-12 · US-03: dados da despesa e chave do comprovante no R2.
    descricao: str = ""
    categoria: str = ""
    data_despesa: Optional[date] = None
    comprovante_chave: Optional[str] = None
    # T-16 · US-04: motivo informado por quem rejeitou.
    motivo_rejeicao: Optional[str] = None
    # Redesign Financeiro: motivos de rejeições já corrigidas e reenviadas.
    motivos_rejeicao_anteriores: list[str] = field(default_factory=list)
    # T-17 · US-04: quem lançou, para receber a notificação do resultado.
    autor_id: Optional[str] = None
    # T-18 · US-04: quando foi lançado, para a fila de aprovação mostrar
    # primeiro o que está esperando há mais tempo.
    criado_em: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    # Redesign Financeiro: quando foi aprovado, para a lista de lançamentos.
    aprovado_em: Optional[datetime] = None
    # Quando foi rejeitado; volta a None quando a despesa corrigida é reenviada.
    rejeitado_em: Optional[datetime] = None
    # T-21 · US-05: vínculo com o item do extrato bancário.
    conciliado: bool = False
    referencia_extrato: Optional[str] = None
    conciliado_em: Optional[datetime] = None


@dataclass
class Orcamento:
    id: str
    projeto_id: str
    valor_total: float
    data_inicio: date
    data_fim: date
    lancamentos: list[Lancamento] = field(default_factory=list)
    saldo_atual: float = field(init=False, default=0.0)

    def __post_init__(self) -> None:
        self._lock = threading.Lock()
        # Em centavos (Decimal), como na edição e no alerta de saldo: somar floats
        # deixava resíduo (ex.: 15675.720000000001) no saldo devolvido pela API.
        realizado = sum(
            (
                _em_centavos(lancamento.valor)
                for lancamento in self.lancamentos
                if lancamento.status == StatusLancamento.APROVADO
            ),
            Decimal(0),
        )
        self.saldo_atual = float(_em_centavos(self.valor_total) - realizado)

    @property
    def saldo(self) -> float:
        return self.saldo_atual

    def _buscar_lancamento(self, lancamento_id: str) -> Lancamento:
        lancamento = next(
            (l for l in self.lancamentos if l.id == lancamento_id), None
        )
        if lancamento is None:
            raise LancamentoNaoEncontrado("Lançamento não encontrado")
        return lancamento

    def aprovar_lancamento(self, lancamento_id: str) -> Lancamento:
        # T-15 · US-04: só "pendente -> aprovado" é transição válida; aprovar
        # de novo é erro (antes era ignorado), e o saldo continua debitado
        # uma única vez.
        with self._lock:
            lancamento = self._buscar_lancamento(lancamento_id)
            if lancamento.status == StatusLancamento.APROVADO:
                raise AprovacaoInvalida("Lançamento já está aprovado")
            if lancamento.status == StatusLancamento.REJEITADO:
                raise AprovacaoInvalida(
                    "Lançamento rejeitado não pode ser aprovado"
                )

            lancamento.status = StatusLancamento.APROVADO
            lancamento.aprovado_em = datetime.now(timezone.utc)
            self.saldo_atual = float(
                _em_centavos(self.saldo_atual) - _em_centavos(lancamento.valor)
            )
            return lancamento

    def editar(
        self,
        *,
        valor_total: Optional[float] = None,
        data_inicio: Optional[date] = None,
        data_fim: Optional[date] = None,
    ) -> None:
        """Edição parcial do orçamento: o que vier como ``None`` fica como está.

        A coordenação ajusta valor e vigência; o saldo é recalculado sobre o
        que já foi aprovado.
        """
        with self._lock:
            novo_total = self.valor_total if valor_total is None else valor_total
            novo_inicio = self.data_inicio if data_inicio is None else data_inicio
            novo_fim = self.data_fim if data_fim is None else data_fim

            if not math.isfinite(novo_total) or novo_total < 0:
                raise OrcamentoInvalido("valor_total não pode ser negativo")
            if novo_fim < novo_inicio:
                raise OrcamentoInvalido("data_fim não pode ser anterior a data_inicio")

            # Em centavos (Decimal) para não acumular erro de ponto flutuante.
            realizado = sum(
                (
                    _em_centavos(l.valor)
                    for l in self.lancamentos
                    if l.status == StatusLancamento.APROVADO
                ),
                Decimal("0"),
            )
            if _em_centavos(novo_total) < realizado:
                raise OrcamentoInvalido(
                    "O valor total não pode ser menor que o já gasto "
                    f"({formatar_reais(float(realizado))})."
                )

            self.valor_total = novo_total
            self.data_inicio = novo_inicio
            self.data_fim = novo_fim
            self.saldo_atual = float(_em_centavos(novo_total) - realizado)

    def reverter_aprovacao(self, lancamento_id: str) -> None:
        with self._lock:
            lancamento = self._buscar_lancamento(lancamento_id)
            if lancamento.status != StatusLancamento.APROVADO:
                raise AprovacaoInvalida("Lançamento não está aprovado")

            lancamento.status = StatusLancamento.PENDENTE
            lancamento.aprovado_em = None
            self.saldo_atual = float(
                _em_centavos(self.saldo_atual) + _em_centavos(lancamento.valor)
            )

    def rejeitar_lancamento(self, lancamento_id: str, motivo: str) -> Lancamento:
        # T-16 · US-04: só "pendente -> rejeitado" é transição válida. Como
        # pendente nunca entrou no saldo, rejeitar não altera o saldo.
        motivo = (motivo or "").strip()
        if not motivo:
            raise LancamentoInvalido("Motivo da rejeição é obrigatório.")
        with self._lock:
            lancamento = self._buscar_lancamento(lancamento_id)
            if lancamento.status == StatusLancamento.REJEITADO:
                raise AprovacaoInvalida("Lançamento já está rejeitado")
            if lancamento.status == StatusLancamento.APROVADO:
                raise AprovacaoInvalida(
                    "Lançamento aprovado não pode ser rejeitado"
                )
            lancamento.status = StatusLancamento.REJEITADO
            lancamento.motivo_rejeicao = motivo
            lancamento.rejeitado_em = datetime.now(timezone.utc)
            return lancamento

    def reenviar_lancamento(
        self,
        lancamento_id: str,
        *,
        valor: float,
        descricao: str,
        categoria: str,
        data_despesa: date,
        comprovante_chave: Optional[str],
    ) -> Lancamento:
        # Redesign Financeiro: corrige uma despesa rejeitada e a devolve para
        # a fila. Não mexe no saldo (rejeitada nunca entrou nele).
        with self._lock:
            lancamento = self._buscar_lancamento(lancamento_id)
            if lancamento.status != StatusLancamento.REJEITADO:
                raise AprovacaoInvalida("Só despesas rejeitadas podem ser reenviadas")
            self.validar_lancamento(valor, data_despesa)
            if lancamento.motivo_rejeicao:
                lancamento.motivos_rejeicao_anteriores.append(lancamento.motivo_rejeicao)
            lancamento.motivo_rejeicao = None
            lancamento.rejeitado_em = None
            lancamento.valor = valor
            lancamento.descricao = descricao
            lancamento.categoria = categoria
            lancamento.data_despesa = data_despesa
            if comprovante_chave is not None:
                lancamento.comprovante_chave = comprovante_chave
            lancamento.status = StatusLancamento.PENDENTE
            lancamento.criado_em = datetime.now(timezone.utc)
            return lancamento

    def conciliar_lancamento(
        self, lancamento_id: str, referencia_extrato: str
    ) -> Lancamento:
        # T-21 · US-05: só lançamento aprovado pode ser conciliado. Repetir
        # com a mesma referência é idempotente; com outra referência é erro,
        # para não trocar o vínculo com o extrato sem querer.
        referencia_extrato = (referencia_extrato or "").strip()
        if not referencia_extrato:
            raise LancamentoInvalido("Referência do extrato é obrigatória.")
        with self._lock:
            lancamento = self._buscar_lancamento(lancamento_id)
            if lancamento.status != StatusLancamento.APROVADO:
                raise ConciliacaoInvalida(
                    "Apenas lançamentos aprovados podem ser conciliados"
                )
            if lancamento.conciliado:
                if lancamento.referencia_extrato == referencia_extrato:
                    return lancamento
                raise ConciliacaoInvalida(
                    "Lançamento já está conciliado com outra referência do extrato"
                )
            lancamento.conciliado = True
            lancamento.referencia_extrato = referencia_extrato
            lancamento.conciliado_em = datetime.now(timezone.utc)
            return lancamento

    def registrar_lancamento(self, lancamento: Lancamento) -> Lancamento:
        """Adiciona um lançamento novo, sempre como pendente de aprovação.

        Lançamento pendente não altera o saldo; só a aprovação (T-07) debita.
        """
        self.validar_lancamento(lancamento.valor, lancamento.data_despesa)
        with self._lock:
            lancamento.status = StatusLancamento.PENDENTE
            self.lancamentos.append(lancamento)
        return lancamento

    def validar_lancamento(self, valor: float, data_despesa: Optional[date]) -> None:
        if not math.isfinite(valor) or valor <= 0:
            raise LancamentoInvalido("O valor do lançamento deve ser maior que zero.")
        if data_despesa is not None and not (
            self.data_inicio <= data_despesa <= self.data_fim
        ):
            raise LancamentoInvalido(
                "A data da despesa está fora da vigência do orçamento."
            )


# T-22/T-23 · US-05: an approved entry still not reconciled after this many
# days gets highlighted on the reconciliation screen.
DIAS_PARA_DESTAQUE = 7


@dataclass
class PendenciaConciliacao:
    lancamento: Lancamento
    dias_sem_conciliar: int
    destaque: bool


def _em_utc(momento: datetime) -> datetime:
    # Naive datetimes are treated as UTC, so mixing them with aware ones
    # doesn't raise TypeError.
    if momento.tzinfo is None:
        return momento.replace(tzinfo=timezone.utc)
    return momento.astimezone(timezone.utc)


def pendencias_conciliacao(
    lancamentos: list[Lancamento], agora: Optional[datetime] = None
) -> list[PendenciaConciliacao]:
    """Approved, not reconciled entries, oldest first.

    Days are counted from ``criado_em`` (whole days); highlight only when
    strictly more than ``DIAS_PARA_DESTAQUE``. ``agora`` is injectable so
    tests don't depend on the clock.
    """
    agora = _em_utc(agora or datetime.now(timezone.utc))
    pendencias = []
    for lancamento in lancamentos:
        if lancamento.status != StatusLancamento.APROVADO or lancamento.conciliado:
            continue
        # Clock skew can put criado_em slightly in the future; never go negative.
        dias = max(0, (agora - _em_utc(lancamento.criado_em)).days)
        pendencias.append(
            PendenciaConciliacao(
                lancamento=lancamento,
                dias_sem_conciliar=dias,
                destaque=dias > DIAS_PARA_DESTAQUE,
            )
        )
    pendencias.sort(key=lambda p: _em_utc(p.lancamento.criado_em))
    return pendencias
