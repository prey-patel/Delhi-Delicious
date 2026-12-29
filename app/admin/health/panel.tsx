'use client';

import { useEffect, useState, useTransition } from 'react';
import {sessionHealth} from '@/components/common/experience-monitor';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { RefreshCw, Activity, Bell } from 'lucide-react';

type Snapshot = {
  devices: number | null;
  onlineDevices?: number | null;
  pushFailures: number | null;
  emailFailures: number | null;
  waiting: number | null;
  stalled: number | null;
  queuedRetries?: number | null;
  at: number;
};

export default function HealthPanel({ pl, data }: { pl: boolean; data: Snapshot }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [session,setSession]=useState<ReturnType<typeof sessionHealth>|null>(null);
  const [probe, setProbe] = useState<{
    db: number | null;
    total: number | null;
    nav: number[];
  } | null>(null);

  useEffect(() => {
    setSession(sessionHealth());
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let active = true;
    const nav = performance
      .getEntriesByType('resource')
      .filter((entry) => {
        const url = new URL(entry.name);
        return (
          url.origin === location.origin &&
          url.pathname.startsWith('/admin') &&
          url.searchParams.has('_rsc') &&
          entry.duration > 0
        );
      })
      .slice(-10)
      .map((e) => Math.round(e.duration))
      .sort((a, b) => a - b);
    const begin = performance.now();
    fetch('/api/health', { cache: 'no-store', signal: controller.signal })
      .then(async (res) => {
        const body = await res.json();
        if (active) {
          setProbe({
            db: res.ok && body.database === 'connected' ? body.latencyMs : null,
            total: Math.round(performance.now() - begin),
            nav,
          });
        }
      })
      .catch(() => {
        if (active) setProbe({ db: null, total: null, nav });
      })
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [data.at]);

  const label = (en: string, polish: string) => (pl ? polish : en);

  function card(
    title: string,
    value: number | null | undefined,
    detail: string,
    issue = false,
    ms = false
  ) {
    return (
      <article className="rounded-2xl border border-[#e5d7ca] bg-white p-5">
        <h2 className="text-sm font-semibold text-[#67483a]">{title}</h2>
        <p
          className="my-3 text-3xl font-semibold tabular-nums"
          style={{ color: issue || value === null ? '#a23216' : '#371b13' }}
        >
          {value === undefined
            ? '…'
            : value === null
              ? label('Unavailable', 'Brak danych')
              : value + (ms ? ' ms' : '')}
        </p>
        <p className="text-sm text-[#70594f]">{detail}</p>
      </article>
    );
  }

  const at = new Date(data.at).toLocaleTimeString(pl ? 'pl-PL' : 'en-GB', {
    timeZone: 'Europe/Warsaw',
    hour12: false,
  });

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-semibold">
            <Activity />
            {label('System health', 'Stan systemu')}
          </h1>
          <p className="mt-2 text-sm">
            {label('Last check', 'Ostatnia kontrola')} · {at} · {label('Warsaw', 'Warszawa')}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/admin/settings#notifications"
            className="inline-flex items-center gap-2 rounded-full border border-[#502618] px-5 py-3 text-sm font-semibold text-[#502618]"
          >
            <Bell size={16} />
            {label('Notification & Device Health', 'Urządzenia i alerty')}
          </Link>
          <button
            disabled={pending || !probe}
            onClick={() => start(() => router.refresh())}
            className="inline-flex items-center gap-2 rounded-full bg-[#502618] px-5 py-3 text-white"
          >
            <RefreshCw size={16} className={pending ? 'animate-spin' : ''} />
            {label('Refresh', 'Odśwież')}
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-live="polite">
        {card(
          label('Website response', 'Czas odpowiedzi strony'),
          probe?.total,
          label('Health request from this device', 'Zapytanie kontrolne z tego urządzenia'),
          false,
          true
        )}
        {card(
          label('Database response', 'Odpowiedź bazy danych'),
          probe?.db,
          label('Server to database and back', 'Zapytanie z serwera do bazy'),
          false,
          true
        )}
        {card(
          label('Admin requests', 'Zapytania panelu'),
          probe ? (probe.nav[Math.floor(probe.nav.length / 2)] ?? null) : undefined,
          label(
            'Middle time of up to 10 recent page requests, including preloads',
            'Środkowy wynik do 10 ostatnich zapytań, w tym wstępne ładowanie'
          ),
          false,
          true
        )}
        {card(label('Admin navigation p95','Nawigacja panelu p95'),session?.p95,
          label('Click to route change in this tab','Od klikniecia do zmiany strony w tej karcie')+' ('+(session?.count??0)+')',
          (session?.p95??0)>1000,true)}
        {card(label('Browser errors','Bledy przegladarki'),session?.errors,
          label('Uncaught errors in the last 100 events on this tab','Bledy w ostatnich 100 zdarzeniach tej karty'),!!session?.errors)}
        {card(
          label('Active push subscriptions', 'Aktywne subskrypcje push'),
          data.devices,
          label('Registered Android & browser devices', 'Zarejestrowane aplikacje Android i przeglądarki'),
          data.devices === 0
        )}
        {card(
          label('Online devices', 'Urządzenia online'),
          data.onlineDevices ?? null,
          label('Heartbeat received within last 3.5 minutes', 'Sygnał heartbeat w ostatnich 3,5 min'),
          false
        )}
        {card(
          label('Active alert queue', 'Kolejka alertów / retry'),
          data.queuedRetries ?? null,
          label('Pending/escalating alerts in alert_jobs', 'Oczekujące i powtarzane alerty'),
          false
        )}
        {card(
          label('Push failures', 'Błędy push'),
          data.pushFailures,
          label('Last 24 hours', 'Ostatnie 24 godziny'),
          !!data.pushFailures
        )}
        {card(
          label('Delayed push alerts', 'Opóźnione powiadomienia'),
          data.stalled,
          label(
            'Pending over 5 min in the last 24 hours',
            'Oczekujące ponad 5 min w ostatniej dobie'
          ),
          !!data.stalled
        )}
        {card(
          label('Email failures', 'Błędy e-mail'),
          data.emailFailures,
          label('Last 24 hours', 'Ostatnie 24 godziny'),
          !!data.emailFailures
        )}
        {card(
          label('Unanswered orders', 'Zamówienia bez odpowiedzi'),
          data.waiting,
          label('Pending over 5 minutes', 'Oczekujące ponad 5 minut'),
          !!data.waiting
        )}
      </div>

      <div className="flex flex-wrap gap-6 font-semibold underline">
        <Link href="/admin/orders?status=pending">
          {label('Review orders', 'Sprawdź zamówienia')}
        </Link>
        <Link href="/admin/settings#notifications">
          {label('Device & Notification Health', 'Zdrowie powiadomień i urządzeń')}
        </Link>
      </div>
    </div>
  );
}
