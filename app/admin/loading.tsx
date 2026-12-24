import { useLocale } from 'next-intl';

export default function AdminLoading() {
  const pl = useLocale() === 'pl';
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{pl ? 'Wczytywanie…' : 'Loading…'}</span>
      <div aria-hidden className="motion-safe:animate-pulse space-y-8">
        <div className="flex items-center justify-between">
          <div className="h-9 w-2/5 max-w-xs rounded-lg bg-[#efe6dc]" />
          <div className="h-10 w-24 rounded-full bg-[#ffebd4]" />
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[1,2,3,4].map(n => <div key={n} className="h-20 rounded-xl bg-[#f7f2eb]" />)}
        </div>
        <div className="divide-y border-y">
          {[1,2,3,4].map(n => <div key={n} className="flex items-center gap-6 py-6">
            <div className="h-4 w-1/4 rounded bg-[#efe6dc]" />
            <div className="h-4 flex-1 rounded bg-[#f7f2eb]" />
            <div className="h-7 w-16 rounded-full bg-[#f7f2eb]" />
          </div>)}
        </div>
      </div>
    </div>
  );
}
