import { pageMetadata } from '@/lib/seo/metadata';
import GuestScene from '@/components/public/guest-scene';
import { MapPin, Phone } from 'lucide-react';
import { restaurant } from "@/config/restaurant";
import { getTranslations, setRequestLocale } from 'next-intl/server';
import PageTransition from '@/components/ui/page-transition';
import ReservationForm from '@/components/public/reservations/reservation-form';
import { getPublicSystemSettings } from '@/lib/supabase/settings';
import { addDaysWarsaw, getWarsawDateStr } from '@/lib/time/warsaw';

import styles from '@/components/public/guest.module.css';

type Props = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'reservations');
}

export default async function ReservationsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations('reservations');
  const tNav = await getTranslations('nav');
  const settings = await getPublicSystemSettings();

  const maxGuests = settings.reservation_max_guests ?? 8;
  const maxDaysAhead = settings.reservation_max_days_ahead ?? 90;
  const minDate = getWarsawDateStr();
  const maxDate = addDaysWarsaw(minDate, Math.max(1, Number(maxDaysAhead) || 90));
  const phone = settings.restaurant_phone ?? '+48 739 683 485';
  const address = settings.restaurant_full_address || settings.restaurant_address || restaurant.address;

  return (
    <PageTransition>
      <GuestScene image="delhi-table.avif">
        <div className={styles.split}>
          <div className={styles.booking}>
            <p className={styles.eyebrow}>{tNav('reservations')} · Ząbki</p>
            <h1>{t('title')}</h1>
            <p className={styles.lead}>{t('subtitle')}</p>

            <div className={styles.policy}>
              <h2>{locale === 'pl' ? 'Zasady rezerwacji' : 'Reservation policy'}</h2>
              <ol>
              <li>{locale === 'pl'
                    ? 'Wszystkie rezerwacje przechodzą przez system wstępnej weryfikacji i wymagają potwierdzenia przez managera restauracji.'
                    : 'All reservations pass through a preliminary validation system and require manual confirmation by the restaurant manager.'}</li>
              <li>{locale === 'pl'
                    ? `Rezerwacje stolików powyżej ${maxGuests} osób prosimy ustalać telefonicznie pod numerem: ${phone}.`
                    : `For table bookings exceeding ${maxGuests} guests, please contact us directly by phone: ${phone}.`}</li>
              <li>{locale === 'pl'
                    ? 'Zarezerwowany stolik utrzymujemy przez maksymalnie 15 minut po planowanej godzinie przybycia.'
                    : 'We will hold your reserved table for a maximum of 15 minutes past your scheduled reservation time.'}</li>
              </ol>
              <a href={settings.google_maps_link && settings.google_maps_link.trim().startsWith('http') ? settings.google_maps_link.trim() : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                target="_blank" rel="noopener noreferrer"><MapPin size={17}/>{address}</a>
              <p><Phone size={17}/>{phone}</p>
            </div>
          </div>
          <div className={styles.panel}>
            <ReservationForm
              locale={locale as 'pl' | 'en'}
              maxGuests={maxGuests}
              minDate={minDate}
              maxDate={maxDate}
            />
          </div>
        </div>
      </GuestScene>
    </PageTransition>
  );
}
