import {NextRequest, NextResponse} from 'next/server'
import {isRateLimited, hashRateLimitIdentifier} from '@/lib/security/rate-limit'
import {getCanonicalAppUrl} from '@/lib/seo/site-url'
import {z} from 'zod'

const requestSchema=z.union([z.object({
  session:z.string().uuid(),
  locale:z.enum(['pl','en']),
  input:z.string().trim().min(4).max(160).optional(),
  place:z.string().regex(/^[A-Za-z0-9_-]{5,256}$/).optional()
}).strict().refine(v=>!!v.place!==!!v.input),z.object({
  locale:z.enum(['pl','en']),
  pin:z.literal(true).optional(),
  latitude:z.number().min(-90).max(90),
  longitude:z.number().min(-180).max(180)
}).strict()])

type GeoResult={
  address_components:{types:string[];long_name:string;short_name:string}[]
  geometry:{location:{lat:number;lng:number}}
}

type Candidate={lat:number;lng:number;street?:string;number?:string;city?:string;postal?:string}
function nearest(latitude:number,longitude:number,places:Candidate[]){
  const candidates=places.flatMap(p=>{
    if(!p.street)return []
    const metres=111320*Math.hypot(p.lat-latitude,(p.lng-longitude)*Math.cos(latitude*Math.PI/180))
    if(!Number.isFinite(metres)||metres>1000)return []
    return [{metres,street:[p.street,p.number].filter(Boolean).join(' '),number:!!p.number,
      postal:p.postal||'',city:p.city||''}]
  }).sort((a,b)=>a.metres-b.metres)
  // Prefer a nearby numbered building over an unnumbered road.
  const best=candidates.find(p=>p.number&&p.metres<=100)??candidates[0]
  return best?reply({...best,metres:Math.round(best.metres)}):reply({},422)
}

type Feature={geometry:{coordinates:[number,number]};properties:{
  countrycode:string;street?:string;name?:string;type?:string;housenumber?:string;postcode?:string;city?:string
}}
async function reversePin(latitude:number,longitude:number){
  // Use native OSM names. Photon rejects unsupported explicit language codes.
  const params=new URLSearchParams({lat:latitude.toFixed(5),lon:longitude.toFixed(5),radius:'1',limit:'12'})
  const res=await fetch('https://photon.komoot.io/reverse?'+params,{
    cache:'no-store',signal:AbortSignal.timeout(5500),headers:{'User-Agent':`DelhiDelicious/1.0 (${getCanonicalAppUrl()})`}
  })
  if(!res.ok)return reply({},503)
  const data=await res.json()
  return nearest(latitude,longitude,(data.features as Feature[]).flatMap(({geometry,properties:p})=>{
    if(p.countrycode?.toUpperCase()!=='PL')return []
    const [lng,lat]=geometry.coordinates
    return [{lat,lng,street:p.street||(p.type==='street'?p.name:undefined),number:p.housenumber,
      postal:p.postcode,city:p.city}]
  }))
}

async function reverse(latitude:number,longitude:number,locale:string,key:string){
  const params=new URLSearchParams({latlng:latitude.toFixed(5)+','+longitude.toFixed(5),language:locale,key})
  const res=await fetch('https://maps.googleapis.com/maps/api/geocode/json?'+params,{
    cache:'no-store',signal:AbortSignal.timeout(5000)
  })
  if(!res.ok)return reply({},503)
  const data=await res.json()
  if(data.status==='ZERO_RESULTS')return reply({},422)
  if(data.status!=='OK')return reply({},503)
  return nearest(latitude,longitude,(data.results as GeoResult[]).flatMap(result=>{
    const part=(type:string)=>result.address_components.find(c=>c.types.includes(type))
    const street=part('route')?.long_name
    if(part('country')?.short_name!=='PL'||!street)return []
    const {lat,lng}=result.geometry.location
    const number=part('street_number')?.long_name
    return [{lat,lng,street,number,postal:part('postal_code')?.long_name,
      city:part('locality')?.long_name||part('postal_town')?.long_name}]
  }))
}
function reply(value:unknown,status=200){
  return NextResponse.json(value,{status,headers:{'Cache-Control':'private, no-store'}})
}
type Component={types:string[];longText:string;shortText?:string}
export async function POST(req:NextRequest){
  const mapsKey=process.env.GOOGLE_MAPS_API_KEY||process.env.ROUTING_PROVIDER_API_KEY
  const key=process.env.GOOGLE_PLACES_API_KEY||mapsKey
  const secret=process.env.ORDER_IP_HASH_SECRET
  const unavailable=(code='NETWORK')=>reply({unavailable:true,code},503)
  if(!key||!secret)return unavailable('CONFIG')
  if(!req.headers.get('content-type')?.startsWith('application/json')||req.headers.get('sec-fetch-site')==='cross-site')return reply({},403)
  const parsed=requestSchema.safeParse(await req.json().catch(()=>null))
  if(!parsed.success)return reply({},400)
  const {locale}=parsed.data
  try{
    const ip=req.headers.get('x-forwarded-for')?.split(',')[0].trim()||req.headers.get('x-real-ip')||'unknown'
    const isReverse='latitude' in parsed.data
    const isPin='latitude' in parsed.data && Boolean(parsed.data.pin)
    const bucket=isReverse?'reverse_geocode':'address_autocomplete'
    const limit=isReverse?35:90
    const windowSeconds=isReverse?300:600
    const hash=hashRateLimitIdentifier(bucket,secret,ip)
    // Protect paid Google Places / Geocoding calls fail-closed when limiter DB is unavailable
    if((await isRateLimited(hash,bucket,limit,windowSeconds,{failClosed:!isPin})).limited)return reply({},429)
    if('latitude' in parsed.data){
      if(parsed.data.pin)return await reversePin(parsed.data.latitude,parsed.data.longitude)
      if(!mapsKey)return unavailable('CONFIG')
      return await reverse(parsed.data.latitude,parsed.data.longitude,locale,mapsKey)
    }
    const {input,session,place}=parsed.data
    const base='https://places.googleapis.com/v1/places'
    const params=new URLSearchParams({languageCode:locale,sessionToken:session,regionCode:'PL'})
    const request=(restricted:boolean)=>fetch(place?base+'/'+place+'?'+params:base+':autocomplete',{
      method:place?'GET':'POST',cache:'no-store',signal:AbortSignal.timeout(4500),
      headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,
        'X-Goog-FieldMask':place?'addressComponents':'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text'},
      body:place?undefined:JSON.stringify({input,sessionToken:session,languageCode:locale,includedRegionCodes:['pl'],
        locationBias:{circle:{center:{latitude:52.29,longitude:21.11},radius:20000}},
        includedPrimaryTypes:restricted?['street_address','route','premise','subpremise']:undefined})
    })
    let response=await request(true)
    if(!place&&response.status===400)response=await request(false)
    if(!response.ok){
      // Only allow known support codes. Raw provider messages can contain project details.
      const body=await response.json().catch(()=>null)
      const reason=body?.error?.details?.find((d:{reason?:string})=>d.reason)?.reason
      const safe=['SERVICE_DISABLED','API_KEY_SERVICE_BLOCKED','API_KEY_INVALID',
        'API_KEY_HTTP_REFERRER_BLOCKED','API_KEY_IP_ADDRESS_BLOCKED','BILLING_DISABLED']
      return unavailable(safe.includes(reason)?reason:'PLACES_'+response.status)
    }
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
