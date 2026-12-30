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

test('role landing pages and path permissions strictly isolate owner, manager, kitchen and staff', () => {
  const roles = loadModule('lib/auth/roles.ts');

  assert.equal(roles.getRoleLandingPage('owner'), '/admin');
  assert.equal(roles.getRoleLandingPage('manager'), '/admin');
  assert.equal(roles.getRoleLandingPage('kitchen'), '/admin/kds');
  assert.equal(roles.getRoleLandingPage('driver'), '/admin/delivery');
  assert.equal(roles.getRoleLandingPage('staff'), '/admin/login');
  assert.equal(roles.getRoleLandingPage('waiter'), '/admin/tables');
  assert.equal(roles.canRoleAccessAdminPath('driver','/admin/tables'),false);
  assert.equal(roles.canRoleAccessAdminPath('waiter','/admin/delivery'),false);
  assert.equal(roles.canRoleAccessAdminPath('manager','/admin/orders/abc',[]),false);
  assert.equal(roles.canRoleAccessAdminPath('custom','/admin/orders/abc',['orders']),true);
  assert.equal(roles.canRoleAccessAdminPath('custom','/admin/settings',['orders']),false);
  assert.equal(roles.getRoleLandingPage('custom',[]),'/admin/login');
  assert.equal(roles.getRoleLandingPage('invalid'), '/admin/login');

  assert.equal(roles.canRoleAccessAdminPath('owner', '/admin/settings'), true);
  assert.equal(roles.canRoleAccessAdminPath('manager', '/admin/orders'), true);

  assert.equal(roles.canRoleAccessAdminPath('kitchen', '/admin/kds'), true);
  assert.equal(roles.canRoleAccessAdminPath('kitchen', '/admin/orders'), false);
  assert.equal(roles.canRoleAccessAdminPath('kitchen', '/admin'), false);
  assert.equal(roles.canRoleAccessAdminPath('kitchen', '/admin/settings'), false);

  assert.equal(roles.canRoleAccessAdminPath('driver', '/admin/delivery'), true);
  assert.equal(roles.canRoleAccessAdminPath('waiter', '/admin/tables'), true);
  assert.equal(roles.canRoleAccessAdminPath('staff', '/admin'), false);
  assert.equal(roles.canRoleAccessAdminPath('staff', '/admin/orders'), false);
  assert.equal(roles.canRoleAccessAdminPath('staff', '/admin/settings'), false);
  assert.equal(roles.canRoleAccessAdminPath('staff', '/admin/users'), false);
});

test('financial reporting classifies offline cash/card vs online, includes dine_in, excludes void orders and uses exact grosz', () => {
  const fin = loadModule('lib/orders/financials.ts');

  assert.equal(fin.classifyPaymentChannel('cash_on_delivery'), 'cash');
  assert.equal(fin.classifyPaymentChannel('cash_on_pickup'), 'cash');
  assert.equal(fin.classifyPaymentChannel('cash_at_table'), 'cash');
  assert.equal(fin.classifyPaymentChannel('card_on_delivery'), 'card');
  assert.equal(fin.classifyPaymentChannel('card_on_pickup'), 'card');
  assert.equal(fin.classifyPaymentChannel('card_at_table'), 'card');
  assert.equal(fin.classifyPaymentChannel('online'), 'online');
  assert.equal(fin.classifyPaymentChannel('blik'), 'online');

  const summary = fin.summarizeFinancialOrders([
    { id: '1', status: 'completed', order_type: 'delivery', payment_method: 'cash_on_delivery', payment_status: 'paid', total_amount: 45.1 },
    { id: '1', status: 'completed', order_type: 'delivery', payment_method: 'cash_on_delivery', payment_status: 'paid', total_amount: 45.1 }, // duplicate ID ignored
    { id: '2', status: 'completed', order_type: 'takeaway', payment_method: 'card_on_pickup', payment_status: 'paid', total_amount: 20.2 },
    { id: '3', status: 'approved', order_type: 'dine_in', payment_method: 'cash_at_table', payment_status: 'pending', total_amount: 33.4 },
    { id: '4', status: 'completed', order_type: 'delivery', payment_method: 'blik', payment_status: 'paid', total_amount: 10.0 },
    { id: '5', status: 'cancelled', order_type: 'delivery', payment_method: 'cash_on_delivery', payment_status: 'pending', total_amount: 999 },
    { id: '6', status: 'rejected', order_type: 'takeaway', payment_method: 'online', payment_status: 'paid', total_amount: 888 },
  ]);

  assert.equal(summary.totalOrdersCount, 6);
  assert.equal(summary.completedCount, 3);
  assert.equal(summary.cancelledCount, 1);
  assert.equal(summary.rejectedCount, 1);
  assert.equal(summary.dineInCount, 1);
  assert.equal(summary.dineInRevenue, 33.4);
  assert.equal(summary.cashTotal, 78.5);
  assert.equal(summary.cardTotal, 20.2);
  assert.equal(summary.onlineTotal, 10.0);
  assert.equal(summary.paidRevenue, 75.3);
  assert.equal(summary.unpaidRevenue, 33.4);
  assert.equal(summary.completedRevenue, 75.3);
  assert.equal(summary.totalRevenue, 108.7);
});

test('HTML, attribute, header and PostgREST query escaping prevent XSS and injection', () => {
  const html = loadModule('lib/security/html.ts');
  const pg = loadModule('lib/security/postgrest.ts');

  assert.equal(html.escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(html.escapeHtmlMultiline('a\n<b>'), 'a<br/>&lt;b&gt;');
  assert.equal(html.sanitizeHttpUrl('javascript:alert(1)'), '#');
  assert.equal(html.sanitizeHttpUrl('//evil.example/phish'), '#');
  assert.equal(html.sanitizeHttpUrl('https://delhidelicious.pl/en/order?id=1&token=2'), 'https://delhidelicious.pl/en/order?id=1&amp;token=2');
  assert.equal(html.sanitizeEmailHeaderText('Hi\r\nBcc: evil@attacker.com'), 'Hi Bcc: evil@attacker.com');

  const safe = pg.sanitizePostgrestSearchTerm('100%_test,id.eq.1,(evil)');
  assert.equal(safe.includes(','), false);
  assert.equal(safe.includes('('), false);
  assert.equal(safe.includes(')'), false);
  assert.equal(safe.includes('\\%'), true);
  assert.equal(safe.includes('\\_'), true);
});

test('rate-limit buckets isolate actions and protect paid endpoints fail-closed on DB errors', async () => {
  let failDb = false;
  const rows = [];
  const db = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        in() { return this; },
        gte() { return this; },
        lt() { return this; },
        delete() { return this; },
        order() { return this; },
        then(resolve) {
          if (failDb) resolve({ count: 0, error: { message: 'db down' } });
          else resolve({ count: 0, error: null });
        },
        insert(row) {
          rows.push(row);
          return Promise.resolve({ error: failDb ? { message: 'db down' } : null });
        },
      };
    },
  };

  const rl = loadModule('lib/security/rate-limit.ts', {
    '@/lib/supabase/admin': { createAdminClient: () => db },
  });

  const hDelivery = rl.hashRateLimitIdentifier('delivery_fee', 'sec', '1.2.3.4');
  const hLookup = rl.hashRateLimitIdentifier('order_status_lookup', 'sec', '1.2.3.4');
  assert.notEqual(hDelivery, hLookup);

  assert.equal((await rl.isRateLimited(hDelivery, 'delivery_fee', 5, 60)).limited, false);
  assert.equal(rows[0].action_type, 'delivery_fee');
  assert.ok(rows[0].ip_hash.startsWith('delivery_fee:'));

  failDb = true;
  await assert.rejects(rl.isRateLimited(hDelivery, 'delivery_fee', 5, 60, { failClosed: true }), /Database/);
  assert.equal((await rl.isRateLimited(hLookup, 'order_status_lookup', 2, 60, { failClosed: false })).limited, false);
  assert.equal((await rl.isRateLimited(hLookup, 'order_status_lookup', 2, 60, { failClosed: false })).limited, false);
  assert.equal((await rl.isRateLimited(hLookup, 'order_status_lookup', 2, 60, { failClosed: false })).limited, true);
});

test('Warsaw timezone utility handles CET/CEST DST transitions and overnight opening shifts', () => {
  const warsaw = loadModule('lib/time/warsaw.ts');

  // Winter CET (+01:00)
  assert.equal(warsaw.warsawLocalToUtcIso('2026-01-15', '12:00:00'), '2026-01-15T11:00:00.000Z');
  // Summer CEST (+02:00)
  assert.equal(warsaw.warsawLocalToUtcIso('2026-07-15', '12:00:00'), '2026-07-15T10:00:00.000Z');
  // Spring-forward day bounds cross CET -> CEST cleanly
  assert.deepEqual(warsaw.getWarsawDayUtcBounds('2026-03-29'), {
    startUtcIso: '2026-03-28T23:00:00.000Z',
    endExclusiveUtcIso: '2026-03-29T22:00:00.000Z',
  });

  // Overnight shift 18:00 -> 02:00
  assert.equal(warsaw.isTimeInWindow(23 * 60, '18:00', '02:00', false), true);
  assert.equal(warsaw.isTimeInWindow(1 * 60, '18:00', '02:00', false), false);
  assert.equal(warsaw.isTimeInWindow(1 * 60, '18:00', '02:00', true), true);
  assert.equal(warsaw.isTimeInWindow(3 * 60, '18:00', '02:00', true), false);
  // Closing at 00:00 should NOT carry over into next day
  assert.equal(warsaw.isTimeInWindow(1 * 60, '12:00', '00:00', true), false);
});

test('email approval validates ETA and pending state before consuming token and emits no duplicate events', async () => {
  let tokenUsedCalls = 0;
  let orderStatus = 'pending';
  const orderUpdates = [];
  const emailCalls = [];

  const db = {
    from(table) {
      assert.equal(table, 'orders');
      return {
        select() { return this; },
        eq() { return this; },
        single() { return { data: { id: 'ord-1', status: orderStatus }, error: null }; },
        maybeSingle() {
          if (orderStatus !== 'pending') return { data: null, error: null };
          orderStatus = 'approved';
          return { data: { id: 'ord-1' }, error: null };
        },
        update(payload) { orderUpdates.push(payload); return this; },
      };
    },
    async rpc() {
      return { data: null, error: { code: 'PGRST202', message: 'not found' } };
    },
  };

  const { submitOrderEmailAction } = loadModule('app/admin/email-actions/order/[action]/actions.ts', {
    'next/cache': { revalidatePath() {} },
    '@/lib/supabase/admin': { createAdminClient: () => db },
    '@/lib/email/action-tokens': {
      hashActionToken: (t) => 'hash:' + t,
      markActionTokenUsedById: async () => { tokenUsedCalls++; },
      verifyActionTokenForPreview: async () => ({ id: 'tok-1', entity_type: 'order', entity_id: 'ord-1', action: 'approve' }),
    },
    '@/lib/email/send-order-emails': {
      sendOrderApprovedCustomerEmail: async (id) => emailCalls.push(id),
      sendOrderRejectedCustomerEmail: async () => {},
    },
    '@/lib/push/dispatch-order-push': {
      dispatchOrderPush: async () => {},
    },
  });

  // Invalid ETA must fail WITHOUT consuming token or updating order
  const badEta = await submitOrderEmailAction('raw-tok', 'approve', 0);
  assert.equal(badEta.success, false);
  assert.match(badEta.error, /estimated duration/i);
  assert.equal(tokenUsedCalls, 0);
  assert.equal(orderUpdates.length, 0);

  // Valid approval updates order, consumes token once, sends 1 email
  const res = await submitOrderEmailAction('raw-tok', 'approve', 35);
  assert.equal(res.success, true);
  assert.equal(orderStatus, 'approved');
  assert.equal(tokenUsedCalls, 1);
  assert.deepEqual(emailCalls, ['ord-1']);

  // Repeated call when already approved rejects without re-consuming token or sending duplicate email
  const duplicate = await submitOrderEmailAction('raw-tok', 'approve', 35);
  assert.equal(duplicate.success, false);
  assert.match(duplicate.error, /already been processed/i);
  assert.equal(tokenUsedCalls, 1);
  assert.deepEqual(emailCalls, ['ord-1']);
});

test('KDS allows marking dine_in and delivery orders ready while blocking terminal orders', async () => {
  const orders = {
    dine: { id: 'dine', status: 'approved', order_type: 'dine_in' },
    del: { id: 'del', status: 'preparing', order_type: 'delivery' },
    take: { id: 'take', status: 'preparing', order_type: 'takeaway' },
    done: { id: 'done', status: 'completed', order_type: 'takeaway' },
    canc: { id: 'canc', status: 'cancelled', order_type: 'delivery' },
  };
  const emails = [];

  const db = {
    from() {
      let targetId;
      let allowedStatuses;
      let patch;
      return {
        select() { return this; },
        eq(k, v) { if (k === 'id') targetId = v; return this; },
        in(k, v) { if (k === 'status') allowedStatuses = v; return this; },
        update(p) { patch = p; return this; },
        single() {
          const row = orders[targetId];
          return { data: row ? { ...row } : null, error: null };
        },
        maybeSingle() {
          const row = orders[targetId];
          if (!row || (allowedStatuses && !allowedStatuses.includes(row.status))) {
            return { data: null, error: null };
          }
          Object.assign(row, patch);
          return { data: { id: row.id }, error: null };
        },
      };
    },
  };

  const { kdsMarkReadyAction } = loadModule('app/admin/kds/actions.ts', {
    'next/server': { after: (fn) => fn() },
    'next/cache': { revalidatePath() {} },
    '@/lib/supabase/admin': { createAdminClient: () => db },
    '@/lib/auth/guards': { validateKdsAccess: async () => 'kitchen-1' },
    '@/lib/email/send-order-emails': {
      sendOrderReadyForPickupCustomerEmail: async (id) => emails.push(id),
    },
  });

  assert.equal((await kdsMarkReadyAction('dine')).success, true);
  assert.equal(orders.dine.status, 'ready_for_pickup');
  assert.equal((await kdsMarkReadyAction('del')).success, true);
  assert.equal(orders.del.status, 'ready_for_pickup');
  assert.equal((await kdsMarkReadyAction('take')).success, true);
  assert.equal(orders.take.status, 'ready_for_pickup');
  assert.deepEqual(emails, ['take']);
  assert.equal((await kdsMarkReadyAction('done')).success, false);
  assert.equal((await kdsMarkReadyAction('canc')).success, false);
});

test('delivery fee API distinguishes valid 0 PLN free delivery from invalid zones', async () => {
  const rules = {
    from() { return this; },
    select() { return this; },
    eq() { return this; },
    order() {
      return {
        data: [{ min_distance_km: 0, max_distance_km: 3, fee_amount: 0, rule_action: 'allow', name: 'Free Local' }],
        error: null,
      };
    },
  };
  const { POST } = loadModule('app/api/delivery-fee/route.ts', {
    '@/lib/orders/telemetry': {measure:(_,fn)=>fn()},
    '@/lib/orders/route-proof': {issueRoute:()=>undefined},
    'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } },
    '@/lib/security/rate-limit': {
      isRateLimited: async () => ({ limited: false }),
      hashRateLimitIdentifier: (...a) => a.join(':'),
    },
    '@/lib/supabase/admin': { createAdminClient: () => rules },
    '@/lib/delivery/distance': { geocodeRestaurantAddress: async () => ({ latitude: 52.29, longitude: 21.11 }) },
    '@/lib/delivery/google-maps': {
      geocodeAddressGoogle: async () => ({ latitude: 52.295, longitude: 21.115, formattedAddress: 'Test 1, Ząbki' }),
      calculateRouteGoogle: async () => ({ distanceMeters: 1500, durationSeconds: 300 }),
    },
  });

  const res = await POST({
    headers: new Map(),
    json: async () => ({ street: 'Test 1', city: 'Ząbki', includeWalking: false }),
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.fee, 0);
  assert.equal(res.body.action, 'allow');
});

test('gallery loader propagates Next.js control-flow errors instead of swallowing them', async () => {
  const gallery = loadModule('lib/supabase/gallery.ts', {
    'server-only': {},
    'next/cache': {
      unstable_cache: () => async () => {
        throw Object.assign(new Error('Dynamic server usage'), { digest: 'DYNAMIC_SERVER_USAGE' });
      },
    },
    '@/lib/supabase/admin': { createAdminClient: () => ({}) },
  });

  await assert.rejects(gallery.getPublicGalleryImages(), (err) => err?.digest === 'DYNAMIC_SERVER_USAGE');
});

test('admin order detail and order summary queries never select non-existent delivery_apartment column', () => {
  for (const rel of [
    'app/admin/orders/[id]/page.tsx',
    'app/admin/order-summary/page.tsx',
    'components/admin/orders/order-details-client.tsx',
    'components/admin/order-summary/order-summary-dashboard.tsx',
  ]) {
    const content = fs.readFileSync(rel, 'utf8');
    const selectMatches = [...content.matchAll(/\.select\(\s*(['"`])([\s\S]*?)\1/g)];
    for (const m of selectMatches) {
      assert.equal(m[2].includes('delivery_apartment'), false, `${rel} selects nonexistent delivery_apartment`);
    }
  }
});

test('email layout and templates match warm cream, espresso and saffron brand colors without dark navy', () => {
  const htmlHelpers = loadModule('lib/security/html.ts');
  const siteUrl = loadModule('lib/seo/site-url.ts');
  const restaurantMock = { restaurant: { name: 'Delhi', address: 'Test', phone: '123', email: 'test@example.com' } };
  const layout = loadModule('lib/email/templates/layout.ts', {
    '@/lib/security/html': htmlHelpers,
    '@/lib/seo/site-url': siteUrl,
    '@/config/restaurant': restaurantMock,
  });
  const orders = loadModule('lib/email/templates/orders.ts', {
    'server-only': {},
    './layout': layout,
    '@/lib/security/html': htmlHelpers,
    '@/config/restaurant': restaurantMock,
  });
  const sample = orders.getOrderNewAdminTemplate({
    referenceCode: 'D-7K4M92',
    customerName: 'Guest',
    customerPhone: '123',
    customerEmail: 'g@example.com',
    orderType: 'delivery',
    paymentMethod: 'cash_on_delivery',
    items: [{ name: 'Butter Chicken', quantity: 1, totalPrice: 45 }],
    subtotal: 45,
    packagingTotal: 0,
    deliveryFee: 10,
    totalAmount: 55,
  });
  assert.equal(sample.html.includes('#121826'), false);
  assert.equal(sample.html.includes('#2E1913'), true);
  assert.equal(sample.html.includes('#963D14'), true);
});

test('table QR base URL prefers active trusted Vercel/custom domain origin and blocks untrusted hosts', () => {
  const siteUrl = loadModule('lib/seo/site-url.ts');
  assert.equal(
    siteUrl.resolveTrustedQrBaseUrl('https://delhidelicious.pl', 'https://delhi-delicious.vercel.app'),
    'https://delhi-delicious.vercel.app'
  );
  assert.equal(
    siteUrl.resolveTrustedQrBaseUrl('https://delhi-delicious.vercel.app', 'https://delhidelicious.pl'),
    'https://delhidelicious.pl'
  );
  assert.equal(
    siteUrl.resolveTrustedQrBaseUrl('https://delhidelicious.pl', 'https://evil-phishing.example'),
    'https://delhidelicious.pl'
  );
  assert.equal(
    siteUrl.resolveTrustedQrBaseUrl('https://custom-staging.example', 'https://custom-staging.example'),
    'https://custom-staging.example'
  );
});

test('getSiteUrl and getCanonicalAppUrl follow active Vercel/env domain instead of hardcoding unmigrated domain', () => {
  const defaultMod = loadModule('lib/seo/site-url.ts', {}, {
    APP_BASE_URL: '',
    NEXT_PUBLIC_SITE_URL: '',
    VERCEL_PROJECT_PRODUCTION_URL: '',
  });
  assert.equal(defaultMod.getSiteUrl(), 'https://delhi-delicious.vercel.app');
  assert.equal(defaultMod.publicUrl('pl', '/menu'), 'https://delhi-delicious.vercel.app/pl/menu');
  assert.equal(defaultMod.alternateUrls('/').en, 'https://delhi-delicious.vercel.app/en');

  const vercelMod = loadModule('lib/seo/site-url.ts', {}, {
    APP_BASE_URL: '',
    NEXT_PUBLIC_SITE_URL: 'https://delhidelicious.pl',
    VERCEL_PROJECT_PRODUCTION_URL: 'delhi-delicious.vercel.app',
  });
  assert.equal(vercelMod.getSiteUrl(), 'https://delhi-delicious.vercel.app');

  const cutoverMod = loadModule('lib/seo/site-url.ts', {}, {
    APP_BASE_URL: '',
    NEXT_PUBLIC_SITE_URL: '',
    VERCEL_PROJECT_PRODUCTION_URL: 'delhidelicious.pl',
  });
  assert.equal(cutoverMod.getSiteUrl(), 'https://delhidelicious.pl');
  assert.equal(cutoverMod.publicUrl('en', '/order'), 'https://delhidelicious.pl/en/order');

  const overrideMod = loadModule('lib/seo/site-url.ts', {}, {
    APP_BASE_URL: 'https://delhidelicious.pl/trailing/',
    NEXT_PUBLIC_SITE_URL: '',
    VERCEL_PROJECT_PRODUCTION_URL: 'delhi-delicious.vercel.app',
  });
  assert.equal(overrideMod.getCanonicalAppUrl(), 'https://delhidelicious.pl');

  const invalidMod = loadModule('lib/seo/site-url.ts', {}, {
    APP_BASE_URL: 'javascript:alert(1)',
    NEXT_PUBLIC_SITE_URL: 'not a url',
    VERCEL_PROJECT_PRODUCTION_URL: 'delhi-delicious.vercel.app',
  });
  assert.equal(invalidMod.getSiteUrl(), 'https://delhi-delicious.vercel.app');
});

test('KDS alert logic enables sound by default, handles TIMED_OUT reconnects, and escalates alarms', () => {
  const kds = loadModule('lib/kds/alert-logic.ts');

  assert.equal(kds.shouldEnableKdsSoundByDefault(null), true);
  assert.equal(kds.shouldEnableKdsSoundByDefault(undefined), true);
  assert.equal(kds.shouldEnableKdsSoundByDefault('true'), true);
  assert.equal(kds.shouldEnableKdsSoundByDefault('false'), false);

  assert.equal(kds.readKdsVolume(null), 0.95);
  assert.equal(kds.readKdsVolume('bad'), 0.95);
  assert.equal(kds.readKdsVolume('2'), 1);
  assert.equal(kds.readKdsVolume('0.01'), 0.15);

  assert.equal(kds.isRealtimeDisconnectedStatus('SUBSCRIBED'), false);
  assert.equal(kds.isRealtimeDisconnectedStatus('CLOSED'), true);
  assert.equal(kds.isRealtimeDisconnectedStatus('CHANNEL_ERROR'), true);
  assert.equal(kds.isRealtimeDisconnectedStatus('TIMED_OUT'), true);

  assert.deepEqual(kds.getKdsAlarmIntervalMs(0), { intervalMs: 6000, escalated: false });
  assert.deepEqual(kds.getKdsAlarmIntervalMs(29999), { intervalMs: 6000, escalated: false });
  assert.deepEqual(kds.getKdsAlarmIntervalMs(30000), { intervalMs: 3500, escalated: true });

  const seen = new Set(['old-1']);
  assert.deepEqual(
    kds.detectNewApprovedOrderIds(
      [
        { id: 'old-1', status: 'approved' },
        { id: 'qr-new', status: 'approved' },
        { id: 'prep-1', status: 'preparing' },
      ],
      seen,
      false
    ),
    ['qr-new']
  );
  // Still unrecorded when commitSeen=false so suspended AudioContext won't drop it
  assert.equal(seen.has('qr-new'), false);

  assert.deepEqual(
    kds.detectNewApprovedOrderIds(
      [{ id: 'qr-new', status: 'approved' }],
      seen,
      true
    ),
    ['qr-new']
  );
  assert.equal(seen.has('qr-new'), true);
  assert.deepEqual(
    kds.detectNewApprovedOrderIds([{ id: 'qr-new', status: 'approved' }], seen, true),
    []
  );

  assert.equal(
    kds.hasIncompleteActiveOrderItems([
      { id: 'qr-1', status: 'approved', items: [] },
      { id: 'done-1', status: 'ready_for_pickup', items: [] },
    ]),
    true
  );
  assert.equal(
    kds.hasIncompleteActiveOrderItems([
      { id: 'qr-1', status: 'approved', items: [{ id: 'item-1' }] },
      { id: 'done-1', status: 'ready_for_pickup', items: [] },
    ]),
    false
  );
});

test('consolidateTableOrders preserves chronological order, uses stable dish keys and exact grosz totals', () => {
  const ts = loadModule('lib/table-service.ts');
  const summary = ts.consolidateTableOrders(
    [
      {
        id: 'order-2',
        status: 'approved',
        created_at: '2026-12-25T13:40:34.503Z',
        total_amount: 76,
        order_items: [
          { id: 'oi-3', menu_item_id: 'chicken-makhani', item_name_pl: 'Chicken Makhani', item_name_en: 'Chicken Makhani', quantity: 1, unit_price: 36 },
          { id: 'oi-4', menu_item_id: 'lamb-makhani', item_name_pl: 'Lamb Makhani', item_name_en: 'Lamb Makhani', quantity: 1, unit_price: 40 },
        ],
      },
      {
        id: 'order-1',
        status: 'ready_for_pickup',
        created_at: '2026-12-25T13:37:10.177Z',
        total_amount: 50,
        order_items: [
          { id: 'oi-1', menu_item_id: 'chicken-makhani', item_name_pl: 'Chicken Makhani', item_name_en: 'Chicken Makhani', quantity: 1, unit_price: 36 },
          { id: 'oi-2', menu_item_id: 'garlic-naan', item_name_pl: 'Garlic Naan', item_name_en: 'Garlic Naan', quantity: 1, unit_price: 14 },
        ],
      },
      {
        id: 'order-cancelled',
        status: 'cancelled',
        created_at: '2026-12-25T13:42:00.000Z',
        total_amount: 99,
        order_items: [
          { id: 'oi-x', menu_item_id: 'garlic-naan', item_name_pl: 'Garlic Naan', item_name_en: 'Garlic Naan', quantity: 1, unit_price: 99 },
        ],
      },
    ],
    false
  );

  assert.equal(summary.totalItemsCount, 4);
  assert.equal(summary.grandTotalGrosz, 12600);
  assert.deepEqual(summary.items, [
    { key: 'chicken-makhani', name: 'Chicken Makhani', quantity: 2, totalGrosz: 7200 },
    { key: 'garlic-naan', name: 'Garlic Naan', quantity: 1, totalGrosz: 1400 },
    { key: 'lamb-makhani', name: 'Lamb Makhani', quantity: 1, totalGrosz: 4000 },
  ]);
});

test('groupKitchenTickets unifies active table rounds with served history and filters cleanly by lane', () => {
  const tg = loadModule('lib/kds/ticket-groups.ts');

  const orders = [
    {
      id: 'r3',
      reference_code: 'Q-333333',
      status: 'approved',
      order_type: 'dine_in',
      table_session_id: 'sess-1',
      table_number: 1,
      customer_first_name: 'Anna',
      customer_notes: null,
      estimated_time: null,
      payment_method: 'card_at_table',
      created_at: '2026-12-25T14:10:00Z',
      approved_at: '2026-12-25T14:10:00Z',
      preparing_at: null,
      ready_at: null,
      dispatched_at: null,
      items: [],
    },
    {
      id: 'r1',
      reference_code: 'Q-111111',
      status: 'ready_for_pickup',
      order_type: 'dine_in',
      table_session_id: 'sess-1',
      table_number: 1,
      customer_first_name: 'Anna',
      customer_notes: null,
      estimated_time: null,
      payment_method: 'card_at_table',
      created_at: '2026-12-25T14:00:00Z',
      approved_at: '2026-12-25T14:00:00Z',
      preparing_at: '2026-12-25T14:01:00Z',
      ready_at: '2026-12-25T14:05:00Z',
      dispatched_at: null,
      items: [],
    },
    {
      id: 'r2',
      reference_code: 'Q-222222',
      status: 'preparing',
      order_type: 'dine_in',
      table_session_id: 'sess-1',
      table_number: 1,
      customer_first_name: 'Anna',
      customer_notes: null,
      estimated_time: null,
      payment_method: 'card_at_table',
      created_at: '2026-12-25T14:06:00Z',
      approved_at: '2026-12-25T14:06:00Z',
      preparing_at: '2026-12-25T14:07:00Z',
      ready_at: null,
      dispatched_at: null,
      items: [],
    },
    {
      id: 'old-served-table',
      reference_code: 'Q-999999',
      status: 'ready_for_pickup',
      order_type: 'dine_in',
      table_session_id: 'sess-closed',
      table_number: 2,
      customer_first_name: 'Bob',
      customer_notes: null,
      estimated_time: null,
      payment_method: 'cash_at_table',
      created_at: '2026-12-25T13:00:00Z',
      approved_at: '2026-12-25T13:00:00Z',
      preparing_at: '2026-12-25T13:01:00Z',
      ready_at: '2026-12-25T13:10:00Z',
      dispatched_at: null,
      items: [],
    },
    {
      id: 'take-1',
      reference_code: 'T-444444',
      status: 'approved',
      order_type: 'takeaway',
      table_session_id: null,
      table_number: null,
      customer_first_name: 'Piotr',
      customer_notes: null,
      estimated_time: null,
      payment_method: 'cash_on_pickup',
      created_at: '2026-12-25T14:12:00Z',
      approved_at: '2026-12-25T14:12:00Z',
      preparing_at: null,
      ready_at: null,
      dispatched_at: null,
      items: [],
    },
  ];

  const grouped = tg.groupKitchenTickets(orders, true);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].groupKey, 'session:sess-1');
  assert.deepEqual(grouped[0].rounds.map((r) => r.id), ['r1', 'r2', 'r3']);
  assert.deepEqual(grouped[0].servedRounds.map((r) => r.id), ['r1']);
  assert.deepEqual(grouped[0].activeRounds.map((r) => r.id), ['r2', 'r3']);
  assert.equal(grouped[0].hasNew, true);
  assert.equal(grouped[0].hasPreparing, true);

  assert.equal(tg.filterKitchenTicketGroups(grouped, 'new').length, 2);
  assert.equal(tg.filterKitchenTicketGroups(grouped, 'preparing').length, 1);

  const separated = tg.groupKitchenTickets(orders, false);
  assert.deepEqual(separated.map((g) => g.groupKey), ['order:r2', 'order:r3', 'order:take-1']);
});

test('executeWithReferenceRetry retries unique reference_code collisions and leaves idempotency collisions untouched', async () => {
  const tracking = loadModule('lib/tracking.ts');
  const attempted = [];
  let seq = 0;

  assert.equal(
    tracking.isReferenceConflictError({
      code: '23505',
      message: 'duplicate key value violates unique constraint "orders_reference_code_key"',
    }),
    true
  );
  assert.equal(
    tracking.isReferenceConflictError({
      code: '23505',
      message: 'duplicate key value violates unique constraint "orders_idempotency_key_key"',
    }),
    false
  );

  const result = await tracking.executeWithReferenceRetry({
    generate: () => ['D261225AAA', 'D261225BBB', 'D261225CCC'][seq++] || 'D261225ZZZ',
    attempt: async (code) => {
      attempted.push(code);
      if (attempted.length < 3) {
        return {
          result: { ok: false },
          retryReferenceConflict: tracking.isReferenceConflictError({
            code: '23505',
            message: 'duplicate key value violates unique constraint "orders_reference_code_key"',
          }),
        };
      }
      return { result: { ok: true, referenceCode: code } };
    },
  });

  assert.deepEqual(attempted, ['D261225AAA', 'D261225BBB', 'D261225CCC']);
  assert.deepEqual(result, { ok: true, referenceCode: 'D261225CCC' });
});
