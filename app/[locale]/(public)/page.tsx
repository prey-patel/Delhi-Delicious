import { getSiteUrl, publicUrl } from '@/lib/seo/site-url';
import { pageMetadata } from '@/lib/seo/metadata';
import {getPublicOpeningHours} from '@/lib/public/opening-hours';
import {Bike,Store,Clock3} from 'lucide-react';
import Cinema from '@/components/public/cinema';
import ChefFeature from '@/components/public/chef-feature';
import {ShoppingBag,ArrowRight} from 'lucide-react';
import Image from 'next/image';
import {getStoreMenu} from '@/lib/store-menu';
import { restaurant } from "@/config/restaurant";
import { setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import { ROUTES } from '@/lib/routes/path';
import { getPublicSystemSettings } from '@/lib/supabase/settings';
import { getSiteContent } from '@/lib/supabase/content';

export const dynamic = 'force-dynamic';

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
  const [settings, cmsHero, menu,hours]=await Promise.all([getPublicSystemSettings(),getSiteContent('home_hero'),getStoreMenu(),getPublicOpeningHours(locale)]);
  const hero=pl?cmsHero?.value_pl:cmsHero?.value_en;
  const dishes=menu.items.slice().sort((a,b)=>Number(b.is_chef_special)-Number(a.is_chef_special)||Number(b.is_popular)-Number(a.is_popular)).slice(0,4)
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
    image: ['butter_chicken.png', 'delhi-table.avif', 'chicken_biryani.png'].map(file => siteUrl + '/images/' + file),
    logo: siteUrl + '/images/logo.png',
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
    <Cinema city={settings.restaurant_city||restaurant.city} title={hero?.title} accent={hero?.titleAccent} sub={hero?.subhead}/>
    <section className="service-line dd-wrap">
      <Link href="/order?mode=delivery"><Bike/><span><b>{pl?'Dostawa':'Delivery'}</b><small>{hours.delivery.hoursText}</small></span><ArrowRight size={17}/></Link>
      <Link href="/order?mode=takeaway"><Store/><span><b>{pl?'Odbiór osobisty':'Pickup'}</b><small>{settings.restaurant_address||restaurant.street}</small></span><ArrowRight size={17}/></Link>
      <Link href="/my-status"><Clock3/><span><b>{pl?'Śledź zamówienie':'Track order'}</b><small>{pl?'Sprawdź aktualny status':'Check the latest status'}</small></span><ArrowRight size={17}/></Link>
    </section>
    {dishes.length>0 && <section className="dd-wrap dd-special">
      <div className="dd-eyebrow">{pl?'Wybór szefa kuchni':'Chef’s selection'}</div><div className="dd-heading"><h2>{pl?'Z naszej kuchni':'From our kitchen'}</h2><Link href={ROUTES.menu}>{pl?'Całe menu':'Full menu'} <ArrowRight size={18}/></Link></div>
      {menu.preview && <small>{pl?'Podgląd lokalny · zamówienia wyłączone':'Local preview · ordering disabled'}</small>}
      <div className="dd-tiles">{dishes.map(d=><Link key={d.id} href={{pathname:'/order',query:{dish:d.id}}}>
       <div>{d.signed_image_url?<Image unoptimized={d.signed_image_url.startsWith('http')||d.signed_image_url.endsWith('.avif')} src={d.signed_image_url} alt="" fill sizes="(max-width:760px) 65vw, 25vw"/>:<span>Delhi Delicious</span>}</div>
       <h3>{pl?d.name_pl:d.name_en}<ArrowRight size={19}/></h3>{Number(d.price).toFixed(2).replace('.',pl?',':'.')} zł
      </Link>)}</div>
    </section>}
    <div className="browse dd-wrap">{menu.categories.filter(c=>menu.items.some(i=>i.category_id===c.id)).map(c=><Link key={c.id} href={{pathname:'/order',query:{category:c.slug}}}>{pl?c.name_pl:c.name_en} <ArrowRight size={15}/></Link>)}</div>
    <section className="dd-wrap py-10">
      <div className="dd-eyebrow">Delhi Delicious · Ząbki</div>
      <div className="dd-heading">
        <h2>{pl ? 'Kuchnia indyjska z dostawą' : 'Indian food delivery'}</h2>
        <Link href={ROUTES.delivery}>{pl ? 'Zasięg i koszty dostawy' : 'Delivery areas and fees'} <ArrowRight size={18}/></Link>
      </div>
      <p className="max-w-3xl leading-relaxed">{pl
        ? 'Dowozimy dania z naszej restauracji w Ząbkach do 20 km, m.in. do Marek, Zielonki i pobliskich dzielnic Warszawy. Przy większym zamówieniu zadzwoń i zapytaj o dalszą dostawę.'
        : 'We deliver up to 20 km from our restaurant in Ząbki, including addresses in Marki, Zielonka and nearby Warsaw districts. For larger orders, call to ask about delivery farther away.'}</p>
    </section>
    <ChefFeature pl={pl}/>
    <Link href="/order" className="mobile-order"><ShoppingBag size={18}/>{pl?'Zamów online':'Order online'}<ArrowRight size={18}/></Link>
  </>
}
