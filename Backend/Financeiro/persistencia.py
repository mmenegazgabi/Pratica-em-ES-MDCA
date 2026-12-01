"""Onde o Financeiro guarda os dados: PostgreSQL ou memória.

**Com ``DATABASE_URL``** (Cloud Run, ou local com ``Backend/.env``), tudo vai para o
PostgreSQL compartilhado com a Gestão, nas tabelas das migrations do Alembic
(``Backend/Shared/migrations``):

- ``projetos`` — o cadastro canônico de programas, o mesmo da Gestão;
- ``orcamentos`` — orçamento e vigência (``orcamento_categorias`` ficou sem uso);
- ``lancamentos`` — despesas, aprovação, rejeição, reenvio e conciliação;
- ``notificacoes`` e ``rascunhos_lancamento``;
- ``extrato_itens`` — itens do extrato bancário importado e o lançamento a que cada um
  foi ligado na conciliação.

O saldo não é gravado: é recalculado dos lançamentos aprovados toda vez que o orçamento
é lido, como já acontecia em memória.

**Sem ``DATABASE_URL``** (ou com ``FINANCEIRO_ARMAZENAMENTO=memoria``), os dados ficam
em memória e somem quando a API reinicia. Serve aos testes e a quem roda local sem banco.

Como as rotas usam: recebem o repositório por ``Depends(obter_repositorio)``, alteram
os objetos de domínio (``Orcamento``, ``Lancamento``...) com as mesmas regras de antes,
mandam salvar e chamam ``repositorio.confirmar()`` antes de responder. Assim o commit
acontece antes da resposta sair; se algo der errado no meio, nada é gravado. Para
alterar um orçamento, ele é lido com ``para_alterar=True`` (``SELECT ... FOR UPDATE``):
duas aprovações ao mesmo tempo no mesmo orçamento esperam uma pela outra, mesmo com
mais de uma instância da API no Cloud Run.
"""

import itertools
import logging
import os
from collections import Counter
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Iterator, List, Optional, Tuple

from Shared import banco

if __package__:
    from .alerta_saldo import _em_centavos
    from .categorias import CATEGORIAS_EM_MEMORIA, CategoriaInvalida
    from .extrato import (
        CaixaDoExtrato,
        ItemExtrato,
        ItemJaConciliado,
        caixa_do_extrato,
        separar_repetidos,
    )
    from .notificacoes import (
        CaixaDeNotificacoes,
        Notificacao,
        NotificacaoNaoEncontrada,
        TipoNotificacao,
        caixa_de_notificacoes,
        criar_notificacao,
    )
    from .orcamento import Lancamento, Orcamento, StatusLancamento
    from .projetos import Projeto, StatusProjeto, _projetos, _trava, ordenar
    from .rascunhos import CaixaDeRascunhos, Rascunho, RascunhoNaoEncontrado, caixa_de_rascunhos
else:
    from alerta_saldo import _em_centavos
    from categorias import CATEGORIAS_EM_MEMORIA, CategoriaInvalida
    from extrato import (
        CaixaDoExtrato,
        ItemExtrato,
        ItemJaConciliado,
        caixa_do_extrato,
        separar_repetidos,
    )
    from notificacoes import (
        CaixaDeNotificacoes,
        Notificacao,
        NotificacaoNaoEncontrada,
        TipoNotificacao,
        caixa_de_notificacoes,
        criar_notificacao,
    )
    from orcamento import Lancamento, Orcamento, StatusLancamento
    from projetos import Projeto, StatusProjeto, _projetos, _trava, ordenar
    from rascunhos import CaixaDeRascunhos, Rascunho, RascunhoNaoEncontrado, caixa_de_rascunhos

logger = logging.getLogger(__name__)

VARIAVEL_ARMAZENAMENTO = "FINANCEIRO_ARMAZENAMENTO"


def usa_banco() -> bool:
    """Banco quando há ``DATABASE_URL``, a não ser que a memória seja pedida."""
    if os.getenv(VARIAVEL_ARMAZENAMENTO, "").strip().lower() == "memoria":
        return False
    return bool(os.getenv("DATABASE_URL", "").strip())


# --- Memória ------------------------------------------------------------------

# Orçamentos em memória. ``routers/orcamentos.py`` reexporta esta lista como
# ``_orcamentos``, que os testes preenchem e esvaziam diretamente.
ORCAMENTOS_EM_MEMORIA: List[Orcamento] = []
# Trilha de auditoria do Financeiro em memória (sem banco); no banco, log_auditoria.
AUDITORIA_EM_MEMORIA: List[Dict[str, Any]] = []
_ids_auditoria = itertools.count(1)


def _filtrar_auditoria(
    eventos,
    acao: Optional[str],
    usuario_id: Optional[str],
    desde: Optional[date],
    ate: Optional[date],
    modulos=("financeiro",),
    alvo: Optional[Tuple[str, str]] = None,
):
    for evento in eventos:
        dia = evento["ocorrido_em"].date()
        if evento.get("modulo", "financeiro") not in modulos:
            continue
        if alvo and (evento["alvo_tipo"], evento["alvo_id"]) != tuple(alvo):
            continue
        if acao and evento["acao"] != acao:
            continue
        if usuario_id and evento["usuario_id"] != usuario_id:
            continue
        if desde and dia < desde:
            continue
        if ate and dia > ate:
            continue
        yield evento


class RepositorioMemoria:
    """Os mesmos objetos de sempre, em listas do processo. Salvar não faz nada:
    as rotas alteram os próprios objetos guardados."""

    def __init__(
        self,
        projetos: List[Projeto],
        orcamentos: List[Orcamento],
        notificacoes: CaixaDeNotificacoes,
        rascunhos: CaixaDeRascunhos,
        extrato: CaixaDoExtrato,
    ) -> None:
        self._projetos = projetos
        self._orcamentos = orcamentos
        self._notificacoes = notificacoes
        self._rascunhos = rascunhos
        self._extrato = extrato

    def confirmar(self) -> None:
        pass

    # Projetos
    @contextmanager
    def cadastro_de_projetos(self) -> Iterator[None]:
        with _trava:
            yield

    @contextmanager
    def orcamentos_do_programa(self, projeto_id: str) -> Iterator[None]:
        # Sem banco não há requisições em paralelo de verdade: nada a travar.
        yield

    def listar_projetos(self) -> List[Projeto]:
        with _trava:
            return ordenar(list(self._projetos))

    def buscar_projeto(self, projeto_id: str) -> Optional[Projeto]:
        with _trava:
            return next((p for p in self._projetos if p.id == projeto_id), None)

    def inserir_projeto(self, projeto: Projeto) -> None:
        with _trava:
            self._projetos.append(projeto)

    def salvar_status_projeto(self, projeto: Projeto) -> None:
        pass

    # Orçamentos e lançamentos
    def nomes_de_usuarios(self, ids) -> Dict[str, str]:
        """Sem banco não há cadastro de contas: as telas mostram o id."""
        return {}

    def listar_orcamentos(self) -> List[Orcamento]:
        return list(self._orcamentos)

    def orcamentos_do_projeto(self, projeto_id: str) -> List[Orcamento]:
        return [o for o in self._orcamentos if o.projeto_id == projeto_id]

    def buscar_orcamento(self, orcamento_id: str, para_alterar: bool = False) -> Optional[Orcamento]:
        return next((o for o in self._orcamentos if o.id == orcamento_id), None)

    def buscar_orcamento_do_lancamento(
        self, lancamento_id: str, para_alterar: bool = False
    ) -> Optional[Orcamento]:
        return next(
            (o for o in self._orcamentos if any(l.id == lancamento_id for l in o.lancamentos)),
            None,
        )

    def inserir_orcamento(self, orcamento: Orcamento) -> None:
        self._orcamentos.append(orcamento)

    def salvar_orcamento(self, orcamento: Orcamento) -> None:
        pass

    def salvar_lancamento(self, orcamento: Orcamento, lancamento: Lancamento) -> None:
        pass

    # Notificações
    def notificar_resultado(self, lancamento: Lancamento) -> Optional[Notificacao]:
        return self._notificacoes.notificar_resultado(lancamento)

    def listar_notificacoes(self, destinatario_id: str, apenas_nao_lidas: bool = False) -> List[Notificacao]:
        return self._notificacoes.listar(destinatario_id, apenas_nao_lidas)

    def marcar_notificacao_como_lida(self, notificacao_id: str, destinatario_id: str) -> Notificacao:
        return self._notificacoes.marcar_como_lida(notificacao_id, destinatario_id)

    # Rascunhos
    def guardar_rascunho(self, rascunho: Rascunho) -> Rascunho:
        return self._rascunhos.criar(rascunho)

    def rascunhos_do_autor(self, autor_id: str) -> List[Rascunho]:
        return self._rascunhos.do_autor(autor_id)

    def retirar_rascunho(self, rascunho_id: str, autor_id: str) -> Rascunho:
        return self._rascunhos.retirar(rascunho_id, autor_id)

    # Extrato bancário
    def importar_extrato(self, novos: List[ItemExtrato]) -> Tuple[List[ItemExtrato], int]:
        return self._extrato.importar(novos)

    def listar_extrato(self, em_aberto: Optional[bool] = None) -> List[ItemExtrato]:
        return self._extrato.listar(em_aberto)

    def buscar_item_extrato(self, item_id: str, para_alterar: bool = False) -> Optional[ItemExtrato]:
        return self._extrato.buscar(item_id)

    def vincular_item_extrato(self, item_id: str, lancamento_id: str) -> None:
        self._extrato.vincular(item_id, lancamento_id)

    # Categorias

    def listar_categorias(self) -> List[str]:
        return sorted(CATEGORIAS_EM_MEMORIA)

    def incluir_categoria(self, nome: str) -> None:
        if nome.casefold() in (existente.casefold() for existente in CATEGORIAS_EM_MEMORIA):
            raise CategoriaInvalida("Essa categoria já existe.")
        CATEGORIAS_EM_MEMORIA.append(nome)

    def retirar_categoria(self, nome: str) -> None:
        if nome in CATEGORIAS_EM_MEMORIA:
            CATEGORIAS_EM_MEMORIA.remove(nome)

    # Auditoria

    def auditar(self, *, usuario_id, acao, alvo_tipo=None, alvo_id=None, descricao=None, detalhes=None) -> None:
        AUDITORIA_EM_MEMORIA.append(
            {
                "id": next(_ids_auditoria),
                "ocorrido_em": datetime.now(timezone.utc),
                "usuario_id": usuario_id,
                "usuario_nome": None,
                "modulo": "financeiro",
                "acao": acao,
                "alvo_tipo": alvo_tipo,
                "alvo_id": alvo_id,
                "descricao": descricao,
                "detalhes": detalhes,
            }
        )

    def listar_auditoria(
        self, *, modulos=("financeiro",), acao=None, usuario_id=None, desde=None, ate=None, pagina=1, tamanho=50,
        alvo: Optional[Tuple[str, str]] = None,
    ) -> Tuple[List[Dict[str, Any]], int]:
        # Sem banco só existe a trilha do Financeiro (a Gestão e o login sempre usam o banco).
        eventos = sorted(
            _filtrar_auditoria(AUDITORIA_EM_MEMORIA, acao, usuario_id, desde, ate, modulos, alvo),
            key=lambda e: (e["ocorrido_em"], e["id"]),
            reverse=True,
        )
        inicio = (pagina - 1) * tamanho
        return eventos[inicio : inicio + tamanho], len(eventos)


MEMORIA = RepositorioMemoria(
    _projetos, ORCAMENTOS_EM_MEMORIA, caixa_de_notificacoes, caixa_de_rascunhos, caixa_do_extrato
)


# --- PostgreSQL ---------------------------------------------------------------


def _utc(momento: Optional[datetime]) -> Optional[datetime]:
    if momento is None or momento.tzinfo is not None:
        return momento
    return momento.replace(tzinfo=timezone.utc)


def _chave_do_comprovante(comprovante_url: Optional[str]) -> Optional[str]:
    # A coluna guarda o caminho que a API mostra ("/comprovantes/AAAA/MM/arquivo");
    # a chave no R2 é o mesmo texto sem a barra inicial.
    if not comprovante_url:
        return None
    return comprovante_url[1:] if comprovante_url.startswith("/") else comprovante_url


class RepositorioBanco:
    """Lê e grava nas tabelas do PostgreSQL usando a conexão da requisição.

    Nada é confirmado até ``confirmar()``; ao fechar a conexão sem confirmar, tudo
    o que a requisição fez é desfeito.
    """

    def __init__(self, conexao) -> None:
        import sqlalchemy as sa

        self._sa = sa
        self._conexao = conexao

    def _executar(self, sql: str, parametros: Optional[dict] = None):
        return self._conexao.execute(self._sa.text(sql), parametros or {})

    def confirmar(self) -> None:
        self._conexao.commit()

    # Projetos ------------------------------------------------------------------

    @contextmanager
    def cadastro_de_projetos(self) -> Iterator[None]:
        # Trava só até o fim da transação: impede dois cadastros com o mesmo nome
        # em requisições simultâneas, sem bloquear o resto do banco.
        self._executar("SELECT pg_advisory_xact_lock(hashtext('financeiro.cadastro_de_projetos'))")
        yield

    @contextmanager
    def orcamentos_do_programa(self, projeto_id: str) -> Iterator[None]:
        # Serializa criar/editar vigência de orçamentos do mesmo programa até o fim da
        # transação: sem isso, duas requisições simultâneas leem "sem cruzamento" e as
        # duas gravam períodos que se cruzam.
        self._executar(
            "SELECT pg_advisory_xact_lock(hashtext('financeiro.orcamento:' || :projeto))",
            {"projeto": projeto_id},
        )
        yield

    @staticmethod
    def _projeto(linha) -> Projeto:
        return Projeto(nome=linha.nome, id=linha.id, status=StatusProjeto(linha.status))

    def listar_projetos(self) -> List[Projeto]:
        linhas = self._executar("SELECT id, nome, status FROM projetos")
        return ordenar([self._projeto(linha) for linha in linhas])

    def buscar_projeto(self, projeto_id: str) -> Optional[Projeto]:
        linha = self._executar(
            "SELECT id, nome, status FROM projetos WHERE id = :id", {"id": projeto_id}
        ).first()
        return None if linha is None else self._projeto(linha)

    def inserir_projeto(self, projeto: Projeto) -> None:
        # Só nome e status: os demais campos do programa (identificador, vigência,
        # público...) são cadastrados pela Gestão.
        self._executar(
            "INSERT INTO projetos (id, nome, status) VALUES (:id, :nome, :status)",
            {"id": projeto.id, "nome": projeto.nome, "status": projeto.status.value},
        )

    def salvar_status_projeto(self, projeto: Projeto) -> None:
        self._executar(
            "UPDATE projetos SET status = :status WHERE id = :id",
            {"id": projeto.id, "status": projeto.status.value},
        )

    # Orçamentos e lançamentos ------------------------------------------------

    _COLUNAS_LANCAMENTO = """
        id, orcamento_id, categoria, valor, data, descricao, status, comprovante_url,
        comprovante_chave, motivo_rejeicao, motivos_rejeicao_anteriores, autor_id,
        conciliado, item_extrato_ref, criado_em, aprovado_em, rejeitado_em, conciliado_em
    """

    def _carregar_orcamentos(
        self, filtro: str = "", parametros: Optional[dict] = None, para_alterar: bool = False
    ) -> List[Orcamento]:
        linhas = self._executar(
            "SELECT id, projeto_id, valor_total, periodo_inicio, periodo_fim "
            f"FROM orcamentos {filtro} ORDER BY periodo_inicio, id"
            + (" FOR UPDATE" if para_alterar else ""),
            parametros,
        ).all()
        if not linhas:
            return []
        ids = [linha.id for linha in linhas]

        lancamentos: dict = {orcamento_id: [] for orcamento_id in ids}
        for linha in self._executar(
            f"SELECT {self._COLUNAS_LANCAMENTO} FROM lancamentos "
            "WHERE orcamento_id = ANY(:ids) ORDER BY criado_em, id",
            {"ids": ids},
        ):
            lancamentos[linha.orcamento_id].append(
                Lancamento(
                    id=linha.id,
                    valor=float(linha.valor),
                    status=StatusLancamento(linha.status),
                    descricao=linha.descricao,
                    categoria=linha.categoria,
                    data_despesa=linha.data,
                    comprovante_chave=linha.comprovante_chave
                    or _chave_do_comprovante(linha.comprovante_url),
                    motivo_rejeicao=linha.motivo_rejeicao,
                    motivos_rejeicao_anteriores=list(linha.motivos_rejeicao_anteriores or []),
                    autor_id=linha.autor_id,
                    criado_em=_utc(linha.criado_em),
                    aprovado_em=_utc(linha.aprovado_em),
                    rejeitado_em=_utc(linha.rejeitado_em),
                    conciliado=linha.conciliado,
                    referencia_extrato=linha.item_extrato_ref,
                    conciliado_em=_utc(linha.conciliado_em),
                )
            )

        # O saldo é calculado pelo próprio Orcamento a partir dos aprovados.
        return [
            Orcamento(
                id=linha.id,
                projeto_id=linha.projeto_id,
                valor_total=float(linha.valor_total),
                data_inicio=linha.periodo_inicio,
                data_fim=linha.periodo_fim,
                lancamentos=lancamentos[linha.id],
            )
            for linha in linhas
        ]

    def nomes_de_usuarios(self, ids) -> Dict[str, str]:
        """{id: nome} das contas (``usuarios``) para mostrar quem lançou pelo nome."""
        ids = sorted({i for i in ids if i})
        if not ids:
            return {}
        linhas = self._executar("SELECT id, nome FROM usuarios WHERE id = ANY(:ids)", {"ids": ids})
        return {linha.id: linha.nome for linha in linhas if linha.nome}

    def listar_orcamentos(self) -> List[Orcamento]:
        return self._carregar_orcamentos()

    def orcamentos_do_projeto(self, projeto_id: str) -> List[Orcamento]:
        return self._carregar_orcamentos("WHERE projeto_id = :projeto", {"projeto": projeto_id})

    def buscar_orcamento(self, orcamento_id: str, para_alterar: bool = False) -> Optional[Orcamento]:
        encontrados = self._carregar_orcamentos(
            "WHERE id = :id", {"id": orcamento_id}, para_alterar
        )
        return encontrados[0] if encontrados else None

    def buscar_orcamento_do_lancamento(
        self, lancamento_id: str, para_alterar: bool = False
    ) -> Optional[Orcamento]:
        orcamento_id = self._executar(
            "SELECT orcamento_id FROM lancamentos WHERE id = :id", {"id": lancamento_id}
        ).scalar_one_or_none()
        if orcamento_id is None:
            return None
        return self.buscar_orcamento(orcamento_id, para_alterar)

    def inserir_orcamento(self, orcamento: Orcamento) -> None:
        self._executar(
            """
            INSERT INTO orcamentos (id, projeto_id, valor_total, periodo_inicio, periodo_fim, categorias)
            VALUES (:id, :projeto_id, :valor_total, :inicio, :fim, :categorias)
            """,
            {
                "id": orcamento.id,
                "projeto_id": orcamento.projeto_id,
                "valor_total": _em_centavos(orcamento.valor_total),
                "inicio": orcamento.data_inicio,
                "fim": orcamento.data_fim,
                "categorias": [],
            },
        )
        for lancamento in orcamento.lancamentos:
            self.salvar_lancamento(orcamento, lancamento)

    def salvar_orcamento(self, orcamento: Orcamento) -> None:
        """Grava valor e vigência depois de uma edição."""
        self._executar(
            """
            UPDATE orcamentos SET valor_total = :valor_total, periodo_inicio = :inicio,
                periodo_fim = :fim
            WHERE id = :id
            """,
            {
                "id": orcamento.id,
                "valor_total": _em_centavos(orcamento.valor_total),
                "inicio": orcamento.data_inicio,
                "fim": orcamento.data_fim,
            },
        )

    def salvar_lancamento(self, orcamento: Orcamento, lancamento: Lancamento) -> None:
        """Insere o lançamento novo ou grava o estado atual de um existente."""
        self._executar(
            """
            INSERT INTO lancamentos (
                id, projeto_id, orcamento_id, categoria, valor, data, descricao, status,
                comprovante_url, comprovante_chave, motivo_rejeicao,
                motivos_rejeicao_anteriores, autor_id, conciliado, item_extrato_ref,
                criado_em, aprovado_em, rejeitado_em, conciliado_em
            ) VALUES (
                :id, :projeto_id, :orcamento_id, :categoria, :valor, :data, :descricao, :status,
                :comprovante_url, :comprovante_chave, :motivo_rejeicao,
                :motivos_anteriores, :autor_id, :conciliado, :item_extrato_ref,
                :criado_em, :aprovado_em, :rejeitado_em, :conciliado_em
            )
            ON CONFLICT (id) DO UPDATE SET
                categoria = EXCLUDED.categoria,
                valor = EXCLUDED.valor,
                data = EXCLUDED.data,
                descricao = EXCLUDED.descricao,
                status = EXCLUDED.status,
                comprovante_url = EXCLUDED.comprovante_url,
                comprovante_chave = EXCLUDED.comprovante_chave,
                motivo_rejeicao = EXCLUDED.motivo_rejeicao,
                motivos_rejeicao_anteriores = EXCLUDED.motivos_rejeicao_anteriores,
                conciliado = EXCLUDED.conciliado,
                item_extrato_ref = EXCLUDED.item_extrato_ref,
                criado_em = EXCLUDED.criado_em,
                aprovado_em = EXCLUDED.aprovado_em,
                rejeitado_em = EXCLUDED.rejeitado_em,
                conciliado_em = EXCLUDED.conciliado_em
            """,
            {
                "id": lancamento.id,
                "projeto_id": orcamento.projeto_id,
                "orcamento_id": orcamento.id,
                "categoria": lancamento.categoria,
                "valor": _em_centavos(lancamento.valor),
                "data": lancamento.data_despesa,
                "descricao": lancamento.descricao,
                "status": lancamento.status.value,
                "comprovante_url": (
                    f"/{lancamento.comprovante_chave}" if lancamento.comprovante_chave else None
                ),
                "comprovante_chave": lancamento.comprovante_chave,
                "motivo_rejeicao": lancamento.motivo_rejeicao,
                "motivos_anteriores": list(lancamento.motivos_rejeicao_anteriores),
                "autor_id": lancamento.autor_id,
                "conciliado": lancamento.conciliado,
                "item_extrato_ref": lancamento.referencia_extrato,
                "criado_em": lancamento.criado_em,
                "aprovado_em": lancamento.aprovado_em,
                "rejeitado_em": lancamento.rejeitado_em,
                "conciliado_em": lancamento.conciliado_em,
            },
        )

    # Notificações -------------------------------------------------------------

    @staticmethod
    def _notificacao(linha) -> Notificacao:
        return Notificacao(
            id=linha.id,
            destinatario_id=linha.destinatario_id,
            lancamento_id=linha.lancamento_id,
            tipo=TipoNotificacao(linha.tipo),
            mensagem=linha.mensagem,
            motivo=linha.motivo,
            lida=linha.lida,
            criada_em=_utc(linha.criada_em),
        )

    def notificar_resultado(self, lancamento: Lancamento) -> Optional[Notificacao]:
        notificacao = criar_notificacao(lancamento)
        if notificacao is None:
            return None
        self._executar(
            """
            INSERT INTO notificacoes (id, destinatario_id, lancamento_id, tipo, mensagem,
                                      motivo, lida, criada_em)
            VALUES (:id, :destinatario, :lancamento, :tipo, :mensagem, :motivo, :lida, :criada_em)
            """,
            {
                "id": notificacao.id,
                "destinatario": notificacao.destinatario_id,
                "lancamento": notificacao.lancamento_id,
                "tipo": notificacao.tipo.value,
                "mensagem": notificacao.mensagem,
                "motivo": notificacao.motivo,
                "lida": notificacao.lida,
                "criada_em": notificacao.criada_em,
            },
        )
        return notificacao

    def listar_notificacoes(self, destinatario_id: str, apenas_nao_lidas: bool = False) -> List[Notificacao]:
        filtro = " AND NOT lida" if apenas_nao_lidas else ""
        linhas = self._executar(
            "SELECT * FROM notificacoes WHERE destinatario_id = :destinatario"
            f"{filtro} ORDER BY criada_em DESC, id DESC",
            {"destinatario": destinatario_id},
        )
        return [self._notificacao(linha) for linha in linhas]

    def marcar_notificacao_como_lida(self, notificacao_id: str, destinatario_id: str) -> Notificacao:
        # Notificação de outro usuário responde como inexistente.
        linha = self._executar(
            "UPDATE notificacoes SET lida = true "
            "WHERE id = :id AND destinatario_id = :destinatario RETURNING *",
            {"id": notificacao_id, "destinatario": destinatario_id},
        ).first()
        if linha is None:
            raise NotificacaoNaoEncontrada("Notificação não encontrada")
        return self._notificacao(linha)

    # Rascunhos ----------------------------------------------------------------

    @staticmethod
    def _rascunho(linha) -> Rascunho:
        return Rascunho(
            id=linha.id,
            autor_id=linha.autor_id,
            comprovante_chave=linha.comprovante_chave,
            nome_original=linha.nome_original,
            content_type=linha.content_type,
            tamanho=linha.tamanho,
            criado_em=_utc(linha.criado_em),
        )

    def guardar_rascunho(self, rascunho: Rascunho) -> Rascunho:
        self._executar(
            """
            INSERT INTO rascunhos_lancamento (id, autor_id, comprovante_chave, nome_original,
                                           content_type, tamanho, criado_em)
            VALUES (:id, :autor, :chave, :nome, :tipo, :tamanho, :criado_em)
            """,
            {
                "id": rascunho.id,
                "autor": rascunho.autor_id,
                "chave": rascunho.comprovante_chave,
                "nome": rascunho.nome_original,
                "tipo": rascunho.content_type,
                "tamanho": rascunho.tamanho,
                "criado_em": rascunho.criado_em,
            },
        )
        return rascunho

    def rascunhos_do_autor(self, autor_id: str) -> List[Rascunho]:
        linhas = self._executar(
            "SELECT * FROM rascunhos_lancamento WHERE autor_id = :autor "
            "ORDER BY criado_em DESC, id DESC",
            {"autor": autor_id},
        )
        return [self._rascunho(linha) for linha in linhas]

    def retirar_rascunho(self, rascunho_id: str, autor_id: str) -> Rascunho:
        linha = self._executar(
            "DELETE FROM rascunhos_lancamento WHERE id = :id AND autor_id = :autor RETURNING *",
            {"id": rascunho_id, "autor": autor_id},
        ).first()
        if linha is None:
            raise RascunhoNaoEncontrado("Rascunho não encontrado")
        return self._rascunho(linha)

    # Extrato bancário -----------------------------------------------------------

    _COLUNAS_EXTRATO = "id, data, descricao, valor, importado_em, conciliado_com"

    @staticmethod
    def _item_extrato(linha) -> ItemExtrato:
        return ItemExtrato(
            id=linha.id,
            data=linha.data,
            descricao=linha.descricao,
            valor=float(linha.valor),
            importado_em=_utc(linha.importado_em),
            conciliado_com=linha.conciliado_com,
        )

    def importar_extrato(self, novos: List[ItemExtrato]) -> Tuple[List[ItemExtrato], int]:
        """Grava os itens que não estão repetidos; devolve (guardados, repetidos).

        Duas importações ao mesmo tempo esperam uma pela outra (trava até o fim da
        transação), para a contagem dos repetidos não ler o banco pela metade.
        """
        self._executar("SELECT pg_advisory_xact_lock(hashtext('financeiro.extrato'))")
        ja_guardados: Counter = Counter()
        for linha in self._executar(
            "SELECT data, descricao, valor, count(*) AS quantas FROM extrato_itens "
            "WHERE data = ANY(:datas) GROUP BY data, descricao, valor",
            {"datas": sorted({i.data for i in novos})},
        ):
            ja_guardados[(linha.data, linha.descricao, float(linha.valor))] = linha.quantas
        guardados = separar_repetidos(novos, ja_guardados)
        for item in guardados:
            self._executar(
                "INSERT INTO extrato_itens (id, data, descricao, valor, importado_em) "
                "VALUES (:id, :data, :descricao, :valor, :importado_em)",
                {
                    "id": item.id,
                    "data": item.data,
                    "descricao": item.descricao,
                    "valor": _em_centavos(item.valor),
                    "importado_em": item.importado_em,
                },
            )
        return guardados, len(novos) - len(guardados)

    def listar_extrato(self, em_aberto: Optional[bool] = None) -> List[ItemExtrato]:
        filtro = ""
        if em_aberto is True:
            filtro = "WHERE conciliado_com IS NULL"
        elif em_aberto is False:
            filtro = "WHERE conciliado_com IS NOT NULL"
        # "ordem" segue a ordem de gravação: na mesma data, a ordem de importação.
        linhas = self._executar(
            f"SELECT {self._COLUNAS_EXTRATO} FROM extrato_itens {filtro} ORDER BY data, ordem"
        )
        return [self._item_extrato(linha) for linha in linhas]

    def buscar_item_extrato(self, item_id: str, para_alterar: bool = False) -> Optional[ItemExtrato]:
        linha = self._executar(
            f"SELECT {self._COLUNAS_EXTRATO} FROM extrato_itens WHERE id = :id"
            + (" FOR UPDATE" if para_alterar else ""),
            {"id": item_id},
        ).first()
        return None if linha is None else self._item_extrato(linha)

    def vincular_item_extrato(self, item_id: str, lancamento_id: str) -> None:
        """Liga o item ao lançamento na transação da conciliação (vai no confirmar())."""
        from sqlalchemy.exc import IntegrityError

        try:
            ligado = self._executar(
                "UPDATE extrato_itens SET conciliado_com = :lancamento "
                "WHERE id = :id AND (conciliado_com IS NULL OR conciliado_com = :lancamento)",
                {"id": item_id, "lancamento": lancamento_id},
            ).rowcount
        except IntegrityError as erro:  # índice único: o lançamento já tem outro item
            # A transação fica perdida; a rota responde 400 sem confirmar e nada é gravado.
            raise ItemJaConciliado("Lançamento já conciliado com outro item do extrato.") from erro
        if not ligado:
            raise ItemJaConciliado()

    # Categorias ----------------------------------------------------------------

    def listar_categorias(self) -> List[str]:
        linhas = self._executar("SELECT nome FROM categorias_despesa").all()
        # Ordena aqui, não no SQL: a ordem do banco depende do idioma configurado nele.
        return sorted(linha.nome for linha in linhas)

    def incluir_categoria(self, nome: str) -> None:
        inserida = self._executar(
            "INSERT INTO categorias_despesa (nome) "
            "SELECT :nome WHERE NOT EXISTS (SELECT 1 FROM categorias_despesa WHERE lower(nome) = lower(:nome)) "
            "ON CONFLICT DO NOTHING",
            {"nome": nome},
        )
        if inserida.rowcount == 0:
            raise CategoriaInvalida("Essa categoria já existe.")

    def retirar_categoria(self, nome: str) -> None:
        self._executar("DELETE FROM categorias_despesa WHERE nome = :nome", {"nome": nome})

    # Auditoria ----------------------------------------------------------------

    def auditar(self, *, usuario_id, acao, alvo_tipo=None, alvo_id=None, descricao=None, detalhes=None) -> None:
        # Na mesma transação da ação: vai junto no confirmar() da rota, ou não vai.
        from Shared.auditoria import registrar

        registrar(
            self._conexao,
            modulo="financeiro",
            usuario_id=usuario_id,
            acao=acao,
            alvo_tipo=alvo_tipo,
            alvo_id=alvo_id,
            descricao=descricao,
            detalhes=detalhes,
        )

    def listar_auditoria(
        self, *, modulos=("financeiro",), acao=None, usuario_id=None, desde=None, ate=None, pagina=1, tamanho=50,
        alvo: Optional[Tuple[str, str]] = None,
    ) -> Tuple[List[Dict[str, Any]], int]:
        filtros = ["l.modulo = ANY(:modulos)"]
        parametros: Dict[str, Any] = {"modulos": list(modulos)}
        if acao:
            filtros.append("l.acao = :acao")
            parametros["acao"] = acao
        if usuario_id:
            filtros.append("l.usuario_id = :usuario")
            parametros["usuario"] = usuario_id
        if alvo:
            filtros.append("l.alvo_tipo = :alvo_tipo AND l.alvo_id = :alvo_id")
            parametros["alvo_tipo"], parametros["alvo_id"] = alvo
        if desde:
            filtros.append("l.ocorrido_em >= :desde")
            parametros["desde"] = datetime.combine(desde, datetime.min.time(), timezone.utc)
        if ate:
            filtros.append("l.ocorrido_em < :ate")
            parametros["ate"] = datetime.combine(ate + timedelta(days=1), datetime.min.time(), timezone.utc)
        onde = " AND ".join(filtros)
        total = self._executar(f"SELECT count(*) FROM log_auditoria l WHERE {onde}", parametros).scalar_one()
        # alvo_nome: nome da conta quando o alvo é uma pessoa usuária (eventos do login e
        # da administração, que não gravam descrição).
        linhas = self._executar(
            f"""
            SELECT l.id, l.ocorrido_em, l.usuario_id, u.nome AS usuario_nome, l.modulo, l.acao,
                   l.alvo_tipo, l.alvo_id, l.descricao, l.detalhes, a.nome AS alvo_nome
            FROM log_auditoria l
            LEFT JOIN usuarios u ON u.id = l.usuario_id
            LEFT JOIN usuarios a ON a.id = l.alvo_id AND l.alvo_tipo IN ('usuario', 'usuarios')
            WHERE {onde}
            ORDER BY l.ocorrido_em DESC, l.id DESC
            LIMIT :tamanho OFFSET :inicio
            """,
            {**parametros, "tamanho": tamanho, "inicio": (pagina - 1) * tamanho},
        )
        return [dict(linha._mapping) for linha in linhas], total


# --- Dependência das rotas ------------------------------------------------------

_avisou_memoria = False


def obter_repositorio():
    """Repositório da requisição: banco com ``DATABASE_URL``, memória sem ela.

    Sem banco acessível, as rotas respondem 503 (como ``/db/health`` e a Gestão).
    """
    global _avisou_memoria
    if not usa_banco():
        if not _avisou_memoria:
            logger.warning(
                "Financeiro guardando dados EM MEMÓRIA (sem DATABASE_URL): "
                "eles somem quando a API reinicia."
            )
            _avisou_memoria = True
        yield MEMORIA
        return
    conexao = banco.conectar()
    # Ao sair, a conexão volta ao pool e o que não foi confirmado é desfeito.
    with conexao:
        yield RepositorioBanco(conexao)
