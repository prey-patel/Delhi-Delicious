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

function createRecordingDb(rows = []) {
  const calls = [];
  let selectedFields = '';

  const chain = {
    select(fields) {
      selectedFields = fields;
      calls.push(['select', fields]);
      return chain;
    },
    in(col, vals) {
      calls.push(['in', col, vals]);
      return chain;
    },
    eq(col, val) {
      calls.push(['eq', col, val]);
      return chain;
    },
    gte(col, val) {
      calls.push(['gte', col, val]);
      return chain;
    },
    lt(col, val) {
      calls.push(['lt', col, val]);
      return chain;
    },
    ilike(col, pattern) {
      calls.push(['ilike', col, pattern]);
      return chain;
    },
    order(col, opts) {
      calls.push(['order', col, opts]);
      return chain;
    },
    range(from, to) {
      calls.push(['range', from, to]);
      return Promise.resolve({ data: rows, error: null });
    },
  };

  return {
    db: {
      from(table) {
        calls.push(['from', table]);
        return chain;
      },
    },
    calls,
    getSelectedFields: () => selectedFields,
  };
}

test('KDS history filter parsing, validation and status mapping work safely', () => {
  const history = loadModule('lib/kds/history.ts');
  const warsaw = loadModule('lib/time/warsaw.ts');

  const defaults = history.parseKdsHistoryFilters(undefined);
  assert.deepEqual(defaults, {
    day: 'today',
    query: '',
    orderType: 'all',
    statusFilter: 'all',
    page: 1,
  });

  const sanitized = history.parseKdsHistoryFilters({
    day: '2026-02-30', // impossible calendar date
    query: '  ' + 'X'.repeat(90) + '  ',
    orderType: 'invalid_type',
    statusFilter: 'pending',
    page: 9999,
  });
  assert.equal(sanitized.day, 'today');
  assert.equal(sanitized.query.length, 64);
  assert.equal(sanitized.orderType, 'all');
  assert.equal(sanitized.statusFilter, 'all');
  assert.equal(sanitized.page, history.KDS_HISTORY_MAX_PAGE);

  const customDate = history.parseKdsHistoryFilters({
    day: '2026-12-25',
    orderType: 'dine_in',
    statusFilter: 'ready',
    page: 2,
  });
  assert.equal(customDate.day, '2026-12-25');
  assert.equal(customDate.orderType, 'dine_in');
  assert.equal(customDate.statusFilter, 'ready');
  assert.equal(customDate.page, 2);

  const allStatuses = history.resolveHistoryStatuses('all');
  assert.ok(!allStatuses.includes('pending'));
  assert.ok(!allStatuses.includes('approved'));
  assert.ok(!allStatuses.includes('preparing'));
  assert.ok(allStatuses.includes('ready_for_pickup'));
  assert.ok(allStatuses.includes('completed'));
  assert.ok(allStatuses.includes('cancelled'));

  assert.deepEqual(history.resolveHistoryStatuses('ready'), ['ready_for_pickup', 'out_for_delivery']);
  assert.deepEqual(history.resolveHistoryStatuses('completed'), ['delivered', 'picked_up', 'completed']);
  assert.deepEqual(history.resolveHistoryStatuses('void'), ['cancelled', 'rejected']);

  const allBounds = history.resolveHistoryDateBounds(
    'all',
    '2026-12-25',
    warsaw.addDaysWarsaw,
    warsaw.getWarsawDayUtcBounds
  );
  assert.equal(allBounds, null);

  const yBounds = history.resolveHistoryDateBounds(
    'yesterday',
    '2026-12-25',
    warsaw.addDaysWarsaw,
    warsaw.getWarsawDayUtcBounds
  );
  assert.equal(yBounds.targetDate, '2026-12-24');
  // CET is UTC+1 in December -> 2026-12-24 00:00 Warsaw == 2026-12-23T23:00:00.000Z
  assert.equal(yBounds.startUtcIso, '2026-12-23T23:00:00.000Z');
  assert.equal(yBounds.endExclusiveUtcIso, '2026-12-24T23:00:00.000Z');

  assert.equal(history.computePrepMinutes('2026-12-25T14:30:00Z', '2026-12-25T14:42:35Z'), 13);
  assert.equal(history.computePrepMinutes('2026-12-25T14:42:00Z', '2026-12-25T14:30:00Z'), null);
  assert.equal(history.computePrepMinutes(null, '2026-12-25T14:30:00Z'), null);
});

test('mapKitchenHistoryRow exposes only first name and strips customer PII and money fields', () => {
  const history = loadModule('lib/kds/history.ts');

  const mapped = history.mapKitchenHistoryRow({
    id: 'ord-1',
    reference_code: 'P261225ZRN',
    status: 'ready_for_pickup',
    order_type: 'takeaway',
    customer_name: 'Jan Kowalski',
    customer_email: 'jan@example.com',
    customer_phone: '+48123456789',
    delivery_address: 'Warsaw Street 5',
    payment_method: 'cash_on_pickup',
    total_amount: 99.5,
    admin_notes: 'VIP guest',
    created_at: '2026-12-25T14:40:00Z',
    ready_at: '2026-12-25T14:43:45Z',
    dining_tables: [{ table_number: 4 }],
    items: [
      {
        id: 'it-1',
        order_id: 'ord-1',
        item_name_pl: 'Kurczak Makhani',
        item_name_en: 'Chicken Makhani',
        quantity: 2,
        customer_notes: 'Extra hot',
        kitchen_notes: null,
        allergens_snapshot: ['dairy'],
        spice_level_snapshot: 2,
      },
    ],
  });

  assert.equal(mapped.customer_first_name, 'Jan');
  assert.equal(mapped.table_number, 4);
  assert.equal(Object.hasOwn(mapped, 'customer_name'), false);
  assert.equal(Object.hasOwn(mapped, 'customer_email'), false);
  assert.equal(Object.hasOwn(mapped, 'customer_phone'), false);
  assert.equal(Object.hasOwn(mapped, 'delivery_address'), false);
  assert.equal(Object.hasOwn(mapped, 'payment_method'), false);
  assert.equal(Object.hasOwn(mapped, 'total_amount'), false);
  assert.equal(Object.hasOwn(mapped, 'admin_notes'), false);
});

test('loadKitchenOrderHistory builds exact/partial code queries, Warsaw bounds, pagination and strict column allowlist', async () => {
  const history = loadModule('lib/kds/history.ts');
  const warsaw = loadModule('lib/time/warsaw.ts');
  const tracking = loadModule('lib/tracking.ts');
  const postgrest = loadModule('lib/security/postgrest.ts');

  const historyQuery = loadModule('lib/kds/history-query.ts', {
    '@/lib/kds/history': history,
    '@/lib/security/postgrest': postgrest,
    '@/lib/time/warsaw': warsaw,
    '@/lib/tracking': tracking,
  });

  // 1) Exact new XYYMMDDXXX code match + privacy allowlist check
  const recExact = createRecordingDb([
    {
      id: 'ord-1',
      reference_code: 'P261225ZRN',
      status: 'ready_for_pickup',
      order_type: 'takeaway',
      customer_name: 'Anna Nowak',
      created_at: '2026-12-25T14:40:00Z',
      ready_at: '2026-12-25T14:43:45Z',
      dining_tables: null,
      items: [],
    },
  ]);

  const exactRes = await historyQuery.loadKitchenOrderHistory(recExact.db, {
    day: '2026-12-25',
    query: '#p261225zrn',
    orderType: 'takeaway',
    statusFilter: 'ready',
    page: 1,
  });

  assert.equal(exactRes.orders.length, 1);
  assert.equal(exactRes.orders[0].customer_first_name, 'Anna');
  assert.equal(exactRes.hasMore, false);
  assert.equal(exactRes.activeDay, '2026-12-25');

  const sel = recExact.getSelectedFields();
  for (const forbidden of [
    'customer_email',
    'customer_phone',
    'delivery_address',
    'payment_method',
    'payment_status',
    'total_amount',
    'admin_notes',
    'token',
  ]) {
    assert.equal(sel.includes(forbidden), false, `kitchenHistoryFields must not select ${forbidden}`);
  }

  assert.ok(recExact.calls.some(([op, col, val]) => op === 'eq' && col === 'reference_code' && val === 'P261225ZRN'));
  assert.ok(recExact.calls.some(([op, col, val]) => op === 'eq' && col === 'order_type' && val === 'takeaway'));
  assert.ok(recExact.calls.some(([op, col, val]) => op === 'gte' && col === 'created_at' && val === '2026-12-24T23:00:00.000Z'));
  assert.ok(recExact.calls.some(([op, col, val]) => op === 'lt' && col === 'created_at' && val === '2026-12-25T23:00:00.000Z'));

  // 2) Partial search with sanitization + All days + pagination (25 rows -> 24 + hasMore: true)
  const manyRows = Array.from({ length: 25 }, (_, i) => ({
    id: `ord-${i}`,
    reference_code: `P261225ZR${i}`,
    status: 'completed',
    order_type: 'takeaway',
    customer_name: 'Guest',
    created_at: '2026-12-25T14:40:00Z',
    items: [],
  }));
  const recPartial = createRecordingDb(manyRows);
  const partialRes = await historyQuery.loadKitchenOrderHistory(recPartial.db, {
    day: 'all',
    query: ' zrn(), ',
    page: 2,
  });

  assert.equal(partialRes.orders.length, 24);
  assert.equal(partialRes.hasMore, true);
  assert.equal(partialRes.activeDay, null);
  assert.ok(recPartial.calls.some(([op, col, pat]) => op === 'ilike' && col === 'reference_code' && pat === '%ZRN%'));
  assert.ok(recPartial.calls.some(([op, from, to]) => op === 'range' && from === 24 && to === 48));
  assert.equal(recPartial.calls.some(([op]) => op === 'gte'), false);

  // 3) Punctuation-only search aborts safely without querying DB
  const recNoise = createRecordingDb([]);
  const noiseRes = await historyQuery.loadKitchenOrderHistory(recNoise.db, {
    day: 'all',
    query: '%%%,()',
  });
  assert.deepEqual(noiseRes.orders, []);
  assert.equal(recNoise.calls.length, 0);
});

test('fetchKdsHistoryAction blocks unauthorized users before touching the database', async () => {
  let dbCreated = false;
  let loaderCalled = false;

  const actionsUnauthorized = loadModule('app/admin/kds/history-actions.ts', {
    '@/lib/supabase/server': {
      createClient: async () => {
        dbCreated = true;
        return {};
      },
    },
    '@/lib/auth/guards': {
      validateKdsAccess: async () => {
        throw new Error('Unauthorized: Insufficient permissions');
      },
    },
    '@/lib/kds/history-query': {
      loadKitchenOrderHistory: async () => {
        loaderCalled = true;
        return { orders: [], hasMore: false, activeDay: null };
      },
    },
    '@/lib/kds/history': loadModule('lib/kds/history.ts'),
  });

  const denied = await actionsUnauthorized.fetchKdsHistoryAction({ day: 'today' });
  assert.equal(denied.success, false);
  assert.match(denied.error, /Unauthorized/);
  assert.equal(dbCreated, false);
  assert.equal(loaderCalled, false);

  const actionsKitchen = loadModule('app/admin/kds/history-actions.ts', {
    '@/lib/supabase/server': {
      createClient: async () => {
        dbCreated = true;
        return { marker: 'kds-client' };
      },
    },
    '@/lib/auth/guards': {
      validateKdsAccess: async () => 'u1',
    },
    '@/lib/kds/history-query': {
      loadKitchenOrderHistory: async (db, filters) => {
        loaderCalled = true;
        assert.equal(db.marker, 'kds-client');
        assert.equal(filters.query, 'P261225ZRN');
        return {
          orders: [{ id: 'o1', reference_code: 'P261225ZRN', status: 'ready_for_pickup' }],
          hasMore: false,
          activeDay: '2026-12-25',
        };
      },
    },
    '@/lib/kds/history': loadModule('lib/kds/history.ts'),
  });

  const ok = await actionsKitchen.fetchKdsHistoryAction({ day: 'today', query: 'P261225ZRN' });
  assert.equal(ok.success, true);
  assert.equal(dbCreated, true);
  assert.equal(loaderCalled, true);
  assert.equal(ok.orders.length, 1);
  assert.equal(ok.activeDay, '2026-12-25');
});
