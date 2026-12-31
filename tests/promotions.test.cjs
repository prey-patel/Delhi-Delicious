const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),ts=require('typescript')
function load(path,extra={}){
 const mod={}
 const js=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
 Function('exports','require',js)(mod,id=>extra[id]||require(id))
 return mod
}
const {promoSchema,localClock,occurs,status,overlaps}=load('lib/promotions.ts')
const spec={en:'Lunch',pl:'Obiad',descEn:'',descPl:'',badge:'',photo:'',priority:2,kind:'percent',code:'Lunch20',start:'2027-01-01',end:'2027-01-31',from:'12:00',until:'16:00',days:['1','2','3','4','5'],dates:[],channels:['delivery'],dishes:[],categories:[],gift:'',buy:1,minimum:5000,value:20,cap:1500,first:false,limit:10,daily:2,perPerson:1,cost:0}
test('Warsaw local dates, exact end, weekend and specific dates',()=>{
 assert.equal(localClock(new Date('2027-03-28T01:30Z')).time,'03:30')
 assert.equal(localClock(new Date('2027-01-04T11:00Z')).time,'12:00')
 assert.equal(occurs(spec,'2027-01-02'),false)
 assert.equal(occurs({...spec,dates:['2027-01-02']},'2027-01-02'),true)
 assert.equal(occurs({...spec,dates:['2027-01-02']},'2027-01-04'),false)
 const c={spec,state:'published'}
 assert.equal(status(c,{day:'2027-01-04',time:'12:00'}),'active')
 assert.equal(status(c,{day:'2027-01-04',time:'16:00'}),'scheduled')
 assert.equal(status(c,{day:'2027-02-01',time:'12:00'}),'expired')
 assert.equal(status({...c,state:'paused'}),'paused')
 assert.equal(overlaps(spec,{...spec,from:'16:00',until:'17:00'}),false)
 assert.equal(overlaps(spec,{...spec,days:['7']}),false)
 assert.equal(overlaps(spec,{...spec,dates:['2027-01-04']}),true)
})
test('promotion validation rejects unsafe combinations and normalizes codes',()=>{
 assert.equal(promoSchema.parse(spec).code,'LUNCH20')
 for(const change of [{value:101},{channels:['qr']},{kind:'gift'},{kind:'price'},{kind:'combo'},{minimum:-1},{until:'11:00'},{end:'2027-02-30'},{code:'invalid code'},{photo:'http://untrusted'}])
 assert.equal(promoSchema.safeParse({...spec,...change}).success,false)
})
test('legacy homepage order retains chef content, visibility and gallery',()=>{
 const {edition}=load('lib/home-edition.ts')
 const v=edition({order:['regions','signature','gallery'],hidden:['regions','chef'],gallery:['photo'],text:{bio:{en:'Chef',pl:'Szef'}}})
 assert.deepEqual(v.order,['story','signature','chef','gallery','menu','reviews','events','delivery','faq','visit'])
 assert.equal(v.text.bio.pl,'Szef')
 assert.deepEqual(v.hidden,['chef'])
 assert.deepEqual(v.gallery,['photo'])
})
test('campaign writes require owner before reading or writing any rows',async()=>{
 const api=load('app/admin/promotions/actions.ts',{'@/lib/auth/guards':{validateAdminAccess:async role=>{assert.equal(role,'owner');throw Error('denied')}},'@/lib/supabase/admin':{createAdminClient:()=>assert.fail()},'@/lib/promotions':{promoSchema},'next/cache':{}})
 await assert.rejects(api.savePromotion({spec,state:'published'}),/denied/)
})
test('quote sends ids, quantities and server fee only, never supplied prices',async()=>{
 const {offerQuote}=load('lib/orders/promotions.ts',{'server-only':{},'@/lib/supabase/admin':{createAdminClient:()=>({rpc:async(name,p)=>{
 assert.equal(name,'promotion_quote')
 assert.deepEqual(p.lines,[{menu_item_id:'a',quantity:1}])
 assert.equal(p.fee,525)
 return {data:{discount:525,id:'offer'}}
 }})}})
 assert.equal((await offerQuote([{menu_item_id:'a',quantity:1,price:0}],'delivery','','',5.25)).discount,525)
})
