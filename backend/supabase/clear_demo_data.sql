-- Remove all seeded demo data from Supabase while preserving registered users,
-- registered customers, live products, orders, sales, and store configuration.
-- Safe to run in Supabase SQL Editor inside a single transaction.

BEGIN;

DELETE FROM audit_logs WHERE "isDemo" = true;
DELETE FROM notifications WHERE "isDemo" = true;
DELETE FROM expenses WHERE "isDemo" = true;
DELETE FROM online_orders WHERE "isDemo" = true;
DELETE FROM customer_ledger WHERE "isDemo" = true;
DELETE FROM loyalty_transactions WHERE "isDemo" = true;
DELETE FROM loyalty_accounts WHERE "isDemo" = true;
DELETE FROM customer_addresses WHERE "isDemo" = true;
DELETE FROM customers WHERE "isDemo" = true;

DELETE FROM sales WHERE "isDemo" = true;
DELETE FROM inventory_transactions WHERE "isDemo" = true;
DELETE FROM product_batches WHERE "isDemo" = true;
DELETE FROM supplier_payments WHERE "isDemo" = true;
DELETE FROM goods_receipts WHERE "isDemo" = true;
DELETE FROM purchase_orders WHERE "isDemo" = true;

DELETE FROM supplier_products
WHERE "productId" IN (SELECT id FROM products WHERE "isDemo" = true)
   OR "supplierId" IN (SELECT id FROM suppliers WHERE "isDemo" = true);

DELETE FROM products WHERE "isDemo" = true;

DELETE FROM suppliers
WHERE "isDemo" = true
  AND id NOT IN (SELECT DISTINCT "supplierId" FROM purchase_orders WHERE "supplierId" IS NOT NULL)
  AND id NOT IN (SELECT DISTINCT "supplierId" FROM goods_receipts WHERE "supplierId" IS NOT NULL)
  AND id NOT IN (SELECT DISTINCT "supplierId" FROM product_batches WHERE "supplierId" IS NOT NULL);

DELETE FROM units
WHERE "isDemo" = true
  AND id NOT IN (SELECT DISTINCT "unitId" FROM products WHERE "unitId" IS NOT NULL);

DELETE FROM brands
WHERE "isDemo" = true
  AND id NOT IN (SELECT DISTINCT "brandId" FROM products WHERE "brandId" IS NOT NULL);

DELETE FROM categories
WHERE "isDemo" = true
  AND id NOT IN (SELECT DISTINCT "categoryId" FROM products WHERE "categoryId" IS NOT NULL);

DELETE FROM employees
WHERE "isDemo" = true
  AND ("userId" IS NULL OR "userId" NOT IN (SELECT id FROM users WHERE "isDemo" = false));

-- Remove demo staff accounts (keeps all registered staff; keeps role 1 owner only if no non-demo owner exists)
DELETE FROM users
WHERE "isDemo" = true
  AND NOT (
    "roleId" = 1
    AND NOT EXISTS (SELECT 1 FROM users u2 WHERE u2."isDemo" = false AND u2."roleId" = 1)
  );

COMMIT;
