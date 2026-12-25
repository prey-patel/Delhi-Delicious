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
  const units=open.flatMap(o=>(o.order_items||[]).flatMap(line=>
    Array.from({length:line.quantity},(_,i)=>{
      const key=line.id+'-'+i
      const seat=bill.mode==='items'?bill.seats[key]??0:0
      if(!Number.isInteger(seat)||seat<0||seat>=n) throw Error('Invalid seat')
      const price=Math.round(Number(line.unit_price)*100)
      shares[seat]+=price
      return {key,seat,price,en:line.item_name_en,pl:line.item_name_pl}
    })))
  const byItem=units.length>0 && shares.reduce((a,b)=>a+b,0)===total
  if(bill.mode!=='items') for(let i=0;i<n;i++) shares[i]=Math.floor(total/n)+(i<total%n?1:0)
  return {total,shares,units,byItem,ids:open.map(o=>o.id).sort(),
    valid:total>0 && shares.every(v=>v>0) && (bill.mode!=='items'||byItem)}
}
export function tableState(active:boolean,reserved:boolean,bill:boolean,enabled:boolean):'disabled'|'payment'|'occupied'|'reserved'|'free'{
  return !enabled?'disabled':bill?'payment':active?'occupied':reserved?'reserved':'free'
}
