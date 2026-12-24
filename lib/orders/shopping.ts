import type { MenuItem, BasketItem, Category } from '@/components/public/order/ordering-workflow-client'

export type Line = { id:string; qty:number; price:number }
export type Past = { time:number; lines:Line[] }
export const snapshot = (basket:BasketItem[]):Line[] =>
  basket.map(({menuItem,quantity})=>({id:menuItem.id,qty:quantity,price:menuItem.price}))

// Storage and email fragments are untrusted. Prices here are for comparison only.
export function parseLines(value:unknown):Line[] {
  if (!Array.isArray(value)) return []
  const seen=new Set<string>()
  return value.slice(0,250).filter(row=>{
    if (!row || typeof row.id!=='string' || !/^[\w-]{1,64}$/.test(row.id) || seen.has(row.id)
      || !Number.isInteger(row.qty) || row.qty<1 || row.qty>50 || !Number.isFinite(row.price)) return false
    seen.add(row.id)
    return true
  }).map(({id,qty,price})=>({id,qty,price}))
}

export function mergeBasket(basket:BasketItem[],lines:Line[],items:MenuItem[]) {
  const next = new Map(basket.map(b=>[b.menuItem.id,b]))
  for(const {id,qty} of parseLines(lines)){
    const menuItem=items.find(i=>i.id===id && i.is_available)
    if(!menuItem) continue
    const old=next.get(id)
    next.set(id,{menuItem,quantity:Math.min(50,(old?.quantity||0)+qty),customerNotes:old?.customerNotes||''})
  }
  return Array.from(next.values())
}

export type Filters = { veg:boolean; vegan:boolean; gf:boolean; spice:string; exclude:string[]; max:string }
export const empty:Filters = {veg:false,vegan:false,gf:false,spice:'',exclude:[],max:''}
export function matches(item:MenuItem,f:Filters){
  return !!item.is_available && (!f.veg || !!item.is_vegetarian || !!item.is_vegan)
    && (!f.vegan || !!item.is_vegan) && (!f.gf || !!item.is_gluten_free)
    && (!f.spice || item.spiciness===Number(f.spice))
    && (!f.max || item.price<=Number(f.max))
    && (!f.exclude.length || (!!item.allergens?.length && !item.allergens.some(a=>f.exclude.includes(a.trim().toLowerCase()))))
}

export function pairings(items:MenuItem[],categories:Category[],basket:BasketItem[]){
  if (!basket.length) return []
  const slug=new Map(categories.map(c=>[c.id,c.slug]))
  const inCart=new Set(basket.map(b=>b.menuItem.id))
  const types=new Set(basket.map(b=>slug.get(b.menuItem.category_id)))
  const priorities=types.has('curry')||types.has('vegetarian') ? ['breads','rice','salads','starters']
    : types.has('biryani')||types.has('sizzlers') ? ['salads','starters','soups']
    : ['curry','vegetarian','biryani','breads','rice','salads']
  const result:MenuItem[]=[]
  for(const category of priorities){
    if(types.has(category)) continue
    const list=items.filter(i=>i.is_available && !inCart.has(i.id) && slug.get(i.category_id)===category)
    const choice=list.find(i=>i.is_popular || i.is_chef_special)||list[0]
    if(choice) result.push(choice)
    if(result.length===3) break
  }
  return result
}
