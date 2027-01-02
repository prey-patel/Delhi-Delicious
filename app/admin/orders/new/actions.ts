'use server'
import {offerQuote} from '@/lib/orders/promotions'
import {z} from 'zod'
import {after} from 'next/server'
import {revalidatePath} from 'next/cache'
import {requirePermission} from '@/lib/auth/guards'
import {createAdminClient} from '@/lib/supabase/admin'
import {calculateOrderTotalServerSide} from '@/lib/orders/pricing'
import {issueRoute} from '@/lib/orders/route-proof'
import {calculateDeliveryDistance} from '@/lib/delivery/distance'
import {sendOrderApprovedCustomerEmail} from '@/lib/email/send-order-emails'
import {dispatchOrderPush} from '@/lib/push/dispatch-order-push'
import {executeWithReferenceRetry,generateOrderReference,isReferenceConflictError} from '@/lib/tracking'
import {kind,tender,type Table,type Mode} from './pos'

async function authorize(mode:Mode){
  return mode==='dine_in'?requirePermission('pos','pos_table'):requirePermission('pos')
}

export async function listTables():Promise<Table[]>{
  await authorize('dine_in')
  const db=createAdminClient()
  const [tables,sessions]=await Promise.all([
    db.from('dining_tables').select('id,table_number').eq('is_active',true).order('table_number'),
    db.from('table_sessions').select('id,table_id').eq('status','active')
  ])
  if(tables.error||sessions.error)throw Error('Table list unavailable')
  const balances=new Map<string,number>()
  if(sessions.data.length){
    const orders=await db.from('orders').select('table_session_id,total_amount')
      .in('table_session_id',sessions.data.map(s=>s.id)).eq('order_type','dine_in')
      .neq('payment_status','paid').not('status','in','("cancelled","rejected")')
    if(orders.error)throw Error('Table balances unavailable')
    for(const o of orders.data){
      const key=o.table_session_id
      balances.set(key,(balances.get(key)??0)+Math.round(Number(o.total_amount)*100))
    }
  }
  return tables.data.map(t=>{
    const current=sessions.data.find(s=>s.table_id===t.id)
    const due=current?balances.get(current.id)??0:0
    return {id:t.id,number:String(t.table_number),session:current?.id??null,balance:due}
  })
}

export async function findCustomer(raw:string){
  const actor=await authorize('phone')
  const phone=z.string().max(25).parse(raw).replace(/\D/g,'').replace(/^(?:00)?48(\d{9})$/,'$1')
  if(!/^\d{9,15}$/.test(phone))return null
  const db=createAdminClient()
  const {data,error}=await db.rpc('pos_customer',{p_phone:phone}).maybeSingle()
  if(error)throw error
  const log=await db.from('team_audit').insert({actor:actor.userId,event:'pos.lookup',subject:'…'+phone.slice(-3)})
  if(log.error)throw log.error
  return data as {customer_name:string;delivery_address:string|null;delivery_city:string|null;delivery_postal_code:string|null}|null
}

const quoteSchema=z.object({
  promo_code:z.string().trim().max(30).optional(),phone:z.string().max(20).optional(),
  mode:z.enum(['takeaway','phone','delivery','dine_in']),
  lines:z.array(z.object({menu_item_id:z.string().uuid(),quantity:z.number().int().min(1).max(50),
    customer_notes:z.string().trim().max(200).default('')})).min(1).max(150),
  street:z.string().trim().max(200),city:z.string().trim().max(100),postalCode:z.string().trim().max(6),
  proof:z.string().max(4096).optional()
})
async function price(input:z.infer<typeof quoteSchema>){
  const delivery=input.mode==='delivery'
  if(delivery&&(input.street.length<4||input.city.length<2||!/^\d{2}-\d{3}$/.test(input.postalCode)))return null
  const p=await calculateOrderTotalServerSide(input.lines,kind(input.mode),
    delivery?{street:input.street,city:input.city,postalCode:input.postalCode}:null,input.proof)
  if(delivery&&(!p.isDeliveryFeeCalculated||p.deliveryZoneAction!=='allow'))return null
  const offer=await offerQuote(input.lines,'pos_'+kind(input.mode),input.phone,input.promo_code,p.deliveryFee)
  if(input.promo_code&&!offer.discount)return null
  return {...p,offer,totalAmount:(Math.round(p.totalAmount*100)-offer.discount)/100}
}
export async function quoteOrder(raw:unknown){
  const input=quoteSchema.parse(raw)
  await authorize(input.mode)
  const p=await price(input)
  if(!p)return null
  const route=p.pricedRoute
  return {discount:p.offer.discount,offer:p.offer.en,subtotal:p.itemsSubtotal,packaging:p.packagingTotal,fee:p.deliveryFee,total:Math.round(p.totalAmount*100),
    proof:route?issueRoute(route.origin,route,route):undefined}
}
const sale=quoteSchema.extend({
  ticket:z.string().uuid(),expected:z.number().int().nonnegative(),
  name:z.string().trim().max(100),phone:z.string().trim().max(20).regex(/^[\d+ ()-]*$/),
  language:z.enum(['pl','en']),email:z.union([z.literal(''),z.string().email().max(254)]),sendEmail:z.boolean(),
  notes:z.string().trim().max(500),internal:z.string().trim().max(500),
  table:z.object({id:z.string().uuid(),session:z.string().uuid().nullable()}).nullable(),
  eta:z.number().int().min(1).max(360),paid:z.boolean(),method:z.enum(['cash','card','split']),
  received:z.string().max(12),portion:z.string().max(12)
})
export async function createManualOrderAction(raw:unknown){
  const parsed=sale.safeParse(raw)
  if(!parsed.success)return {error:'invalid'} as const
  const d=parsed.data
  const actor=await authorize(d.mode)
  const table=d.mode==='dine_in', delivery=d.mode==='delivery'
  if((table&&!d.table)||((delivery||d.mode==='phone')&&!d.phone)||
    (d.phone&&!/^\d{9,15}$/.test(d.phone.replace(/\D/g,'')))||(delivery&&d.name.length<2))return {error:'invalid'} as const
  const p=await price(d)
  if(!p||Math.round(p.totalAmount*100)!==d.expected)return {error:'price'} as const
  const paid=d.paid||d.expected===0
  const payment=paid?tender(d.expected,d.method,d.received,d.portion):null
  if((paid&&!payment)||(!paid&&d.method==='split'))return {error:'payment'} as const
  const source=d.mode==='phone'?'phone':delivery?'admin':'walk_in'
  const method=d.method==='split'?'split_cash_card':d.method+(table?'_at_table':delivery?'_on_delivery':'_on_pickup')
  const order={
    order_type:kind(d.mode),source,status:'approved',approved_at:new Date().toISOString(),
    customer_name:d.name||(table?'Stolik':d.mode==='phone'?'Telefon':'Walk-in'),
    customer_phone:d.phone,customer_email:d.email,customer_language:d.language,
    send_customer_email:!!d.email&&d.sendEmail,customer_notes:d.notes,admin_notes:d.internal,
    table_id:table?d.table!.id:null,delivery_address:delivery?d.street:null,
    delivery_city:delivery?d.city:null,delivery_postal_code:delivery?d.postalCode:null,
    estimated_time:new Date(Date.now()+d.eta*60000).toISOString(),
    created_by_admin_id:actor.userId,idempotency_key:'pos:'+actor.userId+':'+d.ticket,
    items_subtotal:p.itemsSubtotal,packaging_total:p.packagingTotal,delivery_fee:p.deliveryFee,
    discount_total:p.offer.discount/100,total_amount:p.totalAmount,payment_status:paid?'paid':'pending',payment_method:method
  }
  const items=d.lines.map(line=>{
    const item=p.dbItemsSnapshots[line.menu_item_id]
    return {...line,item_name_pl:item.name_pl,item_name_en:item.name_en,unit_price:item.priceGrosz/100,
      line_total:item.priceGrosz*line.quantity/100,allergens_snapshot:item.allergens??[],spice_level_snapshot:item.spiciness}
  })
  const db=createAdminClient()
  const {data,error}=await executeWithReferenceRetry({
    generate:()=>generateOrderReference({kind:'order',orderType:order.order_type,source}),
    attempt:async reference_code=>{
      const result=await db.rpc(p.offer.id?'promotion_checkout':'pos_submit',{...(p.offer.id?{p_pos:true,p_promo:p.offer.id,p_code:d.promo_code||''}:{}),p_order:{...order,reference_code},p_items:items,
        p_expected:table?d.table!.session:null,p_cash:payment?.cash??null,p_card:payment?.card??null})
        .single<{id:string;reference_code:string;replayed:boolean}>()
      return {result,retryReferenceConflict:!!result.error&&isReferenceConflictError(result.error)}
    }
  })
  if(error||!data){
    console.error('POS submit',error?.code)
    return {error:error?.message.includes('TABLE_CHANGED')?'table':'save'} as const
  }
  if(!data.replayed)after(async()=>{
    const tasks=await Promise.allSettled([dispatchOrderPush(data.id,'approved-kds'),
      delivery&&calculateDeliveryDistance(data.id,p.pricedRoute),
      order.send_customer_email&&sendOrderApprovedCustomerEmail(data.id)])
    tasks.forEach((task,i)=>{if(task.status==='rejected')console.error('POS follow-up failed',i,data.id)})
  })
  for(const path of ['/admin/orders','/admin/kds','/admin/tables'])revalidatePath(path)
  return {reference:data.reference_code,replayed:data.replayed} as const
}

// Look up a lost response only within the authenticated staff member's namespace.
export async function recoverReceipt(raw:unknown){
  const actor=await requirePermission('pos','pos_table')
  const ticket=z.string().uuid().parse(raw)
  const {data,error}=await createAdminClient().from('orders').select('reference_code')
    .eq('created_by_admin_id',actor.userId).eq('idempotency_key','pos:'+actor.userId+':'+ticket).maybeSingle()
  if(error)throw Error('Receipt unavailable')
  return data?.reference_code??null
}
