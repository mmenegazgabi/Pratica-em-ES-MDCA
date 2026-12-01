"""Token de serviço (FINANCEIRO_API_TOKEN) fora da produção.

As telas usam a sessão do login único; o token de serviço, que aceita qualquer papel e
qualquer usuário por cabeçalho, fica só para testes e scripts locais. No Cloud Run
(``K_SERVICE`` definido) ele é ignorado, a não ser que ``MDCA_PERMITIR_TOKEN_DE_SERVICO=1``.
"""

from fastapi.testclient import TestClient

from Financeiro.autenticacao import token_de_servico
from Financeiro.main import app

client = TestClient(app)
TOKEN = "token-de-teste-servico"
COMO_COORDENACAO = {"Authorization": f"Bearer {TOKEN}", "X-Papel-Usuario": "coordenacao", "X-Usuario-Id": "luana"}


def test_fora_do_cloud_run_o_token_vale(monkeypatch):
    monkeypatch.setenv("FINANCEIRO_API_TOKEN", TOKEN)
    monkeypatch.delenv("K_SERVICE", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)

    assert token_de_servico() == TOKEN
    assert client.get("/orcamentos", headers=COMO_COORDENACAO).status_code == 200


def test_no_cloud_run_o_token_e_ignorado(monkeypatch):
    monkeypatch.setenv("FINANCEIRO_API_TOKEN", TOKEN)
    monkeypatch.setenv("K_SERVICE", "pratica-em-es-mdca")
    monkeypatch.delenv("MDCA_PERMITIR_TOKEN_DE_SERVICO", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)

    assert token_de_servico() == ""
    # Sem token nem sessões, o servidor não autentica ninguém (e não aceita o token antigo).
    assert client.get("/orcamentos", headers=COMO_COORDENACAO).status_code == 503


def test_no_cloud_run_o_token_so_vale_se_liberado_de_proposito(monkeypatch):
    monkeypatch.setenv("FINANCEIRO_API_TOKEN", TOKEN)
    monkeypatch.setenv("K_SERVICE", "pratica-em-es-mdca")
    monkeypatch.setenv("MDCA_PERMITIR_TOKEN_DE_SERVICO", "1")
    monkeypatch.delenv("DATABASE_URL", raising=False)

    assert token_de_servico() == TOKEN
