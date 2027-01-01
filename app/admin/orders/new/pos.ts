export type Mode='takeaway'|'dine_in'|'phone'|'delivery'
export type Tender='cash'|'card'|'split'
export type Line={menu_item_id:string;quantity:number;customer_notes:string}
export type Table={id:string;number:string;session:string|null;balance:number}
export const kind=(mode:Mode)=>mode==='phone'?'takeaway':mode

export function cents(value:string){
  const clean=value.trim().replace(',','.')
  return /^\d{1,7}(\.\d{1,2})?$/.test(clean)?Math.round(Number(clean)*100):null
}
export function tender(total:number,method:Tender,received:string,portion:string){
  if(!Number.isSafeInteger(total)||total<0)return null
  if(total===0)return method!=='split' && (!received.trim()||cents(received)===0)?{cash:0,card:0,change:0}:null
  const cash=method==='card'?0:method==='cash'?total:cents(portion)
  if(cash===null || (method==='split' && (cash<=0 || cash>=total)))return null
  const paid=!cash||!received.trim()?cash:cents(received)
  if(paid===null || paid<cash)return null
  return {cash,card:total-cash,change:paid-cash}
}

export function addDish(lines:Line[],id:string){
  if(lines.reduce((n,l)=>n+(l.menu_item_id===id?l.quantity:0),0)>=50)return lines
  const index=lines.findIndex(l=>l.menu_item_id===id&&!l.customer_notes)
  return index<0?[...lines,{menu_item_id:id,quantity:1,customer_notes:''}]
    :lines.map((l,i)=>i===index?{...l,quantity:l.quantity+1}:l)
}
export function blank(mode:Mode){
  return {mode,promo_code:'',lines:[] as Line[],name:'',phone:'',email:'',language:'pl',sendEmail:true,notes:'',internal:'',
    table:null as Table|null,street:'',postalCode:'',city:'',eta:30}
}
export type Draft=ReturnType<typeof blank>
