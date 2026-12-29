import asyncio
from pathlib import Path
from unittest.mock import AsyncMock

from app.agent.orchestrator import (
    SmsOrchestrator,
    _classify_query,
    _ground_tool_calls,
    _is_explicit_code_ref_request,
    _sanitize_conversational_reply,
)
from app.indexer.codebase_indexer import CodebaseIndexer


def _build_orchestrator() -> SmsOrchestrator:
    repo_root = Path(__file__).resolve().parents[2]
    indexer = CodebaseIndexer(repo_root)
    return SmsOrchestrator(indexer)


def test_classify_query_categories_and_multilingual():
    cases = [
        ("Dei unakku ellame theriyuma?", "CASUAL_CONVERSATION"),
        ("Enna panra?", "CASUAL_CONVERSATION"),
        ("How are you?", "CASUAL_CONVERSATION"),
        ("Who are you?", "CASUAL_CONVERSATION"),
        ("What did I ask you earlier?", "CASUAL_CONVERSATION"),
        ("I don't understand. Explain it simply.", "CASUAL_CONVERSATION"),
        ("Dei time enna?", "TIME_QUERY"),
        ("What time is it?", "TIME_QUERY"),
        ("Ippo mani enna?", "TIME_QUERY"),
        ("Vanakkam", "GREETING"),
        ("What is ERP?", "GENERAL_KNOWLEDGE"),
        ("What can you do?", "ERP_KNOWLEDGE"),
        ("Explain inventory management.", "ERP_KNOWLEDGE"),
        ("Can you explain how billing works in our ERP?", "ERP_KNOWLEDGE"),
        ("Open stock management.", "ERP_NAVIGATION"),
        ("How much rice is available?", "ERP_READ_OPERATION"),
        ("Show low-stock products.", "ERP_READ_OPERATION"),
        ("Add 20 kg of Ponni rice.", "CLARIFICATION_REQUIRED"),
    ]
    for msg, expected in cases:
        grounded = _ground_tool_calls(msg, [], llm_reply="")
        actual = _classify_query(msg, grounded)
        assert actual == expected, f"Query {msg!r} classified as {actual}, expected {expected}"


def test_rag_leakage_is_blocked_unless_explicitly_requested():
    assert _is_explicit_code_ref_request("Explain inventory management") is False
    assert _is_explicit_code_ref_request("Which file path handles billing?") is True

    raw = "Billing works via POS [StorefrontHero.jsx L190] and formatters.js L1."
    cleaned = _sanitize_conversational_reply(raw, explicit_refs=False)
    assert "StorefrontHero.jsx" not in cleaned
    assert "formatters.js" not in cleaned
    assert "L190" not in cleaned


def test_plan_no_rag_leakage_and_no_refusal_on_casual_and_time():
    orch = _build_orchestrator()

    async def fake_call_llm(system_prompt, user_message, history=None, json_mode=True, temperature=0.1):
        # Ensure TIME_QUERY receives Asia/Kolkata local time and non-JSON mode
        if "CURRENT_LOCAL_TIME (Asia/Kolkata)" in system_prompt:
            assert json_mode is False
            return "Ippo time 03:45 PM IST boss!"
        if "CASUAL" in _classify_query(user_message, []):
            assert json_mode is False
            assert "CODEBASE_CONTEXT" not in system_prompt
            return "Ellame theriyadhu boss! Aana store ERP-ku help panren!"
        # Simulate LLM trying to leak a file ref in ERP_KNOWLEDGE
        return "Inventory tracks stock levels and low-stock alerts [StorefrontHero.jsx L190]."

    orch._call_llm = AsyncMock(side_effect=fake_call_llm)

    res_casual = asyncio.run(orch.plan("Dei unakku ellame theriyuma?"))
    assert res_casual["intent"] == "CASUAL_CONVERSATION"
    assert res_casual["code_references"] == []
    assert res_casual["tool_calls"] == []
    assert "sorry" not in res_casual["reply"].lower()

    res_time = asyncio.run(orch.plan("Dei time enna?"))
    assert res_time["intent"] == "TIME_QUERY"
    assert res_time["code_references"] == []
    assert "IST" in res_time["reply"]

    res_erp = asyncio.run(orch.plan("Explain inventory management."))
    assert res_erp["intent"] == "ERP_KNOWLEDGE"
    assert res_erp["code_references"] == []
    assert "StorefrontHero.jsx" not in res_erp["reply"]

    res_clarify = asyncio.run(orch.plan("Add 20 kg of Ponni rice."))
    assert res_clarify["intent"] == "CLARIFICATION_REQUIRED"
    assert res_clarify["tool_calls"] == []
    assert res_clarify["code_references"] == []
