import {canClaim} from '../orders/offline';
export interface OfflineOrder {
  id: string;
  payload: any;
  basketDetails: {
    name_pl: string;
    name_en: string;
    quantity: number;
    price: number;
  }[];
  locale: string;
  createdAt: number;
  syncingAt?: number;
  status: 'pending' | 'syncing' | 'failed';
}

const DB_NAME = 'delhi-delicious-pwa-db';
const STORE_NAME = 'offline-orders';
const DB_VERSION = 1;

function getDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('IndexedDB is only available in the browser'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
  });
}

export async function saveOfflineOrder(
  payload: any,
  basketDetails: any[],
  locale: string
): Promise<string> {
  const id = `order_${crypto.randomUUID()}`;
  const db = await getDB();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    const order: OfflineOrder = {
      id,
      payload,
      basketDetails,
      locale,
      createdAt: Date.now(),
      status: 'pending',
    };

    const request = store.add(order);

    request.onsuccess = () => resolve(id);
    request.onerror = () => reject(request.error);
  });
}

export async function getPendingOrders(): Promise<OfflineOrder[]> {
  const db = await getDB();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();

    request.onsuccess = () => {
      const allOrders = request.result as OfflineOrder[];
      resolve(allOrders.filter(o=>canClaim(o)));
    };
    request.onerror = () => reject(request.error);
  });
}

export async function getFailedOrders(): Promise<OfflineOrder[]> {
  const db = await getDB();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();

    request.onsuccess = () => {
      const allOrders = request.result as OfflineOrder[];
      resolve(allOrders.filter(o => o.status === 'failed'));
    };
    request.onerror = () => reject(request.error);
  });
}

export async function deleteOrder(id: string): Promise<void> {
  const db = await getDB();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.delete(id);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function updateOrderStatus(
  id: string,
  status: 'pending' | 'syncing' | 'failed'
): Promise<void> {
  const db = await getDB();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    const getRequest = store.get(id);

    getRequest.onsuccess = () => {
      const order = getRequest.result as OfflineOrder;
      if (!order) {
        reject(new Error(`Order with ID ${id} not found in IndexedDB`));
        return;
      }

      order.status = status;
      const updateRequest = store.put(order);

      updateRequest.onsuccess = () => resolve();
      updateRequest.onerror = () => reject(updateRequest.error);
    };

    getRequest.onerror = () => reject(getRequest.error);
  });
}

// IndexedDB serializes read-write transactions across tabs for this store.
// Only the current claimant may finish, release or remove a ticket.
export async function syncTransition(id:string,lease:number,action:'claim'|'pending'|'failed'|'remove'):Promise<boolean>{
  const db=await getDB()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE_NAME,'readwrite')
    const store=tx.objectStore(STORE_NAME)
    const req=store.get(id)
    let changed=false
    tx.oncomplete=()=>resolve(changed)
    tx.onabort=()=>reject(tx.error)
    req.onsuccess=()=>{
      const row:OfflineOrder|undefined=req.result
      if(!row)return
      if(action==='claim'){
        if(!canClaim(row,lease))return
        store.put({...row,status:'syncing',syncingAt:lease})
      }else{
        if(row.status!=='syncing'||row.syncingAt!==lease)return
        if(action==='remove')store.delete(id)
        else store.put({...row,status:action,syncingAt:undefined})
      }
      changed=true
    }
  })
}
