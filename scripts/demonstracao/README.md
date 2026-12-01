# Arquivos da demonstração ao vivo

Usados com as contas criadas por `scripts/carga-demonstracao.py` (senha definida na carga).

| Arquivo | Quem usa | Onde |
|---|---|---|
| `comprovante-mercado-92-50.jpg` | Educador (Marcos), no celular | **Despesas** (`Financeiro/lancamento/`) → "Escolher da galeria ou arquivo" (R$ 92,50, 11/11/2026) |
| `extrato-demonstracao.csv` | Voluntário financeiro (Lucas) ou Coordenação (Luana) | **Despesas** → "Importar extrato" (no ⋯ da Coordenação); depois da aprovação, a linha `DEB MERCADO BOM PRECO` concilia com a despesa de R$ 92,50 |

Depois da apresentação, `carga-demonstracao.py --remover` apaga as contas, as despesas, o
plano de ação e também os itens deste extrato que foram importados.
