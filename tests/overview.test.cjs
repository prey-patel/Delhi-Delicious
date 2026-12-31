const test=require('node:test'),assert=require('node:assert/strict')
const ts=require('typescript'),fs=require('node:fs')
function load(path,imports={}){
 const mod={}
 const js=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText
 Function('exports','require',js)(mod,id=>imports[id]||require(id))
 return mod
}
const model=load('lib/workforce/model.ts')
const {report,windowFor,plus}=load('lib/workforce/overview.ts',{'./model':model})
const {instant,act}=model
const people=['owner','manager','driver'].map((role,i)=>({role,id:String(i),is_active:true,full_name:['Alex','Sam','Robin'][i]}))
const today='2026-12-31',at=s=>instant(today+'T'+s),now=at('17:00')
const p={...model.defaults,enabled:true,kind:'policy',id:'p'}
const shift={id:'s',kind:'shift',start:at('09:00'),end:at('16:00'),breakMinutes:30,employee:'2'}
const clock={id:'c',kind:'time',employee:'2',shift:'s',start:at('09:15'),breaks:[{start:at('12:00'),end:at('12:30')}]}
const rate={kind:'rate',employee:'2',unit:'hourly',start:at('00:00'),amount:2000}
const rows=[p,shift,clock,rate]
const sale={id:'1',order_type:'delivery',assigned_driver_id:'2',status:'completed',payment_status:'paid',total_amount:100,created_at:new Date(at('11:00')).toISOString()}
const event={order_id:'1',changed_by:'2'}
const calc=(records=rows,orders=[sale],owner=true)=>report(records,people,now,today,today,orders,[event,event],owner)
test('paid sales, distinct handled orders, open attendance, breaks and incremental costs',()=>{
 const r=calc(rows,[sale,{...sale,status:'cancelled'},{...sale,payment_status:'unpaid',assigned_driver_id:null}])
 assert.equal(r.today.sales,10000)
 assert.equal(r.today.plannedCost,13000)
 assert.equal(r.today.cost,14500)
 assert.equal(r.today.extraCost,2000)
 assert.equal(r.hours[11],2)
 assert.equal(r.team[2].orders,1)
 assert.equal(r.team[2].deliveries,1)
 assert.equal(r.team[2].delay,15)
 assert.equal(r.live[0].state,'working')
 assert.equal(calc([p,clock]).today.cost,null)
 assert.equal(calc(rows,null).today.sales,null)
})
test('manager report omits pay and revenue, preferences require owner and a valid target',()=>{
 const r=calc(rows,[sale],false)
 for(const x of [r.today,r.month,r.selected,...r.series])for(const field of ['cost','plannedCost','sales','extraCost'])assert.equal(x[field],null)
 assert.ok(r.team.every(u=>u.cost===null))
 assert.equal(r.premiums,null)
 const save=(i,n)=>act(rows,people,people[i],'overview',{restaurantName:'Cafe One',labourTarget:n},now)
 assert.throws(()=>save(1,20),/permission/)
 assert.throws(()=>save(0,120))
 assert.equal(save(0,22)[0].restaurantName,'Cafe One')
})
test('date limits, overnight shifts and daylight saving',()=>{
 assert.throws(()=>windowFor('2025-01-01',today,now))
 assert.throws(()=>windowFor(today,'2027-01-01',now))
 const a=instant('2026-03-28T22:00'),b=instant('2026-03-29T04:00')
 const r=report([p,{...clock,start:a,end:b,breaks:[]}],people,now,'2026-03-28','2026-03-29',[],[],true)
 assert.deepEqual(r.series.map(d=>d.worked),[2,3])
 assert.equal(r.selected.worked,5)
 assert.equal(r.today.worked,0)
})
test('published coverage, absence escalation, breaks and forecast confidence',()=>{
 const list=[p,shift,{kind:'staffing',weekday:-1,role:'driver',minimum:2,from:'10:00',to:'18:00'}]
 const sales=Array.from({length:4},(_,i)=>({...sale,created_at:plus(today,-i*7)+'T11:00Z'}))
 const r=calc(list,sales)
 assert.equal(r.live[0].state,'absent')
 assert.equal(r.outlook[0].gaps[0].missing,2)
 assert.equal(r.outlook[6].sales,null)
 assert.equal(calc(list,[...sales,{...sale,created_at:plus(today,-28)+'T11:00Z'}]).outlook[6].sales,10000)
 assert.equal(calc([...list,{...clock,breaks:[{start:at('16:30')}]}]).live[0].state,'break')
})
function render(owner,pl,teamPeriod="today",teamMonth="",query=""){
 const React=require('react'),{renderToStaticMarkup}=require('react-dom/server')
 const result={...calc(rows,[sale],owner),ordersReady:true,eventsReady:true,from:today,to:today,now}
 const icons=new Proxy({},{get:()=>()=>null})
 const common=load('app/admin/workforce/planner-common.tsx',{'lucide-react':icons})
 let hook=0
 const ui=load('app/admin/workforce/overview.tsx',{'next/link':{default:'a'},'./planner-common':common,'./actions':{},'./overview.css':{},'lucide-react':icons,react:{...React,useState:v=>[++hook===1?0:hook===3?result:hook===12?teamPeriod:hook===13?teamMonth:hook===15?{...result,from:"2026-11-01",to:"2026-11-30"}:hook===18?query:v,()=>{}]}})
 return renderToStaticMarkup(React.createElement(ui.default,{data:{people,rows,owner,policy:p,now},pl,t:s=>s.split('|')[+pl]||s.split('|')[0]}))
}
test('English and Polish overview renders financial controls only to owner',()=>{
 assert.match(render(true,false),/Sales &amp; labour/)
 assert.match(render(true,true),/Koszt wg obecności/)
 assert.doesNotMatch(render(false,false),/Sales &amp; labour|Export base pay|Preferences|Expected sales/)
})

test('team month is independent of dashboard dates and search filters the table',()=>{
 const html=render(true,false,'month','2026-11-01')
 assert.match(html,/31\/12\/2026 – 31\/12\/2026/)
 const table=html.split('Team performance').at(-1).split('Next seven days')[0]
 assert.match(table,/01\/11\/2026 – 30\/11\/2026/)
 assert.match(table,/Robin/)
 assert.doesNotMatch(table,/Loading team data/)
 assert.match(render(true,false,'month','2026-11-01','no-match'),/No matching employees/)
})
