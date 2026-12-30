import type { AnalyticsData } from "@/lib/admin/analytics";
import { menuName } from "@/lib/admin/menu-name";
import s from "./analytics.module.css";

export type Report = {data: AnalyticsData; pl: boolean; fmt: (n:number) => string};

function List({title, rows, empty}: {title:string; rows:[string,string,number?][]; empty?:string}) {
  return <section className={s.panel}>
    <h2>{title}</h2>
    {!rows.length && <p>{empty}</p>}
    {rows.map(([name,value,pct],i) => <div key={i} className={s.row}>
      <span>{name}</span><b>{value}</b>
      {pct !== undefined && <div className={s.bar}><div style={{width:pct+"%"}}/></div>}
    </div>)}
  </section>;
}

export function Breakdowns({data,pl,fmt}:Report) {
  const k = data.kpis;
  return <div className={s.grid}>
    <List title={pl?"Składniki sprzedaży":"Sales breakdown"} rows={[
      [pl?"Dania i napoje":"Food and drinks",fmt(k.subtotal)],
      [pl?"Dostawa":"Delivery fees",fmt(k.deliveryFees)],
      [pl?"Opakowania":"Packaging",fmt(k.packagingFees)],
      [pl?"Rabaty":"Discounts",fmt(-Math.abs(k.discounts)||0)],
      [pl?"Razem":"Total sales",fmt(k.revenue)]
    ]}/>
    <List title={pl?"Płatności":"Payments"} rows={[
      [pl?"Gotówka":"Cash",fmt(k.cashRevenue ?? 0)],
      [pl?"Karta":"Card",fmt(k.cardRevenue ?? 0)],
      ["Online",fmt(k.onlineRevenue ?? 0)],
      [pl?"Opłacone":"Paid",fmt(k.revenue)],
      [(pl?"Nieopłacone":"Unpaid")+" · "+(k.unpaidCount ?? 0),fmt(k.unpaidRevenue ?? 0)]
    ]}/>
  </div>;
}

export function MenuReport({data,pl,fmt}:Report) {
  const locale = pl?"pl":"en";
  const empty = pl?"Brak danych w tym okresie":"No data for this period";
  const max = Math.max(1,...data.categoryBreakdown.map(c=>c.revenue));
  const names:Record<string,string> = {
    website:pl?"Strona WWW":"Website",phone:pl?"Telefon":"Phone",walk_in:pl?"Bez rezerwacji":"Walk-in",
    admin:pl?"Panel administracyjny":"Admin panel",delivery:pl?"Dostawa":"Delivery",
    takeaway:pl?"Odbiór osobisty":"Takeaway",dine_in:pl?"Na miejscu":"Dine-in",
    pending:pl?"Oczekujące":"Pending",confirmed:pl?"Potwierdzone":"Confirmed",completed:pl?"Zakończone":"Completed",
    cancelled:pl?"Anulowane":"Cancelled",rejected:pl?"Odrzucone":"Rejected",no_show:pl?"Nieobecność":"No show"
  };
  return <div className={s.grid}>
    <List title={pl?"Kategorie":"Menu categories"} empty={empty} rows={data.categoryBreakdown.map(c=>[
      menuName(locale,c.nameEn,c.namePl)+" · "+c.quantity,fmt(c.revenue),100*c.revenue/max
    ])}/>
    <List title={pl?"Rodzaje zamówień":"Order channels"} rows={["takeaway","delivery","dine_in"].map(type=>{
      const order=data.orderTypes.find(o=>o.type===type);
      const revenue=order?.revenue ?? 0;
      const pct=data.kpis.revenue ? 100*revenue/data.kpis.revenue : 0;
      return [names[type]+" · "+(order?.count ?? 0),fmt(revenue)+" · "+Math.round(pct)+"%",pct];
    })}/>
    <section className={s.panel} style={{gridColumn:"1/-1"}}>
      <h2>{pl?"Najpopularniejsze dania":"Top 10 dishes"}</h2>
      {!data.popularItems.length ? <p>{empty}</p> : <div className={s.scroll}><table>
        <thead><tr>{(pl?["Danie","Kategoria","Liczba","Sprzedaż"]:["Dish","Category","Quantity","Sales"]).map(t=><th key={t}>{t}</th>)}</tr></thead>
        <tbody>{data.popularItems.map((d,i)=><tr key={d.id}><td>{i+1}. {menuName(locale,d.nameEn,d.namePl)}</td>
          <td>{menuName(locale,d.categoryNameEn,d.categoryNamePl)}</td><td>{d.quantity}</td><td>{fmt(d.revenue)}</td></tr>)}</tbody>
      </table></div>}
    </section>
    <List title={pl?"Źródła rezerwacji":"Booking channels"} empty={empty} rows={data.reservationSources.map(r=>{
      const pct=100*r.count/(data.kpis.reservationsCount||1);
      return [names[r.source]||r.source,r.count+" · "+Math.round(pct)+"%",pct];
    })}/>
    <List title={pl?"Statusy rezerwacji":"Booking status"} empty={empty} rows={data.reservationStatuses.map(r=>[
      names[r.status]||r.status,String(r.count)
    ])}/>
  </div>;
}
