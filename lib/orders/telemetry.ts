// Only fixed operation names and durations are emitted. Never include request data.
type Operation='checkout'|'pricing'|'sales-report'|'delivery-fee'|'alerts'
export async function measure<T>(operation:Operation, work:()=>PromiseLike<T>, failed?:(value:T)=>boolean):Promise<T>{
  const start=Date.now()
  let result:'error'|'rejected'|'ok'='error'
  try{
    const value=await work()
    result=failed?.(value)?'rejected':'ok'
    return value
  }finally{
    const ms=Date.now()-start
    const slow=ms>=(operation==='checkout'?2000:1000)
    if(result!=='ok'||slow||operation==='checkout'||Math.random()<0.05){
      const entry=JSON.stringify({event:'dd.performance',operation,ms,result,slow})
      if(result==='error')console.error(entry)
      else if(slow)console.warn(entry)
      else console.info(entry)
    }
  }
}
