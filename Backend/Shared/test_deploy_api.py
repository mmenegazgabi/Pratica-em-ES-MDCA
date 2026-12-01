import importlib.util
import os
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient


def load_deploy_app():
    spec = importlib.util.spec_from_file_location(
        "mdca_deploy", Path(__file__).parents[1] / "main.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.app


# Estes testes não usam banco: o Financeiro fica em memória mesmo que a máquina tenha uma
# DATABASE_URL no ambiente (para nunca gravar num banco de verdade sem querer).
AMBIENTE = {"FINANCEIRO_API_TOKEN": "token-deploy", "FINANCEIRO_ARMAZENAMENTO": "memoria"}


def test_financial_routes_are_served_by_deploy_app():
    client = TestClient(load_deploy_app())
    headers = {"Authorization": "Bearer token-deploy", "X-Papel-Usuario": "coordenacao"}
    with patch.dict(os.environ, AMBIENTE):
        projeto = client.post("/projetos", json={"nome": "Infra Integration"}, headers=headers)
        assert projeto.status_code == 201
        # As rotas de orçamento exigem login desde a T-33.
        response = client.post("/orcamentos", headers=headers, json={
            "projeto_id": projeto.json()["id"],
            "valor_total": 1000,
            "data_inicio": "2026-01-01",
            "data_fim": "2026-12-31",
        })
        assert response.status_code == 201
        detail = client.get("/orcamentos/" + response.json()["id"], headers=headers)
    assert detail.status_code == 200
    assert detail.json()["saldo"] == 1000


def test_dashboard_da_diretoria_e_servido_pelo_deploy_app():
    client = TestClient(load_deploy_app())
    headers = {"Authorization": "Bearer token-deploy", "X-Papel-Usuario": "direcao"}
    with patch.dict(os.environ, AMBIENTE):
        resposta = client.get("/dashboard/projetos", headers=headers)
    assert resposta.status_code == 200


def test_deploy_app_responde_422_para_nan_no_corpo():
    client = TestClient(load_deploy_app())
    corpo = (
        '{"projeto_id": "p", "valor_total": NaN, "data_inicio": "2026-01-01",'
        ' "data_fim": "2026-12-31"}'
    )
    headers = {"Content-Type": "application/json", "Authorization": "Bearer token-deploy",
               "X-Papel-Usuario": "coordenacao"}
    with patch.dict(os.environ, AMBIENTE):
        response = client.post("/orcamentos", content=corpo, headers=headers)
    assert response.status_code == 422
    assert "input" not in response.json()["detail"][0]


def test_liveness_does_not_require_database_connection():
    with patch.dict(os.environ, {}, clear=True):
        client = TestClient(load_deploy_app())
        assert client.get("/health").json() == {"status": "ok"}
        assert client.get("/db/health").status_code == 503


def test_cors_allows_only_configured_frontend():
    with patch.dict(os.environ, {"CORS_ORIGINS": "https://mdca-example.pages.dev"}):
        client = TestClient(load_deploy_app())
    headers = {"Origin": "https://mdca-example.pages.dev", "Access-Control-Request-Method": "POST"}
    assert client.options("/orcamentos", headers=headers).headers["access-control-allow-origin"] == headers["Origin"]
    headers["Origin"] = "https://outro.example"
    assert client.options("/orcamentos", headers=headers).status_code == 400


def test_nao_ha_upload_sem_login_no_bucket():
    """O antigo POST /files gravava no bucket dos comprovantes sem login: não existe mais."""
    client = TestClient(load_deploy_app())
    resposta = client.post("/files", files={"arquivo": ("a.txt", b"x", "text/plain")})
    assert resposta.status_code in (404, 405)
    assert not any(getattr(r, "path", "") == "/files" for r in client.app.routes)


def test_private_r2_bucket_does_not_require_public_url():
    from Shared.storage import get_r2_config
    with patch.dict(os.environ, {
        "R2_ACCOUNT_ID": "account",
        "R2_ACCESS_KEY_ID": "key",
        "R2_SECRET_ACCESS_KEY": "secret",
        "R2_BUCKET_NAME": "mdca-arquivos",
    }, clear=True):
        config = get_r2_config()
    assert config.public_url == ""


def test_relatorio_de_prestacao_de_contas_e_servido_pelo_deploy_app():
    # T-25 · US-06: rota publicada e nome do arquivo liberado para o navegador.
    client = TestClient(load_deploy_app())
    headers = {"Authorization": "Bearer token-deploy", "X-Papel-Usuario": "coordenacao"}
    with patch.dict(os.environ, AMBIENTE):
        projeto = client.post("/projetos", json={"nome": "Relatorio Deploy"}, headers=headers)
        resposta = client.get(
            "/relatorios/prestacao-contas",
            params={
                "projeto_id": projeto.json()["id"],
                "data_inicio": "2026-01-01",
                "data_fim": "2026-06-30",
                "formato": "xlsx",
            },
            headers={**headers, "Origin": "http://localhost:8080"},
        )
    assert resposta.status_code == 200
    assert resposta.content.startswith(b"PK")
    assert "content-disposition" in resposta.headers["access-control-expose-headers"].lower()
