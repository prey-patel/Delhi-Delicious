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
 const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),cache={}
 const load=name=>name==='lucide-react'?new Proxy({},{get:()=>()=>React.createElement('svg')}):name==='./actions'?{}:name.startsWith('./')?compile(name.slice(2)):require(name)
 function compile(name){if(cache[name])return cache[name];const mod={};cache[name]=mod;Function('exports','require',ts.transpileModule(fs.readFileSync('app/admin/workforce/'+name+'.tsx','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText)(mod,load);return mod}
 const mod=compile('schedule'),data={now,me:worker.id,people:users.map(u=>({...u,full_name:u.role})),rows:[shift],policy:p,restWarnings:[],draftRestWarnings:[]}
 const render=(manager,owner,pl)=>renderToStaticMarkup(React.createElement(mod.default,{data:{...data,manager,owner},pl,busy:false,run:async()=>true}))
 assert.match(render(true,true,false),/Copy weekly schedule/)
 assert.match(render(true,true,false),/Reason for historical change/)
 assert.match(render(true,false,true),/Kopiuj grafik tygodnia/)
 assert.doesNotMatch(render(true,false,false),/Reason for historical change/)
 assert.doesNotMatch(render(false,false,false),/Plan shifts|Copy weekly schedule/)
 assert.match(render(false,false,false),/10:00.*18:00/)
 const {ActionDialog}=compile('planner-common')
 const renderDialog=(request,busy=false)=>renderToStaticMarkup(React.createElement(ActionDialog,{request,busy,run:async()=>true,close:()=>{},t:s=>s.split('|')[0]}))
 const publish=renderDialog({op:'planpublish',title:'Publish schedule?',description:'The draft becomes active.',accept:'Publish schedule',details:[{label:'Shift changes',value:14},{label:'Affected employees',value:3}]})
 assert.match(publish,/<dialog[^>]+aria-labelledby=/)
 assert.match(publish,/aria-describedby=/)
 assert.match(publish,/Shift changes/)
 assert.match(publish,/Affected employees/)
 assert.match(publish,/data-dialog-initial="true"/)
 assert.match(publish,/type="submit"[^>]*>\s*Publish schedule/)
 const cancel=renderDialog({op:'opencancel',title:'Cancel shift?',description:'The shift will be closed.',accept:'Cancel open shift',tone:'danger',reason:true})
 assert.match(cancel,/wf-action-danger/)
 assert.match(cancel,/<textarea[^>]+required/)
 assert.match(cancel,/type="submit"[^>]+disabled/)
 assert.match(renderDialog({op:'plandiscard',title:'Discard draft?',description:'Remove draft changes.',accept:'Discard draft',tone:'danger'},true),/Processing/)
 for(const path of fs.readdirSync('app/admin/workforce').filter(p=>p.endsWith('.tsx'))){
   const source=ts.createSourceFile(path,fs.readFileSync('app/admin/workforce/'+path,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
   function checkCalls(node){if(ts.isCallExpression(node)){const callee=node.expression;const name=ts.isIdentifier(callee)?callee.text:ts.isPropertyAccessExpression(callee)&&callee.expression.getText(source)==='window'?callee.name.text:'';assert.ok(!['confirm','prompt','alert'].includes(name),path+' must not use native browser alert dialogs')}ts.forEachChild(node,checkCalls)}
   checkCalls(source)
 }
})
const apply=(rows,changes)=>[...rows.filter(r=>!changes.some(c=>c.id===r.id)),...changes]
test('draft shifts do not change attendance, staff visibility or notifications until atomic publication',()=>{
 const x={action:'shift',input:{employee:worker.id,start:'2026-12-01T10:00',end:'2026-12-01T12:00',repeat:'once'}}
 const [draft]=run([p],'planedit',x,mgr)
 assert.equal(draft.kind,'plan_draft');assert.equal(draft.changes.length,1)
 assert.equal(api.plannedRows([p,draft]).filter(r=>r.kind==='shift').length,1)
 assert.equal(visible([p,draft],worker).length,1)
 assert.throws(()=>run([p,draft],'in',point),/schedule/)
 assert.equal(notices([p,draft],users,now).length,0)
 assert.throws(()=>run([p,draft],'planpublish',{},worker),/permission/)
 const published=run([p,draft],'planpublish',{},mgr),rows=apply([p,draft],published)
 assert.equal(rows.filter(r=>r.kind==='shift').length,1)
 assert.equal(rows.filter(r=>r.kind==='plan_version').length,1)
 assert.equal(rows.filter(r=>r.kind==='plan_notice').length,1)
 assert.equal(notices(rows,users,now).filter(r=>r.label==='publish').length,1)
 assert.equal(run(rows,'in',point)[0].kind,'time')
 assert.throws(()=>run(rows,'planpublish',{},mgr),/emptyplan/)
 const n=rows.find(r=>r.kind==='plan_notice');assert.equal(run(rows,'planconfirm',{id:n.id},worker)[0].confirmed,true)
})
test('custom arbitrary dates and exact employee/date cell pairs allow 2-hour shifts and multiple roles',()=>{
 const start='2026-12-02T10:00',end='2026-12-02T12:00',dates=['2026-12-02','2026-12-05','2026-12-12']
 const result=run([p],'shift',{employees:[worker.id,driver.id],start,end,repeat:'dates',dates},mgr)
 assert.equal(result.length,6);assert.ok(result.every(r=>r.end-r.start===2*hour))
 const [draft]=run([p],'planedit',{action:'batchshift',input:{start,end,pairs:[{employee:worker.id,date:dates[0]},{employee:driver.id,date:dates[1]}]}},mgr)
 assert.equal(draft.changes.length,2);assert.equal(draft.changes[1].after.employee,driver.id)
 assert.throws(()=>run([p],'planedit',{action:'batchshift',input:{start,end,pairs:[{employee:worker.id,date:dates[0]},{employee:worker.id,date:dates[0]}]}},mgr),/overlap/)
})
test('publish rejects stale edits, new attendance, approved leave, locks and availability changes',()=>{
 const future={...shift,start:now+24*hour,end:now+26*hour}
 const [draft]=run([p,future],'planedit',{action:'shift',input:{id:future.id,employee:worker.id,start:'2026-12-02T11:00',end:'2026-12-02T13:00'}},mgr)
 assert.throws(()=>run([p,{...future,end:future.end+hour},draft],'planpublish',{},mgr),/planconflict/)
 assert.throws(()=>run([p,future,draft,{...record,shift:future.id}],'planpublish',{},mgr),/attendance/)
 assert.throws(()=>run([p,future,draft,{kind:'period',locked:true,month:'2026-12'}],'planpublish',{},mgr),/locked/)
 const leave={kind:'request',type:'leave',state:'approved',id:'leave',employee:worker.id,start:future.start,end:future.end+hour}
 assert.throws(()=>run([p,future,draft,leave],'planpublish',{},mgr),/overlap/)
 const [rule]=run([p],'availability',{employee:worker.id,date:'2026-12-02',from:'09:00',to:'10:00',available:true},worker)
 assert.throws(()=>run([p,future,draft,rule],'planpublish',{},mgr),/availability/)
})
test('draft undo, redo, discard and version reversal preserve original published shifts',()=>{
 const x={action:'shift',input:{employee:worker.id,start:'2026-12-02T10:00',end:'2026-12-02T13:00',repeat:'once'}}
 const [draft]=run([p],'planedit',x,mgr),[undone]=run([p,draft],'planundo',{},mgr),[redone]=run([p,undone],'planredo',{},mgr)
 assert.equal(undone.changes.length,0);assert.equal(redone.changes.length,1)
 const rows=apply([p,redone],run([p,redone],'planpublish',{},mgr)),version=rows.find(r=>r.kind==='plan_version')
 const [restore]=run(rows,'planrestore',{id:version.id,reason:'Revert roster'},mgr)
 assert.equal(restore.changes[0].after.cancelled,true);assert.equal(rows.find(r=>r.kind==='shift').cancelled,undefined)
 const [discard]=run(apply(rows,[restore]),'plandiscard',{},mgr);assert.equal(discard.changes.length,0)
})
test('staffing, availability and fair auto-fill respect rest, role and minimum coverage',()=>{
 const [rule]=run([p],'staffing',{role:'kitchen',weekday:-1,from:'10:00',to:'12:00',minimum:1},mgr)
 assert.equal(api.coverage([p,rule],users,'2026-12-02')[0].missing,1)
 const [draft]=run([p,rule],'planauto',{start:'2026-12-02',end:'2026-12-03'},mgr)
 assert.equal(draft.changes.length,2);assert.ok(draft.changes.every(r=>r.after.employee===worker.id))
 assert.equal(api.coverage(api.plannedRows([p,rule,draft]),users,'2026-12-02')[0].missing,0)
 const [unavailable]=run([p],'availability',{employee:worker.id,date:'2026-12-02',from:'09:00',to:'18:00',available:false},worker)
 assert.throws(()=>run([p,rule,unavailable],'planauto',{start:'2026-12-02',end:'2026-12-02'},mgr),/emptyplan/)
})
test('custom templates, forecast, contract targets and open shift approval',()=>{
 const [template]=run([p],'template',{name:'Lunch',from:'12:00',to:'14:30',color:'saffron',breakMinutes:15},mgr)
 const [planned]=run([p,template],'shift',{employee:worker.id,start:'2026-12-02T12:00',end:'2026-12-02T14:30',template:template.id,breakMinutes:15,repeat:'once'},mgr)
 const rate={kind:'rate',employee:worker.id,start:now,unit:'hourly',amount:4000}
 assert.equal(api.forecast([p,planned,rate],instant('2026-12-02T00:00'),instant('2026-12-03T00:00')).cost,9000)
 assert.throws(()=>run([p],'contracttarget',{employee:worker.id,weekly:20,maximum:30},mgr),/permission/)
 const [slot]=run([p],'openshift',{role:'driver',start:'2026-12-02T12:00',end:'2026-12-02T14:00'},mgr)
 assert.throws(()=>run([p,slot],'openclaim',{id:slot.id},worker),/permission/)
 const [claim]=run([p,slot],'openclaim',{id:slot.id},driver)
 const approval=run([p,slot,claim],'openreview',{id:claim.id,approve:true},mgr)
 assert.ok(approval.some(r=>r.kind==='shift'&&r.employee===driver.id));assert.ok(approval.some(r=>r.kind==='plan_version'))
})

test('availability reviews preserve the original, notify only approvers and respect access',()=>{
 const input={weekday:0,from:'09:00',to:'22:00',available:true}
 const [old,event]=run([p],'availability',input)
 assert.deepEqual(notices([p,event],users,now).map(n=>n.recipient),[boss.id,mgr.id])
 assert.throws(()=>run([p],'avpolicy',{review:true},mgr))
 const [policy]=run([p],'avpolicy',{review:true},boss)
 const [request]=run([policy,old],'availability',{...input,available:false})
 const rows=[policy,old,request]
 assert.equal(request.state,'pending')
 assert.equal(visible(rows,driver).length,1)
 assert.equal(visible(rows,boss).length,3)
 assert.throws(()=>run(rows,'avreview',{id:request.id,approve:true}))
 assert.throws(()=>run(rows,'availability',{...input,employee:worker.id},mgr),/pending/)
 const [decision,rule]=run(rows,'avreview',{id:request.id,approve:true},mgr)
 assert.equal(rule.id,old.id)
 assert.equal(rule.available,false)
 assert.equal(notices([policy,decision],users,now)[0].recipient,worker.id)
 assert.throws(()=>run([policy,decision,rule],'avreview',{id:request.id,approve:true},boss))
 assert.equal(run(rows,'avreview',{id:request.id,approve:false},boss).length,1)
})
test('Warsaw deadlines cover additions, recurring changes and removals, with manager override',()=>{
 const input={start:'2026-12-07',period:'week',due:'2026-12-04T16:30'}
 assert.throws(()=>run([p],'avdeadline',input))
 assert.throws(()=>run([p],'avdeadline',{...input,due:'2026-12-07T10:00'},boss))
 const [limit]=run([p],'avdeadline',input,boss)
 assert.equal(limit.end,'2026-12-13')
 assert.equal(run([p],'avdeadline',{...input,start:'2027-01-01',period:'month'},boss)[0].end,'2027-01-31')
 const options={weekday:0,from:'09:00',to:'22:00',available:true}
 const [rule]=run([p,limit],'availability',options)
 const submit=x=>run([p,limit,rule],'availability',x,worker,limit.due)[0]
 assert.equal(submit({id:rule.id,disabled:true}).state,'pending')
 assert.equal(submit({...options,date:limit.end}).late,true)
 assert.equal(submit({...options,date:'2026-12-14'}).kind,'availability')
 assert.equal(run([p,limit],'availability',{...options,employee:worker.id},mgr,limit.due)[0].kind,'availability')
})

test('owner calendar counts submitted hours, applies date exceptions and hides team for employees',()=>{
 const React=require('react'),{renderToStaticMarkup}=require('react-dom/server')
 const load=(path,imports)=>{
   const mod={}
   const js=ts.transpileModule(fs.readFileSync('app/admin/workforce/'+path+'.tsx','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText
   Function('exports','require',js)(mod,id=>id==='lucide-react'?{ChevronLeft:()=>null,ChevronRight:()=>null}:imports[id]||require(id))
   return mod
 }
 const common=load('planner-common',{})
 const {AvailabilityBoard,availabilityIndex}=load('availability-board',{'./planner-common':common})
 const rows=[{kind:'availability',employee:worker.id,weekday:0,available:true,preferred:true,from:'09:00',to:'22:00'},{kind:'availability',employee:worker.id,date:'2026-12-01',available:false}]
 const lookup=availabilityIndex([...rows,{...rows[1],date:'2026-11-30'}])
 assert.equal(lookup(worker.id,'2026-11-30').available,false)
 assert.equal(lookup(worker.id,'2026-12-07').preferred,true)
 const render=manager=>renderToStaticMarkup(React.createElement(AvailabilityBoard,{data:{now,manager,owner:manager,people:users.map(u=>({...u,full_name:u.role})),policy:p,rows},t:s=>s.split('|')[0]}))
 const html=render(true)
 for(const label of ['09:00–22:00','Preferred','Unavailable','Not submitted','1 / 1','0 / 1'])assert.ok(html.includes(label),label)
 assert.ok(!render(false).includes('<table'))
})

test('only the policy editor receives the precise clock location',()=>{
 for(const user of [worker,mgr,driver]){
  const row=visible([p],user)[0]
  assert.equal(row.lat,undefined)
  assert.equal(row.lon,undefined)
  assert.equal(row.secret,undefined)
 }
 assert.equal(visible([p],boss)[0].lat,52)
})
