const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function loadModule(filePath, mocks = {}, envExtra = {}) {
  const api = {};
  const code = ts.transpileModule(fs.readFileSync(filePath, 'utf8'), {
    fileName: filePath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  new Function('exports', 'require', 'process', code)(
    api,
    (id) => {
      if (Object.hasOwn(mocks, id)) return mocks[id];
      return require(id);
    },
    { env: { ORDER_IP_HASH_SECRET: 'test-secret', ...envExtra } }
  );
  return api;
}

test('consolidateTableOrders and calculateBill reconcile half-paid tables to the exact grosz', () => {
  const tsLib = loadModule('lib/table-service.ts');

  const orders = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      status: 'completed',
      payment_status: 'pending',
      created_at: '2026-12-25T14:49:06.202Z',
      total_amount: 36,
      order_items: [
        {
          id: 'oi-1',
          menu_item_id: 'm1',
          item_name_pl: 'Chicken Makhani',
          item_name_en: 'Chicken Makhani',
          quantity: 1,
          unit_price: 36,
        },
      ],
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      status: 'completed',
      payment_status: 'paid',
      created_at: '2026-12-25T14:49:22.572Z',
      total_amount: 48,
      order_items: [
        {
          id: 'oi-2',
          menu_item_id: 'm2',
          item_name_pl: 'Chicken Biryani',
          item_name_en: 'Chicken Biryani',
          quantity: 1,
          unit_price: 34,
        },
        {
          id: 'oi-3',
          menu_item_id: 'm3',
          item_name_pl: 'Garlic Naan',
          item_name_en: 'Garlic Naan',
          quantity: 1,
          unit_price: 14,
        },
      ],
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      status: 'cancelled',
      payment_status: 'pending',
      created_at: '2026-12-25T14:49:55.000Z',
      total_amount: 25,
      order_items: [
        {
          id: 'oi-4',
          menu_item_id: 'm4',
          item_name_pl: 'Lassi',
          item_name_en: 'Lassi',
          quantity: 1,
          unit_price: 25,
        },
      ],
    },
  ];

  const summary = tsLib.consolidateTableOrders(orders, false);
  const bill = tsLib.calculateBill(orders, tsLib.singleBill);

  assert.equal(summary.totalItemsCount, 3);
  assert.equal(summary.grandTotalGrosz, 8400);
  assert.equal(summary.paidTotalGrosz, 4800);
  assert.equal(summary.balanceDueGrosz, 3600);
  assert.equal(bill.total, summary.balanceDueGrosz);
  assert.deepEqual(bill.ids, ['11111111-1111-4111-8111-111111111111']);
});

test('waiter board helpers compute table balances, settlement readiness, and ready pass order cleanly', () => {
  const wb = loadModule('lib/tables/waiter-board.ts');
  const tsLib = loadModule('lib/table-service.ts');

  const rowBusy = wb.buildWaiterTableRow({
    table: { id: 't1', table_number: 1, section: 'Main Room', capacity: 4, is_active: true },
    session: { id: 's1', customer_name: 'Preyas Patel', started_at: '2026-12-25T14:00:00Z' },
    reserved: false,
    calls: [{ id: 'c1', kind: 'bill', state: 'waiting', created: '2026-12-25T14:20:00Z', details: { total: 3600 } }],
    computeState: tsLib.tableState,
    sessionOrders: [
      {
        id: 'o1',
        reference_code: 'Q261225AAA',
        status: 'preparing',
        payment_status: 'pending',
        payment_method: 'cash_at_table',
        total_amount: 36,
        created_at: '2026-12-25T14:05:00Z',
        approved_at: null,
        preparing_at: '2026-12-25T14:06:00Z',
        ready_at: null,
        completed_at: null,
        customer_notes: null,
        table_id: 't1',
        table_session_id: 's1',
        items: [],
      },
      {
        id: 'o2',
        reference_code: 'Q261225BBB',
        status: 'ready_for_pickup',
        payment_status: 'paid',
        payment_method: 'cash_at_table',
        total_amount: 48,
        created_at: '2026-12-25T14:01:00Z',
        approved_at: null,
        preparing_at: null,
        ready_at: '2026-12-25T14:10:00Z',
        completed_at: null,
        customer_notes: 'No cilantro',
        table_id: 't1',
        table_session_id: 's1',
        items: [{ id: 'i1', item_name_pl: 'Biryani', item_name_en: 'Biryani', quantity: 1, unit_price: 48, customer_notes: null }],
      },
      {
        id: 'o3',
        reference_code: 'Q261225CCC',
        status: 'cancelled',
        payment_status: 'pending',
        payment_method: 'cash_at_table',
        total_amount: 99,
        created_at: '2026-12-25T14:02:00Z',
        approved_at: null,
        preparing_at: null,
        ready_at: null,
        completed_at: null,
        customer_notes: null,
        table_id: 't1',
        table_session_id: 's1',
        items: [],
      },
    ],
  });

  assert.equal(rowBusy.guestName, 'Preyas');
  assert.equal(rowBusy.state, 'payment');
  assert.equal(rowBusy.orders.length, 2);
  assert.equal(rowBusy.totalOrderedGrosz, 8400);
  assert.equal(rowBusy.paidGrosz, 4800);
  assert.equal(rowBusy.balanceDueGrosz, 3600);
  assert.deepEqual(rowBusy.unpaidOrderIds, ['o1']);
  assert.equal(rowBusy.unfinishedCount, 1);
  assert.equal(wb.canSettleWaiterTable(rowBusy), false);

  const readyTickets = wb.extractReadyPassTickets([rowBusy]);
  assert.equal(readyTickets.length, 1);
  assert.equal(readyTickets[0].orderId, 'o2');
  assert.equal(readyTickets[0].tableNumber, 1);
  assert.equal(readyTickets[0].guestFirstName, 'Preyas');

  const rowReadyToSettle = { ...rowBusy, unfinishedCount: 0 };
  assert.equal(wb.canSettleWaiterTable(rowReadyToSettle), true);
  assert.equal(wb.canSettleWaiterTable({ session: null, unfinishedCount: 0 }), false);
});

test('markDineInOrderServedAction enforces staff access, leaves payment_status untouched, and handles idempotency', async () => {
  const wb = loadModule('lib/tables/waiter-board.ts');
  const tsLib = loadModule('lib/table-service.ts');

  let touchedDb = false;
  const unauthService = loadModule('app/admin/tables/service.ts', {
    'next/cache': { revalidatePath: () => {} },
    zod: require('zod'),
    '@/lib/auth/guards': {
      validateDeliveryAccess: async () => {
        throw new Error('Unauthorized: Insufficient permissions');
      },
    },
    '@/lib/supabase/admin': { createAdminClient: () => { touchedDb = true; return {}; } },
    '@/lib/supabase/server': { createClient: async () => { touchedDb = true; return {}; } },
    '@/lib/table-service': tsLib,
    '@/lib/tables/waiter-board': wb,
  });

  const denied = await unauthService.markDineInOrderServedAction('11111111-1111-4111-8111-111111111111');
  assert.equal(denied.success, false);
  assert.match(denied.error, /Unauthorized/);
  assert.equal(touchedDb, false);

  let capturedUpdate = null;
  const capturedEq = [];
  const authService = loadModule('app/admin/tables/service.ts', {
    'next/cache': { revalidatePath: () => {} },
    zod: require('zod'),
    '@/lib/auth/guards': {
      validateDeliveryAccess: async () => 'staff-user-1',
    },
    '@/lib/supabase/admin': { createAdminClient: () => ({}) },
    '@/lib/supabase/server': {
      createClient: async () => ({
        from: () => ({
          update: (payload) => {
            capturedUpdate = payload;
            const chain = {
              eq: (col, val) => {
                capturedEq.push([col, val]);
                return chain;
              },
              select: () => ({
                maybeSingle: async () => ({ data: { id: '11111111-1111-4111-8111-111111111111' }, error: null }),
              }),
            };
            return chain;
          },
        }),
      }),
    },
    '@/lib/table-service': tsLib,
    '@/lib/tables/waiter-board': wb,
  });

  const badId = await authService.markDineInOrderServedAction('not-a-uuid');
  assert.equal(badId.success, false);

  const ok = await authService.markDineInOrderServedAction('11111111-1111-4111-8111-111111111111');
  assert.equal(ok.success, true);
  assert.equal(capturedUpdate.status, 'completed');
  assert.equal(Object.hasOwn(capturedUpdate, 'payment_status'), false);
  assert.ok(capturedEq.some(([c, v]) => c === 'order_type' && v === 'dine_in'));
  assert.ok(capturedEq.some(([c, v]) => c === 'status' && v === 'ready_for_pickup'));
});
