export type Kind = 'pending-admin' | 'approved-kds' | 'reservation' | 'order-cancelled' | 'reservation-cancelled' | 'test'
export const defaults = { orders:true, reservations:true, cancellations:true, vibration:true, backup:false, version:1 }
export type Preferences = typeof defaults
export function normalize(value: Partial<Preferences>) {
  const clean = {...defaults}
  for (const k of ['orders','reservations','cancellations','vibration','backup'] as const) {
    if (typeof value[k] === 'boolean') clean[k] = value[k]
  }
  return clean
}
export function eligible(p:Preferences, kind:Kind, elapsed:number) {
  if (kind==='reservation') return p.reservations
  if (kind.endsWith('-cancelled')) return p.cancellations
  if (kind==='pending-admin') return p.orders && (!p.backup || elapsed>=60)
  return true
}
export function timing(age:number, interval:number, owner:number) {
  const regular = age < 30 ? 0 : 30 + Math.floor((age-30)/interval)*interval
  const slots = [0,15,30,60,owner,regular,regular+interval]
  return {slot:Math.max(...slots.filter(n=>n<=age)), next:Math.min(...slots.filter(n=>n>age))}
}
export function allowedEndpoint(value:string) {
  try {
    const u=new URL(value)
    return u.protocol==='https:' && !u.port && !u.username && !u.password &&
      ['fcm.googleapis.com','push.apple.com','notify.windows.com','push.services.mozilla.com']
        .some(host=>u.hostname===host || u.hostname.endsWith('.'+host))
  } catch { return false }
}
