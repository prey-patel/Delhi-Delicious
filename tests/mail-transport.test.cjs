const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),ts=require("typescript")
const source=fs.readFileSync("lib/email/brevo.ts","utf8")
const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
async function scenario(replies){
  const mod={},calls=[]
  const request=async(url,params)=>{
    calls.push(params)
    const result=replies.shift()
    if(result instanceof Error)throw result
    return result
  }
  Function("exports","require","process","fetch",js)(mod,()=>({restaurant:{name:"Test"}}),{env:{BREVO_API_KEY:"fake",BREVO_SENDER_EMAIL:"sender@example.invalid"}},request)
  const result=await mod.sendEmailViaBrevo({toEmail:"receiver@example.invalid",subject:"Test",htmlContent:"Test"})
  return {calls,result}
}
const limit=delay=>new Response("receiver@example.invalid",{status:429,headers:{"retry-after":delay}})
test("one explicit throttle retry uses original request and deadline",async()=>{
 const {calls,result}=await scenario([limit("0"),Response.json({messageId:"ok"})])
 assert.equal(calls.length,2)
 assert.equal(calls[0].signal,calls[1].signal)
 assert.equal(calls[0].body,calls[1].body)
 assert.equal(result.messageId,"ok")
 assert.equal((await scenario([limit("0"),limit("0")])).calls.length,2)
})
test("ambiguous response, permanent failure and long throttles do not trigger immediate repeats or leak recipients",async()=>{
 for(const r of [new Error("receiver@example.invalid"),new Response("receiver@example.invalid",{status:400}),limit("60")]){
  const {calls,result}=await scenario([r])
  assert.equal(calls.length,1)
  assert.equal(result.success,false)
  assert.doesNotMatch(result.errorMessage,/example.invalid/)
 }
})
