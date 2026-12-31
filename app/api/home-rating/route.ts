import {placeId} from '@/lib/home-facts'
import {hashRateLimitIdentifier,isRateLimited} from '@/lib/security/rate-limit'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const headers = {'Cache-Control':'private, no-store'}
  const empty = (status = 204) => new Response(null,{status,headers})
  if (req.headers.get('sec-fetch-site') === 'cross-site') return empty(403)
  const key = process.env.GOOGLE_RATING_SERVER_KEY || process.env.GOOGLE_PLACES_API_KEY || process.env.GOOGLE_MAPS_API_KEY
  const secret = process.env.ORDER_IP_HASH_SECRET
  if (!key || !secret) return empty()
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown'
    const hash = hashRateLimitIdentifier('review',secret,'home-rating:'+ip)
    if ((await isRateLimited(hash,'review',10,600,{failClosed:true})).limited) return empty(429)
    const response = await fetch('https://places.googleapis.com/v1/places/'+encodeURIComponent(placeId)+'?languageCode='+(new URL(req.url).searchParams.get('lang')==='pl'?'pl':'en'),{
      headers:{'X-Goog-Api-Key':key,'X-Goog-FieldMask':'rating,userRatingCount,googleMapsLinks.reviewsUri,reviews'},
      cache:'no-store',signal:AbortSignal.timeout(3000)
    })
    if (!response.ok) return empty(503)
    const {rating,userRatingCount,googleMapsLinks,reviews} = await response.json()
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) return empty()
    const link = googleMapsLinks?.reviewsUri
    const safe=(v:unknown)=>typeof v==='string'&&/^https:\/\/(www|maps)\.google\.com\//.test(v)?v:''
    const stories=Array.isArray(reviews)?reviews.filter(r=>r?.text?.text&&r.authorAttribution?.displayName).slice(0,3).map(r=>({
      author:r.authorAttribution.displayName,text:r.text.text,url:safe(r.authorAttribution.uri),uri:safe(r.googleMapsUri)
    })):undefined
    return Response.json({stories,
      rating,
      count:Number.isSafeInteger(userRatingCount) && userRatingCount>0 ? userRatingCount : null,
      link:typeof link==='string' && /^https:\/\/(www|maps)\.google\.com\//.test(link) ? link : null
    },{headers})
  } catch {
    return empty(503)
  }
}
