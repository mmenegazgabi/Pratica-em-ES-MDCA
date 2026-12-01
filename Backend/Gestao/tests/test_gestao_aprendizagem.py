"""Aprendizagem profissional: contratos, empresas parceiras e jornadas (T-69 · US-09).

Cadastro e edição do contrato, empresa reaproveitada, registro de horas, painel, lista,
acesso por papel, trilha de auditoria e o aviso de término. Os critérios do card (campos
obrigatórios, cálculo das horas e o limite dos 60 dias) estão também, um a um, em
``test_gestao_us09_criterios.py`` (T-71).
"""

from datetime import date, timedelta

import pytest
import sqlalchemy as sa

HOJE = date.today()
INICIO = HOJE - timedelta(days=120)
BASE = "/gestao/aprendizagem"
CONTRATOS = f"{BASE}/contratos"


@pytest.fixture
def programa(banco):
    """Semear (p-1) e Aprendiz (p-2), com Beatriz e Lucas em p-2 e Lara em p-1.

    - ana: coordenação    - dora: direção    - admin: administração
    - patricia: assistente social em p-2    - marta: assistente social em p-1
    - jessica: educadora em p-2    - rafael: psicólogo em p-2
    """
    with banco.begin() as c:
        c.execute(sa.text("INSERT INTO projetos (id, nome) VALUES ('p-1', 'Semear'), ('p-2', 'Aprendiz')"))
        c.execute(
            sa.text("INSERT INTO usuarios (id, nome) VALUES (:id, :nome)"),
            [
                {"id": u, "nome": n}
                for u, n in [
                    ("ana", "Ana Martins"), ("dora", "Dora Prates"), ("admin", "Administração"),
                    ("patricia", "Patrícia Souza"), ("marta", "Marta Reis"), ("jessica", "Jéssica Almeida"),
                    ("rafael", "Rafael Nunes"),
                ]
            ],
        )
        c.execute(
            sa.text(
                "INSERT INTO usuarios_papeis (usuario_id, papel_id) VALUES "
                "('ana', 'coordenacao'), ('dora', 'direcao'), ('admin', 'administracao')"
            )
        )
        c.execute(
            sa.text(
                "INSERT INTO vinculos_equipe (id, usuario_id, programa_id, papel_id, data_entrada) "
                "VALUES (:id, :u, :p, :papel, :inicio)"
            ),
            [
                {"id": "v1", "u": "patricia", "p": "p-2", "papel": "assistente_social", "inicio": INICIO},
                {"id": "v2", "u": "marta", "p": "p-1", "papel": "assistente_social", "inicio": INICIO},
                {"id": "v3", "u": "jessica", "p": "p-2", "papel": "educador", "inicio": INICIO},
                {"id": "v4", "u": "rafael", "p": "p-2", "papel": "psicologo", "inicio": INICIO},
            ],
        )
        c.execute(sa.text("INSERT INTO nucleos_familiares (id, nome) VALUES ('f-1', 'Lima'), ('f-2', 'Oliveira')"))
        c.execute(
            sa.text(
                "INSERT INTO pessoas (id, nome, nome_normalizado, data_nascimento, nucleo_familiar_id, programa_id) "
                "VALUES (:id, :nome, lower(:nome), '2009-09-20', :f, :p)"
            ),
            [
                {"id": "pe-bia", "nome": "Beatriz Lima", "f": "f-1", "p": "p-2"},
                {"id": "pe-lucas", "nome": "Lucas Almeida", "f": "f-1", "p": "p-2"},
                {"id": "pe-lara", "nome": "Lara Oliveira", "f": "f-2", "p": "p-1"},
            ],
        )
    return banco


def como(cabecalhos, usuario="ana"):
    return {**cabecalhos, "X-Usuario-Id": usuario}


def contrato(**campos):
    corpo = {
        "pessoa_id": "pe-bia",
        "empresa": "Cooperativa Amanhã",
        "supervisor": "Paulo Ribeiro",
        "funcao": "Aprendiz de atendimento",
        "inicio": INICIO.isoformat(),
        "fim": (INICIO + timedelta(days=365)).isoformat(),
        "horas_semanais": 20,
        "horas_teoricas_previstas": 400,
        "horas_praticas_previstas": 800,
    }
    corpo.update(campos)
    return corpo


def cadastrar(cliente, cabecalhos, usuario="ana", **campos):
    resposta = cliente.post(CONTRATOS, json=contrato(**campos), headers=como(cabecalhos, usuario))
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def jornada(cliente, cabecalhos, contrato_id, usuario="ana", **campos):
    corpo = {"data": (HOJE - timedelta(days=1)).isoformat(), "horas_teoricas": 4, "horas_praticas": 0, **campos}
    return cliente.post(f"{CONTRATOS}/{contrato_id}/jornadas", json=corpo, headers=como(cabecalhos, usuario))


def eventos(banco, acao):
    with banco.connect() as c:
        return c.execute(
            sa.text("SELECT usuario_id, alvo_tipo, alvo_id, descricao, detalhes FROM log_auditoria WHERE acao = :a ORDER BY ocorrido_em"),
            {"a": acao},
        ).all()


# --- Cadastro ------------------------------------------------------------------


def test_cadastro_guarda_o_contrato_no_programa_da_pessoa_com_o_painel_zerado(cliente, cabecalhos, programa):
    c = cadastrar(cliente, cabecalhos)

    assert (c["programa_id"], c["pessoa"], c["empresa"], c["supervisor"], c["funcao"]) == (
        "p-2", "Beatriz Lima", "Cooperativa Amanhã", "Paulo Ribeiro", "Aprendiz de atendimento",
    )
    assert (c["inicio"], c["horas_semanais"]) == (INICIO.isoformat(), 20)
    assert c["teoricas"] == {"previstas": 400, "realizadas": 0.0, "pendentes": 400.0}
    assert c["praticas"] == {"previstas": 800, "realizadas": 0.0, "pendentes": 800.0}
    assert (c["situacao"], c["situacao_nome"], c["dias_para_terminar"], c["aviso_de_termino"]) == ("vigente", "Vigente", 245, False)
    assert c["jornadas"] == []


def test_empresa_e_reaproveitada_pelo_nome(cliente, cabecalhos, programa):
    a = cadastrar(cliente, cabecalhos)
    b = cadastrar(cliente, cabecalhos, pessoa_id="pe-lucas", empresa="  cooperativa AMANHÃ ")
    outra = cadastrar(cliente, cabecalhos, pessoa_id="pe-lucas", empresa="Empresa Horizonte")

    assert a["empresa_id"] == b["empresa_id"] != outra["empresa_id"]
    assert b["empresa"] == "Cooperativa Amanhã"
    empresas = cliente.get(f"{BASE}/empresas", headers=como(cabecalhos)).json()
    assert [e["nome"] for e in empresas] == ["Cooperativa Amanhã", "Empresa Horizonte"]


@pytest.mark.parametrize(
    "campos, codigo",
    [
        ({"fim": INICIO.isoformat()}, "vigencia_invalida"),
        ({"fim": (INICIO - timedelta(days=1)).isoformat()}, "vigencia_invalida"),
        ({"horas_semanais": 0}, "horas_invalidas"),
        ({"horas_praticas_previstas": -10}, "horas_invalidas"),
    ],
    ids=["fim-igual-ao-inicio", "fim-antes-do-inicio", "sem-carga-horaria", "horas-negativas"],
)
def test_contrato_incoerente_responde_400(cliente, cabecalhos, programa, campos, codigo):
    resposta = cliente.post(CONTRATOS, json=contrato(**campos), headers=como(cabecalhos))

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["codigo"] == codigo


def test_pessoa_inexistente_responde_404(cliente, cabecalhos, programa):
    assert cliente.post(CONTRATOS, json=contrato(pessoa_id="pe-x"), headers=como(cabecalhos)).status_code == 404


# --- Edição --------------------------------------------------------------------


def test_edicao_troca_os_dados_e_mantem_pessoa_e_horas(cliente, cabecalhos, programa):
    c = cadastrar(cliente, cabecalhos)
    assert jornada(cliente, cabecalhos, c["id"]).status_code == 201
    novo = {k: v for k, v in contrato(empresa="Empresa Horizonte", supervisor="Clara Mendes", horas_semanais=30).items() if k != "pessoa_id"}

    resposta = cliente.patch(f"{CONTRATOS}/{c['id']}", json=novo, headers=como(cabecalhos))

    assert resposta.status_code == 200, resposta.text
    editado = resposta.json()
    assert (editado["empresa"], editado["supervisor"], editado["horas_semanais"]) == ("Empresa Horizonte", "Clara Mendes", 30)
    assert (editado["pessoa_id"], editado["teoricas"]["realizadas"]) == ("pe-bia", 4.0)


def test_edicao_sem_campo_obrigatorio_responde_400(cliente, cabecalhos, programa):
    c = cadastrar(cliente, cabecalhos)
    novo = {k: v for k, v in contrato(supervisor="  ").items() if k != "pessoa_id"}

    resposta = cliente.patch(f"{CONTRATOS}/{c['id']}", json=novo, headers=como(cabecalhos))

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["campos"] == ["supervisor"]


def test_contrato_inexistente_responde_404(cliente, cabecalhos, programa):
    assert cliente.get(f"{CONTRATOS}/c-x", headers=como(cabecalhos)).status_code == 404
    assert cliente.patch(f"{CONTRATOS}/c-x", json=contrato(), headers=como(cabecalhos)).status_code == 404
    assert jornada(cliente, cabecalhos, "c-x").status_code == 404


# --- Jornadas ------------------------------------------------------------------


def test_jornada_soma_no_painel_e_aparece_no_detalhe(cliente, cabecalhos, programa):
    c = cadastrar(cliente, cabecalhos)
    ontem, anteontem = HOJE - timedelta(days=1), HOJE - timedelta(days=2)

    jornada(cliente, cabecalhos, c["id"], data=anteontem.isoformat(), horas_teoricas=4, horas_praticas=0)
    resposta = jornada(cliente, cabecalhos, c["id"], data=ontem.isoformat(), horas_teoricas=0, horas_praticas=6, observacao="Atendimento ao público.")

    assert resposta.status_code == 201, resposta.text
    painel = resposta.json()
    assert painel["praticas"] == {"previstas": 800, "realizadas": 6.0, "pendentes": 794.0}
    detalhe = cliente.get(f"{CONTRATOS}/{c['id']}", headers=como(cabecalhos)).json()
    assert [(j["data"], j["horas_teoricas"], j["horas_praticas"], j["registrado_por"]) for j in detalhe["jornadas"]] == [
        (ontem.isoformat(), 0.0, 6.0, "Ana Martins"),
        (anteontem.isoformat(), 4.0, 0.0, "Ana Martins"),
    ]
    assert detalhe["jornadas"][0]["observacao"] == "Atendimento ao público."


@pytest.mark.parametrize(
    "campos, codigo",
    [
        ({"horas_teoricas": 0, "horas_praticas": 0}, "horas_invalidas"),
        ({"horas_teoricas": 20, "horas_praticas": 6}, "horas_invalidas"),
        ({"data": (HOJE + timedelta(days=1)).isoformat()}, "data_invalida"),
        ({"data": (INICIO - timedelta(days=1)).isoformat()}, "data_invalida"),
    ],
    ids=["sem-horas", "mais-de-24-horas", "no-futuro", "antes-do-inicio"],
)
def test_jornada_invalida_responde_400(cliente, cabecalhos, programa, campos, codigo):
    c = cadastrar(cliente, cabecalhos)

    resposta = jornada(cliente, cabecalhos, c["id"], **campos)

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["codigo"] == codigo


def test_jornada_depois_do_fim_do_contrato_responde_400(cliente, cabecalhos, programa):
    c = cadastrar(cliente, cabecalhos, inicio=(HOJE - timedelta(days=200)).isoformat(), fim=(HOJE - timedelta(days=10)).isoformat())

    resposta = jornada(cliente, cabecalhos, c["id"], data=(HOJE - timedelta(days=5)).isoformat())

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["mensagem"] == "A data das horas deve estar dentro da vigência do contrato."


# --- Lista ---------------------------------------------------------------------


def test_lista_traz_o_que_termina_antes_primeiro_e_os_encerrados_por_ultimo(cliente, cabecalhos, programa):
    longe = cadastrar(cliente, cabecalhos)
    perto = cadastrar(cliente, cabecalhos, pessoa_id="pe-lucas", fim=(HOJE + timedelta(days=30)).isoformat())
    encerrado = cadastrar(cliente, cabecalhos, pessoa_id="pe-lucas", fim=(HOJE - timedelta(days=1)).isoformat())

    lista = cliente.get(CONTRATOS, headers=como(cabecalhos)).json()

    assert [c["id"] for c in lista] == [perto["id"], longe["id"], encerrado["id"]]
    assert [c["situacao"] for c in lista] == ["vigente", "vigente", "encerrado"]
    so_encerrados = cliente.get(CONTRATOS, params={"situacao": "encerrado"}, headers=como(cabecalhos)).json()
    assert [c["id"] for c in so_encerrados] == [encerrado["id"]]


def test_contrato_que_ainda_nao_comecou_fica_a_iniciar(cliente, cabecalhos, programa):
    c = cadastrar(cliente, cabecalhos, inicio=(HOJE + timedelta(days=10)).isoformat(), fim=(HOJE + timedelta(days=400)).isoformat())

    assert (c["situacao"], c["situacao_nome"]) == ("a_iniciar", "A iniciar")


def test_lista_por_pessoa(cliente, cabecalhos, programa):
    bia = cadastrar(cliente, cabecalhos)
    cadastrar(cliente, cabecalhos, pessoa_id="pe-lucas")

    lista = cliente.get(CONTRATOS, params={"pessoa_id": "pe-bia"}, headers=como(cabecalhos)).json()

    assert [c["id"] for c in lista] == [bia["id"]]


# --- Acesso por papel ------------------------------------------------------------


def test_administracao_cadastra_e_registra_horas(cliente, cabecalhos, programa):
    c = cadastrar(cliente, cabecalhos, usuario="admin")

    assert jornada(cliente, cabecalhos, c["id"], usuario="admin").status_code == 201


@pytest.mark.parametrize("usuario", ["dora", "patricia"])
def test_direcao_e_assistencia_social_consultam_sem_editar(cliente, cabecalhos, programa, usuario):
    c = cadastrar(cliente, cabecalhos)

    assert [x["id"] for x in cliente.get(CONTRATOS, headers=como(cabecalhos, usuario)).json()] == [c["id"]]
    assert cliente.get(f"{CONTRATOS}/{c['id']}", headers=como(cabecalhos, usuario)).status_code == 200
    novo = cliente.post(CONTRATOS, json=contrato(), headers=como(cabecalhos, usuario))
    horas = jornada(cliente, cabecalhos, c["id"], usuario=usuario)
    edicao = cliente.patch(f"{CONTRATOS}/{c['id']}", json=contrato(), headers=como(cabecalhos, usuario))

    assert (novo.status_code, horas.status_code, edicao.status_code) == (403, 403, 403)
    assert novo.json()["detail"] == "Seu perfil consulta a aprendizagem, mas não cadastra contratos nem registra horas."


@pytest.mark.parametrize("usuario", ["jessica", "rafael"])
def test_educador_e_psicologo_nao_acessam_a_aprendizagem(cliente, cabecalhos, programa, usuario):
    c = cadastrar(cliente, cabecalhos)

    assert cliente.get(CONTRATOS, headers=como(cabecalhos, usuario)).json() == []
    assert cliente.get(CONTRATOS, params={"programa_id": "p-2"}, headers=como(cabecalhos, usuario)).status_code == 403
    resposta = cliente.get(f"{CONTRATOS}/{c['id']}", headers=como(cabecalhos, usuario))
    assert resposta.status_code == 403
    assert resposta.json()["detail"] == "Seu perfil não acompanha a aprendizagem deste programa."
    assert cliente.get(f"{BASE}/empresas", headers=como(cabecalhos, usuario)).json() == []


def test_assistente_social_de_outro_programa_nao_acessa(cliente, cabecalhos, programa):
    c = cadastrar(cliente, cabecalhos)
    lara = cadastrar(cliente, cabecalhos, pessoa_id="pe-lara")

    assert [x["id"] for x in cliente.get(CONTRATOS, headers=como(cabecalhos, "marta")).json()] == [lara["id"]]
    assert cliente.get(f"{CONTRATOS}/{c['id']}", headers=como(cabecalhos, "marta")).status_code == 403


def test_negacao_vai_para_a_trilha_com_o_contrato_como_alvo(cliente, cabecalhos, programa):
    c = cadastrar(cliente, cabecalhos)

    jornada(cliente, cabecalhos, c["id"], usuario="jessica")

    [negado] = eventos(programa, "acesso_negado")
    assert (negado.usuario_id, negado.alvo_tipo, negado.alvo_id) == ("jessica", "contrato_aprendizagem", c["id"])
    assert negado.detalhes["operacao"] == "gerenciar_aprendizagem"


# --- Trilha de auditoria -----------------------------------------------------------


def test_cadastro_edicao_e_horas_vao_para_a_trilha_sem_nome_da_pessoa(cliente, cabecalhos, programa):
    c = cadastrar(cliente, cabecalhos)
    cliente.patch(f"{CONTRATOS}/{c['id']}", json={k: v for k, v in contrato().items() if k != "pessoa_id"}, headers=como(cabecalhos))
    jornada(cliente, cabecalhos, c["id"])

    for acao in ("contrato_aprendizagem_cadastrado", "contrato_aprendizagem_editado", "jornada_aprendizagem_registrada"):
        [evento] = eventos(programa, acao)
        assert (evento.usuario_id, evento.alvo_tipo, evento.alvo_id) == ("ana", "contrato_aprendizagem", c["id"]), acao
        assert evento.descricao == "Contrato de aprendizagem · Aprendiz"
        assert evento.detalhes == {"programa_id": "p-2"}


def test_consultas_nao_geram_evento(cliente, cabecalhos, programa):
    c = cadastrar(cliente, cabecalhos)

    cliente.get(CONTRATOS, headers=como(cabecalhos))
    cliente.get(f"{CONTRATOS}/{c['id']}", headers=como(cabecalhos))

    with programa.connect() as conexao:
        acoes = conexao.execute(sa.text("SELECT acao FROM log_auditoria")).scalars().all()
    assert acoes == ["contrato_aprendizagem_cadastrado"]


def test_acoes_da_aprendizagem_tem_rotulo_na_tela_de_auditoria():
    from Financeiro.auditoria import rotulo

    for acao in ("contrato_aprendizagem_cadastrado", "contrato_aprendizagem_editado", "jornada_aprendizagem_registrada"):
        assert rotulo(acao, "gestao") != acao


# --- Aviso de término ----------------------------------------------------------------


def test_aviso_de_termino_vai_para_coordenacao_e_administracao(cliente, cabecalhos, programa):
    perto = cadastrar(cliente, cabecalhos, fim=(HOJE + timedelta(days=30)).isoformat())
    cadastrar(cliente, cabecalhos, pessoa_id="pe-lucas")

    for usuario in ("ana", "admin"):
        assert [c["id"] for c in cliente.get(f"{BASE}/avisos", headers=como(cabecalhos, usuario)).json()] == [perto["id"]], usuario
    for usuario in ("dora", "patricia", "jessica"):
        assert cliente.get(f"{BASE}/avisos", headers=como(cabecalhos, usuario)).json() == [], usuario
