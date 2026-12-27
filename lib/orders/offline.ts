export function freshOrder(created:number, expected:number, now=Date.now()) {
  return Number.isSafeInteger(created) && created <= now && now-created < 120000 &&
    Number.isSafeInteger(expected) && expected >= 0
}
