// Run with node --test tests/staff-alerts.test.cjs. No database or network access.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const exports = {};
  new Function('require', 'exports', outputText)((name) => {
    if (dependencies[name]) return dependencies[name];
    if (name.startsWith('node:')) return require(name);
    assert.ok(dependencies[name], `Missing test dependency mock: ${name}`);
    return dependencies[name];
  }, exports);
  return exports;
}

const policy = load('lib/push/policy.ts');
const kioskPin = load('lib/kds/kiosk-pin.ts');
const fcmLib = load('lib/push/fcm.ts');

test('reminders follow 30s repeat cadence and 60s escalation without replaying missed slots', () => {
  for (const [age, slot, next] of [
    [0, 0, 30],
    [16, 0, 30],
    [30, 30, 60],
    [60, 60, 90],
    [90, 90, 120],
    [311, 300, 330],
  ]) {
    assert.deepEqual(policy.timing(age, 30, 60), { slot, next });
  }
  assert.deepEqual(policy.timing(70, 120, 60), { slot: 60, next: 120 });
  assert.equal(policy.eligible(policy.normalize({ orders: false }), 'pending-admin', 90), false);
  assert.equal(policy.eligible(policy.normalize({ reservations: false }), 'reservation', 0), false);
  assert.equal(policy.eligible(policy.normalize({ tableService: false }), 'table-service', 0), false);
  assert.equal(policy.eligible(policy.normalize({ delivery: false }), 'delivery-ready', 0), false);
  assert.equal(policy.eligible(policy.normalize({ cancellations: false }), 'reservation-cancelled', 0), false);
  assert.equal(policy.eligible(policy.normalize({ orders: false }), 'order-acknowledged', 0), true);
});

test('only allow HTTPS webpush providers and valid FCM tokens', () => {
  assert.equal(policy.allowedEndpoint('https://fcm.googleapis.com/fcm/send/a'), true);
  assert.equal(policy.allowedEndpoint('https://web.push.apple.com/a'), true);
  for (const url of [
    'http://fcm.googleapis.com',
    'https://fcm.googleapis.com.example.org',
    'https://localhost',
    'https://example.com',
  ]) {
    assert.equal(policy.allowedEndpoint(url), false);
  }

  const validToken = 'fcm_' + 'a'.repeat(120);
  assert.equal(policy.isValidFcmToken(validToken), true);
  assert.equal(policy.isValidFcmToken('short'), false);
  assert.equal(policy.isValidFcmToken('invalid token with spaces ' + 'b'.repeat(80)), false);
  assert.equal(policy.fcmEndpointForToken(validToken), `fcm:${validToken}`);
});

test('transition stop-kinds isolate independent stages and prevent delayed alert replays', () => {
  assert.deepEqual(policy.inferStopKindsForTransition('order', 'pending', 'approved'), ['pending-admin']);
  assert.deepEqual(policy.inferStopKindsForTransition('order', 'approved', 'preparing'), ['approved-kds']);
  assert.deepEqual(policy.inferStopKindsForTransition('order', 'ready_for_pickup', 'out_for_delivery'), [
    'delivery-ready',
  ]);
  assert.deepEqual(policy.inferStopKindsForTransition('table_service', 'waiting', 'accepted'), [
    'table-service',
  ]);

  const now = Date.parse('2026-12-25T12:00:00Z');
  assert.equal(policy.isAlertPayloadStale('2026-12-25T11:55:00Z', 15 * 60 * 1000, now), false);
  assert.equal(policy.isAlertPayloadStale('2026-12-25T11:40:00Z', 15 * 60 * 1000, now), true);
});

test('multi-transport dispatch supports Web Push and FCM, cross-device acknowledgment, table-service, and auto-expiry', async () => {
  const fcmToken = 'd'.repeat(140);
  const devices = [
    {
      id: 'web-a',
      user_id: 'manager-1',
      role: 'manager',
      transport: 'webpush',
      platform: 'web',
      endpoint: 'https://fcm.googleapis.com/fcm/send/a',
      fcm_token: null,
      auth: 'auth',
      p256dh: 'p256dh',
      preferences: policy.normalize({ backup: false }),
    },
    {
      id: 'android-b',
      user_id: 'manager-2',
      role: 'manager',
      transport: 'fcm',
      platform: 'android',
      endpoint: `fcm:${fcmToken}`,
      fcm_token: fcmToken,
      auth: '',
      p256dh: '',
      preferences: policy.normalize({ backup: false }),
    },
    {
      id: 'owner-backup',
      user_id: 'owner-1',
      role: 'owner',
      transport: 'webpush',
      platform: 'ios',
      endpoint: 'https://web.push.apple.com/owner',
      fcm_token: null,
      auth: 'auth',
      p256dh: 'p256dh',
      preferences: policy.normalize({ backup: true }),
    },
  ];

  const sentWeb = [];
  const sentFcm = [];
  const logs = new Map();
  const deactivated = [];
  let status = 'pending';
  let failWeb = false;
  let unregFcm = false;
  const order = {
    reference_code: 'D261225001',
    order_type: 'delivery',
    total_amount: 55,
    customer_name: 'PRIVATE',
    dining_tables: null,
    order_items: [{ quantity: 2, item_name_en: 'Butter Chicken', item_name_pl: 'Butter Chicken' }],
  };

  const db = {
    from(table) {
      let insertData;
      let updateData;
      let eqKey;
      return {
        insert(data) {
          insertData = data;
          return this;
        },
        update(data) {
          updateData = data;
          return this;
        },
        eq(field, value) {
          if (table === 'push_notification_logs') {
            if (field === 'id' && updateData) {
              Object.assign(logs.get(value), updateData);
            }
            if (field === 'event_key') eqKey = value;
          } else if (table === 'push_subscriptions' && field === 'id' && updateData?.is_active === false) {
            deactivated.push(value);
          }
          return this;
        },
        in() {
          return this;
        },
        select() {
          return this;
        },
        or() {
          return this;
        },
        single() {
          if (logs.has(insertData.event_key)) return { error: { code: '23505' } };
          const id = insertData.event_key;
          logs.set(id, { ...insertData, id });
          return { data: { id } };
        },
        maybeSingle() {
          if (table === 'orders') return { data: { status, ...order } };
          if (table === 'system_settings') return { data: { value: 'high-chime' } };
          if (table === 'alert_runtime') {
            return { data: { interval_sec: 30, kds_repeat_sec: 30, owner_sec: 60, vibration_enabled: true, default_volume: 95 } };
          }
          if (table === 'table_service') {
            return { data: { id: 'ts-1', kind: 'waiter', state: 'waiting', table_sessions: { dining_tables: { table_number: 4 } } } };
          }
          const logRow = logs.get(eqKey);
          if (logRow && logRow.status === 'failed') {
            Object.assign(logRow, updateData);
            return { data: { id: eqKey } };
          }
          return { data: null };
        },
      };
    },
  };

  const { dispatchEvent, dispatchOrderAcknowledged, notifyDriverHandoff } = load('lib/push/dispatch-order-push.ts', {
    '@/lib/supabase/admin': { createAdminClient: () => db },
    './subscriptions': {
      getActiveSubscriptionsForRoles: async () => devices,
      updateSubscriptionLastUsed: async () => {},
    },
    './web-push': {
      sendWebPush: async (sub, title, body, data) => {
        if (failWeb && sub.endpoint.endsWith('/a')) throw Error('offline');
        sentWeb.push({ title, body, data, endpoint: sub.endpoint });
      },
    },
    './fcm': {
      sendFcmDataMessage: async (opts) => {
        if (unregFcm) return { ok: false, unregistered: true, errorCode: 'UNREGISTERED' };
        sentFcm.push(opts);
        return { ok: true, messageId: 'fcm-msg-1' };
      },
    },
    './policy': policy,
  });

  await Promise.all([dispatchEvent('ord-1', 'pending-admin', 0), dispatchEvent('ord-1', 'pending-admin', 0)]);
  assert.equal(sentWeb.length, 1);
  assert.equal(sentFcm.length, 1);
  assert.equal(sentFcm[0].data.alertKey, 'pending-admin:ord-1');
  assert.equal(sentFcm[0].data.orderNumber, 'D261225001');
  assert.equal(sentFcm[0].data.continuous, true);
  assert.equal(sentFcm[0].data.sound, 'high-chime');
  assert.equal(policy.normalize({ sound: 'digital-beeps' }).sound, 'high-chime');
  assert.ok(!JSON.stringify(sentWeb).includes('PRIVATE'));
  assert.ok(!JSON.stringify(sentFcm).includes('PRIVATE'));

  // Failure & retry
  failWeb = true;
  assert.equal((await dispatchEvent('ord-1', 'pending-admin', 30)).failed, true);
  failWeb = false;
  assert.equal((await dispatchEvent('ord-1', 'pending-admin', 30)).count, 1);

  // Escalation at 60s joins backup owner
  assert.equal((await dispatchEvent('ord-1', 'pending-admin', 60)).count, 3);
  assert.match(sentWeb.at(-1).title, /Owner attention/);

  // Table service push reaches Android & Web
  const tsRes = await dispatchEvent('ts-1', 'table-service', 0);
  assert.equal(tsRes.count, 3);
  assert.equal(sentFcm.at(-1).data.clickPath, '/admin/tables');

  // Cross-device acknowledgment sends STOP_ALARM ONLY to FCM devices for specified stage
  status = 'approved';
  const ackRes = await dispatchOrderAcknowledged('ord-1', ['pending-admin'], 'manager-1');
  assert.equal(ackRes.dispatchedCount, 1);
  assert.equal(sentFcm.at(-1).data.action, 'STOP_ALARM');
  assert.equal(sentFcm.at(-1).data.stopKinds, 'pending-admin');

  await dispatchEvent('ord-replay','order-acknowledged');
  assert.equal(sentFcm.at(-1).data.entityId,'ord-replay');
  assert.equal(sentFcm.at(-1).data.stopKinds,'pending-admin');

  // Unregistered FCM token gets automatically deactivated
  const beforeHandoff=sentFcm.length
  const webBefore=sentWeb.length
  devices[1].preferences.delivery=true
  await Promise.all([notifyDriverHandoff('ord-1','manager-2','assignment-1'),notifyDriverHandoff('ord-1','manager-2','assignment-1')])
  assert.equal(sentFcm.length,beforeHandoff+1)
  assert.equal(sentFcm.at(-1).data.continuous,false)
  assert.equal(sentFcm.at(-1).data.entityStatus,'out_for_delivery')
  assert.equal(sentWeb.length,webBefore)
  assert.doesNotMatch(sentFcm.at(-1).data.body,/PRIVATE|Butter Chicken/)
  unregFcm = true;
  await dispatchEvent('ord-1', 'approved-kds', 0);
  assert.ok(deactivated.includes('android-b'));
});

test('6-digit Kitchen PIN hashing, verification, and rate-limited unlock enforcement', async (t) => {
  const original=process.env.ORDER_IP_HASH_SECRET
  process.env.ORDER_IP_HASH_SECRET='isolated-kiosk-limit-fixture'
  t.after(()=>{if(original===undefined)delete process.env.ORDER_IP_HASH_SECRET;else process.env.ORDER_IP_HASH_SECRET=original})
  assert.equal(kioskPin.isValidSixDigitPin('482910'), true);
  assert.equal(kioskPin.isValidSixDigitPin('12345'), false);
  assert.equal(kioskPin.isValidSixDigitPin('12345a'), false);

  const { hash, salt } = kioskPin.hashKioskPin('482910');
  assert.equal(kioskPin.verifyKioskPinHash('482910', hash, salt), true);
  assert.equal(kioskPin.verifyKioskPinHash('000000', hash, salt), false);

  let attempts = 0;
  const { verifyKioskExitAction } = load('app/admin/kds/kiosk-actions.ts', {
    'next/headers': { headers: async () => new Map([['x-real-ip', '127.0.0.1']]) },
    '@supabase/supabase-js': { createClient: () => ({}) },
    '@/lib/supabase/admin': {
      createAdminClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { kiosk_pin_hash: hash, kiosk_pin_salt: salt } }),
            }),
          }),
        }),
      }),
    },
    '@/lib/auth/guards': {
      validateAdminAccess: async () => 'owner-1',
      validateKdsAccess: async () => 'kitchen-1',
    },
    '@/lib/security/rate-limit': {
      hashRateLimitIdentifier: (...a) => a.join(':'),
      isRateLimited: async () => {
        attempts += 1;
        return attempts > 5
          ? { limited: true, retryAfterSeconds: 300 }
          : { limited: false, retryAfterSeconds: 0 };
      },
    },
    '@/lib/kds/kiosk-pin': kioskPin,
  });

  const wrong = await verifyKioskExitAction({ mode: 'pin', pin: '111111' });
  assert.equal(wrong.unlocked, false);
  const ok = await verifyKioskExitAction({ mode: 'pin', pin: '482910' });
  assert.equal(ok.unlocked, true);

  for (let i = 0; i < 4; i++) {
    await verifyKioskExitAction({ mode: 'pin', pin: '111111' });
  }
  const lockedOut = await verifyKioskExitAction({ mode: 'pin', pin: '482910' });
  assert.equal(lockedOut.unlocked, false);
  assert.match(lockedOut.error, /Too many unlock attempts/);
});

test('FCM data coercion and missing-credential fail-closed guard', async () => {
  assert.deepEqual(
    fcmLib.stringifyFcmData({ count: 3, active: true, empty: null, title: 'Order #1' }),
    { count: '3', active: 'true', title: 'Order #1' }
  );

  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.FIREBASE_PROJECT_ID;
  delete process.env.FIREBASE_CLIENT_EMAIL;
  delete process.env.FIREBASE_PRIVATE_KEY;

  const res = await fcmLib.sendFcmDataMessage({ token: 'x'.repeat(120), data: { a: 1 } });
  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'FCM_NOT_CONFIGURED');
});

test('service worker replaces reminders, reports displayed lifecycle, and opens order details without silencing', async () => {
  const handlers = {};
  const fetches = [];
  let shown;
  let opened;
  const self = {
    location: { origin: 'https://example.org' },
    addEventListener: (k, fn) => (handlers[k] = fn),
    registration: { showNotification: async (_title, opts) => (shown = opts) },
    clients: { matchAll: async () => [], openWindow: async (url) => (opened = url) },
  };
  vm.runInNewContext(fs.readFileSync('public/sw.js', 'utf8'), {
    self,
    fetch: async (url, init) => {
      fetches.push({ url, init });
      return { ok: true };
    },
  });
  const data = { logId: '11111111-1111-4111-8111-111111111111', tag: 'pending-admin-123', clickPath: '/admin/orders/123', vibrate: false };
  let pushDone;
  handlers.push({ data: { json: () => ({ title: 'Order', data }) }, waitUntil: (p) => (pushDone = p) });
  await pushDone;
  assert.equal(shown.tag, data.tag);
  assert.equal(shown.renotify, true);
  assert.equal(shown.vibrate.length, 0);
  assert.equal(fetches[0].url, '/api/notifications/lifecycle');

  for (const path of [data.clickPath, 'https://example.com/']) {
    let done;
    handlers.notificationclick({ notification: { close() {}, data: { clickPath: path } }, waitUntil: (p) => (done = p) });
    await done;
    assert.equal(opened, path === data.clickPath ? path : '/admin/orders');
  }
});
