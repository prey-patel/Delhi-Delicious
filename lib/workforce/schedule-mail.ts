import 'server-only'
import {z} from 'zod'
import type {createAdminClient} from '@/lib/supabase/admin'
import {sendEmailViaBrevo} from '@/lib/email/brevo'
import {local,type Row} from './model'

type Database=ReturnType<typeof createAdminClient>
type Change={before:Row|null;after:Row}
import {getSiteUrl} from '@/lib/seo/site-url'
const url=getSiteUrl()+'/admin/workforce?tab=schedule'
const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const day=(s:string)=>s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4)
function range(r:Row){
 const a=local(r.start),b=local(r.end)
 return day(a)+' · '+a.slice(11)+' – '+(day(a)===day(b)?'':day(b)+' ')+b.slice(11)+(r.breakMinutes?' · '+r.breakMinutes+' min przerwy bezpłatnej / unpaid break':'')
}
export function scheduleMessage(version:Row,id:string,name:string){
 const mine=(r:Row|null):r is Row=>!!r&&!r.cancelled&&r.employee===id
 let minutes=0
 const lines=(version.changes as Change[]).flatMap(({before,after})=>{
   const prev=mine(before)?before:null,next=mine(after)?after:null
   if(!prev&&!next)return []
   if(next)minutes+=(next.end-next.start)/60000-(next.breakMinutes??0)
   return [{start:(next??prev!).start,label:next?(prev?'Zmiana / Updated':'Dodano / Added'):'Usunięto / Removed',
     value:range(next??prev!),previous:prev&&next?range(prev):''}]
 }).sort((a,b)=>a.start-b.start)
 if(!lines.length)return null
 const total=Math.floor(minutes/60)+' h '+String(minutes%60).padStart(2,'0')+' min'
 const caption='Czas po zmianach dla pozycji powyżej, bez przerw bezpłatnych / Hours for the shifts listed above, excluding unpaid breaks'
 const greeting=name?'Cześć / Hello, '+name+'!':'Cześć / Hello!'
 const subject='Delhi Delicious · Twój grafik / Your schedule · '+day(local(version.created))
 const footer='Czas warszawski. Sprawdź aktualny grafik po zalogowaniu. / Warsaw time. Sign in to check your latest schedule.'
 const textContent=[greeting,...lines.map(l=>l.label+' · '+l.value+(l.previous?'\nPoprzednio / Previously: '+l.previous:'')),caption+': '+total,footer,url].join('\n\n')
 const htmlContent=`<div style="background:#faf6f0;padding:24px 12px;font:15px/1.55 Arial,sans-serif;color:#35251d"><div style="max-width:560px;margin:auto;background:white;border-radius:16px;padding:24px;border-top:4px solid #b55219">
 <b style="color:#994113;letter-spacing:2px">DELHI DELICIOUS</b>
 <h1 style="font-size:23px;margin:12px 0">Twój grafik / Your schedule</h1>
 <p>${escape(greeting)}</p>
 ${lines.map(l=>`<div style="padding:13px 0;border-top:1px solid #eee4db"><b style="font-size:13px;color:#994113">${l.label}</b><br>${escape(l.value)}${l.previous?'<br><small style="color:#70645d">Poprzednio / Previously: '+escape(l.previous)+'</small>':''}</div>`).join('')}
 <div style="background:#fff4e5;padding:14px;border-radius:10px"><strong>${total}</strong><br><small>${caption}</small></div>
 <p>${footer}</p><a style="display:inline-block;background:#963d13;color:white;padding:13px 18px;border-radius:9px;text-decoration:none" href="${url}">Otwórz grafik / View schedule</a></div></div>`
 return {subject,htmlContent,textContent}
}

// Each unique publication/employee pair is claimed once. Only explicit transient
// rejections permit a new attempt. An ambiguous timeout never triggers a duplicate.
export async function dispatchScheduleEmails(db:Database,site:string,rows:Row[]){
 const now=Date.now()
 const versions=new Map(rows.filter(r=>r.kind==='plan_version').map(r=>[r.id,r]))
 const queue=rows.filter(r=>r.kind==='plan_notice'&&r.emailQueued===true&&r.employee&&versions.has(r.version)&&now-r.created<86400000)
 if(!queue.length)return
 if(!process.env.BREVO_API_KEY||!process.env.BREVO_SENDER_EMAIL){console.warn('Schedule email configuration missing');return}
 const table=()=>db.from('workforce_notices')
 const history:{key:string;recipient:string;created_at:string;delivered:boolean|null}[]=[]
 for(;;){
   const {data:page,error}=await table().select('key,recipient,created_at,delivered').eq('site',site)
     .like('key','mail-%').gte('created_at',new Date(now-86400000).toISOString())
     .order('key').order('recipient').range(history.length,history.length+499)
   if(error||!page)throw Error('storage')
   history.push(...page)
   if(page.length<500)break
 }
 const jobs=queue.flatMap(n=>{
   const id=n.employee!,prefix='mail-'+n.version+'-'
   const attempts=history.filter(h=>h.recipient===id&&h.key.startsWith(prefix)&&!h.key.endsWith('-retry')).sort((a,b)=>b.key.localeCompare(a.key))
   const last=attempts[0]
   if(last&&(last.delivered||!history.some(h=>h.recipient===id&&h.key===last.key+'-retry')||attempts.length>=3||now-Date.parse(last.created_at)<attempts.length*120000))return []
   return [{id,key:prefix+(attempts.length+1),version:versions.get(n.version)!}]
 })
 for(let i=0;i<jobs.length;i+=4)await Promise.all(jobs.slice(i,i+4).map(async({id,key,version})=>{
   const {data:profile,error:lookup}=await db.from('profiles').select('full_name').eq('id',id).eq('is_active',true).maybeSingle()
   if(lookup||!profile)return
   const {data,error:authError}=await db.auth.admin.getUserById(id)
   if(authError)return
   const user=data.user
   const message=scheduleMessage(version,id,profile.full_name||'')
   if(!message)return
   const email=z.string().email().safeParse(user?.email)
   if(!email.success||!user?.email_confirmed_at){console.warn('Schedule email skipped: no confirmed account email',version.id);return}
   const {data:claim,error:claimError}=await table().upsert({site,key,recipient:id},{ignoreDuplicates:true}).select('key')
   if(claimError||!claim?.length)return
   const result=await sendEmailViaBrevo({...message,toEmail:email.data,timeoutMs:8000})
   if(!result.success)console.warn('Schedule email not accepted',version.id)
   const {error:writeError}=result.retryable
     ?await table().insert({site,recipient:id,key:key+'-retry'})
     :await table().update({delivered:result.success}).eq('site',site).eq('recipient',id).eq('key',key)
   if(writeError)console.warn('Schedule email status unavailable',version.id)
 }))
}
