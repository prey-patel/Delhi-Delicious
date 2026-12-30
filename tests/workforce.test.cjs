const test=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')
const api={}
Function('exports','require',ts.transpileModule(fs.readFileSync('lib/workforce/model.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(api,require)
const {act,instant,visible,earnings,notices,code,defaults}=api
const users=['owner','manager','kitchen','driver'].map((role,i)=>({role,id:'u'+i,is_active:true}))
const [boss,mgr,worker,driver]=users
const now=instant('2026-12-01T10:00'),hour=3600000
const p={kind:'policy',id:'site',...defaults,enabled:true,lat:52,lon:21,secret:'demo'}
const shift={id:'s',kind:'shift',employee:worker.id,start:now,end:now+8*hour}
const point={lat:52,lon:21,accuracy:10,code:code('demo',now)}
function run(rows,op,x={},actor=worker,t=now,kiosk=false){return act(rows,users,actor,op,x,t,kiosk)}
const [record]=run([p,shift],'in',point)
test('default off, protected settings, suspended user, no schedule',()=>{
 assert.throws(()=>run([],'in',point),/disabled/)
 assert.throws(()=>run([p],'policy',p,mgr))
 assert.throws(()=>run([p,shift],'in',point,{...worker,is_active:false}))
 assert.throws(()=>run([p],'in',point),/schedule/)
})
test('outside, stale QR, mocked, inaccurate or missing fixes cannot punch',()=>{
 for(const delta of [{lat:51},{mock:true},{accuracy:99},{accuracy:undefined},{code:code('demo',now-30000)}])
 assert.throws(()=>run([p,shift],'in',{...point,...delta}))
 assert.equal(record.lat,undefined)
 assert.throws(()=>run([p,shift,record],'in',point))
})
test('Warsaw spring gap and autumn ambiguity rejected, real elapsed times preserved',()=>{
 for(const date of ['2026-03-29','2026-10-25'])assert.throws(()=>instant(date+'T02:15'),/dst/)
 assert.equal(instant('2026-03-29T04:00')-instant('2026-03-29T01:00'),2*hour)
 assert.equal(instant('2026-10-25T04:00')-instant('2026-10-25T01:00'),4*hour)
})
test('pay clips overnight across month boundaries and subtracts only unpaid breaks',()=>{
 const t=instant('2027-01-01T00:00')
 const r=[{...record,start:t-hour,end:t+hour,breaks:[{start:t-hour/2,end:t+hour/2,paid:false}]},{kind:'rate',employee:worker.id,start:now,unit:'hourly',amount:3500}]
 assert.equal(earnings(r,worker.id,'2026-12').gross,1750)
 assert.equal(earnings(r,worker.id,'2027-01').gross,1750)
 r[0].breaks[0].paid=true
 assert.equal(earnings(r,worker.id,'2027-01').gross,3500)
})
test('self-approval forbidden, corrections require fresh records and monthly locks',()=>{
 const [req]=run([p,record],'request',{id:record.id,start:'2026-12-01T10:00',end:'2026-12-01T11:00',reason:'missed',type:'correction'},worker,now+hour)
 const x={id:req.id,approve:true,note:'verified'}
 assert.throws(()=>run([p,req,record],'review',x,worker),/self/)
 assert.throws(()=>run([p,req,{...record,end:now+100}],'review',x,mgr),/conflict/)
 assert.equal(run([p,req,record],'review',x,mgr)[0].end,now+hour)
 assert.throws(()=>run([p,req,record,{kind:'period',locked:true,month:'2026-12'}],'review',x,mgr),/locked/)
})
test('no pay leakage or verification secrets in staff and manager views',()=>{
 const r=[p,{kind:'rate',employee:worker.id,amount:2500},{kind:'pin',employee:worker.id,hash:'private'}]
 for(const u of [driver,mgr])assert.equal(visible(r,u).length,1)
 assert.equal(visible(r,worker).length,2)
 assert.equal(visible(r,boss)[0].secret,undefined)
})
test('scheduled reminders flag missed punches and never fabricate end times',()=>{
 assert.ok(notices([p,shift],users,now+hour).some(v=>v.label==='late'))
 assert.ok(notices([p,shift,record],users,now+9*hour).some(v=>v.label==='missing'))
 assert.equal(record.end,undefined)
})
test('kiosk limits failed PIN attempts, never authenticates the employee into admin',()=>{
 let [pin]=run([p],'pin',{pin:'5287'})
 for(let i=0;i<5;i++) [pin]=run([p,shift,pin],'in',{pin:'0000'},worker,now,true)
 assert.throws(()=>run([p,shift,pin],'in',{pin:'5287'},worker,now,true),/pin/)
 assert.equal(run([p,shift,pin],'in',{pin:'5287'},worker,now+hour,true).at(-1).method,'kiosk')
})
test('conflicting assignments rejected and unworked shift requires absence resolution',()=>{
 assert.throws(()=>run([p,shift],'shift',{employee:worker.id,start:'2026-12-01T12:00',end:'2026-12-01T16:00',weeks:2},mgr),/overlap/)
 assert.throws(()=>run([p,shift],'close',{month:'2026-12',reason:'ok'},boss,now+900*hour),/open/)
 assert.equal(run([p,shift],'absence',{id:shift.id,reason:'absent'},mgr,now+10*hour)[0].absent,true)
})
test('forgotten break requires explicit end and a second person',()=>{
 const r={...record,breaks:[{start:now+hour,paid:false}]}
 const x={id:r.id,start:'2026-12-01T10:00',end:'2026-12-01T12:00',reason:'break',type:'correction'}
 assert.throws(()=>run([p,r],'request',x,worker,now+3*hour))
 const [req]=run([p,r],'request',{...x,breakEnd:'2026-12-01T11:30'},worker,now+3*hour)
 assert.equal(run([p,r,req],'review',{id:req.id,note:'ok',approve:true},mgr,now+4*hour)[0].breaks[0].end,now+1.5*hour)
})
