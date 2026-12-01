from datetime import date

import pytest
from fastapi.testclient import TestClient

from Financeiro.main import app
from Financeiro.orcamento import vigencias_se_cruzam
from Financeiro.orcamento import (
    AprovacaoInvalida,
    Lancamento,
    Orcamento,
    StatusLancamento,
)
from Financeiro.projetos import _projetos, registrar_projeto
from Financeiro.routers.orcamentos import _orcamentos

client = TestClient(app)
TOKEN = "token-de-teste-orcamento"

# As rotas de orçamento passaram a exigir login (T-33): a tela manda o código de
# acesso e o papel em toda chamada.
LEITURA_ORCAMENTO = {"Authorization": f"Bearer {TOKEN}", "X-Papel-Usuario": "coordenacao"}


@pytest.fixture(autouse=True)
def _codigo_de_acesso(monkeypatch):
    monkeypatch.setenv("FINANCEIRO_API_TOKEN", TOKEN)


def setup_function():
    _orcamentos.clear()
    _projetos.clear()
    registrar_projeto("Projeto 1").id = "projeto-1"


def teardown_function():
    _orcamentos.clear()
    _projetos.clear()


def payload(**overrides):
    base = {
        "projeto_id": "projeto-1",
        "valor_total": 1000.0,
        "data_inicio": "2026-01-01",
        "data_fim": "2026-12-31",
    }
    base.update(overrides)
    return base


def orcamento_de_teste(**overrides):
    base = {
        "id": "orcamento-1",
        "projeto_id": "projeto-1",
        "valor_total": 1000,
        "data_inicio": date(2026, 1, 1),
        "data_fim": date(2026, 12, 31),
        "lancamentos": [],
    }
    base.update(overrides)
    return Orcamento(**base)


def test_valor_total_negativo_retorna_400_com_mensagem_clara():
    response = client.post("/orcamentos", json=payload(valor_total=-100.0), headers=LEITURA_ORCAMENTO)

    assert response.status_code == 400
    assert "negativo" in response.json()["detail"].lower()


def test_periodo_com_data_fim_anterior_a_data_inicio_retorna_400():
    response = client.post(
        "/orcamentos",
        json=payload(data_inicio="2026-06-01", data_fim="2026-01-01"),headers=LEITURA_ORCAMENTO)

    assert response.status_code == 400


def test_payload_valido_cria_orcamento_e_retorna_201():
    response = client.post("/orcamentos", json=payload(), headers=LEITURA_ORCAMENTO)

    assert response.status_code == 201
    body = response.json()
    assert body["projeto_id"] == "projeto-1"
    assert body["valor_total"] == 1000.0
    assert "id" in body


def test_saldo_com_lancamentos_aprovados():
    orcamento = orcamento_de_teste(
        lancamentos=[
            Lancamento(valor=200, status=StatusLancamento.APROVADO),
            Lancamento(valor=150, status=StatusLancamento.APROVADO),
        ],
    )

    assert orcamento.saldo == 650


def test_saldo_sem_lancamentos_e_igual_ao_valor_total():
    orcamento = orcamento_de_teste(valor_total=500)

    assert orcamento.saldo == 500


def test_lancamentos_pendentes_e_rejeitados_nao_afetam_saldo():
    orcamento = orcamento_de_teste(
        lancamentos=[
            Lancamento(valor=300, status=StatusLancamento.PENDENTE),
            Lancamento(valor=200, status=StatusLancamento.REJEITADO),
        ],
    )

    assert orcamento.saldo == 1000


def test_saldo_considera_apenas_aprovados_entre_status_mistos():
    orcamento = orcamento_de_teste(
        lancamentos=[
            Lancamento(valor=100, status=StatusLancamento.APROVADO),
            Lancamento(valor=300, status=StatusLancamento.PENDENTE),
            Lancamento(valor=200, status=StatusLancamento.REJEITADO),
        ],
    )

    assert orcamento.saldo == 900


def test_saldo_fica_negativo_quando_aprovados_ultrapassam_o_valor_total():
    orcamento = orcamento_de_teste(
        lancamentos=[
            Lancamento(valor=700, status=StatusLancamento.APROVADO),
            Lancamento(valor=500, status=StatusLancamento.APROVADO),
        ],
    )

    assert orcamento.saldo == -200


def test_aprovar_lancamento_debita_saldo_no_mesmo_instante():
    lancamento = Lancamento(valor=200, status=StatusLancamento.PENDENTE)
    orcamento = orcamento_de_teste(valor_total=1000, lancamentos=[lancamento])

    orcamento.aprovar_lancamento(lancamento.id)

    assert lancamento.status == StatusLancamento.APROVADO
    assert orcamento.saldo == 800


def test_aprovar_lancamento_ja_aprovado_levanta_erro_e_nao_debita_novamente():
    lancamento = Lancamento(valor=200, status=StatusLancamento.APROVADO)
    orcamento = orcamento_de_teste(valor_total=1000, lancamentos=[lancamento])

    with pytest.raises(AprovacaoInvalida):
        orcamento.aprovar_lancamento(lancamento.id)

    assert orcamento.saldo == 800


def test_aprovar_lancamento_inexistente_levanta_erro():
    orcamento = orcamento_de_teste(valor_total=1000, lancamentos=[])

    with pytest.raises(ValueError):
        orcamento.aprovar_lancamento("nao-existe")


def test_reverter_aprovacao_recredita_saldo_e_volta_para_pendente():
    lancamento = Lancamento(valor=200, status=StatusLancamento.APROVADO)
    orcamento = orcamento_de_teste(valor_total=1000, lancamentos=[lancamento])

    orcamento.reverter_aprovacao(lancamento.id)

    assert lancamento.status == StatusLancamento.PENDENTE
    assert orcamento.saldo == 1000


def test_reverter_aprovacao_de_lancamento_nao_aprovado_levanta_erro():
    lancamento = Lancamento(valor=200, status=StatusLancamento.PENDENTE)
    orcamento = orcamento_de_teste(valor_total=1000, lancamentos=[lancamento])

    with pytest.raises(ValueError):
        orcamento.reverter_aprovacao(lancamento.id)

    assert orcamento.saldo == 1000


def test_reverter_aprovacao_de_lancamento_inexistente_levanta_erro():
    orcamento = orcamento_de_teste(valor_total=1000, lancamentos=[])

    with pytest.raises(ValueError):
        orcamento.reverter_aprovacao("nao-existe")


def test_aprovacoes_concorrentes_serializam_acesso_ao_saldo():
    import threading
    import time

    lancamentos = [
        Lancamento(valor=10, status=StatusLancamento.PENDENTE) for _ in range(5)
    ]
    orcamento = orcamento_de_teste(valor_total=1000, lancamentos=lancamentos)

    buscar_original = orcamento._buscar_lancamento
    contador_lock = threading.Lock()
    ativos = 0
    maximo_simultaneo = 0

    def buscar_com_atraso(lancamento_id):
        nonlocal ativos, maximo_simultaneo
        with contador_lock:
            ativos += 1
            maximo_simultaneo = max(maximo_simultaneo, ativos)
        time.sleep(0.02)
        resultado = buscar_original(lancamento_id)
        with contador_lock:
            ativos -= 1
        return resultado

    orcamento._buscar_lancamento = buscar_com_atraso

    threads = [
        threading.Thread(target=orcamento.aprovar_lancamento, args=(l.id,))
        for l in lancamentos
    ]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert maximo_simultaneo == 1
    assert orcamento.saldo == 1000 - 5 * 10
    assert all(l.status == StatusLancamento.APROVADO for l in lancamentos)


def test_get_orcamento_inexistente_retorna_404():
    response = client.get("/orcamentos/nao-existe", headers=LEITURA_ORCAMENTO)

    assert response.status_code == 404


def test_get_orcamento_sem_lancamentos_retorna_saldo_igual_ao_valor_total():
    _orcamentos.append(orcamento_de_teste(id="orcamento-1", valor_total=500))

    response = client.get("/orcamentos/orcamento-1", headers=LEITURA_ORCAMENTO)

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == "orcamento-1"
    assert body["saldo"] == 500


def test_get_orcamento_com_lancamentos_aprovados_reflete_saldo_calculado():
    _orcamentos.append(
        orcamento_de_teste(
            id="orcamento-1",
            valor_total=1000,
            lancamentos=[
                Lancamento(valor=200, status=StatusLancamento.APROVADO),
                Lancamento(valor=100, status=StatusLancamento.PENDENTE),
            ],
        )
    )

    response = client.get("/orcamentos/orcamento-1", headers=LEITURA_ORCAMENTO)

    assert response.status_code == 200
    assert response.json()["saldo"] == 800


# Aprovação pela API: PATCH /lancamentos/{id}/aprovar, com login e papel. As rotas
# antigas POST /orcamentos/{id}/lancamentos/{id}/aprovar e .../reverter-aprovacao
# (T-07) não pediam login e foram removidas (plano de integração, Trabalho 1).

COORDENACAO = {"Authorization": f"Bearer {TOKEN}", "X-Papel-Usuario": "coordenacao"}


@pytest.fixture
def com_token(monkeypatch):
    monkeypatch.setenv("FINANCEIRO_API_TOKEN", TOKEN)


def aprovar(lancamento_id):
    return client.patch(f"/lancamentos/{lancamento_id}/aprovar", headers=COORDENACAO)


@pytest.mark.parametrize(
    "rota",
    [
        "/orcamentos/orcamento-1/lancamentos/{id}/aprovar",
        "/orcamentos/orcamento-1/lancamentos/{id}/reverter-aprovacao",
    ],
)
def test_rotas_antigas_sem_login_nao_existem_mais(rota):
    lancamento = Lancamento(valor=200, status=StatusLancamento.PENDENTE)
    _orcamentos.append(orcamento_de_teste(lancamentos=[lancamento]))

    response = client.post(rota.format(id=lancamento.id))

    assert response.status_code in (404, 405)
    assert lancamento.status == StatusLancamento.PENDENTE
    assert client.get("/orcamentos/orcamento-1", headers=LEITURA_ORCAMENTO).json()["saldo"] == 1000


def test_aprovar_debita_saldo_do_orcamento(com_token):
    lancamento = Lancamento(valor=200, status=StatusLancamento.PENDENTE)
    _orcamentos.append(orcamento_de_teste(lancamentos=[lancamento]))

    response = aprovar(lancamento.id)

    assert response.status_code == 200
    assert response.json()["saldo_orcamento"] == 800
    assert lancamento.status == StatusLancamento.APROVADO
    assert client.get("/orcamentos/orcamento-1", headers=LEITURA_ORCAMENTO).json()["saldo"] == 800


def test_aprovar_duas_vezes_debita_saldo_uma_unica_vez(com_token):
    lancamento = Lancamento(valor=200, status=StatusLancamento.PENDENTE)
    _orcamentos.append(orcamento_de_teste(lancamentos=[lancamento]))

    aprovar(lancamento.id)
    response = aprovar(lancamento.id)

    assert response.status_code == 409
    assert client.get("/orcamentos/orcamento-1", headers=LEITURA_ORCAMENTO).json()["saldo"] == 800


def test_aprovar_lancamento_inexistente_retorna_404(com_token):
    _orcamentos.append(orcamento_de_teste())

    assert aprovar("nao-existe").status_code == 404


def test_aprovar_sem_login_retorna_401_sem_alterar_saldo(com_token):
    lancamento = Lancamento(valor=200, status=StatusLancamento.PENDENTE)
    _orcamentos.append(orcamento_de_teste(lancamentos=[lancamento]))

    response = client.patch(f"/lancamentos/{lancamento.id}/aprovar")

    assert response.status_code == 401
    assert lancamento.status == StatusLancamento.PENDENTE


def test_aprovacoes_simultaneas_via_api_mantem_saldo_consistente(com_token):
    from concurrent.futures import ThreadPoolExecutor

    lancamentos = [
        Lancamento(valor=10, status=StatusLancamento.PENDENTE) for _ in range(20)
    ]
    _orcamentos.append(orcamento_de_teste(lancamentos=lancamentos))

    with ThreadPoolExecutor(max_workers=10) as executor:
        respostas = list(executor.map(lambda l: aprovar(l.id), lancamentos))

    assert all(r.status_code == 200 for r in respostas)
    assert client.get("/orcamentos/orcamento-1", headers=LEITURA_ORCAMENTO).json()["saldo"] == 1000 - 20 * 10


def test_aprovacoes_simultaneas_do_mesmo_lancamento_debitam_uma_unica_vez(com_token):
    from concurrent.futures import ThreadPoolExecutor

    lancamento = Lancamento(valor=200, status=StatusLancamento.PENDENTE)
    _orcamentos.append(orcamento_de_teste(lancamentos=[lancamento]))

    with ThreadPoolExecutor(max_workers=10) as executor:
        respostas = list(executor.map(lambda _: aprovar(lancamento.id), range(10)))

    assert sorted(r.status_code for r in respostas) == [200] + [409] * 9
    assert client.get("/orcamentos/orcamento-1", headers=LEITURA_ORCAMENTO).json()["saldo"] == 800


def test_aprovar_lancamento_rejeitado_retorna_409_sem_alterar_saldo(com_token):
    lancamento = Lancamento(valor=200, status=StatusLancamento.REJEITADO)
    _orcamentos.append(orcamento_de_teste(lancamentos=[lancamento]))

    response = aprovar(lancamento.id)

    assert response.status_code == 409
    assert lancamento.status == StatusLancamento.REJEITADO
    assert client.get("/orcamentos/orcamento-1", headers=LEITURA_ORCAMENTO).json()["saldo"] == 1000


def test_get_orcamentos_do_projeto_retorna_valor_e_vigencia():
    _orcamentos.append(
        orcamento_de_teste(
            id="orcamento-1",
            projeto_id="projeto-1",
        )
    )
    _orcamentos.append(orcamento_de_teste(id="orcamento-2", projeto_id="projeto-2"))

    response = client.get("/orcamentos/projeto/projeto-1", headers=LEITURA_ORCAMENTO)

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 1
    item = body["itens"][0]
    assert item["id"] == "orcamento-1"
    assert item["valor_total"] == 1000
    assert item["data_inicio"] == "2026-01-01"
    assert item["data_fim"] == "2026-12-31"


def test_get_orcamentos_de_projeto_sem_orcamento_retorna_lista_vazia():
    response = client.get("/orcamentos/projeto/projeto-sem-orcamento", headers=LEITURA_ORCAMENTO)

    assert response.status_code == 200
    body = response.json()
    assert body["itens"] == []
    assert body["total"] == 0


def test_get_orcamentos_do_projeto_pagina_historico_mais_recente_primeiro():
    for ano in (2024, 2025, 2026):
        _orcamentos.append(
            orcamento_de_teste(
                id=f"orcamento-{ano}",
                data_inicio=date(ano, 1, 1),
                data_fim=date(ano, 12, 31),
            )
        )

    primeira = client.get("/orcamentos/projeto/projeto-1?pagina=1&tamanho=2", headers=LEITURA_ORCAMENTO).json()
    segunda = client.get("/orcamentos/projeto/projeto-1?pagina=2&tamanho=2", headers=LEITURA_ORCAMENTO).json()

    assert primeira["total"] == 3
    assert [o["id"] for o in primeira["itens"]] == ["orcamento-2026", "orcamento-2025"]
    assert [o["id"] for o in segunda["itens"]] == ["orcamento-2024"]
    assert segunda["pagina"] == 2
    assert segunda["tamanho"] == 2


def test_get_orcamentos_do_projeto_com_pagina_invalida_retorna_422():
    response = client.get("/orcamentos/projeto/projeto-1?pagina=0", headers=LEITURA_ORCAMENTO)

    assert response.status_code == 422


def test_valor_total_nan_no_corpo_bruto_retorna_422():
    import json

    corpo = json.dumps(payload()).replace(
        json.dumps(payload()["valor_total"]), "NaN", 1
    )
    response = client.post(
        "/orcamentos", content=corpo, headers={**LEITURA_ORCAMENTO, "Content-Type": "application/json"}
    )
    assert response.status_code == 422


# --- Orçamento sem categorias, um por vez em cada programa ---------------------


def criar(**overrides):
    return client.post("/orcamentos", json=payload(**overrides), headers=LEITURA_ORCAMENTO)


def test_cria_sem_categorias():
    response = criar()

    assert response.status_code == 201
    assert "categorias" not in response.json()
    assert "categorias_despesa" not in response.json()


@pytest.mark.parametrize(
    "campo",
    [
        {"categorias": [{"nome": "materiais", "valor_orcado": 100}]},
        {"categorias_despesa": ["materiais"]},
    ],
)
def test_recusa_campo_categorias(campo):
    assert criar(**campo).status_code == 422


def test_segundo_orcamento_sobreposto_409():
    assert criar(data_inicio="2026-01-01", data_fim="2026-12-31").status_code == 201

    response = criar(data_inicio="2026-06-01", data_fim="2027-05-31")

    assert response.status_code == 409
    assert response.json()["detail"] == (
        "O programa já tem um orçamento nesse período. "
        "Um novo orçamento só pode começar depois do fim do atual."
    )


def test_comecar_no_ultimo_dia_do_anterior_tambem_cruza():
    criar(data_inicio="2026-01-01", data_fim="2026-12-31")

    assert criar(data_inicio="2026-12-31", data_fim="2027-12-30").status_code == 409


def test_novo_orcamento_depois_do_fim_201():
    criar(data_inicio="2026-01-01", data_fim="2026-12-31")

    assert criar(data_inicio="2027-01-01", data_fim="2027-12-31").status_code == 201


def test_outro_programa_pode_ter_o_mesmo_periodo():
    registrar_projeto("Projeto 2").id = "projeto-2"
    criar()

    assert criar(projeto_id="projeto-2").status_code == 201


def test_editar_para_sobrepor_409():
    criar(data_inicio="2026-01-01", data_fim="2026-12-31")
    segundo = criar(data_inicio="2027-01-01", data_fim="2027-12-31").json()["id"]

    response = client.patch(
        f"/orcamentos/{segundo}", json={"data_inicio": "2026-12-31"}, headers=LEITURA_ORCAMENTO
    )

    assert response.status_code == 409
    assert client.get(f"/orcamentos/{segundo}", headers=LEITURA_ORCAMENTO).json()["data_inicio"] == "2027-01-01"


def test_editar_o_proprio_periodo_nao_conta_como_sobreposicao():
    unico = criar(data_inicio="2026-01-01", data_fim="2026-12-31").json()["id"]

    response = client.patch(
        f"/orcamentos/{unico}", json={"data_fim": "2027-03-31"}, headers=LEITURA_ORCAMENTO
    )

    assert response.status_code == 200
    assert response.json()["data_fim"] == "2027-03-31"


def test_aviso_80_e_100_so_no_total():
    _orcamentos.append(
        orcamento_de_teste(lancamentos=[Lancamento(valor=800, status=StatusLancamento.APROVADO)])
    )
    nivel = lambda: client.get("/orcamentos/orcamento-1", headers=LEITURA_ORCAMENTO).json()
    assert nivel()["nivel_alerta"] == "atencao"
    assert "categorias" not in nivel()

    _orcamentos[0].lancamentos.append(Lancamento(valor=200, status=StatusLancamento.APROVADO))
    _orcamentos[0].saldo_atual = 0

    assert nivel()["nivel_alerta"] == "estourado"


@pytest.mark.parametrize(
    "a, b, cruza",
    [
        ((date(2026, 1, 1), date(2026, 12, 31)), (date(2026, 12, 31), date(2027, 6, 30)), True),
        ((date(2026, 1, 1), date(2026, 12, 31)), (date(2027, 1, 1), date(2027, 6, 30)), False),
        ((date(2026, 1, 1), date(2026, 12, 31)), (date(2026, 3, 1), date(2026, 3, 31)), True),
        ((date(2027, 1, 1), date(2027, 6, 30)), (date(2026, 1, 1), date(2026, 12, 31)), False),
    ],
)
def test_vigencias_se_cruzam_e_inclusivo(a, b, cruza):
    assert vigencias_se_cruzam(*a, *b) is cruza
