import asyncio
import json
import re
from typing import Any

import httpx

from app.agent.language import detect_language
from app.config import settings
from app.indexer import CodebaseIndexer
from app.registry import ERP_MODULES, ERP_TOOLS, get_tool


class OllamaUnavailableError(RuntimeError):
    """Raised when neither local Ollama nor local llama-server is reachable."""


ROUTE_KEYWORDS: list[tuple[tuple[str, ...], str, str]] = [
    (("supplier", "suppliers", "vendor", "சப்ளையர்"), "/suppliers", "Supplier Management"),
    (("purchase order", "purchases", "po ", "கொள்முதல்"), "/purchases", "Purchase Orders"),
    (("expense", "expenses", "rent", "electricity", "செலவு"), "/expenses", "Expense Tracker"),
    (("rack map", "rack", "shelf", "ரேக்"), "/racks", "Rack Map"),
    (("expiry", "expired", "காலாவதி"), "/expiry", "Expiry Management"),
    (("category", "categories", "brand", "brands"), "/categories", "Categories & Brands"),
    (("inventory", "stock", "product", "products", "ஸ்டாக்"), "/inventory", "Stock & Inventory"),
    (("retail sales", "gst billing"), "/retail-sales", "Retail Sales Entry"),
    (("quotation", "quotations", "quote"), "/quotations", "Quotations"),
    (("online order", "online orders"), "/online-orders", "Online Orders"),
    (("sales", "invoices", "invoice", "விற்பனை"), "/sales", "Sales & Invoices"),
    (("billing", "bill", "pos", "பில்"), "/billing", "Billing & POS"),
    (("analytics", "profit", "report", "reports", "லாபம்"), "/analytics", "Analytics & Reports"),
    (("credit", "receivable", "கடன்"), "/credit", "Credit & Receivables"),
    (("loyalty",), "/loyalty", "Loyalty Program"),
    (("customer", "customers", "வாடிக்கையாளர்"), "/customers", "Customers"),
    (("employee", "employees", "staff", "attendance", "payroll", "ஊழியர்"), "/employees", "Employees"),
    (("setting", "settings", "அமைப்பு"), "/settings", "Store Settings"),
    (("notification", "notifications", "alert", "alerts", "அறிவிப்பு"), "/notifications", "Notifications"),
    (("dashboard", "home", "முகப்பு"), "/dashboard", "Dashboard"),
]


def _extract_bill_items_from_text(message: str) -> list[dict[str, Any]]:
    """Extract product query & quantity from natural bill commands like 'create a bill of ponni rice 5kg QTY 2'."""
    cleaned = re.sub(
        r"\b(from\s+dashboard|from\s+home|create|make|prepare|generate|podu|bill|invoice|for|of|a|new|me|please|the)\b",
        " ",
        message,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned:
        return []

    parts = re.split(r"\s*(?:,|and|&|\+)\s*", cleaned)
    items: list[dict[str, Any]] = []
    for part in parts:
        part = part.strip()
        if not part:
            continue
        qty = 1
        # Pattern 1: trailing 'QTY 2' or 'qty: 2' or 'x 2' or 'x2'
        m_trail = re.search(r"\b(?:qty|quantity|nos|pcs|x)\s*[:\-]?\s*(\d+)\s*$", part, re.IGNORECASE)
        if m_trail:
            qty = int(m_trail.group(1))
            part = part[: m_trail.start()].strip()
        else:
            # Pattern 2: leading '2 Tata Salt'
            m_lead = re.match(r"^(\d+)\s+(?:packets?\s+of\s+|packs?\s+of\s+|pcs?\s+of\s+)?(.+)$", part, re.IGNORECASE)
            if m_lead:
                qty = int(m_lead.group(1))
                part = m_lead.group(2).strip()
        if part:
            items.append({"query": part, "quantity": max(1, qty)})
    return items


def _maybe_prepend_navigation(message: str, tools: list[dict[str, Any]]) -> list[dict[str, Any]]:
    lower = message.lower()
    if any(t["tool"] == "navigate_erp" for t in tools):
        return tools
    if any(v in lower for v in ("open ", "go to ", "navigate to ", "switch to ", "திற")):
        for keywords, route, label in ROUTE_KEYWORDS:
            if any(k in lower for k in keywords):
                return [{"tool": "navigate_erp", "args": {"route": route, "label": label}}, *tools]
    return tools


def _ground_tool_calls(
    message: str,
    llm_tools: list[dict[str, Any]],
    llm_reply: str = "",
) -> list[dict[str, Any]]:
    """Ensure LLM output always includes concrete executable tool_calls for navigation & ERP actions."""
    lower = message.lower().strip()
    reply_lower = (llm_reply or "").lower()
    tools = list(llm_tools)
    tool_names = {t["tool"] for t in tools}

    # 0a. UI Theme / Dark Mode / Light Mode switching
    if any(k in lower for k in ("dark mode", "dark theme", "night mode", "light mode", "light theme", "toggle theme", "change theme")):
        target_theme = "dark" if ("dark" in lower or "night" in lower) else ("light" if "light" in lower else "toggle")
        if "set_ui_theme" not in tool_names:
            tools.append({"tool": "set_ui_theme", "args": {"theme": target_theme}})
        return tools

    # 0b. UI Language switching (including short forms like "To Tamil", "Tamil", "To English")
    if (
        any(k in lower for k in ("switch to tamil", "to tamil", "in tamil", "tamil mode", "change language to tamil", "தமிழ்", "switch to english", "to english", "in english", "english mode", "change language to english"))
        or lower in {"tamil", "english"}
    ):
        target_lang = "ta" if ("tamil" in lower or "தமிழ்" in lower) else "en"
        tools = [t for t in tools if t["tool"] != "set_ui_language"]
        tools.append({"tool": "set_ui_language", "args": {"language": target_lang}})
        return tools

    # 0c. Profit improvement / business advisory / strategy questions
    if any(k in lower for k in ("how to increase", "increase profit", "improve profit", "boost profit", "overall profit", "grow sales", "reduce loss", "business advice", "margin", "லாபம் அதிகரிக்க")):
        if "get_profit_improvement_insights" not in tool_names:
            tools.append({"tool": "get_profit_improvement_insights", "args": {"days": 30}})
        return tools

    # 0. Locate product on 2D/3D Rack Map
    if ("rack map" in lower or "3d rack" in lower or "2d rack" in lower or ("locate" in lower and "rack" in lower)):
        q = re.sub(
            r"\b(locate|find|show|open|in|on|the|2d|3d|rack|map|floorplan|product|item)\b",
            " ",
            message,
            flags=re.IGNORECASE,
        )
        q = re.sub(r"[?!.,]+", " ", q).strip()
        if "navigate_erp" not in tool_names:
            tools.insert(
                0,
                {
                    "tool": "navigate_erp",
                    "args": {
                        "route": "/racks",
                        "query": f"locate={q}" if q else "",
                        "label": "2D & 3D Rack Map",
                    },
                },
            )
            tool_names.add("navigate_erp")
        if q and "search_products" not in tool_names:
            tools.append({"tool": "search_products", "args": {"query": q, "limit": 5}})
        return tools

    # 1. Billing request: navigate to /billing + prepare_bill
    if ("bill" in lower or "invoice" in lower or "பில்" in lower) and any(
        v in lower for v in ("create", "make", "prepare", "podu", "generate", "உருவாக்கு", "போடு")
    ):
        if "navigate_erp" not in tool_names:
            tools.insert(0, {"tool": "navigate_erp", "args": {"route": "/billing", "label": "Billing & POS"}})
            tool_names.add("navigate_erp")
        if "prepare_bill" not in tool_names:
            extracted = _extract_bill_items_from_text(message)
            if extracted:
                tools.append({"tool": "prepare_bill", "args": {"items": extracted, "paymentMethod": "CASH"}})
                tool_names.add("prepare_bill")
        return tools

    # 2. Purchase order request: navigate to /purchases + prepare_purchase_orders
    if ("purchase order" in lower or " po" in lower) and any(
        v in lower for v in ("create", "prepare", "make", "low", "supplier")
    ):
        if "navigate_erp" not in tool_names:
            tools.insert(0, {"tool": "navigate_erp", "args": {"route": "/purchases", "label": "Purchase Orders"}})
        if "prepare_purchase_orders" not in tool_names:
            tools.append({"tool": "prepare_purchase_orders", "args": {}})
        return tools

    # 2b. Supplier / Purchase Order Kanban pipeline queries (TO_ORDER, DELIVERY_IN_PROGRESS, RECEIVED, VERIFIED)
    if any(
        k in lower
        for k in (
            "to order",
            "to_order",
            "delivery in progress",
            "in progress",
            "in transit",
            "verified",
            "supplier management",
            "suppliers",
        )
    ):
        if "navigate_erp" not in tool_names and ("open" in lower or "supplier" in lower):
            tools.insert(0, {"tool": "navigate_erp", "args": {"route": "/suppliers", "label": "Supplier Management"}})
            tool_names.add("navigate_erp")
        if "get_supplier_pipeline_summary" not in tool_names and (
            "how many" in lower
            or "no." in lower
            or "count" in lower
            or "to order" in lower
            or "delivery" in lower
            or "verified" in lower
            or "received" in lower
            or "status" in lower
        ):
            status_filter = None
            if "to order" in lower or "to_order" in lower:
                status_filter = "TO_ORDER"
            elif "delivery in progress" in lower or "in progress" in lower or "in transit" in lower:
                status_filter = "DELIVERY_IN_PROGRESS"
            elif "verified" in lower:
                status_filter = "VERIFIED"
            elif "received" in lower:
                status_filter = "RECEIVED"
            tools.append(
                {
                    "tool": "get_supplier_pipeline_summary",
                    "args": {"trackingStatus": status_filter} if status_filter else {},
                }
            )
            tool_names.add("get_supplier_pipeline_summary")
        if tools:
            return tools

    # 2c. Sales & Profit analytics
    if any(k in lower for k in ("profit", "revenue", "sales", "லாபம்", "விற்பனை")) and not any(
        k in lower for k in ("retail sales", "sales page")
    ):
        if "get_sales_and_profit_analytics" not in tool_names:
            days = 1 if any(k in lower for k in ("today", "innaiku", "inniku", "இன்றைய", "இன்று")) else (7 if ("7 day" in lower or "week" in lower) else 30)
            tools.append({"tool": "get_sales_and_profit_analytics", "args": {"days": days}})
        return tools

    # 2d. Low-stock queries
    if any(k in lower for k in ("low stock", "low-stock", "out of stock", "kuraindha stock", "kammi stock", "குறைந்த ஸ்டாக்")):
        if "get_low_stock_products" not in tool_names:
            tools.append({"tool": "get_low_stock_products", "args": {"includeOutOfStock": True}})
        return tools

    # 2e. Picking session for INV-... or ORD-...
    inv_or_ord = re.search(r"\b(INV[-A-Z0-9]+|ORD[-A-Z0-9]+)\b", message, re.IGNORECASE)
    if inv_or_ord and any(k in lower for k in ("pick", "picking", "rack", "collect")):
        ref = inv_or_ord.group(1).upper()
        if "start_or_get_picking_session" not in tool_names:
            tools.append(
                {
                    "tool": "start_or_get_picking_session",
                    "args": {"orderNumber": ref} if ref.startswith("ORD") else {"invoiceNumber": ref},
                }
            )
        return tools

    # 2f. Online order status update / pending orders
    ord_match = re.search(r"\b(ORD[-A-Z0-9]+)\b", message, re.IGNORECASE)
    if ord_match and any(s in lower for s in ("confirm", "prepar", "ready", "out for delivery", "deliver", "cancel", "mark")):
        ord_num = ord_match.group(1).upper()
        target_status = "CONFIRMED"
        if "prepar" in lower:
            target_status = "PREPARING"
        elif "ready" in lower:
            target_status = "READY_FOR_PICKUP"
        elif "out for delivery" in lower:
            target_status = "OUT_FOR_DELIVERY"
        elif "deliver" in lower:
            target_status = "DELIVERED"
        elif "cancel" in lower:
            target_status = "CANCELLED"
        if "update_online_order_status" not in tool_names:
            tools.append({"tool": "update_online_order_status", "args": {"orderNumber": ord_num, "status": target_status}})
        return tools

    if any(k in lower for k in ("pending order", "online order", "ஆர்டர்")):
        if "get_pending_online_orders" not in tool_names:
            tools.append({"tool": "get_pending_online_orders", "args": {"limit": 20}})
        return tools

    # 2g. Stock adjustment
    stk_match = re.search(
        r"\b(add|increase|reduce|decrease|damage|deduct)\s+(\d+)\s+(?:stock|qty|units?|packets?)?\s*(?:of|to|for|from)?\s+(.+)",
        message,
        re.IGNORECASE,
    )
    if stk_match and ("stock" in lower or "damage" in lower or "adjust" in lower):
        verb = stk_match.group(1).lower()
        qty = int(stk_match.group(2))
        prod_q = re.sub(r"\b(for damage|damaged|stock)\b", "", stk_match.group(3), flags=re.IGNORECASE).strip()
        adj_type = "DAMAGE" if "damage" in lower else ("STOCK_IN" if verb in {"add", "increase"} else "STOCK_OUT")
        if prod_q and "adjust_inventory_stock" not in tool_names:
            tools.append({"tool": "adjust_inventory_stock", "args": {"query": prod_q, "type": adj_type, "quantity": qty, "reason": f"SMS {adj_type}"}})
            return tools

    # 2h. Customer credit payment or lookup
    if ("credit" in lower or "balance" in lower or "kadan" in lower or "udhaar" in lower or "கடன்" in lower) and any(
        w in lower for w in ("pay", "repay", "collect", "received", "settle")
    ):
        amt_m = re.search(r"(\d+(?:\.\d+)?)", message)
        q = re.sub(r"\b(record|collect|receive|received|pay|repay|settle|customer|credit|payment|balance|from|of|for|\d+(?:\.\d+)?)\b", " ", message, flags=re.IGNORECASE).strip()
        if amt_m and q and "record_customer_credit_payment" not in tool_names:
            tools.append({"tool": "record_customer_credit_payment", "args": {"query": q, "amount": float(amt_m.group(1))}})
            return tools

    if ("credit" in lower or "balance" in lower or "kadan" in lower or "கடன்" in lower) and any(
        w in lower for w in ("customer", "check", "show", "balance", "for ", "வாடிக்கையாளர்")
    ):
        q = re.sub(r"\b(check|show|customer|credit|balance|due|kadan|for|of|கடன்)\b", " ", message, flags=re.IGNORECASE).strip()
        if q and "get_customer_credit" not in tool_names:
            tools.append({"tool": "get_customer_credit", "args": {"query": q}})
            return tools

    # 2i. Expenses: record or summarize
    if any(k in lower for k in ("expense", "expenses", "செலவு")):
        amt_m = re.search(r"(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)", lower)
        if amt_m and any(v in lower for v in ("add", "record", "log", "create", "spend", "spent", "paid")):
            amt = float(amt_m.group(1))
            cat = "OTHER"
            for ck, cv in (
                ("rent", "RENT"),
                ("electric", "ELECTRICITY"),
                ("eb ", "ELECTRICITY"),
                ("salary", "SALARIES"),
                ("salaries", "SALARIES"),
                ("transport", "TRANSPORT"),
                ("maint", "MAINTENANCE"),
                ("pack", "PACKAGING"),
            ):
                if ck in lower:
                    cat = cv
                    break
            title = re.sub(r"\b(add|record|log|create|new|expense|for|of|rs\.?|inr|₹|\d+(?:\.\d+)?)\b", " ", message, flags=re.IGNORECASE).strip() or f"{cat.title()} Expense"
            if "record_expense" not in tool_names:
                tools.append({"tool": "record_expense", "args": {"title": title, "amount": amt, "category": cat}})
            return tools
        if "get_expenses_summary" not in tool_names:
            tools.append({"tool": "get_expenses_summary", "args": {"limit": 15}})
            return tools

    # 2j. Purchase Order delete or tracking update (e.g., "delete PO-1001" or "mark PO-1001 received")
    po_m = re.search(r"\b(PO[-A-Z0-9]+)\b", message, re.IGNORECASE)
    if po_m:
        po_num = po_m.group(1).upper()
        if any(v in lower for v in ("delete", "remove", "cancel")):
            if "delete_purchase_order" not in tool_names:
                tools.append({"tool": "delete_purchase_order", "args": {"poNumber": po_num}})
            return tools
        for kw, status_val in (
            ("verif", "VERIFIED"),
            ("receiv", "RECEIVED"),
            ("deliver", "DELIVERY_IN_PROGRESS"),
            ("transit", "DELIVERY_IN_PROGRESS"),
            ("progress", "DELIVERY_IN_PROGRESS"),
            ("to order", "TO_ORDER"),
        ):
            if kw in lower:
                if "update_purchase_order_tracking" not in tool_names:
                    tools.append({"tool": "update_purchase_order_tracking", "args": {"poNumber": po_num, "trackingStatus": status_val}})
                return tools

    # 2k. Expiry alerts
    if any(k in lower for k in ("expir", "காலாவதி")):
        days_m = re.search(r"(\d+)\s*day", lower)
        days = int(days_m.group(1)) if days_m else 30
        if "get_expiry_alerts" not in tool_names:
            tools.append({"tool": "get_expiry_alerts", "args": {"days": days}})
        return tools

    # 2l. Loyalty points adjustment
    if "loyalty" in lower or "points" in lower:
        pts_m = re.search(r"(-?\d+)\s*(?:loyalty\s*)?points?", lower)
        if pts_m and any(v in lower for v in ("add", "give", "redeem", "deduct", "adjust")):
            pts = int(pts_m.group(1))
            if "redeem" in lower or "deduct" in lower:
                pts = -abs(pts)
            q = re.sub(r"\b(add|give|redeem|deduct|adjust|loyalty|points?|to|for|from|-?\d+)\b", " ", message, flags=re.IGNORECASE).strip()
            if q and "adjust_customer_loyalty_points" not in tool_names:
                tools.append({"tool": "adjust_customer_loyalty_points", "args": {"query": q, "points": pts}})
                return tools

    # 2m. Notifications / Settings / Recent Invoices
    if any(k in lower for k in ("notification", "unread alert", "alerts", "அறிவிப்பு")):
        if "get_notifications" not in tool_names:
            tools.append({"tool": "get_notifications", "args": {"unreadOnly": "unread" in lower}})
        return tools

    if any(k in lower for k in ("store setting", "gstin", "invoice prefix", "settings")):
        if "get_store_settings" not in tool_names:
            tools.append({"tool": "get_store_settings", "args": {}})
        return tools

    if any(k in lower for k in ("recent invoice", "show invoice", "list invoice", "find invoice", "recent bill")):
        inv_m = re.search(r"\b(INV[-A-Z0-9]+)\b", message, re.IGNORECASE)
        if "get_sales_invoices" not in tool_names:
            tools.append({"tool": "get_sales_invoices", "args": {"query": inv_m.group(1).upper() if inv_m else "", "limit": 10}})
        return _maybe_prepend_navigation(message, tools)

    # 2m-2. Supplier payment (e.g. "pay supplier ABC Traders 5000")
    if "supplier" in lower and any(v in lower for v in ("pay ", "paid ", "payment")):
        amt_m = re.search(r"(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)", lower)
        if amt_m:
            sup_q = re.sub(
                r"\b(pay|paid|record|supplier|payment|to|for|rs\.?|inr|₹|\d+(?:\.\d+)?)\b",
                " ",
                message,
                flags=re.IGNORECASE,
            ).strip()
            if sup_q and "record_supplier_payment" not in tool_names:
                tools.append({"tool": "record_supplier_payment", "args": {"supplierName": sup_q, "amount": float(amt_m.group(1))}})
                return _maybe_prepend_navigation(message, tools)

    # 2m-3. Update product price or rack (e.g. "change price of Tata Salt to 30" or "set rack of Ponni Rice to R2-S1")
    if any(v in lower for v in ("update ", "change ", "set ")) and ("price" in lower or "mrp" in lower or "rack" in lower):
        price_m = re.search(r"(?:price|mrp)\s*(?:of\s+(.+?)\s*)?(?:to|as|=)?\s*(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)", message, re.IGNORECASE)
        rack_m = re.search(r"rack\s*(?:of\s+(.+?)\s*)?(?:to|as|=)\s*([A-Za-z0-9\-]+)", message, re.IGNORECASE)
        if price_m:
            prod_q = (price_m.group(1) or re.sub(r"\b(update|change|set|product|selling|price|mrp|to|as|of|rs\.?|inr|₹|\d+(?:\.\d+)?)\b", " ", message, flags=re.IGNORECASE)).strip()
            if prod_q and "update_product_details" not in tool_names:
                field = "mrp" if "mrp" in lower else "sellingPrice"
                tools.append({"tool": "update_product_details", "args": {"query": prod_q, field: float(price_m.group(2))}})
                return _maybe_prepend_navigation(message, tools)
        if rack_m:
            prod_q = (rack_m.group(1) or re.sub(r"\b(update|change|set|product|rack|to|as|of)\b", " ", message, flags=re.IGNORECASE)).strip()
            if prod_q and "update_product_details" not in tool_names:
                tools.append({"tool": "update_product_details", "args": {"query": prod_q, "rack": rack_m.group(2).upper()}})
                return _maybe_prepend_navigation(message, tools)

    # 2m-4. Create customer (e.g. "add customer Karthik phone 9876543210")
    if "customer" in lower and any(v in lower for v in ("add ", "create ", "register ", "new ")):
        phone_m = re.search(r"\b(\d{10})\b", message)
        if phone_m:
            cname = re.sub(r"\b(add|create|register|new|customer|phone|mobile|number|\d{10})\b", " ", message, flags=re.IGNORECASE).strip()
            if cname and "create_customer" not in tool_names:
                tools.append({"tool": "create_customer", "args": {"fullName": cname, "phone": phone_m.group(1)}})
                return _maybe_prepend_navigation(message, tools)

    # 2m-5. Clear all verified POs
    if "clear" in lower and "verif" in lower:
        if "clear_verified_purchase_orders" not in tool_names:
            tools.append({"tool": "clear_verified_purchase_orders", "args": {}})
        return _maybe_prepend_navigation(message, tools)

    # 2m-6. Create supplier
    if "supplier" in lower and any(v in lower for v in ("add ", "create ", "register ", "new ")):
        phone_m = re.search(r"\b(\d{10})\b", message)
        if phone_m:
            sname = re.sub(r"\b(add|create|register|new|supplier|vendor|phone|mobile|number|\d{10})\b", " ", message, flags=re.IGNORECASE).strip()
            if sname and "create_supplier" not in tool_names:
                tools.append({"tool": "create_supplier", "args": {"businessName": sname, "phone": phone_m.group(1)}})
                return _maybe_prepend_navigation(message, tools)

    # 2m-7. Quotations (list or create)
    if "quotation" in lower or "quote" in lower:
        if any(v in lower for v in ("create", "make", "prepare", "new")):
            extracted = _extract_bill_items_from_text(re.sub(r"\b(quotation|quote)\b", " ", message, flags=re.IGNORECASE))
            if extracted and "create_quotation" not in tool_names:
                tools.append({"tool": "create_quotation", "args": {"items": extracted}})
                return _maybe_prepend_navigation(message, tools)
        if "get_quotations" not in tool_names:
            tools.append({"tool": "get_quotations", "args": {"limit": 10}})
        return _maybe_prepend_navigation(message, tools)

    # 2m-8. Categories & brands
    if "categor" in lower or "brand" in lower:
        if any(v in lower for v in ("add ", "create ", "new ")) and "categor" in lower:
            cat_name = re.sub(r"\b(add|create|new|category|categories)\b", " ", message, flags=re.IGNORECASE).strip()
            if cat_name and "create_category" not in tool_names:
                tools.append({"tool": "create_category", "args": {"name": cat_name}})
                return _maybe_prepend_navigation(message, tools)
        if "get_categories_and_brands" not in tool_names:
            tools.append({"tool": "get_categories_and_brands", "args": {}})
        return _maybe_prepend_navigation(message, tools)

    # 2m-9. Employees & Attendance
    if any(k in lower for k in ("attendance", "employee", "employees", "staff", "present", "absent", "half day", "leave", "ஊழியர்")):
        att_status = None
        for kw, st in (("present", "PRESENT"), ("absent", "ABSENT"), ("half day", "HALF_DAY"), ("half_day", "HALF_DAY"), ("leave", "LEAVE")):
            if kw in lower:
                att_status = st
                break
        if att_status and any(v in lower for v in ("mark ", "set ", "update ")):
            emp_name = re.sub(r"\b(mark|set|update|attendance|employee|staff|as|for|today|present|absent|half|day|leave)\b", " ", message, flags=re.IGNORECASE).strip()
            if emp_name and "mark_employee_attendance" not in tool_names:
                tools.append({"tool": "mark_employee_attendance", "args": {"employeeName": emp_name, "status": att_status}})
                return _maybe_prepend_navigation(message, tools)
        if "get_employees_summary" not in tool_names:
            tools.append({"tool": "get_employees_summary", "args": {}})
        return _maybe_prepend_navigation(message, tools)

    # 2m-10. Dashboard / Today Overview
    if any(k in lower for k in ("store summary", "today summary", "overview", "kpi", "dashboard summary", "store status")):
        if "get_dashboard_overview" not in tool_names:
            tools.append({"tool": "get_dashboard_overview", "args": {}})
        return tools

    # 2m-11. Implicit bill order like "20 packets of India Gate classic Basmati 1 kg"
    if not tools and re.match(r"^\s*\d+\s+(?:packets?|packs?|pcs?|pieces?|kgs?|liters?|bottles?|boxes?)?\s*(?:of\s+)?[a-zA-Z]", message, re.IGNORECASE):
        extracted = _extract_bill_items_from_text(message)
        if extracted:
            tools.append({"tool": "navigate_erp", "args": {"route": "/billing", "label": "Billing & POS"}})
            tools.append({"tool": "prepare_bill", "args": {"items": extracted, "paymentMethod": "CASH"}})
            return tools

    # 2n. Product search / rack / price / stock lookup
    if not tools and any(k in lower for k in ("find ", "search ", "where is ", "locate ", "rack of", "price of", "rate of", "stock of", "தேடு", "எங்கே")):
        q = re.sub(
            r"\b(find|search|check|locate|where is|rack of|stock of|price of|rate of|show|product|item|engae|iruku|irukku|தேடு|எங்கே|பொருள்)\b",
            " ",
            message,
            flags=re.IGNORECASE,
        )
        q = re.sub(r"[?!.,]+", " ", q).strip()
        if q:
            tools.append({"tool": "search_products", "args": {"query": q, "limit": 10}})
            return tools

    # 3. Explicit navigation request (e.g. "open Supplier management module", bare module name, or LLM reply claimed it opened a page)
    if not tools and (
        any(v in lower for v in ("open", "go to", "navigate", "switch to", "show me", "visit", "take me", "திற", "போ"))
        or any(v in reply_lower for v in ("opening ", "opened ", "navigating to "))
        or any(lower == k for keywords, _, _ in ROUTE_KEYWORDS for k in keywords)
    ):
        combined = f"{lower} {reply_lower}"
        for keywords, route, label in ROUTE_KEYWORDS:
            if any(k in combined for k in keywords):
                tools.append({"tool": "navigate_erp", "args": {"route": route, "label": label}})
                return tools

    # 4. If LLM reply claimed a theme change without emitting set_ui_theme
    if not tools and any(k in reply_lower for k in ("dark mode", "light mode", "dark theme", "light theme")):
        target_theme = "dark" if "dark" in reply_lower else "light"
        tools.append({"tool": "set_ui_theme", "args": {"theme": target_theme}})
        return tools

    return tools


class SmsOrchestrator:
    def __init__(self, indexer: CodebaseIndexer) -> None:
        self.indexer = indexer

    async def check_ollama(self) -> dict[str, Any]:
        try:
            async with httpx.AsyncClient(timeout=2.0) as client:
                r = await client.get(f"{settings.llama_server_url}/health")
                if r.status_code == 200:
                    return {
                        "reachable": True,
                        "backend": "llama-server",
                        "models": [settings.ollama_model],
                        "configured_model": settings.ollama_model,
                    }
        except Exception:
            pass

        try:
            async with httpx.AsyncClient(timeout=2.0) as client:
                resp = await client.get(f"{settings.ollama_base_url}/api/tags")
                if resp.status_code == 200:
                    models = [m.get("name") for m in resp.json().get("models", [])]
                    return {
                        "reachable": True,
                        "backend": "ollama",
                        "models": models,
                        "configured_model": settings.ollama_model,
                    }
        except Exception as exc:
            return {"reachable": False, "error": str(exc), "configured_model": settings.ollama_model}
        return {"reachable": False, "configured_model": settings.ollama_model}

    async def _call_llm(
        self,
        system_prompt: str,
        user_message: str,
        history: list[dict[str, str]] | None = None,
    ) -> str:
        messages = [{"role": "system", "content": system_prompt}]
        for h in (history or [])[-4:]:
            role = h.get("role")
            content = h.get("content")
            if role in ("user", "assistant") and content:
                messages.append({"role": role, "content": content})
        messages.append({"role": "user", "content": user_message})

        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                for attempt in range(4):
                    r = await client.post(
                        f"{settings.llama_server_url}/v1/chat/completions",
                        json={
                            "model": settings.ollama_model,
                            "messages": messages,
                            "temperature": 0.1,
                            "response_format": {"type": "json_object"},
                        },
                    )
                    if r.status_code == 200:
                        return r.json()["choices"][0]["message"]["content"]
                    if r.status_code == 503 and attempt < 3:
                        await asyncio.sleep(1.5)
                        continue
                    break
        except Exception:
            pass

        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.post(
                    f"{settings.ollama_base_url}/api/chat",
                    json={
                        "model": settings.ollama_model,
                        "stream": False,
                        "format": "json",
                        "messages": messages,
                    },
                )
                resp.raise_for_status()
                return resp.json().get("message", {}).get("content", "")
        except Exception as exc:
            raise OllamaUnavailableError(
                f"Local LLM is unreachable (checked {settings.llama_server_url} and {settings.ollama_base_url}): {exc}"
            ) from exc

    async def plan(
        self,
        message: str,
        permissions: list[str] | None = None,
        history: list[dict[str, str]] | None = None,
        erp_snapshot: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        lang = detect_language(message)
        perms = permissions or []
        code_context = self.indexer.search(message, top_k=5)

        tools_summary = [
            {"name": t.name, "args": [p.name for p in t.parameters]}
            for t in ERP_TOOLS
        ]
        routes_summary = [{"route": route, "label": label} for _, route, label in ROUTE_KEYWORDS]
        rag_snippets = [
            f"[{c['rel_path']} L{c['start_line']}] {c['snippet'][:420]}"
            for c in code_context
        ]

        system_prompt = (
            "You are SMS, an experienced Senior Full-Stack ERP Developer AND Departmental Store Operations Manager for Sree Murugan Stores.\n"
            "Understand English, Tamil, and Tanglish deeply. NEVER claim you changed theme, opened a page, or created a record without calling the matching tool!\n"
            "For codebase/architecture questions, answer accurately using CODEBASE_CONTEXT (citing exact files/functions). For business/profit advice, use get_profit_improvement_insights.\n"
            "Examples:\n"
            '- "Switch to dark mode" -> {"reply":"Switching to dark mode.","steps":["Applying dark theme"],"tool_calls":[{"tool":"set_ui_theme","args":{"theme":"dark"}}]}\n'
            '- "How to increase overall profit?" -> {"reply":"Analyzing live margins, expenses, and stock risks.","steps":["Analyzing 30-day profit, expenses & expiry risks"],"tool_calls":[{"tool":"get_profit_improvement_insights","args":{"days":30}}]}\n'
            '- "Open Supplier management" -> {"reply":"Opening Supplier Management.","steps":["Navigating to Supplier Management (/suppliers)"],"tool_calls":[{"tool":"navigate_erp","args":{"route":"/suppliers","label":"Supplier Management"}}]}\n'
            '- "Create a bill of ponni rice 5kg QTY 2" -> {"reply":"Preparing bill for Ponni Rice 5kg (Qty 2).","steps":["Navigating to Billing (/billing)","Searching Ponni Rice 5kg","Preparing bill preview"],"tool_calls":[{"tool":"navigate_erp","args":{"route":"/billing","label":"Billing & POS"}},{"tool":"prepare_bill","args":{"items":[{"query":"ponni rice 5kg","quantity":2}]}}]}\n'
            "Respond ONLY with valid JSON: {\"reply\": string, \"steps\": [string], \"tool_calls\": [{\"tool\": string, \"args\": object}]}.\n\n"
            f"USER_PERMISSIONS: {json.dumps(perms)}\n"
            f"LIVE_ERP_SNAPSHOT: {json.dumps(erp_snapshot or {})}\n"
            f"ERP_ROUTES: {json.dumps(routes_summary)}\n"
            f"ERP_TOOLS: {json.dumps(tools_summary)}\n"
            f"CODEBASE_CONTEXT: {json.dumps(rag_snippets)}"
        )

        content = await self._call_llm(system_prompt, message, history=history)
        try:
            parsed = json.loads(content)
        except json.JSONDecodeError as exc:
            raise RuntimeError(f"LLM returned invalid JSON: {content[:200]}") from exc

        raw_calls = parsed.get("tool_calls") or []
        if not raw_calls and isinstance(parsed.get("tool_call"), dict):
            raw_calls = [parsed["tool_call"]]

        valid_tools = []
        for tc in raw_calls:
            if not isinstance(tc, dict):
                continue
            tname = tc.get("tool") or tc.get("name")
            if tname and get_tool(tname):
                targs = tc.get("args") or tc.get("arguments") or tc.get("params") or {}
                if isinstance(targs, str):
                    try:
                        targs = json.loads(targs)
                    except Exception:
                        targs = {}
                valid_tools.append({"tool": tname, "args": targs if isinstance(targs, dict) else {}})

        llm_reply = str(parsed.get("reply") or "").strip()
        grounded_tools = _ground_tool_calls(message, valid_tools, llm_reply=llm_reply)
        steps = parsed.get("steps") or [
            f"Executing {t['tool'].replace('_', ' ')}" for t in grounded_tools
        ]

        return {
            "intent": "llm_planned",
            "language": lang,
            "steps": steps,
            "tool_calls": grounded_tools,
            "reply": llm_reply or ("Done." if grounded_tools else "Here is what I found."),
            "code_references": [
                {"rel_path": c["rel_path"], "start_line": c["start_line"], "end_line": c["end_line"]}
                for c in code_context
            ],
        }
