import { useId, useState } from "react";
import type { Report } from "./reports";
import s from "./analytics.module.css";

export default function SalesTrend({ data, pl, fmt }: Report) {
  const id = useId();
  const [picked, pick] = useState<number>();
  const days = data.dailyTrend;
  const last = days.length - 1;
  if (!days.length) return <p>{pl ? "Brak danych" : "No data"}</p>;
  const peak = days.reduce((best, d, i) => d.revenue > days[best].revenue ? i : best, 0);
  const max = days[peak].revenue;
  const unit = 10 ** Math.floor(Math.log10(Math.max(1, max / 4)));
  const step = Math.ceil(max / 4 / unit || 1) * unit;
  const index = Math.min(picked ?? peak, last);
  const day = days[index];
  const date = new Intl.DateTimeFormat(pl ? "pl-PL" : "en-GB", { day:"numeric", month:"short", timeZone:"UTC" });
  const label = (i: number) => date.format(new Date(days[i].date));
  const x = (i: number) => last ? i / last * 100 : 50;
  const y = (i: number) => 100 - days[i].revenue / (4 * step) * 100;
  const points = days.map((_, i) => x(i) + "," + y(i)).join(" ");
  const ticks = Array.from({length: Math.min(7, days.length)}, (_, i) => Math.round(i * last / Math.min(6, last || 1)));
  const title = pl ? "Sprzedaż dzienna" : "Daily sales";

  return <div className={s.trend}>
    <section className={s.panel}>
      <h2>{title}</h2>
      <p>{label(0)}{last > 0 && " – " + label(last)} · PLN</p>
      {max <= 0 ? <p className={s.empty}>{pl ? "Brak sprzedaży w tym okresie" : "No sales in this period"}</p> :
      <div className={s.chart}>
        <div className={s.axis}>{[4,3,2,1,0].map(n => <span key={n}>{step*n}</span>)}</div>
        <div className={s.plot}>
          <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id={id} x2="0" y2="1">
              <stop stopColor="#ea7a24" stopOpacity=".33"/><stop offset="1" stopColor="#ffba72" stopOpacity=".04"/>
            </linearGradient></defs>
            {[0,25,50,75,100].map(n => <line key={n} x2="100" y1={n} y2={n} stroke="#e8e1da" strokeDasharray="4 4" vectorEffect="non-scaling-stroke"/>)}
            {last > 0 && <>
              <polygon points={"0,100 " + points + " 100,100"} fill={"url(#"+id+")"}/>
              <polyline points={points} fill="none" stroke="#bf4c12" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
            </>}
          </svg>
          <div className={s.guide} style={{left:x(index)+"%"}}><i style={{top:y(index)+"%"}}/></div>
          <div className={s.labels}>{ticks.map(i => <span key={i} style={{left:x(i)+"%"}}>{label(i)}</span>)}</div>
          {last > 0 && <input aria-label={title} aria-valuetext={day.date + ", " + fmt(day.revenue)}
            type="range" min={0} max={last} value={index} onChange={e => pick(Number(e.target.value))}
            onPointerMove={e => {
              if (e.pointerType !== "mouse") return;
              const box = e.currentTarget.getBoundingClientRect();
              pick(Math.max(0, Math.min(last, Math.round((e.clientX - box.left) / box.width * last))));
            }}/>}
        </div>
      </div>}
    </section>
    <aside className={s.panel}>
      <p>{max > 0 && index === peak ? (pl ? "Najlepszy dzień" : "Best sales day") : (pl ? "Wybrany dzień" : "Selected day")}</p>
      <h2>{label(index)} {day.date.slice(0,4)}</h2>
      <strong className={s.amount}>{fmt(day.revenue)}</strong>
      {[[pl?"Zamówienia":"Orders",day.ordersCount],[pl?"Rezerwacje":"Reservations",day.reservationsCount],[pl?"Goście":"Guests",day.guestsCount]].map(([name,n]) =>
        <div className={s.row} key={name}><span>{name}</span><b>{n}</b></div>)}
      {max > 0 && index !== peak && <button className={s.link} onClick={() => pick(peak)}>{pl ? "Pokaż najlepszy dzień" : "Show best sales day"}</button>}
    </aside>
    <section className={s.panel}>
      <h2>{pl ? "Dane dzienne" : "Daily breakdown"}</h2>
      <div className={s.scroll}><table>
        <thead><tr>{(pl ? ["Data","Zamówienia","Rezerwacje","Goście","Sprzedaż"] : ["Date","Orders","Reservations","Guests","Sales"]).map(t => <th key={t}>{t}</th>)}</tr></thead>
        <tbody>{days.slice().reverse().map((d,i) => <tr key={d.date} data-selected={last-i===index}>
          <td><button className={s.link} onClick={() => pick(last-i)}>{d.date}</button></td>
          <td>{d.ordersCount}</td><td>{d.reservationsCount}</td><td>{d.guestsCount}</td><td>{fmt(d.revenue)}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
  </div>;
}
