import {createHmac,timingSafeEqual} from 'crypto'
import type {PricedRoute} from '@/lib/delivery/distance'

type Destination=Pick<PricedRoute,'street'|'postalCode'|'city'>
type Result=Pick<PricedRoute,'geo'|'drive'>
const lifetime=120_000

// Bind to the exact route inputs. The client never sets the fee or eligibility.
function signature(secret:string,origin:PricedRoute['origin'],address:Destination,body:string) {
  const identity=JSON.stringify(['dd-route-v1',origin.latitude,origin.longitude,
    address.street.trim(),address.postalCode?.trim()||'',address.city?.trim()||'',body])
  return createHmac('sha256',secret).update(identity).digest()
}

export function issueRoute(origin:PricedRoute['origin'],address:Destination,result:Result) {
  const secret=process.env.ORDER_IP_HASH_SECRET
  if(!secret)return
  const body=Buffer.from(JSON.stringify({...result,issued:Date.now()})).toString('base64url')
  if(body.length>3900)return
  return body+'.'+signature(secret,origin,address,body).toString('base64url')
}

export function readRoute(token:string|undefined,origin:PricedRoute['origin'],address:Destination):Result|null {
  const secret=process.env.ORDER_IP_HASH_SECRET
  if(!secret||!token||token.length>4096)return null
  const [body,mac,...rest]=token.split('.')
  if(!body||!mac||rest.length)return null
  const candidate=Buffer.from(mac,'base64url')
  if(candidate.length!==32||!timingSafeEqual(candidate,signature(secret,origin,address,body)))return null
  const {geo,drive,issued}=JSON.parse(Buffer.from(body,'base64url').toString('utf8'))
  const age=Date.now()-issued
  if(!Number.isFinite(age)||age<0||age>=lifetime||!Number.isFinite(geo?.latitude)||
     !Number.isFinite(geo?.longitude)||!Number.isFinite(drive?.distanceMeters)||
     drive.distanceMeters<0||!Number.isFinite(drive?.durationSeconds))return null
  return {geo,drive}
}
