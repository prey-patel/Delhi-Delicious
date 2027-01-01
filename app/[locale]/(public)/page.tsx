import { getSiteUrl, publicUrl } from '@/lib/seo/site-url';
import { pageMetadata } from '@/lib/seo/metadata';
import {getPublicOpeningHours} from '@/lib/public/opening-hours';
import {ShoppingBag,ArrowRight} from 'lucide-react'
import FoodHome from '@/components/public/food-home'
import {edition} from '@/lib/home-edition'
import {getPublicGalleryImages} from '@/lib/supabase/gallery'
import {getHomeFacts} from '@/lib/home-facts'
import {getStoreMenu} from '@/lib/store-menu';
import {getPublicPromotions} from '@/lib/public/promotions';
import { restaurant } from "@/config/restaurant";
import { setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import { ROUTES } from '@/lib/routes/path';
import { getPublicSystemSettings } from '@/lib/supabase/settings';
import { getSiteContent } from '@/lib/supabase/content';

export const revalidate = 120;

type Props = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'home');
}

export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  const pl=locale==='pl';
  const [settings, cmsHero, menu,hours,images,facts,offers]=await Promise.all([getPublicSystemSettings(),getSiteContent('home_edition'),getStoreMenu(),getPublicOpeningHours(locale),getPublicGalleryImages(),getHomeFacts(),getPublicPromotions()]);
  const hero=pl?cmsHero?.value_pl:cmsHero?.value_en;
  const phone = settings.restaurant_phone || restaurant.phone;
  const siteUrl = getSiteUrl();
  const digits = phone.replace(/\D/g, '');
  const coords = settings.coordinates;
  const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const openingHoursSpecification = hours.weeklyHours.flatMap(day =>
    day.dineInHoursText.split(', ').flatMap(slot => {
      const match = /^(\d{2}:\d{2})\s*[-–]\s*(\d{2}:\d{2})$/.exec(slot);
      return match ? [{
        '@type': 'OpeningHoursSpecification', dayOfWeek: 'https://schema.org/' + days[day.dayOfWeek],
        opens: match[1], closes: match[2]
      }] : [];
    })
  );
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    'name': settings.public_display_name || restaurant.name,
    image: ['butter_chicken.webp', 'delhi-table.avif', 'chicken_biryani.webp'].map(file => siteUrl + '/images/' + file),
    logo: siteUrl + '/images/logo.webp',
    sameAs: ['https://instagram.com/pysznedelhi', 'https://facebook.com/pysznedelhi'],
    '@id': siteUrl + '/#restaurant',
    url: publicUrl(locale),
    telephone: (digits.length === 9 ? '+48' : '+') + digits,
    hasMenu: publicUrl(locale, ROUTES.menu),
    acceptsReservations: publicUrl(locale, ROUTES.reservations),
    hasMap: settings.google_maps_link?.startsWith('https://') ? settings.google_maps_link : undefined,
    geo: coords?.status === 'verified' && coords.latitude != null && coords.longitude != null
      ? { '@type': 'GeoCoordinates', latitude: coords.latitude, longitude: coords.longitude } : undefined,
    openingHoursSpecification: openingHoursSpecification.length ? openingHoursSpecification : undefined,
    currenciesAccepted: 'PLN',
    'address': {
      '@type': 'PostalAddress',
      'streetAddress': settings.restaurant_address?.split(',')[0]?.trim() || restaurant.street,
      'addressRegion': 'Mazowieckie',
      'addressLocality': settings.restaurant_city || restaurant.city,
      'postalCode': settings.restaurant_postal_code || restaurant.postalCode,
      'addressCountry': settings.restaurant_country === 'Poland' ? 'PL' : (settings.restaurant_country || 'PL')
    },
    'servesCuisine': 'Indian',
  };
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(jsonLd).replace(/</g,'\\u003c')}}/>
    {settings.public_messages?.alert_banner && <p className="dd-alert">{settings.public_messages.alert_banner}</p>}
    <FoodHome coordinates={coords} pl={pl} config={edition(hero)} images={images} initialOffers={offers} hours={hours} categories={menu.categories} items={menu.items} phone={phone}
      {...facts} minimum={settings.delivery_minimum_order_value||0} city={settings.restaurant_city||restaurant.city} address={settings.restaurant_full_address||restaurant.address}
      maps={jsonLd.hasMap||'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(jsonLd.name+' '+(settings.restaurant_full_address||restaurant.address))}/>
    <Link href="/order" className="mobile-order"><ShoppingBag size={18}/>{pl?'Zamów online':'Order online'}<ArrowRight size={18}/></Link>
  </>
}
