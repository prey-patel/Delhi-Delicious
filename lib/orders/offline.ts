export function freshOrder(created:number, expected:number, now=Date.now()) {
  return Number.isSafeInteger(created) && created <= now && now-created < 120000 &&
    Number.isSafeInteger(expected) && expected >= 0
}

export function canClaim(order:{status:string; syncingAt?:number; createdAt:number},now=Date.now()){
  return order.status==='pending'||(order.status==='syncing'&&now-(order.syncingAt??order.createdAt)>=30000)
}
