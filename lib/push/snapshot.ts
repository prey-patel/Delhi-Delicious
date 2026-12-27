type Row = {id:string}
type Page<T> = {data:T[]|null;count:number|null;error:unknown}
// Refuse a partial queue: a missing row is only evidence of completion on a complete read.
export async function fullQueue<T extends Row>(page:(from:number,to:number)=>PromiseLike<Page<T>>) {
  const rows:T[]=[]
  const ids=new Set<string>()
  let expected:number|undefined
  do {
    const {data,count,error}=await page(rows.length,rows.length+199)
    if(error||!data||count==null||count<0||expected!==undefined&&count!==expected)
      throw Error('Queue unavailable or changed')
    expected=count
    for(const row of data){
      if(ids.has(row.id)) throw Error('Queue changed during read')
      ids.add(row.id)
      rows.push(row)
    }
    if(!data.length&&rows.length!==count||rows.length>count) throw Error('Incomplete queue')
  }while(rows.length<expected)
  return rows
}
