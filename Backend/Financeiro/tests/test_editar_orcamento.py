"""PATCH /orcamentos/{id} — coordenação edita valor e vigência."""

from datetime import date

import pytest
from fastapi.testclient import TestClient

from Financeiro.main import app
from Financeiro.orcamento import Lancamento, Orcamento, StatusLancamento
from Financeiro.routers.orcamentos import _orcamentos

TOKEN = "token-de-teste-123"

client = TestClient(app)


def cabecalhos(papel="coordenacao", token=TOKEN):
    headers = {}
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    if papel is not None:
        headers["X-Papel-Usuario"] = papel
    return headers


@pytest.fixture(autouse=True)
def ambiente(monkeypatch):
    monkeypatch.setenv("FINANCEIRO_API_TOKEN", TOKEN)
    _orcamentos.clear()
    yield
    _orcamentos.clear()


def criar_orcamento(*lancamentos, valor_total=1000):
    orcamento = Orcamento(
        id="orcamento-1",
        projeto_id="projeto-1",
        valor_total=valor_total,
        data_inicio=date(2026, 1, 1),
        data_fim=date(2026, 12, 31),
        lancamentos=list(lancamentos),
    )
    _orcamentos.append(orcamento)
    return orcamento


def lancamento(valor, status, categoria="materiais"):
    return Lancamento(valor=valor, status=status, categoria=categoria)


def corpo(**extra):
    base = {
        "valor_total": 1000,
        "data_inicio": "2026-01-01",
        "data_fim": "2026-12-31",
    }
    base.update(extra)
    return base


def editar(corpo_, orcamento_id="orcamento-1", **kwargs):
    return client.patch(
        f"/orcamentos/{orcamento_id}", json=corpo_, headers=cabecalhos(**kwargs)
    )


def test_editar_atualiza_valor_e_saldo():
    criar_orcamento(lancamento(300, StatusLancamento.APROVADO))
    resposta = editar(corpo(valor_total=2000))
    assert resposta.status_code == 200
    dados = resposta.json()
    assert dados["valor_total"] == 2000
    assert dados["saldo"] == 1700
    assert dados["realizado"] == 300
    assert "categorias" not in dados
    assert "categorias_despesa" not in dados
    assert dados["projeto_id"] == "projeto-1"


def test_valor_menor_que_o_gasto_e_rejeitado():
    criar_orcamento(lancamento(300, StatusLancamento.APROVADO))
    resposta = editar(corpo(valor_total=250))
    assert resposta.status_code == 400
    assert resposta.json()["detail"] == (
        "O valor total não pode ser menor que o já gasto (R$ 300,00)."
    )


def test_data_fim_anterior_a_data_inicio_e_rejeitada():
    criar_orcamento()
    resposta = editar(corpo(data_inicio="2026-06-01", data_fim="2026-05-01"))
    assert resposta.status_code == 400
    assert resposta.json()["detail"] == "data_fim não pode ser anterior a data_inicio"


def test_editar_recusa_campo_de_categorias():
    criar_orcamento()
    assert editar(corpo(categorias_despesa=["materiais"])).status_code == 422
    assert editar(corpo(categorias=[{"nome": "x", "valor_orcado": 1}])).status_code == 422


def test_direcao_recebe_403():
    criar_orcamento()
    assert editar(corpo(), papel="direcao").status_code == 403


def test_sem_token_recebe_401():
    criar_orcamento()
    assert editar(corpo(), token=None).status_code == 401


def test_orcamento_inexistente_404():
    resposta = editar(corpo(), orcamento_id="nao-existe")
    assert resposta.status_code == 404
    assert resposta.json()["detail"] == "Orçamento não encontrado"


def test_valor_igual_ao_gasto_com_centavos_e_aceito():
    criar_orcamento(
        lancamento(420.50, StatusLancamento.APROVADO),
        lancamento(180.10, StatusLancamento.APROVADO),
        lancamento(0.70, StatusLancamento.APROVADO),
        valor_total=2000,
    )
    resposta = editar(corpo(valor_total=601.30))
    assert resposta.status_code == 200
    assert resposta.json()["saldo"] == 0
    assert resposta.json()["realizado"] == 601.30


def test_edicao_recusada_nao_altera_o_orcamento():
    orcamento = criar_orcamento(lancamento(300, StatusLancamento.APROVADO))
    resposta = editar(corpo(valor_total=250))
    assert resposta.status_code == 400
    assert orcamento.valor_total == 1000
    assert orcamento.saldo_atual == 700


@pytest.mark.parametrize("valor", ["NaN", "Infinity", "-Infinity", "0", "-5"])
def test_valor_total_invalido_e_rejeitado_e_nada_muda(valor):
    orcamento = criar_orcamento(lancamento(300, StatusLancamento.APROVADO))
    corpo_bruto = (
        '{"valor_total": %s, "data_inicio": "2026-01-01", "data_fim": "2026-12-31"}' % valor
    )
    resposta = client.patch(
        "/orcamentos/orcamento-1",
        content=corpo_bruto,
        headers={**cabecalhos(), "Content-Type": "application/json"},
    )
    assert resposta.status_code in (400, 422)
    assert orcamento.valor_total == 1000
    assert orcamento.saldo_atual == 700
