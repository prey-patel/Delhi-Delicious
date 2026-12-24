import {createHmac} from 'node:crypto'
import {NextRequest, NextResponse} from 'next/server'
import {isRateLimited} from '@/lib/security/rate-limit'
import {z} from 'zod'

const requestSchema=z.object({
  session:z.string().uuid(),
  locale:z.enum(['pl','en']),
  input:z.string().trim().min(4).max(160).optional(),
  place:z.string().regex(/^[A-Za-z0-9_-]{5,256}$/).optional()
}).strict().refine(v=>!!v.place!==!!v.input)
function reply(value:unknown,status=200){
  return NextResponse.json(value,{status,headers:{'Cache-Control':'private, no-store'}})
}
type Component={types:string[];longText:string;shortText?:string}
export async function POST(req:NextRequest){
  const key=process.env.GOOGLE_PLACES_API_KEY||process.env.GOOGLE_MAPS_API_KEY||process.env.ROUTING_PROVIDER_API_KEY
  const secret=process.env.ORDER_IP_HASH_SECRET
  const unavailable=()=>reply({unavailable:true},503)
  if(!key||!secret)return unavailable()
  if(!req.headers.get('content-type')?.startsWith('application/json')||req.headers.get('sec-fetch-site')==='cross-site')return reply({},403)
  const parsed=requestSchema.safeParse(await req.json().catch(()=>null))
  if(!parsed.success)return reply({},400)
  const {input,session,place,locale}=parsed.data
  try{
    const ip=req.headers.get('x-forwarded-for')?.split(',')[0].trim()||req.headers.get('x-real-ip')||'unknown'
    const hash=createHmac('sha256',secret).update('address:'+ip).digest('hex')
    if((await isRateLimited(hash,'order_status_lookup',40,60)).limited)return reply({},429)
    const base='https://places.googleapis.com/v1/places'
    const params=new URLSearchParams({languageCode:locale,sessionToken:session,regionCode:'PL'})
    const response=await fetch(place?base+'/'+place+'?'+params:base+':autocomplete',{
      method:place?'GET':'POST',cache:'no-store',signal:AbortSignal.timeout(4500),
      headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,
        'X-Goog-FieldMask':place?'addressComponents':'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text'},
      body:place?undefined:JSON.stringify({input,sessionToken:session,languageCode:locale,includedRegionCodes:['pl'],
        locationBias:{circle:{center:{latitude:52.29,longitude:21.11},radius:20000}},
        includedPrimaryTypes:['street_address','route','premise','subpremise']})
    })
    if(!response.ok)return unavailable()
    const result=await response.json()
    if(!place){
      const suggestions=(result.suggestions||[]).flatMap(({placePrediction:p}:{placePrediction?:{placeId:string;text:{text:string}}})=>
        p?.placeId&&p.text?.text?[{id:p.placeId,text:p.text.text}]:[])
      return reply({suggestions})
    }
    const parts:Component[]=result.addressComponents||[]
    const part=(type:string)=>parts.find(p=>p.types.includes(type))
    const street=part('route')?.longText
    const number=part('street_number')?.longText
    if(part('country')?.shortText!=='PL'||!street)return reply({},422)
    return reply({street:[street,number].filter(Boolean).join(' '),number:!!number,
      postal:part('postal_code')?.longText||'',city:part('locality')?.longText||part('postal_town')?.longText||''})
  }catch{return unavailable()}
}
