import asyncio
import json
import re
from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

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
    (("notes", "note", "zettelkasten", "குறிப்பு"), "/notes", "Notes"),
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

    # 0a. UI Theme / Dark Mode / Light Mode switching (can combine with other actions like "switch to dark mode and open billing")
    if any(k in lower for k in ("dark mode", "dark theme", "night mode", "light mode", "light theme", "toggle theme", "change theme")):
        target_theme = "dark" if ("dark" in lower or "night" in lower) else ("light" if "light" in lower else "toggle")
        if "set_ui_theme" not in tool_names:
            tools.append({"tool": "set_ui_theme", "args": {"theme": target_theme}})
            tool_names.add("set_ui_theme")
        if not any(w in lower for w in (" and ", " then ", " also ", "open ", "show ", "create ", "check ")):
            return tools

    # 0b. UI Language switching (including short forms like "To Tamil", "Tamil", "To English")
    if (
        any(k in lower for k in ("switch to tamil", "to tamil", "in tamil", "tamil mode", "change language to tamil", "தமிழ்", "switch to english", "to english", "in english", "english mode", "change language to english"))
        or lower in {"tamil", "english"}
    ):
        target_lang = "ta" if ("tamil" in lower or "தமிழ்" in lower) else "en"
        tools = [t for t in tools if t["tool"] != "set_ui_language"]
        tools.append({"tool": "set_ui_language", "args": {"language": target_lang}})
        tool_names.add("set_ui_language")
        if not any(w in lower for w in (" and ", " then ", " also ", "open ", "show ", "create ", "check ")):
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
    if "clear" not in lower and any(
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
    po_m = re.search(r"\b(PO[-A-Z]*\d+[-A-Z0-9]*)\b", message, re.IGNORECASE)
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

    # 2n. Product search / rack / price / stock / availability lookup
    if not tools and any(
        k in lower
        for k in (
            "find ",
            "search ",
            "where is ",
            "locate ",
            "rack of",
            "price of",
            "rate of",
            "stock of",
            "how much ",
            "available",
            "in stock",
            "தேடு",
            "எங்கே",
        )
    ):
        q = re.sub(
            r"\b(find|search|check|locate|where is|how much|is|are|there|available|in stock|rack of|stock of|price of|rate of|show|product|item|engae|iruku|irukku|தேடு|எங்கே|பொருள்)\b",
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


_BASE_CONVERSATIONAL_IDENTITY = (
    "You are SMS, the intelligent AI companion for Sree Murugan Stores.\n"
    "You communicate naturally with the store owner and authorized users.\n"
    "You understand English, Tamil, and Tanglish.\n"
    "You can have ordinary conversations, answer general questions, explain ERP features, "
    "retrieve actual store information, navigate modules, and perform approved ERP operations.\n"
    "You are not restricted to exact predefined user commands. Understand the meaning behind the user's words.\n"
    "Never invent database information or claim that an operation succeeded without verification.\n"
    "Use clean Markdown formatting (`### Headers`, `**bold**`, `*italic*`, bullet lists) when helpful. "
    "For large listings (more than 5 items), keep the chat preview concise (top 5 items) and let the user know they can download the full formatted PDF report from the chat.\n"
    "If you do not know something, explain it naturally.\n"
    "Be friendly, concise, helpful, and conversational.\n"
    "Do not expose internal implementation details, source code, file references, or retrieval metadata in normal conversations."
)

_REFUSAL_MARKERS = (
    "i'm sorry, but i can't assist",
    "i am sorry, but i can't assist",
    "cannot assist with that request",
    "can't assist with that request",
    "cannot help with that request",
    "not supported in this version",
    "i cannot fulfill this request",
    "as an ai, i cannot",
)

_TIME_MARKERS = (
    "what time",
    "current time",
    "time is it",
    "time now",
    "time enna",
    "mani enna",
    "ippo time",
    "ippo mani",
    "time sollu",
    "நேரம் என்ன",
    "மணி என்ன",
    "இப்போ மணி",
    "what is the date",
    "today's date",
    "today date",
    "innaiku date",
)

_GREETING_WORDS = {
    "hi",
    "hello",
    "hey",
    "hii",
    "helo",
    "vanakkam",
    "வணக்கம்",
    "good morning",
    "good afternoon",
    "good evening",
    "gm",
    "ge",
}

_EXPLANATION_MARKERS = (
    "explain",
    "what is ",
    "what are ",
    "how does ",
    "how do ",
    "how billing works",
    "how it works",
    "can you explain",
    "tell me about",
    "what can you do",
    "what do you do",
    "don't understand",
    "do not understand",
    "explain it simply",
    "simpler",
    "puriyala",
    "புரியல",
    "விளக்கு",
)

_ERP_DOMAIN_KEYWORDS = (
    "billing",
    "bill",
    "invoice",
    "pos",
    "inventory",
    "stock",
    "supplier",
    "suppliers",
    "purchase order",
    "po ",
    "rack",
    "expiry",
    "customer",
    "credit",
    "loyalty",
    "expense",
    "employee",
    "payroll",
    "attendance",
    "storefront",
    "quotation",
    "sree murugan",
    "our erp",
    "this erp",
    "in erp",
    "our store",
    "modules",
    "பில்",
    "ஸ்டாக்",
    "சப்ளையர்",
)

_READ_ACTION_MARKERS = (
    "how much",
    "how many",
    "available",
    "in stock",
    "low stock",
    "low-stock",
    "out of stock",
    "show ",
    "list ",
    "find ",
    "search ",
    "check ",
    "get ",
    "view ",
    "count",
    "எவ்வளவு",
    "இருக்கு",
)

_WRITE_TOOLS = {
    "prepare_bill",
    "create_bill",
    "adjust_inventory_stock",
    "update_online_order_status",
    "record_customer_credit_payment",
    "record_expense",
    "delete_purchase_order",
    "update_purchase_order_tracking",
    "adjust_customer_loyalty_points",
    "set_ui_theme",
    "set_ui_language",
}


def _get_kolkata_now() -> datetime:
    try:
        return datetime.now(ZoneInfo("Asia/Kolkata"))
    except Exception:
        return datetime.now(timezone(timedelta(hours=5, minutes=30)))


def _is_explicit_code_ref_request(message: str) -> bool:
    lower = (message or "").lower()
    return any(
        k in lower
        for k in (
            "file path",
            "filepath",
            "which file",
            "what file",
            "line number",
            "source file",
            "source code",
            "code reference",
            "codebase file",
            "cite file",
            "where in the code",
        )
    )


def _language_style_instruction(lang: str, message: str) -> str:
    if lang == "ta":
        return "Reply in natural, conversational Tamil (தமிழ்) matching the user's tone."
    if lang == "tanglish":
        return (
            "Reply in simple, natural Tanglish (everyday Tamil words written in English letters like 'boss', 'irukku', 'irukken', 'sollunga', 'panna', 'venum', 'time'). "
            "Do NOT invent weird or nonsensical words; keep it short, clear, and natural."
        )
    return "Reply in natural, friendly, concise English."


def _looks_like_gibberish(text: str, lang: str, user_message: str = "") -> bool:
    lower = (text or "").lower().strip()
    if not lower:
        return True
    # Known small-model Tanglish/Tamil hallucination patterns or CJK/Cyrillic bleed
    if re.search(r"[\u4e00-\u9fff\u0400-\u04ff]", text):
        return True
    if any(bad in lower for bad in ("uthiriyuma", "thiriyuma", "sivam,", "thirunavukararu", "kudi ", "நமக்கள்", "நமக்க,", "முக்கியமாக இருக்கிறான்")):
        return True
    if re.match(r"^[ea],\s+", lower):
        return True
    if re.search(r"(.{10,})\1{2,}", text):
        return True
    words = lower.split()
    if len(words) >= 8 and len(set(words)) / len(words) < 0.4:
        return True
    if user_message and lower.rstrip("?.!") == user_message.lower().strip().rstrip("?.!"):
        return True
    return False


def _looks_like_refusal(text: str) -> bool:
    lower = (text or "").lower().strip()
    return any(m in lower for m in _REFUSAL_MARKERS)


def _sanitize_conversational_reply(text: str, explicit_refs: bool = False) -> str:
    cleaned = (text or "").strip()
    if not cleaned:
        return ""
    if not explicit_refs:
        # Strip bracketed file/line tags like [StorefrontHero.jsx L190] or (formatters.js L1)
        cleaned = re.sub(
            r"[\[\(][^\]\)]*\.(?:jsx?|tsx?|py|sql|css|json)\s*(?:L\d+(?:-\d+)?)?[\]\)]",
            "",
            cleaned,
            flags=re.IGNORECASE,
        )
        # Strip bare inline file:line references if leaked
        cleaned = re.sub(
            r"\b[A-Za-z0-9_/-]+\.(?:jsx?|tsx?|py)\s+L\d+\b",
            "",
            cleaned,
            flags=re.IGNORECASE,
        )
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned


def _build_rag_query(message: str, history: list[dict[str, str]] | None = None) -> str:
    rag_query = message
    if len(message.split()) <= 6 and history:
        prev_user = next(
            (h.get("content", "") for h in reversed(history) if h.get("role") == "user" and h.get("content")),
            "",
        )
        if prev_user:
            rag_query = f"{prev_user} {message}"
    return rag_query


def _filter_relevant_rag_chunks(message: str, chunks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    lower = (message or "").lower()
    wants_storefront = any(k in lower for k in ("storefront", "hero", "landing", "website", "customer site"))
    filtered = [
        c for c in chunks
        if wants_storefront or "storefront" not in str(c.get("rel_path", "")).lower()
    ]
    return filtered or chunks


def _natural_conversational_fallback(message: str, lang: str) -> str:
    lower = (message or "").lower()
    if lang == "tanglish":
        if "ellame" in lower or "theriyuma" in lower:
            return "Ellame theriyadhu boss! Aana unga Sree Murugan Stores ERP-ku related-a enna venumnaalum help panna try panren!"
        if "panra" in lower or "pandringa" in lower:
            return "Unga store management-ku ready-a irukken boss! Enna help venum?"
        return "Sollunga boss! Unga Sree Murugan Stores ERP-la naan epdi help pannalam?"
    if lang == "ta":
        return "வணக்கம்! உங்கள் ஸ்ரீ முருகன் ஸ்டோர்ஸ் ERP வேலைகளுக்கு உதவத் தயாராக இருக்கிறேன். என்ன உதவி வேண்டும்?"
    if "who are you" in lower:
        return "I'm SMS, your Sree Murugan Stores ERP companion. I can help with inventory, billing, suppliers, and store analytics."
    if "how are you" in lower:
        return "I'm doing great! Ready to help you manage the store."
    return "I'm here to help with your Sree Murugan Stores ERP or answer your questions. What would you like to do?"


def _classify_query(
    message: str,
    grounded_tools: list[dict[str, Any]],
    history: list[dict[str, str]] | None = None,
) -> str:
    text = (message or "").strip()
    lower = text.lower()
    stripped = re.sub(r"[^\w\s\u0B80-\u0BFF]", "", lower).strip()

    # 1. Time / Date queries
    if any(m in lower for m in _TIME_MARKERS):
        return "TIME_QUERY"

    # 2. Pure greetings
    if stripped in _GREETING_WORDS or (len(stripped.split()) <= 3 and any(stripped.startswith(g + " ") for g in _GREETING_WORDS)):
        return "GREETING"

    # 3. Conversation meta-questions (referring to earlier turns or asking for simpler explanation)
    if any(
        k in lower
        for k in (
            "ask you earlier",
            "asked you earlier",
            "what did i ask",
            "earlier question",
            "previous question",
            "don't understand",
            "do not understand",
            "explain it simply",
            "explain simply",
            "simpler",
            "puriyala",
            "புரியல",
        )
    ):
        return "CASUAL_CONVERSATION"

    # 4. Ambiguous quantity + product action without explicit target (bill vs stock vs PO)
    ambiguous_add = re.search(
        r"^\s*(?:add|put|include|enter)\s+\d+(?:\.\d+)?\s*(?:kg|g|grams?|l|ltr|litres?|packets?|pcs|pieces|units?|bags?|bottles?)?\s+(?:of\s+)?[a-z\u0B80-\u0BFF]",
        lower,
    )
    has_explicit_target = any(
        t in lower
        for t in (
            "bill",
            "invoice",
            "cart",
            "pos",
            "stock",
            "inventory",
            "damage",
            "purchase order",
            "po ",
            "supplier",
            "expense",
            "points",
            "loyalty",
        )
    )
    if ambiguous_add and not has_explicit_target:
        return "CLARIFICATION_REQUIRED"

    # 5. Explanatory / conceptual questions ("Explain inventory management", "What is ERP?", "What can you do?")
    is_explanatory = any(m in lower for m in _EXPLANATION_MARKERS)
    if is_explanatory and not any(v in lower for v in ("open ", "go to ", "navigate ", "create ", "add ", "delete ")):
        if any(k in lower for k in _ERP_DOMAIN_KEYWORDS) or any(
            k in lower for k in ("you do", "your features", "can you", "help me with", "capabilities")
        ):
            return "ERP_KNOWLEDGE"
        return "GENERAL_KNOWLEDGE"

    # 6. Grounded ERP tool operations / navigation
    if grounded_tools:
        tool_names = [t.get("tool", "") for t in grounded_tools]
        if len(grounded_tools) > 1 and any(t != "navigate_erp" for t in tool_names):
            return "MULTI_STEP_TASK"
        if tool_names == ["navigate_erp"]:
            return "ERP_NAVIGATION"
        if any(t in _WRITE_TOOLS for t in tool_names):
            return "ERP_WRITE_OPERATION"
        return "ERP_READ_OPERATION"

    # 7. Ungrounded ERP read/write/navigation signals (e.g. "How much rice is available?")
    has_read_signal = any(m in lower for m in _READ_ACTION_MARKERS)
    has_erp_signal = any(k in lower for k in _ERP_DOMAIN_KEYWORDS) or any(
        w in lower for w in ("rice", "dal", "oil", "sugar", "atta", "product", "item", "price", "mrp")
    )
    if has_read_signal and (has_erp_signal or "?" in text):
        # Distinguish "What is X?" general knowledge from store availability/lookup
        if lower.startswith(("what is ", "who is ", "why is ")) and not any(
            a in lower for a in ("available", "in stock", "price", "our ", "store")
        ):
            return "GENERAL_KNOWLEDGE"
        return "ERP_READ_OPERATION"

    if has_erp_signal:
        return "ERP_KNOWLEDGE"

    # 8. General knowledge vs casual conversation
    if any(k in lower for k in ("how are you", "how r u", "who are you", "epdi iruk", "enna panra", "சௌக்கியமா")):
        return "CASUAL_CONVERSATION"
    if any(lower.startswith(p) for p in ("what is ", "why ", "how ", "define ", "tell me what ")) and len(lower.split()) >= 3:
        return "GENERAL_KNOWLEDGE"

    return "CASUAL_CONVERSATION"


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
        json_mode: bool = True,
        temperature: float = 0.1,
    ) -> str:
        messages = [{"role": "system", "content": system_prompt}]
        for h in (history or [])[-6:]:
            role = h.get("role")
            content = h.get("content")
            if role in ("user", "assistant") and content:
                messages.append({"role": role, "content": content[:400]})
        messages.append({"role": "user", "content": user_message})

        llama_payload: dict[str, Any] = {
            "model": settings.ollama_model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": 350,
        }
        if json_mode:
            llama_payload["response_format"] = {"type": "json_object"}

        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=1.5)) as client:
                for attempt in range(4):
                    r = await client.post(
                        f"{settings.llama_server_url}/v1/chat/completions",
                        json=llama_payload,
                    )
                    if r.status_code == 200:
                        return r.json()["choices"][0]["message"]["content"]
                    if r.status_code == 503 and attempt < 3:
                        await asyncio.sleep(1.5)
                        continue
                    break
        except Exception:
            pass

        ollama_payload: dict[str, Any] = {
            "model": settings.ollama_model,
            "stream": False,
            "messages": messages,
            "options": {"temperature": temperature, "num_predict": 350},
        }
        if json_mode:
            ollama_payload["format"] = "json"

        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=3.0)) as client:
                resp = await client.post(
                    f"{settings.ollama_base_url}/api/chat",
                    json=ollama_payload,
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
        explicit_refs = _is_explicit_code_ref_request(message)

        # Pre-ground deterministic ERP tools to inform classification
        grounded_preview = _ground_tool_calls(message, [], llm_reply="")
        category = _classify_query(message, grounded_preview, history=history)
        language_instruction = _language_style_instruction(lang, message)

        # Path A: Current time / date in Asia/Kolkata
        if category == "TIME_QUERY":
            now_ist = _get_kolkata_now()
            time_str_12 = now_ist.strftime("%I:%M %p").lstrip("0")
            date_str = now_ist.strftime("%A, %d %B %Y")
            system_prompt = (
                f"{_BASE_CONVERSATIONAL_IDENTITY}\n"
                f"{language_instruction}\n"
                f"CURRENT_LOCAL_TIME (Asia/Kolkata): {time_str_12} on {date_str}.\n"
                "Answer the user's time/date question naturally, concisely, and warmly using this exact local time. "
                "Do not output JSON or file paths."
            )
            reply = await self._call_llm(system_prompt, message, history=history, json_mode=False, temperature=0.2)
            reply = _sanitize_conversational_reply(reply, explicit_refs=False)
            hour_token = now_ist.strftime("%I").lstrip("0")
            has_real_time = hour_token in reply and ("am" in reply.lower() or "pm" in reply.lower()) and "?" not in reply
            if not reply or _looks_like_refusal(reply) or _looks_like_gibberish(reply, lang, message) or not has_real_time:
                if lang == "tanglish":
                    reply = f"Ippo time {time_str_12} IST ({date_str}) boss!"
                elif lang == "ta":
                    reply = f"இப்போது நேரம் {time_str_12} IST ({date_str})."
                else:
                    reply = f"It is currently {time_str_12} IST ({date_str})."
            return {
                "intent": "TIME_QUERY",
                "language": lang,
                "steps": [],
                "tool_calls": [],
                "reply": reply,
                "code_references": [],
            }

        # Path B: Ambiguous operational request -> ask one clear clarification question
        if category == "CLARIFICATION_REQUIRED":
            system_prompt = (
                f"{_BASE_CONVERSATIONAL_IDENTITY}\n"
                f"{language_instruction}\n"
                "The user's request could mean more than one ERP action (for example: adding an item to a customer bill/invoice, "
                "adding stock to inventory, or creating a supplier purchase order). "
                "Ask ONE short, friendly clarification question to confirm what they want to do. "
                "Do not claim any action was executed yet. Do not output JSON or file paths."
            )
            reply = await self._call_llm(system_prompt, message, history=history, json_mode=False, temperature=0.2)
            reply = _sanitize_conversational_reply(reply, explicit_refs=False)
            claims_execution = any(
                w in reply.lower()
                for w in ("adding ", "added ", "i have added", "created ", "updated ", "sure, adding")
            )
            if not reply or _looks_like_refusal(reply) or _looks_like_gibberish(reply, lang, message) or claims_execution or "?" not in reply:
                if lang == "tanglish":
                    reply = "Idha customer bill-la add pannanuma, illa inventory stock-la add pannanuma boss?"
                elif lang == "ta":
                    reply = "இதை வாடிக்கையாளர் பில்லில் சேர்க்கவா, அல்லது ஸ்டாக் இருப்பு (Inventory)-ல் சேர்க்கவா?"
                else:
                    reply = (
                        "Just to confirm — would you like to add this to a customer bill, update inventory stock, or create a supplier purchase order?"
                    )
            return {
                "intent": "CLARIFICATION_REQUIRED",
                "language": lang,
                "steps": [],
                "tool_calls": [],
                "reply": reply,
                "code_references": [],
            }

        # Path C: Greeting, Casual Conversation, or General Knowledge (NO RAG, NO 37-tool dump)
        if category in ("GREETING", "CASUAL_CONVERSATION", "GENERAL_KNOWLEDGE"):
            extra_hint = ""
            if category == "GENERAL_KNOWLEDGE":
                extra_hint = (
                    "Answer the general question clearly, accurately, and concisely. "
                    "If helpful, briefly connect it to how retail stores use it, without inventing fake store numbers."
                )
            else:
                extra_hint = (
                    "Respond warmly and naturally like a helpful human store companion. "
                    "If the user asks what you asked earlier or to explain something simpler, use the conversation history."
                )
            system_prompt = (
                f"{_BASE_CONVERSATIONAL_IDENTITY}\n"
                f"{language_instruction}\n"
                f"{extra_hint}\n"
                "Never refuse harmless conversation or general questions. Do not output JSON, code blocks, or file paths."
            )
            reply = await self._call_llm(system_prompt, message, history=history, json_mode=False, temperature=0.35)
            reply = _sanitize_conversational_reply(reply, explicit_refs=False)
            if not reply or _looks_like_refusal(reply) or _looks_like_gibberish(reply, lang, message):
                reply = _natural_conversational_fallback(message, lang)
            return {
                "intent": category,
                "language": lang,
                "steps": [],
                "tool_calls": [],
                "reply": reply,
                "code_references": [],
            }

        # Path D: ERP Knowledge / How-to / Capabilities (RAG internal only, no leaked refs unless requested)
        if category == "ERP_KNOWLEDGE":
            rag_query = _build_rag_query(message, history)
            raw_context = self.indexer.search(rag_query, top_k=6)
            filtered_context = _filter_relevant_rag_chunks(message, raw_context)
            internal_notes = "\n".join(
                f"- {c['snippet'][:360]}" for c in filtered_context[:4]
            )
            modules_overview = ", ".join(m.name for m in ERP_MODULES)
            system_prompt = (
                f"{_BASE_CONVERSATIONAL_IDENTITY}\n"
                f"{language_instruction}\n"
                f"AVAILABLE_ERP_MODULES: {modules_overview}\n"
                f"INTERNAL_ERP_NOTES:\n{internal_notes}\n\n"
                "Explain the answer clearly in plain, user-friendly language based on the ERP's real capabilities. "
                "Do NOT mention file names, .jsx/.js/.py paths, line numbers, or raw JSON unless the user explicitly asked for source references."
            )
            reply = await self._call_llm(system_prompt, message, history=history, json_mode=False, temperature=0.25)
            reply = _sanitize_conversational_reply(reply, explicit_refs=explicit_refs)
            if not reply or _looks_like_refusal(reply):
                reply = (
                    "In our Sree Murugan Stores ERP, I can help you with Billing & POS, Stock & Inventory, "
                    "Supplier Management, Purchase Orders, Customer Credit, Analytics, and Store Settings."
                )
            return {
                "intent": "ERP_KNOWLEDGE",
                "language": lang,
                "steps": [],
                "tool_calls": [],
                "reply": reply,
                "code_references": (
                    [
                        {"rel_path": c["rel_path"], "start_line": c["start_line"], "end_line": c["end_line"]}
                        for c in filtered_context[:4]
                    ]
                    if explicit_refs
                    else []
                ),
            }

        # Path E: ERP Navigation, Read/Write Operations, Multi-step Tasks
        if category == "ERP_NAVIGATION" and grounded_preview:
            nav_target = grounded_preview[0]["args"]
            nav_label = nav_target.get("label", "the requested module")
            nav_prompt = (
                f"{_BASE_CONVERSATIONAL_IDENTITY}\n"
                f"{language_instruction}\n"
                f"You are opening {nav_label} for the user right now. Reply in ONE short, friendly sentence. "
                "Do not output JSON or file paths."
            )
            nav_reply = await self._call_llm(nav_prompt, message, history=history, json_mode=False, temperature=0.2)
            nav_reply = _sanitize_conversational_reply(nav_reply, explicit_refs=False)
            if not nav_reply or _looks_like_refusal(nav_reply) or _looks_like_gibberish(nav_reply, lang, message):
                if lang == "ta":
                    nav_reply = f"{nav_label} திறக்கப்படுகிறது."
                elif lang == "tanglish":
                    nav_reply = f"{nav_label} open panren boss!"
                else:
                    nav_reply = f"Opening {nav_label}."
            return {
                "intent": category,
                "language": lang,
                "steps": [f"Navigating to {nav_label} ({nav_target.get('route', '')})"],
                "tool_calls": grounded_preview,
                "reply": nav_reply,
                "code_references": [],
            }

        rag_query = _build_rag_query(message, history)
        raw_context = self.indexer.search(rag_query, top_k=4) if explicit_refs else []
        if grounded_preview:
            grounded_names = {t["tool"] for t in grounded_preview} | {"navigate_erp"}
            tools_summary = [
                {"name": t.name, "args": [p.name for p in t.parameters]}
                for t in ERP_TOOLS
                if t.name in grounded_names
            ]
        else:
            tools_summary = [
                {"name": t.name, "args": [p.name for p in t.parameters]}
                for t in ERP_TOOLS
            ]
        routes_summary = [{"route": route, "label": label} for _, route, label in ROUTE_KEYWORDS]
        rag_snippets = [
            f"[{c['rel_path']} L{c['start_line']}] {c['snippet'][:360]}"
            for c in raw_context
        ]

        system_prompt = (
            f"{_BASE_CONVERSATIONAL_IDENTITY}\n"
            f"{language_instruction}\n"
            "NEVER claim you changed theme, opened a page, or created/updated a record without calling the matching tool!\n"
            "Examples:\n"
            '- "Switch to dark mode" -> {"reply":"Switching to dark mode.","steps":["Applying dark theme"],"tool_calls":[{"tool":"set_ui_theme","args":{"theme":"dark"}}]}\n'
            '- "How to increase overall profit?" -> {"reply":"Analyzing live margins, expenses, and stock risks.","steps":["Analyzing 30-day profit, expenses & expiry risks"],"tool_calls":[{"tool":"get_profit_improvement_insights","args":{"days":30}}]}\n'
            '- "Open Supplier management" -> {"reply":"Opening Supplier Management.","steps":["Navigating to Supplier Management (/suppliers)"],"tool_calls":[{"tool":"navigate_erp","args":{"route":"/suppliers","label":"Supplier Management"}}]}\n'
            '- "Create a bill of ponni rice 5kg QTY 2" -> {"reply":"Preparing bill for Ponni Rice 5kg (Qty 2).","steps":["Navigating to Billing (/billing)","Searching Ponni Rice 5kg","Preparing bill preview"],"tool_calls":[{"tool":"navigate_erp","args":{"route":"/billing","label":"Billing & POS"}},{"tool":"prepare_bill","args":{"items":[{"query":"ponni rice 5kg","quantity":2}]}}]}\n'
            "Respond ONLY with valid JSON: {\"reply\": string, \"steps\": [string], \"tool_calls\": [{\"tool\": string, \"args\": object}]}.\n\n"
            f"USER_PERMISSIONS: {json.dumps(perms)}\n"
            f"LIVE_ERP_SNAPSHOT: {json.dumps(erp_snapshot or {})}\n"
            f"ERP_ROUTES: {json.dumps(routes_summary)}\n"
            f"ERP_TOOLS: {json.dumps(tools_summary)}"
            + (f"\nCODEBASE_CONTEXT: {json.dumps(rag_snippets)}" if rag_snippets else "")
        )

        content = await self._call_llm(system_prompt, message, history=history, json_mode=True, temperature=0.1)
        try:
            parsed = json.loads(content)
        except json.JSONDecodeError as exc:
            raise RuntimeError(f"LLM returned invalid JSON: {content[:200]}") from exc

        raw_calls = parsed.get("tool_calls") or []
        if not raw_calls and isinstance(parsed.get("tool_call"), dict):
            raw_calls = [parsed["tool_call"]]

        valid_routes = {route for _, route, _ in ROUTE_KEYWORDS} | {"/dashboard", "/settings", "/products"}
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
                if not isinstance(targs, dict):
                    targs = {}
                if tname == "navigate_erp" and targs.get("route") not in valid_routes:
                    continue
                valid_tools.append({"tool": tname, "args": targs})

        llm_reply = _sanitize_conversational_reply(str(parsed.get("reply") or "").strip(), explicit_refs=explicit_refs)
        grounded_tools = _ground_tool_calls(message, valid_tools, llm_reply=llm_reply)
        if grounded_tools and (
            _looks_like_refusal(llm_reply)
            or "don't have access" in llm_reply.lower()
            or "do not have access" in llm_reply.lower()
        ):
            llm_reply = "Checking live store records now."
        if category == "ERP_READ_OPERATION" and grounded_tools and not erp_snapshot:
            # Prevent 1.5B model from inventing stock numbers/prices before the tool executes
            if re.search(r"\b\d+(?:\.\d+)?\s*(?:kg|g|grams?|l|ltr|litres?|packets?|pcs|units?|₹|rs\.?)\b", llm_reply, re.IGNORECASE):
                llm_reply = "Checking live store inventory records now."
        steps = parsed.get("steps") or [
            f"Executing {t['tool'].replace('_', ' ')}" for t in grounded_tools
        ]

        return {
            "intent": category,
            "language": lang,
            "steps": steps,
            "tool_calls": grounded_tools,
            "reply": llm_reply or ("Done." if grounded_tools else "Here is what I found."),
            "code_references": (
                [
                    {"rel_path": c["rel_path"], "start_line": c["start_line"], "end_line": c["end_line"]}
                    for c in raw_context
                ]
                if explicit_refs
                else []
            ),
        }
