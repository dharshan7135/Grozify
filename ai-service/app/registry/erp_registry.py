from dataclasses import dataclass, asdict
from typing import Any


@dataclass(frozen=True)
class ErpToolParam:
    name: str
    type: str
    required: bool
    description: str
    validation: str = ""


@dataclass(frozen=True)
class ErpToolDef:
    name: str
    module: str
    description: str
    parameters: tuple[ErpToolParam, ...]
    required_permission: str | None
    requires_confirmation: bool
    backend_operation: str
    response_format: str


@dataclass(frozen=True)
class ErpModuleDef:
    id: str
    name: str
    route: str
    required_permission: str | None
    description: str
    capabilities: tuple[str, ...]


ERP_MODULES: tuple[ErpModuleDef, ...] = (
    ErpModuleDef(
        id="dashboard",
        name="Dashboard",
        route="/dashboard",
        required_permission="dashboard.view",
        description="Store operations cockpit with KPIs, financial summary, stock alerts, and charts.",
        capabilities=("Today's sales", "Stock summary", "Supplier pipeline", "Alerts"),
    ),
    ErpModuleDef(
        id="analytics",
        name="Analytics & Reports",
        route="/analytics",
        required_permission="reports.view",
        description="Date-ranged P&L, revenue, COGS, gross/net profit, top/slow products, and expenses.",
        capabilities=("Profit percentage", "Revenue vs COGS", "Inventory valuation", "Expense tracking"),
    ),
    ErpModuleDef(
        id="billing",
        name="POS & Billing",
        route="/billing",
        required_permission="pos.access",
        description="Counter POS billing, online order fulfillment, and sales invoice register.",
        capabilities=("Create bill", "Lookup barcode/SKU", "Apply loyalty/discount", "Cancel/return invoice"),
    ),
    ErpModuleDef(
        id="retail-sales",
        name="Retail Sales Entry",
        route="/retail-sales",
        required_permission="pos.access",
        description="Spreadsheet-style GST retail/wholesale billing with live rack location voice guidance.",
        capabilities=("GST billing", "Rack location announcement"),
    ),
    ErpModuleDef(
        id="quotations",
        name="Quotations",
        route="/quotations",
        required_permission="pos.access",
        description="Bulk customer quotations and conversion to bills.",
        capabilities=("Create quotation", "Convert quotation to bill"),
    ),
    ErpModuleDef(
        id="inventory",
        name="Products & Inventory",
        route="/inventory",
        required_permission="inventory.view",
        description="Product catalog, 2D/3D rack map (/racks), stock adjustments, transfers, reconciliation, and expiry.",
        capabilities=("Search products", "Check stock & rack", "Adjust/transfer stock", "FEFO expiry dashboard"),
    ),
    ErpModuleDef(
        id="suppliers",
        name="Suppliers & Purchases",
        route="/suppliers",
        required_permission="suppliers.view",
        description="Supplier directory, Kanban PO board, purchase orders (/purchases), goods receiving, and payments.",
        capabilities=("List suppliers", "Create PO", "Approve/receive PO", "Record supplier payment"),
    ),
    ErpModuleDef(
        id="customers",
        name="Customers, Loyalty & Credit",
        route="/customers",
        required_permission="customers.view",
        description="Customer directory, loyalty points (/loyalty), and credit receivables (/credit).",
        capabilities=("Find customer", "Check credit balance", "Record credit payment", "Adjust loyalty points"),
    ),
    ErpModuleDef(
        id="online-orders",
        name="Online Orders",
        route="/online-orders",
        required_permission="orders.view",
        description="Customer storefront orders management, status transitions, and delivery assignment.",
        capabilities=("List pending orders", "Update order status"),
    ),
    ErpModuleDef(
        id="picking",
        name="Invoice Product Picking",
        route="/sales",
        required_permission="pos.access",
        description="Voice-guided invoice/order product picking using Supabase rack & shelf locations.",
        capabilities=("Start picking session", "Guide by rack", "Mark collected/partial/unavailable"),
    ),
    ErpModuleDef(
        id="employees",
        name="Employees & Audit",
        route="/employees",
        required_permission="employees.view",
        description="Staff accounts, attendance, payroll, work logs, role permissions, and audit logs.",
        capabilities=("View staff", "View audit logs"),
    ),
    ErpModuleDef(
        id="settings",
        name="Store Settings",
        route="/settings",
        required_permission="settings.manage",
        description="Store identity, GST/invoice prefix, loyalty config, alert thresholds, and backups.",
        capabilities=("View settings", "Update settings"),
    ),
)


ERP_TOOLS: tuple[ErpToolDef, ...] = (
    ErpToolDef(
        name="navigate_erp",
        module="navigation",
        description="Navigate the Owner/Admin ERP interface to a specific module or record via React Router.",
        parameters=(
            ErpToolParam("route", "string", True, "Target ERP route, e.g. /dashboard, /inventory, /suppliers, /billing, /purchases, /analytics, /online-orders, /sales"),
            ErpToolParam("query", "string", False, "Optional query string, e.g. tab=racks&locate=Tata%20Salt"),
        ),
        required_permission=None,
        requires_confirmation=False,
        backend_operation="frontend:react-router-navigate",
        response_format="{ navigatedTo: string, label: string }",
    ),
    ErpToolDef(
        name="search_products",
        module="inventory",
        description="Search ERP products by English/Tamil name, SKU, or barcode; returns stock, prices, and rack/shelf location.",
        parameters=(
            ErpToolParam("query", "string", True, "Product name, Tamil/Tanglish alias, SKU, or barcode"),
            ErpToolParam("lowStockOnly", "boolean", False, "Filter only products at or below minStockLevel"),
            ErpToolParam("limit", "number", False, "Maximum results (default 10, max 50)"),
        ),
        required_permission="products.view",
        requires_confirmation=False,
        backend_operation="supabase:products.search",
        response_format="{ items: [{ id, name, nameTa, sku, sellingPrice, mrp, availableStock, minStockLevel, rack, rackNo, position }] }",
    ),
    ErpToolDef(
        name="get_low_stock_products",
        module="inventory",
        description="Retrieve all active products whose availableStock is at or below minStockLevel, along with assigned suppliers.",
        parameters=(
            ErpToolParam("includeOutOfStock", "boolean", False, "Include zero-stock items (default true)"),
        ),
        required_permission="inventory.view",
        requires_confirmation=False,
        backend_operation="supabase:inventory.lowStockWithSuppliers",
        response_format="{ count: number, items: [{ productId, name, availableStock, minStockLevel, suggestedReorderQty, suppliers }] }",
    ),
    ErpToolDef(
        name="prepare_bill",
        module="billing",
        description="Resolve products, check live stock, calculate GST/totals, and prepare a bill preview for confirmation (does not finalize).",
        parameters=(
            ErpToolParam("items", "array", True, "List of { productId or query, quantity, discountAmount? }", "quantity > 0"),
            ErpToolParam("customerId", "number", False, "Optional customer ID"),
            ErpToolParam("paymentMethod", "string", False, "CASH | UPI | CARD | CREDIT (default CASH)"),
        ),
        required_permission="pos.access",
        requires_confirmation=False,
        backend_operation="supabase:pos.prepareBill",
        response_format="{ previewId, items, subtotal, taxAmount, totalAmount, stockWarnings }",
    ),
    ErpToolDef(
        name="finalize_bill",
        module="billing",
        description="Finalize a confirmed bill in Supabase, deduct stock via FEFO, and generate an invoice number.",
        parameters=(
            ErpToolParam("previewId", "string", True, "Preview ID returned by prepare_bill"),
            ErpToolParam("idempotencyKey", "string", True, "Unique key preventing duplicate bill creation"),
            ErpToolParam("paymentMethod", "string", True, "CASH | UPI | CARD | CREDIT"),
        ),
        required_permission="pos.access",
        requires_confirmation=True,
        backend_operation="supabase:pos.finalizeBill",
        response_format="{ saleId, invoiceNumber, totalAmount, createdAt }",
    ),
    ErpToolDef(
        name="prepare_purchase_orders",
        module="suppliers",
        description="Group low-stock products by their assigned suppliers and prepare draft purchase orders for owner review.",
        parameters=(
            ErpToolParam("productIds", "array", False, "Optional specific low-stock product IDs; defaults to all low-stock items"),
        ),
        required_permission="purchases.write",
        requires_confirmation=False,
        backend_operation="supabase:purchases.prepareAutoPOs",
        response_format="{ proposedOrders: [{ supplierId, supplierName, items, subtotal, taxAmount, totalAmount }], unassignedProducts }",
    ),
    ErpToolDef(
        name="create_purchase_orders",
        module="suppliers",
        description="Create approved/draft purchase orders for confirmed supplier proposals.",
        parameters=(
            ErpToolParam("proposals", "array", True, "Confirmed supplier PO proposals from prepare_purchase_orders"),
            ErpToolParam("idempotencyKey", "string", True, "Unique key preventing duplicate PO creation"),
        ),
        required_permission="purchases.write",
        requires_confirmation=True,
        backend_operation="supabase:purchases.createBatch",
        response_format="{ createdOrders: [{ id, poNumber, supplierName, totalAmount }] }",
    ),
    ErpToolDef(
        name="adjust_inventory_stock",
        module="inventory",
        description="Execute a validated stock adjustment (STOCK_IN, STOCK_OUT, ADJUSTMENT, DAMAGE) after confirmation.",
        parameters=(
            ErpToolParam("productId", "number", True, "Target product ID"),
            ErpToolParam("type", "string", True, "STOCK_IN | STOCK_OUT | ADJUSTMENT | DAMAGE"),
            ErpToolParam("quantity", "number", True, "Quantity change", "quantity > 0"),
            ErpToolParam("reason", "string", True, "Audit reason for adjustment"),
        ),
        required_permission="inventory.adjust",
        requires_confirmation=True,
        backend_operation="supabase:inventory.adjust",
        response_format="{ productId, previousStock, newStock, transactionId }",
    ),
    ErpToolDef(
        name="get_sales_and_profit_analytics",
        module="analytics",
        description="Compute sales revenue, COGS, gross/net profit, and profit percentage for a date range (e.g. today, last 30 days).",
        parameters=(
            ErpToolParam("days", "number", False, "Number of days back from today (e.g. 1 for today, 30 for last 30 days)"),
            ErpToolParam("startDate", "string", False, "ISO start date YYYY-MM-DD"),
            ErpToolParam("endDate", "string", False, "ISO end date YYYY-MM-DD"),
        ),
        required_permission="reports.view",
        requires_confirmation=False,
        backend_operation="supabase:analytics.summary",
        response_format="{ revenue, cogs, grossProfit, netProfit, profitPercentage, invoiceCount }",
    ),
    ErpToolDef(
        name="get_pending_online_orders",
        module="online-orders",
        description="Retrieve customer online orders filtered by status (e.g. PLACED, CONFIRMED, PREPARING, READY_FOR_PICKUP).",
        parameters=(
            ErpToolParam("status", "string", False, "Order status filter"),
            ErpToolParam("limit", "number", False, "Maximum orders to return"),
        ),
        required_permission="orders.view",
        requires_confirmation=False,
        backend_operation="supabase:onlineOrders.list",
        response_format="{ count: number, orders: [{ id, orderNumber, status, fulfillmentType, totalAmount, items }] }",
    ),
    ErpToolDef(
        name="start_or_get_picking_session",
        module="picking",
        description="Create or retrieve an invoice-based product picking session sorted by rack/shelf location.",
        parameters=(
            ErpToolParam("invoiceNumber", "string", False, "POS Sale invoice number"),
            ErpToolParam("orderNumber", "string", False, "Online order number"),
            ErpToolParam("saleId", "number", False, "Sale ID"),
        ),
        required_permission="pos.access",
        requires_confirmation=False,
        backend_operation="supabase:picking.createOrGet",
        response_format="{ sessionId, referenceNumber, status, currentIndex, items }",
    ),
    ErpToolDef(
        name="update_picking_item",
        module="picking",
        description="Update picking status for a session item (COLLECTED, PARTIAL, UNAVAILABLE) without double-deducting stock.",
        parameters=(
            ErpToolParam("sessionId", "string", True, "Picking session ID"),
            ErpToolParam("productId", "number", True, "Product ID"),
            ErpToolParam("status", "string", True, "COLLECTED | PARTIAL | UNAVAILABLE | PENDING"),
            ErpToolParam("collectedQty", "number", False, "Quantity collected when PARTIAL"),
        ),
        required_permission="pos.access",
        requires_confirmation=False,
        backend_operation="supabase:picking.updateItem",
        response_format="{ sessionId, remainingCount, nextItem }",
    ),
    ErpToolDef(
        name="update_online_order_status",
        module="online-orders",
        description="Transition an online order to CONFIRMED, PREPARING, READY_FOR_PICKUP, OUT_FOR_DELIVERY, DELIVERED, or CANCELLED.",
        parameters=(
            ErpToolParam("orderNumber", "string", True, "Online order number, e.g. ORD-1001"),
            ErpToolParam("status", "string", True, "Target status"),
        ),
        required_permission="orders.manage",
        requires_confirmation=True,
        backend_operation="supabase:onlineOrders.updateStatus",
        response_format="{ orderId, orderNumber, previousStatus, newStatus }",
    ),
    ErpToolDef(
        name="get_customer_credit",
        module="customers",
        description="Look up a customer's profile, credit limit, and current credit balance.",
        parameters=(
            ErpToolParam("query", "string", True, "Customer name, phone, or customerCode"),
        ),
        required_permission="customers.view",
        requires_confirmation=False,
        backend_operation="supabase:customers.creditLookup",
        response_format="{ items: [{ id, fullName, phone, creditLimit, creditBalance }] }",
    ),
    ErpToolDef(
        name="get_supplier_pipeline_summary",
        module="suppliers",
        description="Get live supplier count and Purchase Order Kanban counts (TO_ORDER, DELIVERY_IN_PROGRESS, RECEIVED, VERIFIED).",
        parameters=(
            ErpToolParam("trackingStatus", "string", False, "Optional filter: TO_ORDER | DELIVERY_IN_PROGRESS | RECEIVED | VERIFIED"),
        ),
        required_permission="suppliers.view",
        requires_confirmation=False,
        backend_operation="supabase:suppliers.pipelineSummary",
        response_format="{ supplierCount, counts: { TO_ORDER, DELIVERY_IN_PROGRESS, RECEIVED, VERIFIED }, orders }",
    ),
)


def get_tool(name: str) -> dict[str, Any] | None:
    for t in ERP_TOOLS:
        if t.name == name:
            return asdict(t)
    return None


def list_tools() -> list[dict[str, Any]]:
    return [asdict(t) for t in ERP_TOOLS]


def list_modules() -> list[dict[str, Any]]:
    return [asdict(m) for m in ERP_MODULES]
