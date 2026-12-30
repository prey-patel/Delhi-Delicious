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
test('historical shift creation is owner-only and requires a reason, including recurring dates',()=>{
 const x={employee:worker.id,start:'2026-11-30T10:00',end:'2026-11-30T18:00',weeks:10}
 assert.throws(()=>run([p],'shift',x,mgr),/historical/)
 assert.throws(()=>run([p],'shift',x,boss),/reason/)
 const records=run([p],'shift',{...x,reason:'Correct published roster'},boss)
 assert.equal(records.length,10)
 assert.equal(records[0].reason,'Correct published roster')
 assert.equal(records[0].start,instant(x.start))
 assert.throws(()=>run([p,{kind:'period',locked:true,month:'2026-11'}],'shift',{...x,reason:'correction'},boss),/locked/)
 assert.throws(()=>run([p],'shift',x,worker),/permission/)
})
test('bulk and selected weekdays preserve Warsaw time over DST and reject generated overlaps',()=>{
 const x={employees:[worker.id,driver.id],start:'2027-03-26T22:00',end:'2027-03-27T06:00',repeat:'weekdays',weekdays:[0,4],until:'2027-03-29'}
 const records=run([p],'shift',x,mgr)
 assert.equal(records.length,4)
 assert.deepEqual(records.map(r=>api.local(r.start)),['2027-03-26T22:00','2027-03-26T22:00','2027-03-29T22:00','2027-03-29T22:00'])
 assert.throws(()=>run([p,records[3]],'shift',x,mgr),/overlap/)
 assert.throws(()=>run([p],'shift',{...x,employees:[worker.id,worker.id]},mgr),/invalid/)
 assert.throws(()=>run([p],'shift',{...x,start:'2027-03-28T02:15'},mgr),/dst/)
 const daily=run([p],'shift',{...x,repeat:'daily',until:'2027-03-28'},mgr)
 assert.equal(daily.length,6)
})
test('copy week keeps overnight dates, assigns new IDs and rejects conflicting or inactive recipients',()=>{
 const r={...shift,start:instant('2026-12-01T22:00'),end:instant('2026-12-02T06:00')}
 const x={source:'2026-11-30',target:'2026-12-07'}
 const [copy]=run([p,r],'copyweek',x,mgr)
 assert.notEqual(copy.id,r.id)
 assert.equal(api.local(copy.start),'2026-12-08T22:00');assert.equal(api.local(copy.end),'2026-12-09T06:00')
 assert.throws(()=>run([p,r,copy],'copyweek',x,mgr),/overlap/)
 assert.throws(()=>run([p,r],'copyweek',{...x,target:'2026-12-08'},mgr),/weekstart/)
})
test('historical editing preserves identity and protects attendance and absences',()=>{
 const old={...shift,start:now-24*hour,end:now-16*hour}
 const x={id:old.id,employee:worker.id,start:'2026-11-30T11:00',end:'2026-11-30T18:00',reason:'Correct roster'}
 const [changed]=run([p,old],'shift',x,boss)
 assert.equal(changed.id,old.id)
 assert.throws(()=>run([p,old],'shift',x,mgr),/historical/)
 assert.throws(()=>run([p,old,{...record,shift:old.id}],'shift',x,boss),/attendance/)
 assert.throws(()=>run([p,{...old,absent:true}],'cancel',{id:old.id,reason:'test'},boss),/attendance/)
 assert.equal(run([p,old],'cancel',{id:old.id,reason:'Duplicate'},boss)[0].cancelled,true)
})
test('rest warnings are based on elapsed time and exclude cancelled shifts',()=>{
 const a={...shift,end:now+8*hour},b={...shift,id:'b',start:a.end+10*hour,end:a.end+18*hour}
 assert.deepEqual(api.restWarnings([a,b]),['s','b'])
 assert.deepEqual(api.restWarnings([a,{...b,cancelled:true}]),[])
 assert.deepEqual(api.restWarnings([a,{...b,start:a.end+11*hour}]),[])
})
test('calendar renders role-appropriate controls in English and Polish',()=>{
 const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),mod={}
 const load=name=>name==='lucide-react'?new Proxy({},{get:()=>()=>React.createElement('svg')}):require(name)
 Function('exports','require',ts.transpileModule(fs.readFileSync('app/admin/workforce/schedule.tsx','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText)(mod,load)
 const data={now,people:users.map(u=>({...u,full_name:u.role})),rows:[shift],policy:p,restWarnings:[]}
 const render=(manager,owner,pl)=>renderToStaticMarkup(React.createElement(mod.default,{data:{...data,manager,owner},pl,busy:false,run:async()=>true}))
 assert.match(render(true,true,false),/Copy weekly schedule/)
 assert.match(render(true,true,false),/Reason for historical change/)
 assert.match(render(true,false,true),/Kopiuj grafik tygodnia/)
 assert.doesNotMatch(render(true,false,false),/Reason for historical change/)
 assert.doesNotMatch(render(false,false,false),/Plan shifts|Copy weekly schedule/)
 assert.match(render(false,false,false),/10:00.*18:00/)
})
