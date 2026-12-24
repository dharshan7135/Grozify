from app.registry.erp_registry import get_tool


def test_phase3_registry_tools():
    order_tool = get_tool("update_online_order_status")
    assert order_tool is not None
    assert order_tool["requires_confirmation"] is True
    assert order_tool["required_permission"] == "orders.manage"

    credit_tool = get_tool("get_customer_credit")
    assert credit_tool is not None
    assert credit_tool["requires_confirmation"] is False
    assert credit_tool["required_permission"] == "customers.view"


def test_expanded_erp_registry_and_grounding():
    from app.registry import get_tool, list_modules
    from app.agent.orchestrator import _ground_tool_calls

    modules = {m["id"] for m in list_modules()}
    assert "expenses" in modules
    assert "racks" in modules

    for tname in (
        "get_expenses_summary",
        "record_expense",
        "update_purchase_order_tracking",
        "delete_purchase_order",
        "record_supplier_payment",
        "create_product",
        "update_product_details",
        "get_expiry_alerts",
        "record_customer_credit_payment",
        "adjust_customer_loyalty_points",
        "create_customer",
        "get_sales_invoices",
        "get_notifications",
        "get_store_settings",
    ):
        assert get_tool(tname) is not None, f"Missing tool {tname}"

    exp_tools = _ground_tool_calls("add expense 1500 for electricity bill", [])
    assert exp_tools and exp_tools[0]["tool"] == "record_expense"
    assert exp_tools[0]["args"]["amount"] == 1500.0
    assert exp_tools[0]["args"]["category"] == "ELECTRICITY"

    po_del = _ground_tool_calls("delete PO-1002", [])
    assert po_del and po_del[0]["tool"] == "delete_purchase_order"
    assert po_del[0]["args"]["poNumber"] == "PO-1002"

    exp_alerts = _ground_tool_calls("show expiring products in 15 days", [])
    assert exp_alerts and exp_alerts[0]["tool"] == "get_expiry_alerts"
    assert exp_alerts[0]["args"]["days"] == 15

