import { pageMetadata } from '@/lib/seo/metadata';
import GuestScene from '@/components/public/guest-scene';
import { restaurant } from "@/config/restaurant";
import { getTranslations, setRequestLocale } from 'next-intl/server';
import PageTransition from '@/components/ui/page-transition';
import { getPublicSystemSettings } from '@/lib/supabase/settings';
import ContactMap from '@/components/public/contact-map';
import ContactForm from './contact-form';
import { getPublicOpeningHours } from '@/lib/public/opening-hours';
import WeeklyHoursTable from '@/components/public/opening-hours/weekly-hours-table';
import { MapPin, Phone, Mail, LockKeyhole, ArrowUpRight } from 'lucide-react';

import styles from '@/components/public/guest.module.css';

type Props = {
  params: Promise<{ locale: string }>;
};

export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'contact');
}

export default async function ContactPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  const tNav = await getTranslations('nav');

  // Load public settings and opening hours server-side
  const [settings, openingHoursData] = await Promise.all([getPublicSystemSettings(), getPublicOpeningHours(locale)]);

  const address = settings.restaurant_full_address || settings.restaurant_address || restaurant.address;
  const phone = settings.restaurant_phone || restaurant.phone;
  const email = settings.restaurant_email || restaurant.email;
  return (
    <PageTransition>
      <GuestScene image="dining_ambience.webp">
        <div className={styles.split}>
          <div>
            <p className={styles.eyebrow}>Delhi Delicious · Ząbki</p>
            <h1>{tNav('contact')}</h1>
            <p className={styles.lead}>{locale === 'pl' ? 'Tradycyjna gościnność · Rezerwacje · Catering' : 'Traditional hospitality · Reservations · Catering'}</p>
            <div className={styles.directory}>
              <a href={`tel:${phone}`}>
                <Phone/><span><small>{locale === 'pl' ? 'Zadzwoń do nas · Rezerwacje i zamówienia' : 'Call us · Reservations & orders'}</small>{phone}</span><ArrowUpRight/>
              </a>
              <a href={`mailto:${email}`}>
                <Mail/><span><small>{locale === 'pl' ? 'Napisz do nas' : 'Email us'}</small>{email}</span><ArrowUpRight/>
              </a>
              <a href={settings.google_maps_link && settings.google_maps_link.trim().startsWith('http') ? settings.google_maps_link.trim() : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                target="_blank" rel="noopener noreferrer">
                <MapPin/><span><small>{locale === 'pl' ? 'Odwiedź nas' : 'Visit us'}</small>{address}</span><ArrowUpRight/>
              </a>
            </div>
            <div className={styles.map}>
              <ContactMap address={address} phone={phone} coordinates={settings.coordinates} locale={locale}/>
            </div>
            <a id="opinie" className="mt-5 inline-flex items-center gap-2 underline underline-offset-4"
              href={settings.google_maps_link?.startsWith('https://') ? settings.google_maps_link : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(restaurant.name + ' ' + address)}`}
              target="_blank" rel="noopener noreferrer">
              {locale === 'pl' ? 'Zobacz opinie o Delhi Delicious w Mapach Google' : 'Read Delhi Delicious reviews on Google Maps'}
              <ArrowUpRight size={16}/>
            </a>
          </div>
          <div className={styles.panel}>
            <ContactForm locale={locale}/>
            <p className={styles.secure}><LockKeyhole size={14}/>{locale === 'pl' ? 'Zabezpieczone szyfrowaniem SSL' : 'SSL secured connection'}</p>
          </div>
        </div>
        <section className={styles.hours}>
          <div>
            <p className={styles.eyebrow}>{locale === 'pl' ? 'Na miejscu i z dostawą' : 'Dine-in & delivery'}</p>
            <h2>{locale === 'pl' ? 'Godziny otwarcia' : 'Opening hours'}</h2>
            <p className={styles.lead}>{locale === 'pl'
              ? 'Zapraszamy do skosztowania autentycznych indyjskich dań na miejscu w naszej restauracji lub zamówienia z dostawą bezpośrednio pod Twoje drzwi.'
              : 'We invite you to taste authentic Indian curries dine-in at our restaurant or order delivery directly to your doorstep.'}</p>
          </div>
          <WeeklyHoursTable weeklyHours={openingHoursData.weeklyHours} todayDayOfWeek={openingHoursData.todayDayOfWeek}/>
        </section>
      </GuestScene>
    </PageTransition>
  );
}
