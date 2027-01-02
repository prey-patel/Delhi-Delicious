// Store only an opaque ID and digest within this tab. The server validates
// prices, the visit and permissions again. No address or cart goes to storage.
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>
const storageKey='dd:pending-intent:v1'
const lifetime=120000

export async function beginIntent(payload:{idempotency_key:string},total:number,storage?:Store,now=Date.now()){
  const fallback=payload.idempotency_key
  try{
    const db=storage??window.sessionStorage
    const input=JSON.stringify([{...payload,idempotency_key:undefined},total])
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input)))).join('.')
    let pending
    try{pending=JSON.parse(db.getItem(storageKey)||'null')}catch{}
    if(pending?.digest===digest&&Number.isSafeInteger(pending.at)&&now>=pending.at&&now-pending.at<lifetime&&
       typeof pending.id==='string'&&/^[a-f0-9-]{36}$/i.test(pending.id))return pending.id as string
    const id=crypto.randomUUID()
    db.setItem(storageKey,JSON.stringify({digest,id,at:now}))
    return id
  }catch{return fallback}
}
export function finishIntent(id:string,storage?:Store){
  try{
    const db=storage??window.sessionStorage
    if(JSON.parse(db.getItem(storageKey)||'null')?.id===id)db.removeItem(storageKey)
  }catch{/* Storage may be disabled. */}
}
