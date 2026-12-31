import {z} from 'zod'
import {createAdminClient} from '@/lib/supabase/admin'
import {getPublicGalleryImages} from '@/lib/supabase/gallery'
import {offerQuote} from '@/lib/orders/promotions'
import {hashRateLimitIdentifier,isRateLimited} from '@/lib/security/rate-limit'
import type {Campaign} from '@/lib/promotions'
export const dynamic='force-dynamic'
function reply(value:unknown,status=200){return Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}})}
export async function GET(){
 const {data,error}=await createAdminClient().rpc('available_promotions')
 if(error)return reply([],503)
 if(!data?.length)return reply([])
 const photos=await getPublicGalleryImages()
 return reply((data as Campaign[]).map(({id,spec:s})=>({
   id,en:s.en,pl:s.pl,descEn:s.descEn,descPl:s.descPl,badge:s.badge,channels:s.channels,until:s.until,
   photo:photos.find(p=>p.id===s.photo)?.src,dish:s.dishes[0],codeRequired:!!s.code,
   minimum:s.minimum,cap:s.cap,kind:s.kind,value:s.value,first:s.first
 })))
}
const schema=z.union([z.object({view:z.string().uuid()}).strict(),z.object({
 lines:z.array(z.object({menu_item_id:z.string().uuid(),quantity:z.number().int().min(1).max(50)})).min(1).max(150),
 channel:z.enum(['qr','delivery','takeaway']),phone:z.string().max(30),code:z.string().max(30),fee:z.number().min(0).max(10000)
}).strict()])
export async function POST(req:Request){
 const secret=process.env.ORDER_IP_HASH_SECRET
 if(!secret||req.headers.get('sec-fetch-site')==='cross-site'||!req.headers.get('content-type')?.startsWith('application/json'))return reply({},403)
 const parsed=schema.safeParse(await req.json().catch(()=>null))
 if(!parsed.success)return reply({},400)
 const d=parsed.data
 const ip=req.headers.get('x-forwarded-for')?.split(',')[0].trim()||req.headers.get('x-real-ip')||'unknown'
 const hash=hashRateLimitIdentifier('review',secret,('view' in d?'view:':'quote:')+ip)
 if((await isRateLimited(hash,'review',90,300,{failClosed:true})).limited)return reply({},429)
 if('view' in d){
  const {error}=await createAdminClient().rpc('promotion_impression',{campaign:d.view})
  return reply({},error?503:200)
 }
 try{return reply(await offerQuote(d.lines,d.channel,d.channel==='qr'?'':d.phone,d.code,d.channel==='delivery'?d.fee:0))}
 catch{return reply({},503)}
}