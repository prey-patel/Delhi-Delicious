import 'server-only'
import {unstable_cache} from 'next/cache'
import {createAdminClient} from './supabase/admin'
import {restaurant} from '@/config/restaurant'
export const placeId=process.env.GOOGLE_RESTAURANT_PLACE_ID?.trim()||'ChIJ3ZZVxfnPHkcRPO6QPOgNuDY'
export const getHomeFacts=unstable_cache(async()=>{
 let radius:number|null=null
 try{
 const {data}=await createAdminClient().from('delivery_fee_rules').select('max_distance_km').eq('is_active',true).eq('rule_action','allow').order('max_distance_km',{ascending:false}).limit(1)
 radius=Number(data?.[0]?.max_distance_km)||null
 }catch{}
 return {radius,reviewLink:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(restaurant.name)+'&query_place_id='+encodeURIComponent(placeId)}
},['home-facts',placeId],{revalidate:1800,tags:['public-system-settings']})
