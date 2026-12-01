"""Critérios da US-09: campos obrigatórios do contrato e aviso de 60 dias (T-71).

Cada seção é um critério do card:

1. o contrato sem campo obrigatório falha (e nada fica gravado);
2. o cálculo das horas previstas, realizadas e pendentes confere;
3. o contrato a 61 dias do fim não gera aviso; a 60 dias, gera.

Tudo passa pela API, como no uso real: a coordenação cadastra o contrato e registra as
horas (T-69). Contra o banco de teste (TEST_DATABASE_URL).
"""

from datetime import date, timedelta

import pytest
import sqlalchemy as sa

HOJE = date.today()
INICIO = HOJE - timedelta(days=200)
CONTRATOS = "/gestao/aprendizagem/contratos"
AVISOS = "/gestao/aprendizagem/avisos"


@pytest.fixture
def programa(banco):
    """Aprendiz (p-2) com Beatriz; Ana é a coordenação."""
    with banco.begin() as c:
        c.execute(sa.text("INSERT INTO projetos (id, nome) VALUES ('p-2', 'Aprendiz')"))
        c.execute(sa.text("INSERT INTO usuarios (id, nome) VALUES ('ana', 'Ana Martins')"))
        c.execute(sa.text("INSERT INTO usuarios_papeis (usuario_id, papel_id) VALUES ('ana', 'coordenacao')"))
        c.execute(sa.text("INSERT INTO nucleos_familiares (id, nome) VALUES ('f-1', 'Lima')"))
        c.execute(
            sa.text(
                "INSERT INTO pessoas (id, nome, nome_normalizado, data_nascimento, nucleo_familiar_id, programa_id) "
                "VALUES ('pe-bia', 'Beatriz Lima', 'beatriz lima', '2009-09-20', 'f-1', 'p-2')"
            )
        )
    return banco


@pytest.fixture
def ana(cabecalhos):
    return {**cabecalhos, "X-Usuario-Id": "ana"}


def contrato(**campos):
    corpo = {
        "pessoa_id": "pe-bia",
        "empresa": "Cooperativa Amanhã",
        "supervisor": "Paulo Ribeiro",
        "funcao": "Aprendiz de atendimento",
        "inicio": INICIO.isoformat(),
        "fim": (HOJE + timedelta(days=200)).isoformat(),
        "horas_semanais": 20,
        "horas_teoricas_previstas": 400,
        "horas_praticas_previstas": 800,
    }
    corpo.update(campos)
    return corpo


def cadastrar(cliente, ana, **campos):
    resposta = cliente.post(CONTRATOS, json=contrato(**campos), headers=ana)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def contar(banco, tabela):
    with banco.connect() as c:
        return c.execute(sa.text(f"SELECT count(*) FROM {tabela}")).scalar_one()


# --- 1. Contrato sem campo obrigatório (deve falhar) ------------------------------------


@pytest.mark.parametrize(
    "campo, nome",
    [
        ("inicio", "início da vigência"),
        ("fim", "fim da vigência"),
        ("funcao", "função"),
        ("horas_semanais", "carga horária semanal"),
        ("empresa", "empresa"),
        ("supervisor", "supervisor"),
    ],
)
@pytest.mark.parametrize("valor", [None, "ausente"], ids=["nulo", "ausente"])
def test_contrato_sem_campo_obrigatorio_falha(cliente, ana, programa, campo, nome, valor):
    """Vigência, função, carga horária, empresa e supervisor são os obrigatórios do card."""
    corpo = contrato()
    if valor == "ausente":
        del corpo[campo]
    else:
        corpo[campo] = None

    resposta = cliente.post(CONTRATOS, json=corpo, headers=ana)

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["codigo"] == "campos_obrigatorios"
    assert resposta.json()["detail"]["campos"] == [nome]
    assert contar(programa, "contratos_aprendizagem") == 0
    assert contar(programa, "empresas_parceiras") == 0


@pytest.mark.parametrize("campo", ["empresa", "supervisor", "funcao"])
def test_texto_so_com_espacos_conta_como_vazio(cliente, ana, programa, campo):
    resposta = cliente.post(CONTRATOS, json=contrato(**{campo: "   "}), headers=ana)

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["codigo"] == "campos_obrigatorios"


def test_contrato_vazio_lista_todos_os_campos_que_faltam(cliente, ana, programa):
    resposta = cliente.post(CONTRATOS, json={"pessoa_id": "pe-bia"}, headers=ana)

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["campos"] == [
        "empresa", "supervisor", "função", "início da vigência", "fim da vigência",
        "carga horária semanal", "horas teóricas previstas", "horas práticas previstas",
    ]
    assert resposta.json()["detail"]["mensagem"].startswith("Contrato sem empresa, supervisor, função")


def test_contrato_completo_e_aceito(cliente, ana, programa):
    c = cadastrar(cliente, ana)

    assert (c["empresa"], c["supervisor"], c["funcao"], c["horas_semanais"]) == (
        "Cooperativa Amanhã", "Paulo Ribeiro", "Aprendiz de atendimento", 20,
    )
    assert contar(programa, "contratos_aprendizagem") == 1


# --- 2. Cálculo das horas previstas, realizadas e pendentes ------------------------------


def registrar(cliente, ana, contrato_id, dias_atras, teoricas, praticas):
    corpo = {"data": (HOJE - timedelta(days=dias_atras)).isoformat(), "horas_teoricas": teoricas, "horas_praticas": praticas}
    resposta = cliente.post(f"{CONTRATOS}/{contrato_id}/jornadas", json=corpo, headers=ana)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def test_painel_soma_as_jornadas_e_calcula_o_que_falta(cliente, ana, programa):
    c = cadastrar(cliente, ana)

    registrar(cliente, ana, c["id"], 10, 4, 0)
    registrar(cliente, ana, c["id"], 9, 3.5, 6)
    painel = registrar(cliente, ana, c["id"], 8, 0, 6)

    assert painel["teoricas"] == {"previstas": 400, "realizadas": 7.5, "pendentes": 392.5}
    assert painel["praticas"] == {"previstas": 800, "realizadas": 12.0, "pendentes": 788.0}
    # A lista traz o mesmo painel.
    [na_lista] = cliente.get(CONTRATOS, headers=ana).json()
    assert (na_lista["teoricas"], na_lista["praticas"]) == (painel["teoricas"], painel["praticas"])


def test_sem_jornada_tudo_esta_pendente(cliente, ana, programa):
    c = cadastrar(cliente, ana)

    assert c["teoricas"] == {"previstas": 400, "realizadas": 0.0, "pendentes": 400.0}
    assert c["praticas"] == {"previstas": 800, "realizadas": 0.0, "pendentes": 800.0}


def test_realizado_acima_do_previsto_deixa_pendente_em_zero(cliente, ana, programa):
    c = cadastrar(cliente, ana, horas_teoricas_previstas=10, horas_praticas_previstas=8)

    registrar(cliente, ana, c["id"], 3, 8, 8)
    painel = registrar(cliente, ana, c["id"], 2, 4, 0)

    assert painel["teoricas"] == {"previstas": 10, "realizadas": 12.0, "pendentes": 0.0}
    assert painel["praticas"] == {"previstas": 8, "realizadas": 8.0, "pendentes": 0.0}


def test_editar_o_previsto_recalcula_o_pendente(cliente, ana, programa):
    c = cadastrar(cliente, ana)
    registrar(cliente, ana, c["id"], 5, 8, 0)
    edicao = {k: v for k, v in contrato(horas_teoricas_previstas=100).items() if k != "pessoa_id"}

    resposta = cliente.patch(f"{CONTRATOS}/{c['id']}", json=edicao, headers=ana)

    assert resposta.json()["teoricas"] == {"previstas": 100, "realizadas": 8.0, "pendentes": 92.0}


# --- 3. Contrato a 61 dias (sem aviso) e a 60 dias (com aviso) -----------------------------


@pytest.mark.parametrize(
    "dias, aviso",
    [(61, False), (60, True), (1, True), (0, True), (-1, False)],
    ids=["61-dias", "60-dias", "amanha", "ultimo-dia", "ja-encerrado"],
)
def test_aviso_de_termino_comeca_a_60_dias_e_vai_ate_o_ultimo_dia(cliente, ana, programa, dias, aviso):
    c = cadastrar(cliente, ana, fim=(HOJE + timedelta(days=dias)).isoformat())

    avisos = [x["id"] for x in cliente.get(AVISOS, headers=ana).json()]

    assert (c["dias_para_terminar"], c["aviso_de_termino"]) == (dias, aviso)
    assert avisos == ([c["id"]] if aviso else [])
