export function KitchenNotice({status,pl}:{status?:{kitchen_busy_mode?:boolean|null;estimated_delay_minutes?:number|null}|null;pl:boolean}){
  if(!status?.kitchen_busy_mode)return null
  const minutes=Number(status.estimated_delay_minutes)
  return <p role="status" className="my-4 px-4 py-3 rounded-xl bg-orange-50 border border-orange-200 text-sm text-amber-950">
    {pl?'Kuchnia realizuje dużo zamówień. ':'The kitchen is busy. '}
    {Number.isInteger(minutes)&&minutes>0
      ? (pl?'Przewidywane dodatkowe oczekiwanie ok. ':'Estimated extra wait of about ')+minutes+' min.'
      : (pl?'Czas oczekiwania może być dłuższy.':'Your order may take longer than usual.')}
  </p>
}
