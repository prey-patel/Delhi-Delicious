import { setRequestLocale } from 'next-intl/server';
import { unstable_cache } from 'next/cache';
import Image from 'next/image';
import { ArrowRight, Phone, MapPin } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { restaurant } from '@/config/restaurant';
import { getPublicOpeningHours } from '@/lib/public/opening-hours';
import { pageMetadata } from '@/lib/seo/metadata';
import { createAdminClient } from '@/lib/supabase/admin';
import { getPublicSystemSettings } from '@/lib/supabase/settings';

export const revalidate = 300;

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'delivery');
}

const getRates = unstable_cache(
  async () => {
    try {
      const { data, error } = await createAdminClient()
        .from('delivery_fee_rules')
        .select('min_distance_km,max_distance_km,fee_amount')
        .eq('is_active', true)
        .eq('rule_action', 'allow')
        .order('min_distance_km');
      if (error) throw error;
      return data;
    } catch {
      return [];
    }
  },
  ['public-delivery-rates'],
  { revalidate: 300, tags: ['public-system-settings'] }
);

export default async function DeliveryPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const pl = locale === 'pl';
  const [settings, hours, rates] = await Promise.all([
    getPublicSystemSettings(),
    getPublicOpeningHours(locale),
    getRates(),
  ]);
  const phone = settings.restaurant_phone || restaurant.phone;
  const address = settings.restaurant_full_address || restaurant.address;
  const money = new Intl.NumberFormat(pl ? 'pl-PL' : 'en-PL', { style: 'currency', currency: 'PLN' });
  return (
    <article className="dd-wrap py-10 md:py-16">
      <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
        <div>
          <div className="dd-eyebrow">Delhi Delicious · Ząbki</div>
          <h1 className="my-5 font-serif text-4xl leading-tight tracking-tight md:text-5xl">
            {pl ? 'Jedzenie indyjskie' : 'Indian food'} <em className="text-primary">{pl ? 'z dostawą' : 'delivered'}</em>
          </h1>
          <p className="max-w-xl text-lg leading-relaxed">{pl
            ? 'Wybierz curry, biryani lub naan z pieca tandoor. Dowozimy z Ząbek do 20 km, także do Marek, Zielonki i pobliskich dzielnic Warszawy, takich jak Targówek i Rembertów.'
            : 'Choose a curry, biryani or fresh tandoor naan. We deliver up to 20 km from Ząbki, including Marki, Zielonka and nearby Warsaw districts such as Targówek and Rembertów.'}</p>
          <p className="my-5 font-medium">{pl ? 'Dostawa dzisiaj' : 'Delivery today'} · {hours.delivery.hoursText}</p>
          <Link className="dd-btn" href="/order?mode=delivery">{pl ? 'Zamów z dostawą' : 'Order delivery'} <ArrowRight size={18}/></Link>
        </div>
        <div className="relative aspect-[2/1] overflow-hidden rounded-2xl lg:aspect-[1.65]">
          <Image src="/images/chicken_biryani.webp" alt={pl ? 'Biryani z kurczakiem' : 'Chicken biryani'} fill priority sizes="(max-width: 1024px) 90vw, 45vw" className="object-cover"/>
        </div>
      </div>
      <div className="mt-10 grid gap-10 border-t pt-10 md:grid-cols-2 lg:gap-16">
        <section>
          <h2 className="mb-4 font-serif text-3xl">{pl ? 'Ile kosztuje dostawa?' : 'How much is delivery?'}</h2>
          <p>{pl ? 'Opłata zależy od długości trasy samochodem do Twojego adresu. Jeśli nie widzisz wyceny, zadzwoń do nas.' : 'The fee depends on driving distance to your address. If a quote is unavailable, please call us.'}</p>
          <dl className="my-5 divide-y">{rates.map(rate => (
            <div className="flex justify-between gap-4 py-3" key={rate.min_distance_km}>
              <dt>{pl ? 'Od ' : 'From '}{Number(rate.min_distance_km)} km
                {rate.max_distance_km != null && (pl ? ' do poniżej ' : ' to under ') + Number(rate.max_distance_km) + ' km'}</dt>
              <dd className="font-semibold">{money.format(Number(rate.fee_amount))}</dd>
            </div>
          ))}</dl>
          {Number(settings.delivery_minimum_order_value) > 0 && <p>{pl ? 'Minimalna wartość zamówienia' : 'Minimum order'} · {money.format(Number(settings.delivery_minimum_order_value))}</p>}
        </section>
        <section className="space-y-4">
          <h2 className="font-serif text-3xl">{pl ? 'Dalej niż 20 km?' : 'Beyond 20 km?'}</h2>
          <p>{pl
            ? 'Przy trasie od 20 km prosimy o telefon. Przy większych zamówieniach możemy pojechać dalej. Podaj adres, liczbę osób i godzinę, żebyśmy mogli potwierdzić koszt i termin.'
            : 'For routes of 20 km or more, please call. We may travel farther for larger orders. Tell us the address, group size and preferred time so we can confirm the fee and timing.'}</p>
          <a className="flex items-center gap-2 font-semibold text-primary" href={'tel:' + phone.replace(/\s/g, '')}><Phone size={18}/>{phone}</a>
          <h2 className="pt-4 font-serif text-3xl">{pl ? 'Odbiór w Ząbkach' : 'Pickup in Ząbki'}</h2>
          <Link className="flex items-center gap-2 hover:underline" href="/contact"><MapPin size={18}/>{address}</Link>
          <Link className="inline-flex items-center gap-2 font-semibold text-primary" href="/order?mode=takeaway">{pl ? 'Zamów na wynos' : 'Order for pickup'} <ArrowRight size={18}/></Link>
        </section>
      </div>
      <section className="mt-10 border-t pt-10">
        <h2 className="mb-5 font-serif text-3xl">{pl ? 'Co zamówić na obiad lub kolację?' : 'What to order for lunch or dinner'}</h2>
        <div className="grid gap-6 md:grid-cols-3">
          <div>
            <h3 className="mb-2 font-semibold">{pl ? 'Kurczak w sosie maślanym' : 'Butter chicken'}</h3>
            <p>{pl
              ? 'W naszym menu butter chicken znajdziesz pod nazwą Chicken Makhani. Do sosu dobierz naan czosnkowy lub ryż jeera z kuminem.'
              : 'Look for Chicken Makhani on our menu. Pair the buttery sauce with garlic naan or cumin-scented jeera rice.'}</p>
          </div>
          <div>
            <h3 className="mb-2 font-semibold">{pl ? 'Wegetariański obiad z dostawą' : 'Vegetarian lunch delivery'}</h3>
            <p>{pl
              ? 'Masz ochotę na curry bez mięsa? Spróbuj paneer tikka masala z indyjskim serem, chana masala z ciecierzycą lub dal makhani z czarnej soczewicy.'
              : 'For a meat-free curry, try paneer tikka masala with Indian cheese, chickpea chana masala or black lentil dal makhani.'}</p>
          </div>
          <div>
            <h3 className="mb-2 font-semibold">{pl ? 'Biryani na wynos' : 'Biryani for pickup'}</h3>
            <p>{pl
              ? 'Wybierz biryani z kurczakiem, krewetkami lub warzywami. Jeśli zamawiasz kolację dla dwóch osób, na początek możecie podzielić się samosami z kurczakiem.'
              : 'Choose chicken, prawn or vegetable biryani. For dinner for two, start with a pair of chicken samosas to share.'}</p>
          </div>
        </div>
        <Link className="mt-6 inline-flex items-center gap-2 font-semibold text-primary" href="/menu">
          {pl ? 'Zobacz menu i ceny' : 'See the menu and prices'} <ArrowRight size={18}/>
        </Link>
      </section>
    </article>
  );
}
