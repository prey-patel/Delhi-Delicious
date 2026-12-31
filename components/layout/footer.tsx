import { restaurant } from "@/config/restaurant";
import Image from 'next/image';
import { Link } from '@/i18n/routing';
import { getTranslations } from 'next-intl/server';
import { ROUTES } from '@/lib/routes/path';
import { getPublicSystemSettings } from '@/lib/supabase/settings';
import { getPublicOpeningHours } from '@/lib/public/opening-hours';
import FooterHours from '@/components/public/opening-hours/footer-hours';

export default async function Footer({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: 'nav' });
  
  const settings = await getPublicSystemSettings();
  const openingHours = await getPublicOpeningHours(locale);

  const name = settings.restaurant_name || restaurant.name;
  const displayName = settings.public_display_name || restaurant.name;
  const address = settings.restaurant_full_address || settings.restaurant_address || restaurant.address;
  const phone = settings.restaurant_phone || restaurant.phone;
  const email = settings.restaurant_email || restaurant.email;
  const googleMapsLink = settings.google_maps_link;

  const formatPhone = (phoneStr: string) => {
    const digits = phoneStr.replace(/\D/g, '');
    if (digits.length === 9) {
      return `+48 ${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
    }
    return phoneStr.startsWith('+') ? phoneStr : `+48 ${phoneStr}`;
  };

  const mapsUrl = googleMapsLink && googleMapsLink.trim().startsWith('http')
    ? googleMapsLink.trim()
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

  return (
    <footer className="w-full border-t border-primary/20 bg-[#f9f2ea] py-12 text-[#271610] mt-auto font-sans" aria-label="Footer">
      <div className="container mx-auto px-4 grid grid-cols-1 md:grid-cols-3 gap-8">
        
        {/* Restaurant Contact Section */}
        <div className="flex flex-col space-y-3 text-left">
          <Link href={ROUTES.home} className="inline-block w-fit">
            <Image
              src="/images/logo.webp"
              alt={displayName}
              width={140}
              height={64}
              className="h-24 w-auto object-contain hover:brightness-105 transition-all"
            />
          </Link>
          <p translate="no">{settings.short_description||(locale==='pl'?'Indyjskie curry i chlebki z tandooru przy wspólnym stole.':'Indian curries and tandoor breads for the shared table.')}</p>
          <div className="flex gap-2">
            <a className="grid size-11 place-items-center rounded-full border border-current hover:text-primary" aria-label="Instagram" href="https://instagram.com/pysznedelhi">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="6"/><circle cx="12" cy="12" r="4.6"/><circle cx="17.6" cy="6.4" r="1.25" fill="currentColor" stroke="none"/></svg>
            </a>
            <a className="grid size-11 place-items-center rounded-full border border-current hover:text-primary" aria-label="Facebook" href="https://facebook.com/pysznedelhi">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M22 12a10 10 0 1 0-11.56 9.88v-7H7.9V12h2.54V9.8c0-2.51 1.49-3.89 3.78-3.89 1.1 0 2.24.2 2.24.2v2.47H15.2c-1.24 0-1.64.77-1.64 1.56V12h2.78l-.44 2.88h-2.34v7A10 10 0 0 0 22 12Z"/></svg>
            </a>
          </div>
          <a 
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs sm:text-sm leading-relaxed text-[#5a4236] hover:text-primary transition-colors focus-visible:ring-1 focus-visible:ring-primary rounded hover:underline"
          >
            {address}
          </a>
          <p className="text-xs sm:text-sm text-[#5a4236]">Tel: <span className="font-semibold text-primary font-mono">{formatPhone(phone)}</span></p>
          <p className="text-xs sm:text-sm text-[#5a4236]">Email: {email}</p>
        </div>

        {/* Column 2: Today's Hours (Dynamic Status) */}
        <div>
          <FooterHours 
            dineIn={openingHours.dineIn} 
            delivery={openingHours.delivery} 
          />
        </div>

        {/* Column 3: Quick Links */}
        <div className="flex flex-col space-y-3 text-left">
          <h4 className="font-bold text-[#271610] text-xs uppercase tracking-widest border-b border-primary/15 pb-2">
            {locale === 'pl' ? 'Szybkie Linki' : 'Quick Links'}
          </h4>
          <nav className="grid grid-cols-2 gap-2 text-xs sm:text-sm text-[#4f3b31]" aria-label="Menu stopki / Footer navigation">
            <Link href={ROUTES.home} className="hover:text-primary transition-colors focus-visible:ring-1 focus-visible:ring-primary rounded py-1.5 px-0.5">{t('home')}</Link>
            <Link href={ROUTES.menu} className="hover:text-primary transition-colors focus-visible:ring-1 focus-visible:ring-primary rounded py-1.5 px-0.5">{t('menu')}</Link>
            <Link href={ROUTES.gallery} className="hover:text-primary transition-colors focus-visible:ring-1 focus-visible:ring-primary rounded py-1.5 px-0.5">{t('gallery')}</Link>
            <Link href={ROUTES.delivery} className="hover:text-primary transition-colors focus-visible:ring-1 focus-visible:ring-primary rounded py-1.5 px-0.5">{locale === 'pl' ? 'Zasięg dostawy' : 'Delivery areas'}</Link>
            <Link href={ROUTES.order} className="hover:text-primary transition-colors focus-visible:ring-1 focus-visible:ring-primary rounded py-1.5 px-0.5">{t('orderOnline')}</Link>
            <Link href="/my-status" className="hover:text-primary transition-colors focus-visible:ring-1 focus-visible:ring-primary rounded py-1.5 px-0.5">{locale === 'pl' ? 'Śledź zamówienie' : 'Track order'}</Link>
            <Link href={ROUTES.reservations} className="hover:text-primary transition-colors focus-visible:ring-1 focus-visible:ring-primary rounded py-1.5 px-0.5">{t('reservations')}</Link>
            <Link href={ROUTES.story} className="hover:text-primary transition-colors focus-visible:ring-1 focus-visible:ring-primary rounded py-1.5 px-0.5">{t('story')}</Link>
            <Link href={ROUTES.contact} className="hover:text-primary transition-colors focus-visible:ring-1 focus-visible:ring-primary rounded py-1.5 px-0.5">{t('contact')}</Link>
          </nav>
        </div>
      </div>

      {/* Footer Bottom: Copyright & Policies */}
      <div className="container mx-auto px-4 mt-8 pt-6 border-t border-primary/15 flex flex-col md:flex-row justify-between items-center gap-4 text-[10px] sm:text-xs text-[#5a4236]">
        <p>&copy; {new Date().getFullYear()} Delhi Delicious. Wszelkie prawa zastrzeżone / All rights reserved.</p>
        <nav className="flex flex-wrap gap-x-3 gap-y-1 justify-center" aria-label="Polityki / Policies">
          <Link href={ROUTES.privacy} className="hover:text-primary transition-colors">Polityka Prywatności / Privacy Policy</Link>
          <span className="text-primary/25">|</span>
          <Link href={ROUTES.cookie} className="hover:text-primary transition-colors">Pliki Cookies / Cookie Policy</Link>
          <span className="text-primary/25">|</span>
          <Link href={ROUTES.terms} className="hover:text-primary transition-colors">Regulamin / Terms of Service</Link>
        </nav>
      </div>
    </footer>
  );
}
