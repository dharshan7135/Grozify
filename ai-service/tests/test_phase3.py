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
