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
    ErpModuleDef(
        id="expenses",
        name="Expense Tracker",
        route="/expenses",
        required_permission="expenses.manage",
        description="Track store operating expenses (RENT, ELECTRICITY, SALARIES, TRANSPORT, MAINTENANCE, PACKAGING, OTHER) and profit impact.",
        capabilities=("List expenses", "Summarize expense categories", "Record new expense"),
    ),
    ErpModuleDef(
        id="racks",
        name="2D & 3D Rack Map",
        route="/racks",
        required_permission="inventory.view",
        description="Interactive 2D and 3D store floorplan showing rack/shelf coordinates and product locations.",
        capabilities=("Locate product on rack map", "Inspect shelf stock in 2D/3D"),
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
    ErpToolDef(
        name="get_expenses_summary",
        module="expenses",
        description="List recent store expenses and category totals (RENT, ELECTRICITY, SALARIES, TRANSPORT, MAINTENANCE, PACKAGING, OTHER).",
        parameters=(
            ErpToolParam("category", "string", False, "Optional category filter"),
            ErpToolParam("limit", "number", False, "Maximum expense rows (default 15)"),
        ),
        required_permission="reports.financial",
        requires_confirmation=False,
        backend_operation="supabase:expenses.summary",
        response_format="{ totalAmount, count, byCategory, items }",
    ),
    ErpToolDef(
        name="record_expense",
        module="expenses",
        description="Record a new store operating expense in Supabase (requires owner confirmation).",
        parameters=(
            ErpToolParam("title", "string", True, "Short description, e.g. Electricity Bill or Shop Rent"),
            ErpToolParam("amount", "number", True, "Expense amount in INR"),
            ErpToolParam("category", "string", False, "RENT | ELECTRICITY | SALARIES | TRANSPORT | MAINTENANCE | PACKAGING | OTHER"),
            ErpToolParam("notes", "string", False, "Optional note"),
        ),
        required_permission="expenses.manage",
        requires_confirmation=True,
        backend_operation="supabase:expenses.create",
        response_format="{ expenseId, title, category, amount }",
    ),
    ErpToolDef(
        name="update_purchase_order_tracking",
        module="suppliers",
        description="Move a Purchase Order along the tracking workflow (TO_ORDER, DELIVERY_IN_PROGRESS, RECEIVED, VERIFIED) with owner confirmation.",
        parameters=(
            ErpToolParam("poNumber", "string", True, "PO number or supplier name, e.g. PO-1001"),
            ErpToolParam("trackingStatus", "string", True, "TO_ORDER | DELIVERY_IN_PROGRESS | RECEIVED | VERIFIED"),
        ),
        required_permission="purchases.approve",
        requires_confirmation=True,
        backend_operation="supabase:purchases.updateTracking",
        response_format="{ poId, poNumber, previousStatus, newStatus }",
    ),
    ErpToolDef(
        name="delete_purchase_order",
        module="suppliers",
        description="Delete a Purchase Order from Supplier Management (requires owner confirmation).",
        parameters=(
            ErpToolParam("poNumber", "string", True, "PO number to delete, e.g. PO-1001"),
        ),
        required_permission="purchases.write",
        requires_confirmation=True,
        backend_operation="supabase:purchases.delete",
        response_format="{ poId, poNumber, deleted }",
    ),
    ErpToolDef(
        name="record_supplier_payment",
        module="suppliers",
        description="Record a payment made to a supplier against outstanding balance (requires owner confirmation).",
        parameters=(
            ErpToolParam("supplierName", "string", True, "Supplier name or code"),
            ErpToolParam("amount", "number", True, "Payment amount in INR"),
            ErpToolParam("paymentMode", "string", False, "CASH | UPI | BANK_TRANSFER | CHEQUE"),
        ),
        required_permission="suppliers.write",
        requires_confirmation=True,
        backend_operation="supabase:suppliers.recordPayment",
        response_format="{ supplierId, supplierName, paidAmount, remainingBalance }",
    ),
    ErpToolDef(
        name="create_product",
        module="inventory",
        description="Create a new product in the ERP catalog with price, stock, and optional rack location (requires owner confirmation).",
        parameters=(
            ErpToolParam("name", "string", True, "Product name"),
            ErpToolParam("sellingPrice", "number", True, "Selling price in INR"),
            ErpToolParam("costPrice", "number", False, "Cost price in INR"),
            ErpToolParam("mrp", "number", False, "Maximum Retail Price"),
            ErpToolParam("availableStock", "number", False, "Opening stock quantity"),
            ErpToolParam("unit", "string", False, "Unit, e.g. pcs, kg, l, pkt"),
            ErpToolParam("rack", "string", False, "Rack/shelf code, e.g. R1-S2"),
        ),
        required_permission="products.write",
        requires_confirmation=True,
        backend_operation="supabase:products.create",
        response_format="{ productId, sku, name, sellingPrice, availableStock }",
    ),
    ErpToolDef(
        name="update_product_details",
        module="inventory",
        description="Update an existing product's sellingPrice, mrp, minStockLevel, or rack/position location (requires owner confirmation).",
        parameters=(
            ErpToolParam("query", "string", True, "Product name or SKU"),
            ErpToolParam("sellingPrice", "number", False, "New selling price in INR"),
            ErpToolParam("mrp", "number", False, "New MRP in INR"),
            ErpToolParam("minStockLevel", "number", False, "New minimum stock alert level"),
            ErpToolParam("rack", "string", False, "New rack/shelf code"),
        ),
        required_permission="products.write",
        requires_confirmation=True,
        backend_operation="supabase:products.update",
        response_format="{ productId, name, sellingPrice, mrp, rack }",
    ),
    ErpToolDef(
        name="get_expiry_alerts",
        module="inventory",
        description="List expired and near-expiry product batches within the specified days threshold (default 30 days).",
        parameters=(
            ErpToolParam("days", "number", False, "Lookahead window in days (default 30)"),
        ),
        required_permission="expiry.manage",
        requires_confirmation=False,
        backend_operation="supabase:inventory.expiryAlerts",
        response_format="{ expiredCount, expiringSoonCount, items }",
    ),
    ErpToolDef(
        name="record_customer_credit_payment",
        module="customers",
        description="Record a credit/udhaar repayment from a customer (requires owner confirmation).",
        parameters=(
            ErpToolParam("query", "string", True, "Customer name or phone"),
            ErpToolParam("amount", "number", True, "Repayment amount in INR"),
        ),
        required_permission="credit.manage",
        requires_confirmation=True,
        backend_operation="supabase:customers.recordCreditPayment",
        response_format="{ customerId, fullName, paidAmount, remainingBalance }",
    ),
    ErpToolDef(
        name="adjust_customer_loyalty_points",
        module="customers",
        description="Add or redeem loyalty points for a customer (requires owner confirmation).",
        parameters=(
            ErpToolParam("query", "string", True, "Customer name or phone"),
            ErpToolParam("points", "number", True, "Positive to add or negative to redeem"),
            ErpToolParam("reason", "string", False, "Reason for adjustment"),
        ),
        required_permission="loyalty.manage",
        requires_confirmation=True,
        backend_operation="supabase:customers.adjustLoyalty",
        response_format="{ customerId, fullName, delta, newPoints }",
    ),
    ErpToolDef(
        name="create_customer",
        module="customers",
        description="Register a new customer in the ERP CRM (requires owner confirmation).",
        parameters=(
            ErpToolParam("fullName", "string", True, "Customer full name"),
            ErpToolParam("phone", "string", True, "10-digit phone number"),
            ErpToolParam("creditLimit", "number", False, "Optional credit limit in INR"),
        ),
        required_permission="customers.write",
        requires_confirmation=True,
        backend_operation="supabase:customers.create",
        response_format="{ customerId, customerCode, fullName, phone }",
    ),
    ErpToolDef(
        name="get_sales_invoices",
        module="sales",
        description="Search or list recent sales invoices / bills by invoice number, customer name, or payment mode.",
        parameters=(
            ErpToolParam("query", "string", False, "Optional invoice number or customer name"),
            ErpToolParam("limit", "number", False, "Maximum invoices to return (default 10)"),
        ),
        required_permission="sales.view",
        requires_confirmation=False,
        backend_operation="supabase:sales.list",
        response_format="{ count, totalAmount, items }",
    ),
    ErpToolDef(
        name="get_notifications",
        module="navigation",
        description="Fetch unread and recent store notifications (low stock, expiry, online order alerts).",
        parameters=(
            ErpToolParam("unreadOnly", "boolean", False, "Only return unread notifications (default false)"),
        ),
        required_permission="dashboard.view",
        requires_confirmation=False,
        backend_operation="supabase:notifications.list",
        response_format="{ unreadCount, items }",
    ),
    ErpToolDef(
        name="get_store_settings",
        module="settings",
        description="Read current Sree Murugan Stores ERP settings (store name, GSTIN, invoice prefix, loyalty rate, alert thresholds).",
        parameters=(),
        required_permission="settings.manage",
        requires_confirmation=False,
        backend_operation="supabase:settings.get",
        response_format="{ storeName, gstin, invoicePrefix, lowStockThreshold, expiryAlertDays }",
    ),
    ErpToolDef(
        name="get_dashboard_overview",
        module="dashboard",
        description="Get complete live store KPIs: today's sales, profit, low-stock count, expiry alerts, pending online orders, and unread notifications.",
        parameters=(),
        required_permission="dashboard.view",
        requires_confirmation=False,
        backend_operation="supabase:dashboard.overview",
        response_format="{ todaySales, todayInvoices, lowStockCount, expiryAlertCount, pendingOrdersCount, unreadNotifications }",
    ),
    ErpToolDef(
        name="get_quotations",
        module="quotations",
        description="List or search customer price quotations.",
        parameters=(
            ErpToolParam("query", "string", False, "Optional quotation number or customer name"),
            ErpToolParam("limit", "number", False, "Maximum quotations (default 10)"),
        ),
        required_permission="pos.access",
        requires_confirmation=False,
        backend_operation="supabase:quotations.list",
        response_format="{ count, items }",
    ),
    ErpToolDef(
        name="create_quotation",
        module="quotations",
        description="Create a customer price quotation without deducting stock (requires owner confirmation).",
        parameters=(
            ErpToolParam("items", "array", True, "Array of { query: string, quantity: number }"),
            ErpToolParam("customerName", "string", False, "Optional customer name"),
        ),
        required_permission="pos.access",
        requires_confirmation=True,
        backend_operation="supabase:quotations.create",
        response_format="{ quotationNumber, items, totalAmount }",
    ),
    ErpToolDef(
        name="create_supplier",
        module="suppliers",
        description="Register a new supplier/vendor in Supplier Management (requires owner confirmation).",
        parameters=(
            ErpToolParam("businessName", "string", True, "Supplier business name"),
            ErpToolParam("phone", "string", True, "Supplier 10-digit phone number"),
            ErpToolParam("contactPerson", "string", False, "Contact person name"),
            ErpToolParam("city", "string", False, "City"),
        ),
        required_permission="suppliers.write",
        requires_confirmation=True,
        backend_operation="supabase:suppliers.create",
        response_format="{ supplierId, supplierCode, businessName, phone }",
    ),
    ErpToolDef(
        name="clear_verified_purchase_orders",
        module="suppliers",
        description="Clear all Verified POs from the Supplier Kanban board while keeping them in Order History (requires owner confirmation).",
        parameters=(),
        required_permission="purchases.write",
        requires_confirmation=True,
        backend_operation="supabase:purchases.clearVerified",
        response_format="{ clearedCount }",
    ),
    ErpToolDef(
        name="get_categories_and_brands",
        module="inventory",
        description="List all product categories, brands, and units configured in the store.",
        parameters=(),
        required_permission="products.view",
        requires_confirmation=False,
        backend_operation="supabase:categories.list",
        response_format="{ categories, brands, units }",
    ),
    ErpToolDef(
        name="create_category",
        module="inventory",
        description="Add a new product category to the catalog (requires owner confirmation).",
        parameters=(
            ErpToolParam("name", "string", True, "Category name"),
        ),
        required_permission="products.write",
        requires_confirmation=True,
        backend_operation="supabase:categories.create",
        response_format="{ categoryId, name }",
    ),
    ErpToolDef(
        name="get_employees_summary",
        module="employees",
        description="List store employees, their roles, and today's attendance summary.",
        parameters=(),
        required_permission="employees.view",
        requires_confirmation=False,
        backend_operation="supabase:employees.summary",
        response_format="{ employeeCount, employees, todayAttendanceCount }",
    ),
    ErpToolDef(
        name="mark_employee_attendance",
        module="employees",
        description="Mark today's attendance status (PRESENT, ABSENT, HALF_DAY, LEAVE) for an employee (requires owner confirmation).",
        parameters=(
            ErpToolParam("employeeName", "string", True, "Employee name or code"),
            ErpToolParam("status", "string", True, "PRESENT | ABSENT | HALF_DAY | LEAVE"),
        ),
        required_permission="employees.manage",
        requires_confirmation=True,
        backend_operation="supabase:employees.markAttendance",
        response_format="{ employeeId, fullName, date, status }",
    ),
    ErpToolDef(
        name="set_ui_theme",
        module="navigation",
        description="Switch the live ERP website theme between dark mode and light mode.",
        parameters=(
            ErpToolParam("theme", "string", True, "dark | light | toggle"),
        ),
        required_permission=None,
        requires_confirmation=False,
        backend_operation="frontend:theme-switch",
        response_format="{ theme }",
    ),
    ErpToolDef(
        name="set_ui_language",
        module="navigation",
        description="Switch the live ERP website display language between English (en) and Tamil (ta).",
        parameters=(
            ErpToolParam("language", "string", True, "en | ta"),
        ),
        required_permission=None,
        requires_confirmation=False,
        backend_operation="frontend:language-switch",
        response_format="{ language }",
    ),
    ErpToolDef(
        name="get_profit_improvement_insights",
        module="analytics",
        description="Analyze live store sales, margins, top expenses, low-stock bestsellers, and near-expiry stock to generate actionable profit-growth recommendations.",
        parameters=(
            ErpToolParam("days", "number", False, "Analysis window in days (default 30)"),
        ),
        required_permission="reports.financial",
        requires_confirmation=False,
        backend_operation="supabase:analytics.profitInsights",
        response_format="{ marginPct, netProfit, topExpenseCategory, lowStockCount, expiryRiskCount, recommendations }",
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
