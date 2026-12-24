export function normalizeReference(input:string){
  const value=input.trim().replace(/^#/,'').replace(/\s/g,'').toUpperCase()
  const match=/^([DTQR])-?([23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6})$/.exec(value)
  return match?match[1]+'-'+match[2]:null
}
