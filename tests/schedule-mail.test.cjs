const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript')
function compile(file,load=require){
 const mod={}
 Function('exports','require',ts.transpileModule(fs.readFileSync('lib/workforce/'+file+'.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(mod,load)
 return mod
}
const model=compile('model'),sent=[]
let result={success:true}
const mail=compile('schedule-mail',n=>n==='@/lib/seo/site-url'?{getSiteUrl:()=> 'https://example.invalid'}:n==='server-only'?{}:n==='./model'?model:n==='@/lib/email/brevo'?{sendEmailViaBrevo:async payload=>{sent.push(payload);return result}}:require(n))
const now=Date.now(),a=model.instant('2027-01-02T22:00'),hour=3600000
const shift={employee:'A',start:a,end:a+3*hour,reason:'PRIVATE',breakMinutes:15}
const version={kind:'plan_version',id:'version',created:now,changes:[
 {before:null,after:shift},{before:{...shift,start:a-hour},after:{...shift,start:a+24*hour,end:a+27*hour}},
 {before:shift,after:{...shift,employee:'B',start:a+48*hour,end:a+51*hour}},
 {before:null,after:{...shift,employee:'C',start:a+72*hour,end:a+75*hour}}
]}
const notice={kind:'plan_notice',employee:'A',created:now,version:version.id,emailQueued:true}
test('summary isolates recipients, includes overnight dates, previous hours and escaped names',()=>{
 const m=mail.scheduleMessage(version,'A','<b>Alex</b>')
 assert.match(m.htmlContent,/&lt;b&gt;Alex/);assert.doesNotMatch(m.htmlContent,/PRIVATE|05\/01\/2027/)
 for(const part of ['Added','Updated','Removed','Previously','5 h 30 min','03/01/2027','?tab=schedule'])assert.ok(m.textContent.includes(part),part)
 assert.doesNotMatch(mail.scheduleMessage(version,'B','Bob').textContent,/Previously|02\/01\/2027 · 22/)
 assert.equal(mail.scheduleMessage(version,'D','D'),null)
})
test('new notices respect independent owner email setting',()=>{
 const actor={id:'A',role:'owner',is_active:true},policy={kind:'policy',...model.defaults,enabled:true}
 for(const enabled of [false,true]){
 const p={...policy,scheduleEmail:enabled,notify:false}
 const [draft]=model.act([p],[actor],actor,'planedit',{action:'shift',input:{employee:'A',start:'2027-01-01T10:00',end:'2027-01-01T12:00'}},a-100*hour)
 const rows=model.act([p,draft],[actor],actor,'planpublish',{},a-100*hour)
 assert.equal(rows.find(r=>r.kind==='plan_notice').emailQueued,enabled)
 }
})
test('mock queue skips old publications, inactive and unconfirmed accounts, deduplicates sends and retries explicit rejection',async()=>{
 process.env.BREVO_API_KEY='mock';process.env.BREVO_SENDER_EMAIL='test@example.org'
 const history=[]
 let active=true,confirmed=true
 const db={auth:{admin:{getUserById:async()=>({data:{user:{email:'a@example.org',email_confirmed_at:confirmed?'yes':null}}})}},from:()=>({
 select(){return this},eq(){return this},like(){return this},gte(){return this},order(){return this},range:async(a,b)=>({data:history.slice(a,b+1)}),
 maybeSingle:async()=>({data:active?{full_name:'Alex'}:null}),
 upsert(r){return {select:async()=>{if(history.some(h=>h.key===r.key))return {data:[]};history.push({...r,created_at:new Date().toISOString()});return {data:[r]}}}},
 insert:async r=>{history.push(r);return {}},update(v){const q={eq(k,x){if(k==='key')Object.assign(history.find(h=>h.key===x),v);return q}};return q}
 })}
 const send=(n=notice)=>mail.dispatchScheduleEmails(db,'site',[version,n])
 await send({...notice,emailQueued:undefined});active=false;await send();active=true;confirmed=false;await send();assert.equal(sent.length,0)
 confirmed=true;result={success:false,retryable:true};await Promise.all([send(),send()]);await send();assert.equal(sent.length,1)
 history[0].created_at=new Date(now-300000).toISOString();result={success:true};await send();await send();assert.equal(sent.length,2);assert.equal(sent[1].toEmail,'a@example.org')
})
