import {recentTracking} from '@/lib/recent-tracking';
import GuestScene from '@/components/public/guest-scene';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import PageTransition from '@/components/ui/page-transition';
import StatusLookupClient from './status-lookup-client';

import styles from '@/components/public/guest.module.css';

type Props = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'nav' });
  return {
    robots: { index: false, follow: true },
    title: `${t('status')} | Delhi Delicious`,
    description: 'Track the real-time status of your takeaway, delivery orders or table reservations.',
  };
}

export default async function MyStatusPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations('nav');

  return (
    <PageTransition>
      <GuestScene image="mixed-sizzler.avif">
        <section className={styles.lookup}>
          <div>
            <p className={styles.eyebrow}>Delhi Delicious · Ząbki</p>
            <h1>{t('status')}</h1>
            <p className={styles.lead}>{locale === 'pl'
              ? 'Wprowadź swój kod referencyjny, aby na bieżąco śledzić status zamówienia lub rezerwacji stolika.'
              : 'Enter your reference code below to check and track the real-time status of your order or table reservation.'}</p>
            <svg className={styles.route} aria-hidden="true" viewBox="0 0 360 105" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="45" cy="58" r="42" fill="#713319" stroke="none"/>
              <path d="M12 69h72l-6 7H18zM18 65a30 30 0 0 1 60 0M26 56q2-9 13-13M48 35v-5M44 30h8M38 23c-7-7 6-9 0-17M57 25c-7-7 6-9 0-17"/>
              <path d="M89 71c83 25 134-62 73-43-57 18 42 100 130 44" strokeDasharray="4 6"/>
              <path d="M311 76s-22-25-22-39a22 22 0 1 1 44 0c0 14-22 39-22 39Z" fill="var(--orange)"/>
              <circle cx="311" cy="37" r="8" fill="var(--wine)"/>
            </svg>
          </div>
          <div className={styles.panel}>
            <StatusLookupClient recent={(await recentTracking()).map(e=>e.code)} locale={locale as 'pl' | 'en'}/>
          </div>
        </section>
      </GuestScene>
    </PageTransition>
  );
}
