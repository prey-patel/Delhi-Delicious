export const serviceLabels = {
  waiter: ['Call waiter', 'Poproś kelnera'],
  water: ['Water', 'Poproś o wodę'],
  bill: ['Request bill', 'Poproś o rachunek'],
  feedback: ['Feedback', 'Oceń wizytę']
}
export type ServiceKind = keyof typeof serviceLabels
export type Bill = { mode: 'together'|'equal'|'items'; people:number; seats:Record<string,number> }
export const singleBill:Bill = {mode:'together',people:1,seats:{}}
type Line = {id:string;quantity:number;unit_price:number;item_name_pl:string;item_name_en:string}
type Ticket = {id:string;status:string;payment_status:string;total_amount:number;order_items:Line[]}
export const money = (cents:number) => (cents/100).toFixed(2)+' zł'
export function calculateBill(orders:Ticket[], bill:Bill) {
  const open=orders.filter(o=>!['cancelled','rejected'].includes(o.status) && o.payment_status!=='paid')
  const total=open.reduce((sum,o)=>sum+Math.round(Number(o.total_amount)*100),0)
  const n=bill.mode==='together'?1:bill.people
  if(!Number.isInteger(n)||n<1||n>30) throw Error('Invalid party size')
  const shares:number[]=Array(n).fill(0)
  const units=open.flatMap(o=>{
    const group=(o.order_items||[]).flatMap(line=>
    Array.from({length:line.quantity},(_,i)=>{
      const key=line.id+'-'+i
      const seat=bill.mode==='items'?bill.seats[key]??0:0
      if(!Number.isInteger(seat)||seat<0||seat>=n) throw Error('Invalid seat')
      const price=Math.round(Number(line.unit_price)*100)
      return {key,seat,price,en:line.item_name_en,pl:line.item_name_pl}
    }))
    // Apportion each round independently. Stable ties keep the client and server
    // in agreement even if Postgres returns lines in a different order.
    const gross=group.reduce((sum,u)=>sum+u.price,0)
    const due=Math.round(Number(o.total_amount)*100)
    if(due>=0 && due<gross && group.every(u=>u.price>=0 && Number.isSafeInteger(u.price*due))){
      const ranked=group.map(u=>({u,remainder:(u.price*due)%gross}))
        .sort((a,b)=>b.remainder-a.remainder || (a.u.key<b.u.key?-1:a.u.key>b.u.key?1:0))
      let remaining=due
      for(const u of group){
        u.price=Math.floor(u.price*due/gross)
        remaining-=u.price
      }
      for(let i=0;i<remaining;i++) ranked[i].u.price++
    }
    for(const u of group) shares[u.seat]+=u.price
    return group
  })
  const byItem=units.length>0 && shares.reduce((a,b)=>a+b,0)===total
  if(bill.mode!=='items') for(let i=0;i<n;i++) shares[i]=Math.floor(total/n)+(i<total%n?1:0)
  return {total,shares,units,byItem,ids:open.map(o=>o.id).sort(),
    valid:total>0 && shares.every(v=>v>0) && (bill.mode!=='items'||byItem)}
}
export function tableState(active:boolean,reserved:boolean,bill:boolean,enabled:boolean):'disabled'|'payment'|'occupied'|'reserved'|'free'{
  return !enabled?'disabled':bill?'payment':active?'occupied':reserved?'reserved':'free'
}

export type ConsolidatedTableItem = {
  key: string;
  name: string;
  quantity: number;
  totalGrosz: number;
};

export type ConsolidatedTableSummary = {
  items: ConsolidatedTableItem[];
  totalItemsCount: number;
  grandTotalGrosz: number;
  paidTotalGrosz: number;
  balanceDueGrosz: number;
};

type ConsolidatableOrderItem = {
  id?: string;
  menu_item_id?: string | null;
  item_name_pl?: string | null;
  item_name_en?: string | null;
  quantity?: number | string | null;
  unit_price?: number | string | null;
};

type ConsolidatableOrder = {
  id?: string;
  status: string;
  payment_status?: string | null;
  created_at?: string | null;
  total_amount?: number | string | null;
  order_items?: ConsolidatableOrderItem[] | null;
};

/**
 * Consolidates active dine-in orders chronologically so adding new orders never
 * shifts earlier dish rows or drifts totals under floating-point arithmetic.
 */
export function consolidateTableOrders(
  orders: ReadonlyArray<ConsolidatableOrder>,
  isPl: boolean
): ConsolidatedTableSummary {
  const activeOrders = [...orders]
    .filter((o) => o.status !== 'cancelled' && o.status !== 'rejected')
    .sort((a, b) => {
      const ta = a.created_at ? Date.parse(a.created_at) : 0;
      const tb = b.created_at ? Date.parse(b.created_at) : 0;
      return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
    });

  const byKey = new Map<string, ConsolidatedTableItem>();
  let grandTotalGrosz = 0;
  let paidTotalGrosz = 0;
  let totalItemsCount = 0;

  for (const order of activeOrders) {
    const orderGrosz = Math.round(Number(order.total_amount || 0) * 100);
    grandTotalGrosz += orderGrosz;
    if (order.payment_status === 'paid') {
      paidTotalGrosz += orderGrosz;
    }
    if (!Array.isArray(order.order_items)) continue;

    for (const oi of order.order_items) {
      const name = (isPl ? oi.item_name_pl : oi.item_name_en) || oi.item_name_en || oi.item_name_pl || 'Dish';
      const qty = Math.max(0, Number(oi.quantity || 0));
      const unitGrosz = Math.round(Number(oi.unit_price || 0) * 100);
      totalItemsCount += qty;

      const key = oi.menu_item_id || `${oi.item_name_en || name}::${unitGrosz}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.quantity += qty;
        existing.totalGrosz += unitGrosz * qty;
      } else {
        byKey.set(key, {
          key,
          name,
          quantity: qty,
          totalGrosz: unitGrosz * qty,
        });
      }
    }
  }

  return {
    items: Array.from(byKey.values()),
    totalItemsCount,
    grandTotalGrosz,
    paidTotalGrosz,
    balanceDueGrosz: Math.max(0, grandTotalGrosz - paidTotalGrosz),
  };
}
