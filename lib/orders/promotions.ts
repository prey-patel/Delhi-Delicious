import 'server-only'
import {createAdminClient} from '@/lib/supabase/admin'
export type OfferQuote={id?:string;discount:number;en?:string;pl?:string}
export async function offerQuote(lines:{menu_item_id:string;quantity:number}[],channel:string,phone:string|null|undefined,code:string|undefined,fee:number):Promise<OfferQuote>{
 const {data,error}=await createAdminClient().rpc('promotion_quote',{lines:lines.map(({menu_item_id,quantity})=>({menu_item_id,quantity})),channel,phone:phone||'',code:code||'',fee:Math.round(fee*100)})
 if(error||!Number.isSafeInteger(data?.discount)||data.discount<0)throw Error('Offer check unavailable')
 return data
}