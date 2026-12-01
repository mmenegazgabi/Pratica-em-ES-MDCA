"""Importação de cadastros com conferência e pendências (US-14, T-84).

Carga em lote dos cadastros ativos (CSV) para a migração inicial:

- **Arquivo:** CSV com as colunas ``nome``, ``nascimento``, ``responsavel``, ``familia`` e
  ``programa`` (separadas por vírgula ou ponto e vírgula; com ou sem acento no cabeçalho).
  A data vem como AAAA-MM-DD ou DD/MM/AAAA; o programa, pelo nome, pelo identificador ou
  pelo id.
- **Prévia:** cada linha é avaliada antes de gravar qualquer coisa.
- **Resultado de cada linha:**
  - *não importado*: sem nome, sem nascimento válido (o cadastro exige a data, e a
    duplicidade é conferida por ela), programa inexistente ou repetida no arquivo;
  - *já cadastrado*: a mesma pessoa (nome e nascimento) já existe; reimportar o mesmo
    arquivo não duplica ninguém;
  - *importado com pendência*: falta a família ou, para menor de idade, o responsável
    legal. O cadastro entra com a situação ``pendente`` e a pendência na observação, sem
    bloquear as outras linhas;
  - *importado*: completo.
- **Família:** linhas do mesmo arquivo com a mesma família ficam no mesmo núcleo familiar.
- **Conferência:** os totais batem com a origem (cada linha tem um resultado só) e uma
  amostra dos cadastros criados é lida de novo do banco e comparada com a linha de
  origem. As divergências ficam registradas com a carga.

As funções não fazem commit: a rota decide quando a operação termina.
"""

import csv
import io
import unicodedata
import uuid
from dataclasses import dataclass, field, replace
from datetime import date, datetime
from typing import Dict, List, Optional, Tuple

import sqlalchemy as sa
from sqlalchemy.engine import Connection

from Gestao.erros import DadosInvalidos, NaoEncontrado
from Gestao.pessoas import MAIORIDADE, NovoResponsavel, _vincular_responsaveis, idade, normalizar_nome

COLUNAS = ("nome", "nascimento", "responsavel", "familia", "programa")
LIMITE_DE_LINHAS = 5000
TAMANHO_DA_AMOSTRA = 10

IMPORTADO = "importado"
IMPORTADO_COM_PENDENCIA = "importado_com_pendencia"
NAO_IMPORTADO = "nao_importado"
JA_CADASTRADO = "ja_cadastrado"
RESULTADOS = {
    IMPORTADO: "Importado",
    IMPORTADO_COM_PENDENCIA: "Importado com pendência",
    NAO_IMPORTADO: "Não importado",
    JA_CADASTRADO: "Já cadastrado",
}

IMPORTACAO_NAO_ENCONTRADA = "Importação não encontrada."


# --- Modelos -------------------------------------------------------------------


@dataclass(frozen=True)
class LinhaAvaliada:
    linha: int
    nome: Optional[str]
    nascimento: Optional[str]
    responsavel: Optional[str]
    familia: Optional[str]
    programa: Optional[str]
    resultado: str
    motivo: Optional[str] = None
    programa_id: Optional[str] = None
    data_nascimento: Optional[date] = None
    pessoa_id: Optional[str] = None
    conferencia: Optional[str] = None

    @property
    def resultado_nome(self) -> str:
        return RESULTADOS.get(self.resultado, self.resultado)


@dataclass(frozen=True)
class Totais:
    total_linhas: int = 0
    importados: int = 0
    com_pendencia: int = 0
    nao_importados: int = 0
    ja_cadastrados: int = 0


@dataclass(frozen=True)
class Previa:
    colunas: List[str]
    totais: Totais
    linhas: List[LinhaAvaliada]


@dataclass(frozen=True)
class Importacao:
    id: str
    nome_arquivo: str
    usuario_id: str
    usuario: str
    criado_em: datetime
    totais: Totais
    amostra_conferida: int
    amostra_divergente: int
    linhas: Optional[List[LinhaAvaliada]] = None
    divergencias: Optional[List[LinhaAvaliada]] = field(default=None)


# --- Leitura do arquivo ------------------------------------------------------------


def _chave(texto: str) -> str:
    """Cabeçalho comparável: sem acento, minúsculo e sem espaços nas pontas."""
    sem_acento = unicodedata.normalize("NFD", texto or "")
    return "".join(c for c in sem_acento if unicodedata.category(c) != "Mn").strip().lower()


def ler_csv(conteudo: str) -> List[Dict[str, str]]:
    """Linhas do CSV como dicionários (com o número da linha no arquivo em ``_linha``)."""
    conteudo = (conteudo or "").lstrip("﻿")
    if not conteudo.strip():
        raise DadosInvalidos("O arquivo está vazio.", codigo="arquivo_vazio")
    primeira = conteudo.splitlines()[0]
    separador = ";" if primeira.count(";") > primeira.count(",") else ","
    leitor = csv.reader(io.StringIO(conteudo), delimiter=separador)
    cabecalho = [_chave(c) for c in next(leitor)]
    faltando = [c for c in COLUNAS if c not in cabecalho]
    if faltando:
        raise DadosInvalidos(
            f"Colunas esperadas: {', '.join(COLUNAS)}. Faltam: {', '.join(faltando)}.",
            codigo="colunas_ausentes",
            dados={"faltando": faltando},
        )
    linhas = []
    for numero, valores in enumerate(leitor, start=2):
        if not any((v or "").strip() for v in valores):
            continue
        linha = {c: (valores[i].strip() if i < len(valores) else "") for i, c in enumerate(cabecalho)}
        linha["_linha"] = numero
        linhas.append(linha)
    if not linhas:
        raise DadosInvalidos("O arquivo não tem linhas de cadastro.", codigo="sem_linhas")
    if len(linhas) > LIMITE_DE_LINHAS:
        raise DadosInvalidos(
            f"Divida o arquivo: são aceitas até {LIMITE_DE_LINHAS} linhas por carga.", codigo="arquivo_grande"
        )
    return linhas


def _data(texto: str) -> Optional[date]:
    for formato in ("%Y-%m-%d", "%d/%m/%Y"):
        try:
            return datetime.strptime(texto.strip(), formato).date()
        except (ValueError, AttributeError):
            continue
    return None


def _programas(conexao: Connection) -> Dict[str, str]:
    """Id do programa pelo id, pelo nome ou pelo identificador (sem acento nem maiúsculas)."""
    mapa: Dict[str, str] = {}
    for p in conexao.execute(sa.text("SELECT id, nome, identificador FROM projetos")):
        for chave in (p.id, p.nome, p.identificador):
            if chave:
                mapa.setdefault(_chave(chave), p.id)
    return mapa


# --- Avaliação ---------------------------------------------------------------------


def _ja_cadastrados(conexao: Connection, chaves: List[Tuple[str, date]]) -> set:
    if not chaves:
        return set()
    nomes = sorted({n for n, _ in chaves})
    existentes = conexao.execute(
        sa.text("SELECT nome_normalizado, data_nascimento FROM pessoas WHERE nome_normalizado IN :nomes").bindparams(
            sa.bindparam("nomes", expanding=True)
        ),
        {"nomes": nomes},
    )
    return {(n, d) for n, d in existentes}


def avaliar(conexao: Connection, linhas: List[Dict[str, str]], hoje: date) -> List[LinhaAvaliada]:
    """O resultado de cada linha, sem gravar nada."""
    programas = _programas(conexao)
    datas = {l["_linha"]: _data(l.get("nascimento", "")) for l in linhas}
    chaves = [(normalizar_nome(l.get("nome", "")), datas[l["_linha"]]) for l in linhas if datas[l["_linha"]]]
    existentes = _ja_cadastrados(conexao, [c for c in chaves if c[0]])
    vistas: Dict[Tuple[str, date], int] = {}
    avaliadas = []
    for l in linhas:
        origem = {c: (l.get(c) or None) for c in COLUNAS}
        nascimento = datas[l["_linha"]]
        programa_id = programas.get(_chave(origem["programa"] or ""))
        nome = normalizar_nome(origem["nome"] or "")
        motivo, resultado = None, None
        if not nome:
            resultado, motivo = NAO_IMPORTADO, "Nome ausente"
        elif nascimento is None:
            resultado, motivo = NAO_IMPORTADO, "Nascimento ausente ou inválido"
        elif nascimento > hoje:
            resultado, motivo = NAO_IMPORTADO, "Nascimento no futuro"
        elif programa_id is None:
            resultado, motivo = NAO_IMPORTADO, "Programa não encontrado"
        elif (nome, nascimento) in existentes:
            resultado, motivo = JA_CADASTRADO, "Já cadastrado"
        elif (nome, nascimento) in vistas:
            resultado, motivo = NAO_IMPORTADO, f"Repetido no arquivo (linha {vistas[(nome, nascimento)]})"
        else:
            vistas[(nome, nascimento)] = l["_linha"]
            pendencias = []
            if not origem["familia"]:
                pendencias.append("Família não informada")
            if not origem["responsavel"] and idade(nascimento, hoje) < MAIORIDADE:
                pendencias.append("Responsável legal ausente")
            resultado = IMPORTADO_COM_PENDENCIA if pendencias else IMPORTADO
            motivo = " · ".join(pendencias) or None
        avaliadas.append(
            LinhaAvaliada(
                linha=l["_linha"],
                **origem,
                resultado=resultado,
                motivo=motivo,
                programa_id=programa_id,
                data_nascimento=nascimento,
            )
        )
    return avaliadas


def _totais(linhas: List[LinhaAvaliada]) -> Totais:
    conta = lambda r: sum(1 for l in linhas if l.resultado == r)  # noqa: E731
    return Totais(
        total_linhas=len(linhas),
        importados=conta(IMPORTADO),
        com_pendencia=conta(IMPORTADO_COM_PENDENCIA),
        nao_importados=conta(NAO_IMPORTADO),
        ja_cadastrados=conta(JA_CADASTRADO),
    )


def previa(conexao: Connection, conteudo: str, *, hoje: Optional[date] = None) -> Previa:
    """Conferência antes da carga: o que aconteceria com cada linha. Nada é gravado."""
    linhas = ler_csv(conteudo)
    avaliadas = avaliar(conexao, linhas, hoje or date.today())
    return Previa(colunas=list(COLUNAS), totais=_totais(avaliadas), linhas=avaliadas)


# --- Carga -------------------------------------------------------------------------


def _criar_pessoa(conexao: Connection, l: LinhaAvaliada, nucleo_id: str, usuario_id: str) -> str:
    pessoa_id = str(uuid.uuid4())
    pendente = l.resultado == IMPORTADO_COM_PENDENCIA
    observacao = "Cadastro importado." + (f" Pendência: {l.motivo}." if pendente else "")
    conexao.execute(
        sa.text(
            """
            INSERT INTO pessoas (id, nome, nome_normalizado, data_nascimento, nucleo_familiar_id,
                                 programa_id, observacao, situacao, criado_por)
            VALUES (:id, :nome, :normalizado, :nascimento, :nucleo, :programa, :observacao, :situacao, :usuario)
            """
        ),
        {
            "id": pessoa_id,
            "nome": " ".join(l.nome.split()),
            "normalizado": normalizar_nome(l.nome),
            "nascimento": l.data_nascimento,
            "nucleo": nucleo_id,
            "programa": l.programa_id,
            "observacao": observacao,
            "situacao": "pendente" if pendente else "ativo",
            "usuario": usuario_id,
        },
    )
    if l.responsavel:
        _vincular_responsaveis(conexao, pessoa_id, [NovoResponsavel(nome=l.responsavel, responsavel_legal=True)])
    return pessoa_id


def _amostra(indices: List[int], tamanho: int = TAMANHO_DA_AMOSTRA) -> List[int]:
    """Até ``tamanho`` posições espalhadas pela carga (a primeira e a última sempre entram)."""
    if len(indices) <= tamanho:
        return indices
    passo = (len(indices) - 1) / (tamanho - 1)
    return sorted({indices[round(i * passo)] for i in range(tamanho)})


def _conferir(conexao: Connection, l: LinhaAvaliada) -> str:
    """Lê o cadastro criado e compara com a linha de origem (nome, nascimento e programa)."""
    criado = conexao.execute(
        sa.text("SELECT nome, data_nascimento, programa_id FROM pessoas WHERE id = :id"), {"id": l.pessoa_id}
    ).one_or_none()
    confere = (
        criado is not None
        and normalizar_nome(criado.nome) == normalizar_nome(l.nome)
        and criado.data_nascimento == l.data_nascimento
        and criado.programa_id == l.programa_id
    )
    return "confere" if confere else "divergente"


def importar(
    conexao: Connection, nome_arquivo: str, conteudo: str, *, usuario_id: str, hoje: Optional[date] = None
) -> Importacao:
    """Grava os cadastros importáveis, a carga e o resultado de cada linha, e confere a amostra."""
    hoje = hoje or date.today()
    avaliadas = avaliar(conexao, ler_csv(conteudo), hoje)
    nucleos: Dict[str, str] = {}
    resultado: List[LinhaAvaliada] = []
    for l in avaliadas:
        if l.resultado not in (IMPORTADO, IMPORTADO_COM_PENDENCIA):
            resultado.append(l)
            continue
        familia = (l.familia or "").strip()
        chave = _chave(familia) if familia else None
        if chave is None or chave not in nucleos:
            nucleo_id = str(uuid.uuid4())
            conexao.execute(
                sa.text("INSERT INTO nucleos_familiares (id, nome) VALUES (:id, :nome)"),
                # Sem família na origem, o núcleo leva o nome da pessoa até a equipe conferir.
                {"id": nucleo_id, "nome": familia or " ".join(l.nome.split())},
            )
            if chave is not None:
                nucleos[chave] = nucleo_id
        else:
            nucleo_id = nucleos[chave]
        resultado.append(replace(l, pessoa_id=_criar_pessoa(conexao, l, nucleo_id, usuario_id)))

    criadas = [i for i, l in enumerate(resultado) if l.pessoa_id]
    for i in _amostra(criadas):
        resultado[i] = replace(resultado[i], conferencia=_conferir(conexao, resultado[i]))
    conferidas = [l for l in resultado if l.conferencia]

    importacao_id = str(uuid.uuid4())
    totais = _totais(resultado)
    conexao.execute(
        sa.text(
            """
            INSERT INTO importacoes (id, nome_arquivo, usuario_id, total_linhas, importados, com_pendencia,
                                     nao_importados, ja_cadastrados, amostra_conferida, amostra_divergente)
            VALUES (:id, :arquivo, :usuario, :total, :importados, :pendencia, :nao, :ja, :conferida, :divergente)
            """
        ),
        {
            "id": importacao_id,
            "arquivo": (nome_arquivo or "cadastros.csv").strip()[:300],
            "usuario": usuario_id,
            "total": totais.total_linhas,
            "importados": totais.importados,
            "pendencia": totais.com_pendencia,
            "nao": totais.nao_importados,
            "ja": totais.ja_cadastrados,
            "conferida": len(conferidas),
            "divergente": sum(1 for l in conferidas if l.conferencia == "divergente"),
        },
    )
    conexao.execute(
        sa.text(
            """
            INSERT INTO importacoes_linhas (id, importacao_id, linha, nome, nascimento, responsavel, familia,
                                            programa, resultado, motivo, pessoa_id, conferencia)
            VALUES (:id, :importacao, :linha, :nome, :nascimento, :responsavel, :familia,
                    :programa, :resultado, :motivo, :pessoa, :conferencia)
            """
        ),
        [
            {
                "id": str(uuid.uuid4()),
                "importacao": importacao_id,
                "linha": l.linha,
                "nome": l.nome,
                "nascimento": l.nascimento,
                "responsavel": l.responsavel,
                "familia": l.familia,
                "programa": l.programa,
                "resultado": l.resultado,
                "motivo": l.motivo,
                "pessoa": l.pessoa_id,
                "conferencia": l.conferencia,
            }
            for l in resultado
        ],
    )
    return obter(conexao, importacao_id)


# --- Consultas -------------------------------------------------------------------

_SELECT = """
    SELECT i.id, i.nome_arquivo, i.usuario_id, u.nome AS usuario, i.criado_em, i.total_linhas, i.importados,
           i.com_pendencia, i.nao_importados, i.ja_cadastrados, i.amostra_conferida, i.amostra_divergente
    FROM importacoes i JOIN usuarios u ON u.id = i.usuario_id
"""


def _montar(linha) -> Importacao:
    return Importacao(
        id=linha.id,
        nome_arquivo=linha.nome_arquivo,
        usuario_id=linha.usuario_id,
        usuario=linha.usuario,
        criado_em=linha.criado_em,
        totais=Totais(
            total_linhas=linha.total_linhas,
            importados=linha.importados,
            com_pendencia=linha.com_pendencia,
            nao_importados=linha.nao_importados,
            ja_cadastrados=linha.ja_cadastrados,
        ),
        amostra_conferida=linha.amostra_conferida,
        amostra_divergente=linha.amostra_divergente,
    )


def listar(conexao: Connection) -> List[Importacao]:
    """Cargas realizadas, da mais recente para a mais antiga."""
    return [_montar(l) for l in conexao.execute(sa.text(_SELECT + " ORDER BY i.criado_em DESC, i.id"))]


def obter(conexao: Connection, importacao_id: str) -> Importacao:
    """A carga com todas as linhas e as divergências (o que não entrou completo ou não confere)."""
    linha = conexao.execute(sa.text(_SELECT + " WHERE i.id = :id"), {"id": importacao_id}).one_or_none()
    if linha is None:
        raise NaoEncontrado(IMPORTACAO_NAO_ENCONTRADA)
    linhas = [
        LinhaAvaliada(**l._mapping)
        for l in conexao.execute(
            sa.text(
                """
                SELECT linha, nome, nascimento, responsavel, familia, programa, resultado, motivo, pessoa_id, conferencia
                FROM importacoes_linhas WHERE importacao_id = :id ORDER BY linha
                """
            ),
            {"id": importacao_id},
        )
    ]
    divergencias = [l for l in linhas if l.resultado != IMPORTADO or l.conferencia == "divergente"]
    return replace(_montar(linha), linhas=linhas, divergencias=divergencias)
