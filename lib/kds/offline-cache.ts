import type { KdsOrder } from '@/components/admin/kds/kds-order-card';

const DB_NAME = 'delhi-delicious-kds-cache-v1';
const STORE_NAME = 'kds-snapshot';
const DB_VERSION = 1;
const MAX_CACHE_AGE_MS = 12 * 60 * 60 * 1000;

export type KdsCachedSnapshot = {
  id: string;
  orders: KdsOrder[];
  cachedAt: number;
};

function openKdsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
  });
}

function sanitizeKdsOrder(order: KdsOrder): KdsOrder {
  return {
    id: order.id,
    reference_code: order.reference_code,
    status: order.status,
    order_type: order.order_type,
    customer_first_name: order.customer_first_name,
    customer_notes: order.customer_notes,
    estimated_time: order.estimated_time,
    payment_method: order.payment_method,
    created_at: order.created_at,
    approved_at: order.approved_at,
    preparing_at: order.preparing_at,
    ready_at: order.ready_at,
    dispatched_at: order.dispatched_at,
    table_number: order.table_number ?? null,
    table_session_id: order.table_session_id ?? null,
    items: Array.isArray(order.items) ? order.items : [],
  };
}

export async function saveKdsTicketCache(orders: KdsOrder[]): Promise<void> {
  try {
    const db = await openKdsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const snapshot: KdsCachedSnapshot = {
        id: 'active',
        orders: orders.map(sanitizeKdsOrder),
        cachedAt: Date.now(),
      };
      const putReq = store.put(snapshot);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    });
  } catch {
    // Non-fatal in private browsing or restricted storage
  }
}

export async function loadKdsTicketCache(): Promise<KdsCachedSnapshot | null> {
  try {
    const db = await openKdsDb();
    return await new Promise<KdsCachedSnapshot | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get('active');
      getReq.onsuccess = () => {
        const res = getReq.result as KdsCachedSnapshot | undefined;
        if (!res || !Array.isArray(res.orders)) {
          resolve(null);
          return;
        }
        if (Date.now() - res.cachedAt > MAX_CACHE_AGE_MS) {
          resolve(null);
          return;
        }
        resolve(res);
      };
      getReq.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearKdsTicketCache(): Promise<void> {
  try {
    const db = await openKdsDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const delReq = store.delete('active');
      delReq.onsuccess = () => resolve();
      delReq.onerror = () => resolve();
    });
  } catch {
    // Ignore storage cleanup errors
  }
}
