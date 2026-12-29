import time
from app.agent.orchestrator import _ground_tool_calls
from app.indexer.codebase_indexer import CodebaseIndexer
from app.registry import ERP_TOOLS, get_tool


EVAL_TOOL_DATASET = [
    ("Open Supplier management", "navigate_erp", {"route": "/suppliers"}),
    ("Create a bill of ponni rice 5kg QTY 2", "prepare_bill", {}),
    ("20 packets of India Gate classic Basmati 1 kg", "prepare_bill", {}),
    ("How many To order are available?", "get_supplier_pipeline_summary", {"trackingStatus": "TO_ORDER"}),
    ("Show today sales", "get_sales_and_profit_analytics", {"days": 1}),
    ("Last 30 days profit", "get_sales_and_profit_analytics", {"days": 30}),
    ("How to increase overall profit?", "get_profit_improvement_insights", {"days": 30}),
    ("Switch to dark mode", "set_ui_theme", {"theme": "dark"}),
    ("Switch back to light mode", "set_ui_theme", {"theme": "light"}),
    ("To Tamil", "set_ui_language", {"language": "ta"}),
    ("Switch to English", "set_ui_language", {"language": "en"}),
    ("Add expense 1500 for electricity bill", "record_expense", {"amount": 1500.0, "category": "ELECTRICITY"}),
    ("Show expenses", "get_expenses_summary", {}),
    ("Delete PO-1002", "delete_purchase_order", {"poNumber": "PO-1002"}),
    ("Mark PO-1001 received", "update_purchase_order_tracking", {"poNumber": "PO-1001", "trackingStatus": "RECEIVED"}),
    ("Clear all verified POs", "clear_verified_purchase_orders", {}),
    ("Show expiring products in 15 days", "get_expiry_alerts", {"days": 15}),
    ("Locate Tata Salt on rack map", "navigate_erp", {"route": "/racks"}),
    ("Record credit payment 500 from Ravi", "record_customer_credit_payment", {"amount": 500.0}),
    ("Add 50 loyalty points to Ravi", "adjust_customer_loyalty_points", {"points": 50}),
    ("Mark Ravi present", "mark_employee_attendance", {"status": "PRESENT"}),
    ("Show unread notifications", "get_notifications", {"unreadOnly": True}),
]

EVAL_RAG_DATASET = [
    ("SuppliersPage Visual Workflow modal", "SuppliersPage.jsx"),
    ("handleSmsConfirm finalize_bill batches", "smsGateway.js"),
    ("RackMap2D RackMap3D coordinates", "rackMap"),
    ("ThemeProvider dark light toggle", "ThemeContext.jsx"),
    ("CodebaseIndexer refresh search", "codebase_indexer.py"),
]


def test_eval_tool_selection_and_arg_accuracy():
    t0 = time.perf_counter()
    passed = 0
    for prompt, expected_tool, expected_args in EVAL_TOOL_DATASET:
        grounded = _ground_tool_calls(prompt, [])
        tools_by_name = {t["tool"]: t.get("args", {}) for t in grounded}
        assert expected_tool in tools_by_name, f"Prompt '{prompt}' missed tool '{expected_tool}', got {grounded}"
        for k, v in expected_args.items():
            assert tools_by_name[expected_tool].get(k) == v, (
                f"Prompt '{prompt}' arg '{k}' expected {v!r}, got {tools_by_name[expected_tool].get(k)!r}"
            )
        assert get_tool(expected_tool) is not None
        passed += 1

    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert passed == len(EVAL_TOOL_DATASET)
    assert elapsed_ms < 500, f"Grounding evaluation too slow: {elapsed_ms:.1f}ms"
    assert len(ERP_TOOLS) >= 35


def test_eval_codebase_rag_retrieval_precision():
    indexer = CodebaseIndexer()
    hits_found = 0
    for query, expected_substr in EVAL_RAG_DATASET:
        results = indexer.search(query, top_k=5)
        assert len(results) > 0, f"No RAG results for '{query}'"
        if any(expected_substr.lower() in r["rel_path"].lower() for r in results):
            hits_found += 1
    precision = hits_found / len(EVAL_RAG_DATASET)
    assert precision >= 0.8, f"RAG retrieval precision below threshold: {precision:.2f}"
