const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const ts=require('typescript')
const read=path=>fs.readFileSync(path,'utf8')
function load(path,stubs={}){
 const out={}
 const code=ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
 new Function('exports','require',code)(out,key=>{assert.ok(key in stubs,key);return stubs[key]})
 return out
}
test('promotions stay owner only even with delegated settings access',()=>{
 const {canRoleAccessAdminPath:can}=load('lib/auth/roles.ts')
 assert.equal(can('owner','/admin/promotions'),true)
 for(const role of ['manager','custom','driver','waiter'])assert.equal(can(role,'/admin/promotions',['settings']),false)
})
test('legal, status and guest surfaces use configured contacts and accessible bilingual wording',()=>{
 for(const lang of ['en','pl']){
  const raw=read('messages/'+lang+'.json')
  assert.equal(raw.match(/^  "reservations":/gm).length,1)
  assert.ok(JSON.parse(raw).reservations.phaseNotice)
 }
 for(const slug of ['terms','privacy-policy','cookie-policy']){
  const s=read('app/[locale]/(public)/'+slug+'/page.tsx')
  assert.doesNotMatch(s,/namaste|Lounge and Luxury|511984331|5662043347|1\.50 PLN|new Date\(\)/i)
  assert.match(s,/getPublicSystemSettings/)
 }
 assert.doesNotMatch(read('components/public/order/ordering-workflow-client.tsx'),/document.activeElement===e.target.*scrollIntoView/)
 assert.doesNotMatch(read('components/admin/reservations/reservations-dashboard.tsx'),/console.log.*payload/)
 assert.match(read('app/clock/page.tsx'),/name="pin" aria-label="PIN"/)
 assert.doesNotMatch(read('components/public/table/dine-in-order-client.tsx'),/consent:\s*true/)
})
test('database failure cannot cause a non-atomic insert or settlement retry without IDs',()=>{
 for(const slug of ['order','table']){
  const s=read('app/[locale]/(public)/'+slug+'/actions.ts')
  assert.match(s,/create_order_atomic/)
  assert.doesNotMatch(s,/from\('orders'\)\s*\.insert/)
 }
 assert.doesNotMatch(read('app/admin/tables/actions.ts'),/rpc\('settle_dining_visit', \{ p_visit: sessionId \}\)/)
})
test('cache does not store a gallery signing failure or an unavailable content query',async()=>{
 let failed=true
 const db={from(){return this},select(){return this},eq(){return this},order(){return this},
 maybeSingle(){return failed?{error:Error()}:{data:{value_pl:'ok'}}},
 limit(){return {data:[{id:'a',file_path:'path'}]}},
 storage:{from(){return this},createSignedUrls(){return failed?{error:Error()}:{data:[{path:'path',signedUrl:'signed'}]}}}}
 const mocks={'server-only':{},react:{cache:x=>x},'./anon':{createAnonClient:()=>db},'@/lib/supabase/admin':{createAdminClient:()=>db},
 'next/cache':{unstable_cache:fn=>{let cache;return async()=>cache===undefined?(cache=await fn()):cache}}}
 const gallery=load('lib/supabase/gallery.ts',mocks).getPublicGalleryImages
 const content=load('lib/supabase/content.ts',mocks).getSiteContent
 assert.deepEqual(await gallery(),[])
 assert.equal(await content('home_edition'),null)
 failed=false
 assert.equal((await gallery())[0].src,'signed')
 assert.equal((await content('home_edition')).value_pl,'ok')
})
test('performance handles 1,201 bookings, bounded event queries and explicit outages',async()=>{
 let broken=false,largest=0
 const day='2027-01-02T13:00:00Z'
 const reservations=Array.from({length:1201},(_,id)=>({id,status:'confirmed',created_at:day}))
 const db={from(name){return {select(){return this},gte(){return this},lte(){return this},order(){return this},in(k,ids){if(k==='reservation_id')largest=Math.max(largest,ids.length);return this},eq(){return {count:0}},lt(){return broken?{error:Error()}:{count:0}},range(a,b){return {data:name==='reservations'?reservations.slice(a,b+1):[]}}}}}
 const api=load('lib/admin/performance.ts',{'server-only':{},'@/lib/supabase/admin':{createAdminClient:()=>db},'@/lib/time/warsaw':load('lib/time/warsaw.ts')})
 const run=()=>api.fetchPerformanceRawData(day,day,new Date(day),new Date(day))
 const result=await run()
 assert.equal(result.reservationsSummary.total,1201)
 assert.equal(largest,80)
 broken=true
 await assert.rejects(run,/counts unavailable/)
})
test('staff PIN audit, guest bot check and alert transport guard stay wired',()=>{
 const pin=read('app/admin/kds/kiosk-actions.ts')
 assert.match(pin,/admin_activity_logs/)
 assert.doesNotMatch(pin,/admin_audit_logs|kiosk-pin-fallback/)
 assert.doesNotMatch(read('app/[locale]/(public)/contact/contact-form.tsx'),/mock-turnstile/)
 assert.match(read('app/[locale]/(public)/contact/actions.ts'),/challenge.action!=='contact'/)
 assert.match(read('lib/push/dispatch-order-push.ts'),/STOP_ALARM.*transport.*fcm.*return false/)
})

test('busy notice is opt-in and reports only the configured additional wait',()=>{
 const React=require('react')
 const {renderToStaticMarkup}=require('react-dom/server')
 const out={}
 const code=ts.transpileModule(read('components/public/kitchen-notice.tsx'),{fileName:'notice.tsx',compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
 new Function('exports','require',code)(out,require)
 const html=(status,pl=false)=>renderToStaticMarkup(React.createElement(out.KitchenNotice,{status,pl}))
 assert.equal(html(null),'')
 assert.equal(html({kitchen_busy_mode:false,estimated_delay_minutes:20}),'')
 assert.match(html({kitchen_busy_mode:true,estimated_delay_minutes:20}),/20 min/)
 assert.match(html({kitchen_busy_mode:true},true),/Kuchnia/)
 assert.doesNotMatch(html({kitchen_busy_mode:true,estimated_delay_minutes:-1}),/-1/)
})
