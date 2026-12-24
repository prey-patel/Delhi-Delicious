import 'server-only'
import {cookies} from 'next/headers'
import {normalizeReference} from './tracking'

const name='dd_recent_tracking'
const lifetime=7*86400
type Entry={code:string;token:string;time:number}
export async function recentTracking():Promise<Entry[]>{
  try{
    const value=JSON.parse((await cookies()).get(name)?.value||'[]')
    if(!Array.isArray(value))return []
    return value.filter(e=>typeof e?.code==='string'&&normalizeReference(e.code)===e.code&&
      typeof e.token==='string'&&/^[a-f0-9-]{36}$/i.test(e.token)&&e.time>Date.now()-lifetime*1000).slice(0,5)
  }catch{return []}
}
export async function rememberTracking(row:{reference_code:string;token:string}){
  try{
    const entries=await recentTracking()
    const entry={code:row.reference_code,token:row.token,time:Date.now()}
    const jar=await cookies()
    jar.set(name,JSON.stringify([entry,...entries.filter(e=>e.code!==entry.code)].slice(0,5)),{
      httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/',maxAge:lifetime
    })
  }catch{/* Tracking convenience must never interrupt a successful order. */}
}
