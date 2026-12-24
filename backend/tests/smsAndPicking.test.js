import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { handleSmsConfirm } = require('../src/supabase/smsGateway');
const {
  createOrGetPickingSession,
  updatePickingSessionItem,
} = require('../src/supabase/pickingService');

function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('SMS Security & Picking Service', () => {
  it('blocks missing previewId or idempotencyKey on /sms/confirm', async () => {
    const req = { body: {} };
    const res = makeRes();
    await handleSmsConfirm(req, res, {
      supabase: {},
      db: {},
      profile: { id: 1, role: 'SUPER_ADMIN', permissions: [] },
      syncChangesToSupabase: vi.fn(),
    });
    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects expired or unknown confirmation proposals', async () => {
    const req = { body: { previewId: 'bill_missing', idempotencyKey: 'key_1' } };
    const res = makeRes();
    await handleSmsConfirm(req, res, {
      supabase: {},
      db: {},
      profile: { id: 1, role: 'SUPER_ADMIN', permissions: [] },
      syncChangesToSupabase: vi.fn(),
    });
    expect(res.statusCode).toBe(404);
  });

  it('creates a rack-sorted picking session without modifying product stock', async () => {
    const db = {
      products: [
        { id: 10, name: 'Tata Salt', sku: 'SM-01', rack: 'B', rackNo: '2', availableStock: 20 },
        { id: 11, name: 'Colgate', sku: 'SM-02', rack: 'A', rackNo: '1', availableStock: 15 },
      ],
      sales: [
        {
          id: 1,
          invoiceNumber: 'INV-1001',
          items: [
            { productId: 10, quantity: 2 },
            { productId: 10, quantity: 1 }, // batch-split duplicate should aggregate to 3
            { productId: 11, quantity: 1 },
          ],
        },
      ],
      pickingSessions: [],
    };
    const syncSpy = vi.fn().mockResolvedValue(undefined);
    const created = await createOrGetPickingSession({
      supabase: {},
      db,
      profile: { id: 1 },
      params: { invoiceNumber: 'INV-1001' },
      syncChangesToSupabase: syncSpy,
    });

    expect(created.ok).toBe(true);
    expect(created.session.items.length).toBe(2);
    // Rack A should sort before Rack B
    expect(created.session.items[0].productId).toBe(11);
    expect(created.session.items[1].productId).toBe(10);
    expect(created.session.items[1].requiredQty).toBe(3);
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Stock must remain untouched
    expect(db.products[0].availableStock).toBe(20);
    expect(db.products[1].availableStock).toBe(15);

    // Update items to COLLECTED
    const dbAfterCreate = { ...db, pickingSessions: [created.session] };
    const step1 = await updatePickingSessionItem({
      supabase: {},
      db: dbAfterCreate,
      sessionId: created.session.id,
      productId: 11,
      status: 'COLLECTED',
      syncChangesToSupabase: syncSpy,
    });
    expect(step1.ok).toBe(true);
    expect(step1.session.remainingCount).toBe(1);
    expect(step1.session.status).toBe('IN_PROGRESS');

    const dbAfterStep1 = { ...db, pickingSessions: [step1.session] };
    const step2 = await updatePickingSessionItem({
      supabase: {},
      db: dbAfterStep1,
      sessionId: created.session.id,
      productId: 10,
      status: 'COLLECTED',
      syncChangesToSupabase: syncSpy,
    });
    expect(step2.ok).toBe(true);
    expect(step2.session.remainingCount).toBe(0);
    expect(step2.session.status).toBe('COMPLETED');
  });

  it('registers permissions for all expanded ERP SMS tools', async () => {
    const smsGateway = await import('../src/supabase/smsGateway.js');
    expect(smsGateway.TOOL_PERMISSIONS.record_expense).toBe('expenses.manage');
    expect(smsGateway.TOOL_PERMISSIONS.delete_purchase_order).toBe('purchases.write');
    expect(smsGateway.TOOL_PERMISSIONS.update_purchase_order_tracking).toBe('purchases.approve');
    expect(smsGateway.TOOL_PERMISSIONS.get_expiry_alerts).toBe('expiry.manage');
    expect(smsGateway.TOOL_PERMISSIONS.record_customer_credit_payment).toBe('credit.manage');
    expect(smsGateway.TOOL_PERMISSIONS.adjust_customer_loyalty_points).toBe('loyalty.manage');
    expect(smsGateway.TOOL_PERMISSIONS.get_store_settings).toBe('settings.manage');
  });
});
