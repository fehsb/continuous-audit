"""Checagem de consulta pesada, com trechos no formato real do EXPLAIN FORMATTED."""
import query_check as qc

T = "trusted.bookkeeping.tb_contract_effect"


def _plano(filtro, schema="struct<EffectValueAmt:decimal(18,4)>"):
    linha = f"PartitionFilters: [{filtro}]\n" if filtro is not None else ""
    return (f"== Physical Plan ==\n+- PhotonScan parquet {T} (1)\n\n(1) PhotonScan parquet {T}\n"
            f"Output [1]: [EffectValueAmt#1]\n{linha}ReadSchema: {schema}\n\n(2) PhotonProject\nInput [1]: [x]\n")


def _pesadas(plano, bytes_=464 * 10**12, colunas='["ReferenceDt"]'):
    def consultar(sql):
        if sql.startswith("EXPLAIN"):
            return [{"plan": plano}]
        return [{"partitionColumns": colunas, "sizeInBytes": bytes_}]
    return qc.tabelas_pesadas("SELECT 1 -- fim", consultar)


def test_data_so_no_join_e_apontada():
    assert _pesadas(_plano("true")) == [{"tabela": T, "tb": 464.0, "colunas": ["ReferenceDt"]}]


def test_sem_filtro_ou_so_nao_nulo_e_apontada():
    assert _pesadas(_plano(None))
    assert _pesadas(_plano("isnotnull(ReferenceDt#1)"))


def test_filtro_direto_passa():
    assert not _pesadas(_plano("(ReferenceDt#39621 = Subquery subquery#39280, [id=#47813])"))
    assert not _pesadas(_plano("isnotnull(ReferenceDt#1), (ReferenceDt#1 = 2026-12-21)"))


def test_uma_leitura_sem_filtro_basta_para_apontar():
    assert _pesadas(_plano("(ReferenceDt#1 = 2026-12-21)") + _plano("true"))


def test_tabela_pequena_sem_particao_ou_so_metadados_passa():
    assert not _pesadas(_plano("true"), bytes_=10**11)
    assert not _pesadas(_plano("true"), colunas="[]")
    assert not _pesadas(_plano("true", schema="struct<>"))


def test_sem_acesso_aos_metadados_nao_aponta():
    def consultar(sql):
        if sql.startswith("EXPLAIN"):
            return [{"plan": _plano("true")}]
        raise RuntimeError("PERMISSION_DENIED")
    assert qc.tabelas_pesadas("SELECT 1", consultar) == []
