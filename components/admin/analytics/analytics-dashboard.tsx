"use client";

import { useState, type FormEvent } from "react";
import { useLocale } from "next-intl";
import { CalendarDays, Clock3, ReceiptText, ShoppingBag, Wallet, Loader2 } from "lucide-react";
import { getAnalyticsDataAction } from "@/app/admin/analytics/actions";
import type { AnalyticsData } from "@/lib/admin/analytics";
import { addDaysWarsaw, getWarsawDateStr } from "@/lib/time/warsaw";
import WorkSections from "../work-sections";
import SalesTrend from "./sales-trend";
import { Breakdowns, MenuReport } from "./reports";
import s from "./analytics.module.css";

interface Props {
  initialData: AnalyticsData;
  defaultStartDate: string;
  defaultEndDate: string;
}

export default function AnalyticsDashboard({ initialData, defaultStartDate, defaultEndDate }: Props) {
  const pl = useLocale() === "pl";
  const [data, setData] = useState(initialData);
  const [range, setRange] = useState({ start: defaultStartDate, end: defaultEndDate, days: 30 });
  const [start, setStart] = useState(defaultStartDate);
  const [end, setEnd] = useState(defaultEndDate);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const money = new Intl.NumberFormat(pl ? "pl-PL" : "en-GB", {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
  const fmt = (n: number) => money.format(n) + " zł";
  const k = data.kpis;
  const report = { data, pl, fmt };

  async function apply(from: string, to: string, days: number) {
    setError("");
    if (from > to || addDaysWarsaw(from, 365) < to) {
      setError(pl ? "Wybierz prawidłowy zakres do 366 dni." : "Choose a valid range of up to 366 days.");
      return;
    }
    setLoading(true);
    try {
      setData(await getAnalyticsDataAction(from, to));
      setStart(from);
      setEnd(to);
      setRange({ start: from, end: to, days });
    } catch {
      setError(pl ? "Nie udało się odświeżyć raportu. Spróbuj ponownie." : "Could not refresh the report. Try again.");
    } finally {
      setLoading(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void apply(start, end, 0);
  }

  const metrics = [
    { icon: Wallet, title: pl ? "Sprzedaż" : "Sales", value: fmt(k.revenue), hint: pl ? "Zakończone i opłacone" : "Completed and paid" },
    { icon: ShoppingBag, title: pl ? "Zamówienia" : "Orders", value: k.ordersCount, hint: (pl ? "W toku" : "In progress") + " · " + k.activeOrdersCount },
    { icon: ReceiptText, title: pl ? "Średni rachunek" : "Average order", value: fmt(k.aov), hint: pl ? "Na opłacone zamówienie" : "Per paid order" },
    { icon: CalendarDays, title: pl ? "Rezerwacje" : "Reservations", value: k.reservationsCount, hint: (pl ? "Goście" : "Guests") + " · " + k.guestsCount }
  ];

  return <div className={s.root} aria-busy={loading}>
    <header className={s.header}>
      <div>
        <h1>{pl ? "Analizy" : "Analytics"}</h1>
        <span className={s.zone}><Clock3 size={15}/>{pl ? "Czas warszawski" : "Warsaw local time"}</span>
      </div>
      <form className={s.filters} onSubmit={submit}>
        <div className={s.presets}>
          {[1, 7, 30].map(days => <button type="button" key={days} disabled={loading}
            aria-pressed={range.days === days} onClick={() => {
              const today = getWarsawDateStr();
              void apply(addDaysWarsaw(today, 1 - days), today, days);
            }}>{days === 1 ? (pl ? "Dzisiaj" : "Today") : days + (pl ? " dni" : " days")}</button>)}
        </div>
        <label>{pl ? "Od" : "From"}<input type="date" disabled={loading} required value={start} onChange={e => setStart(e.target.value)}/></label>
        <label>{pl ? "Do" : "To"}<input type="date" disabled={loading} required value={end} onChange={e => setEnd(e.target.value)}/></label>
        <button className={s.apply} disabled={loading}>
          {loading && <Loader2 className="animate-spin" size={16}/>}{pl ? "Zastosuj" : "Apply"}
        </button>
      </form>
    </header>
    {error && <p role="alert" className={s.error}>{error}</p>}
    <div className={s.metrics}>
      {metrics.map(({ icon: Icon, title, value, hint }) => <article key={title}>
        <span><Icon size={18}/>{title}</span><strong>{value}</strong><small>{hint}</small>
      </article>)}
    </div>
    <WorkSections sections={[
      {label:["Summary","Podsumowanie"],content:<Breakdowns {...report}/>},
      {label:["Sales trend","Sprzedaż"],content:<SalesTrend key={range.start + range.end} {...report}/>},
      {label:["Menu & channels","Menu i kanały"],content:<MenuReport {...report}/>}
    ]}/>
  </div>;
}
