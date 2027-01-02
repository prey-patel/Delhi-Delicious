import TrackingCode from '@/components/public/tracking-code';
import GuestScene from '@/components/public/guest-scene';
import Link from 'next/link';
import { Metadata } from 'next';
import crypto from 'crypto';
import { headers } from 'next/headers';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isRateLimited, hashRateLimitIdentifier } from '@/lib/security/rate-limit';
import PageTransition from '@/components/ui/page-transition';
import StatusPill from '@/components/ui/status-pill';
import { Calendar, Users, Clock, AlertTriangle } from 'lucide-react';
import ReservationStatusRealtimeListener from '@/components/public/reservations/reservation-status-realtime-listener';

export const dynamic = 'force-dynamic';

export async function generateMetadata({params}:{params:Promise<{locale:string}>}):Promise<Metadata>{
  return {title:(await params).locale==='pl'?'Status rezerwacji | Delhi Delicious':'Reservation Tracking | Delhi Delicious',robots:{index:false,follow:false}}
}

import styles from '@/components/public/guest.module.css';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ id?: string; token?: string }>;
};

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getStatusPillType(status: string): 'pending' | 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  switch (status) {
    case 'pending': return 'pending';
    case 'confirmed': return 'success';
    case 'rejected': return 'error';
    case 'cancelled': return 'warning';
    case 'completed': return 'info';
    case 'no_show': return 'neutral';
    default: return 'neutral';
  }
}

export default async function ReservationStatusPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  const { id, token } = await searchParams;
  const t = await getTranslations('reservations');

  // Validate parameters are valid UUIDs
  const isValid = id && token && uuidRegex.test(id) && uuidRegex.test(token);

  let isLimited = false;
  let retryAfter = 0;

  if (isValid) {
    const headersList = await headers();
    const ip = headersList.get('x-forwarded-for')?.split(',')[0] || headersList.get('x-real-ip') || '127.0.0.1';
    const secret = process.env.RESERVATION_IP_HASH_SECRET;
    if (secret) {
      const ipHash = hashRateLimitIdentifier('reservation_status_lookup', secret, ip);
      try {
        const rateCheck = await isRateLimited(ipHash, 'reservation_status_lookup', 45, 60, { failClosed: false });
        if (rateCheck.limited) {
          isLimited = true;
          retryAfter = rateCheck.retryAfterSeconds;
        }
      } catch (err) {
        isLimited = true;
        retryAfter = 60;
      }
    } else {
      console.error('ERROR: RESERVATION_IP_HASH_SECRET is missing in environment!');
      isLimited = true;
      retryAfter = 60;
    }
  }

  if (isLimited) {
    return (
      <PageTransition>
        <GuestScene image="dining_ambience.webp">
          <div className={styles.notice}>
            <AlertTriangle className="w-12 h-12 text-red-500 mx-auto" />
            <h1 className="text-2xl font-serif font-bold text-foreground">
              {locale === 'pl' ? 'Zbyt wiele zapytań' : 'Too Many Requests'}
            </h1>
            <p className="text-sm text-muted-foreground/80 font-light leading-relaxed">
              {locale === 'pl'
                ? `Przekroczono limit zapytań. Spróbuj ponownie za ${retryAfter} sekund.`
                : `Rate limit exceeded. Please try again in ${retryAfter} seconds.`}
            </p>
          </div>
        </GuestScene>
      </PageTransition>
    );
  }

  let reservation: any = null;

  if (isValid) {
    const adminClient = createAdminClient();
    const [{ data, error },ref] = await Promise.all([adminClient.rpc('get_public_reservation_status_by_token', {
      res_id: id,
      sec_token: token,
    }),adminClient.from('reservations').select('reference_code').eq('id',id).eq('token',token).maybeSingle()]);

    if (!error && data && data.length > 0) {
      reservation = {...data[0],reference_code:ref.data?.reference_code};
    }
  }

  // Not Found State
  if (!reservation) {
    return (
      <PageTransition>
        <GuestScene image="dining_ambience.webp">
          <div className={styles.notice}>
            <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto" />
            <h1 className="text-2xl font-serif font-bold text-foreground">
              {locale === 'pl' ? 'Rezerwacja nie została znaleziona' : 'Reservation Not Found'}
            </h1>
            <p className="text-sm text-muted-foreground/80 font-light leading-relaxed">
              {locale === 'pl'
                ? 'Podany numer referencyjny rezerwacji jest nieprawidłowy, wygasł lub rezerwacja nie istnieje.'
                : 'The provided reservation reference is invalid, expired, or does not exist.'}
            </p>
            <div className="pt-2">
              <Link href={`/${locale}/reservations`}>
                <span>
                  {locale === 'pl' ? 'Wróć do rezerwacji' : 'Back to reservations'}
                </span>
              </Link>
            </div>
          </div>
        </GuestScene>
      </PageTransition>
    );
  }

  // Status localization & helpers
  const statusLabel = t(`status.${reservation.status}` as any);
  const statusDesc = t(`statusDesc.${reservation.status}` as any);
  const startDateTime = new Date(reservation.reservation_start_at);

  const formattedDate = startDateTime.toLocaleDateString(locale === 'pl' ? 'pl-PL' : 'en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Europe/Warsaw',
  });

  const formattedTime = startDateTime.toLocaleTimeString(locale === 'pl' ? 'pl-PL' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Europe/Warsaw',
  });

  return (
    <PageTransition>
      <ReservationStatusRealtimeListener reservationId={id!} />
      <GuestScene image="dining_ambience.webp">
        <div className={styles.pass}>
          <div>
            <p className={styles.eyebrow}>{t('trackTitle')}</p>
            <h1>{locale === 'pl' ? 'Twoja rezerwacja' : 'Your reservation'}</h1>
          </div>
          <p className="select-all">{locale === 'pl' ? 'Kod rezerwacji' : 'Reservation code'} <strong><TrackingCode code={reservation.reference_code} pl={locale==='pl'}/></strong></p>
        </div>
        <div className={styles.record}>
          <section className={styles.ticket}>
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-primary/10">
                <div>
                  <span className="text-sm uppercase tracking-wider text-muted-foreground block mb-1">
                    {locale === 'pl' ? 'Bieżący status' : 'Current status'}
                  </span>
                  <StatusPill status={getStatusPillType(reservation.status)} label={statusLabel} />
                </div>
                <div className="text-left sm:text-right">
                  <span className="text-sm uppercase tracking-wider text-muted-foreground block mb-1">
                    {t('guestsLabel')}
                  </span>
                  <div className="flex items-center gap-1.5 text-foreground font-semibold text-sm">
                    <Users className="w-4 h-4 text-primary" />
                    {reservation.guests_count} {reservation.guests_count === 1 ? (locale === 'pl' ? 'osoba' : 'guest') : (locale === 'pl' ? 'osoby' : 'guests')}
                  </div>
                </div>
              </div>

              {/* Status Explanation Alert */}
              <div className={styles.explanation} data-status={reservation.status}>
                {statusDesc}
              </div>

              {/* Rejection / Cancellation Reason (If available) */}
              {reservation.status === 'rejected' && reservation.rejection_reason && (
                <div className="p-4 rounded border border-red-200 bg-red-50 text-sm text-red-900 space-y-1">
                  <span className="font-bold uppercase tracking-wider text-sm block text-red-900">
                    {locale === 'pl' ? 'Powód odrzucenia:' : 'Reason for rejection:'}
                  </span>
                  <p className="italic">&quot;{reservation.rejection_reason}&quot;</p>
                </div>
              )}
              {reservation.status === 'cancelled' && reservation.cancellation_reason && (
                <div className="p-4 rounded border border-orange-500/25 bg-orange-500/5 text-sm text-orange-900 space-y-1">
                  <span className="font-bold uppercase tracking-wider text-sm block text-orange-900">
                    {locale === 'pl' ? 'Powód anulowania:' : 'Reason for cancellation:'}
                  </span>
                  <p className="italic font-light">&quot;{reservation.cancellation_reason}&quot;</p>
                </div>
              )}

              {/* Date & Time Grid */}
              <div className={styles.when}>
                <div className="flex gap-3 items-center">
                  <div className="w-10 h-10 rounded-full bg-primary/5 border border-primary/20 flex items-center justify-center text-primary">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-sm uppercase tracking-wider text-muted-foreground/60 block">
                      {t('dateLabel')}
                    </span>
                    <span className="text-sm font-medium text-foreground leading-tight block pt-0.5">
                      {formattedDate}
                    </span>
                  </div>
                </div>

                <div className="flex gap-3 items-center">
                  <div className="w-10 h-10 rounded-full bg-primary/5 border border-primary/20 flex items-center justify-center text-primary">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-sm uppercase tracking-wider text-muted-foreground/60 block">
                      {t('timeLabel')}
                    </span>
                    <span className="text-sm font-semibold text-foreground leading-tight block pt-0.5">
                      {formattedTime}
                    </span>
                  </div>
                </div>
              </div>

              {/* Customer Notes */}
              {reservation.customer_notes && (
                <div className="space-y-1.5 pt-2 border-t border-primary/10 text-sm">
                  <span className="uppercase tracking-wider text-muted-foreground/60 font-semibold block text-sm">
                    {locale === 'pl' ? 'Twoje uwagi:' : 'Your requests:'}
                  </span>
                  <p className="p-3 bg-orange-50 border border-primary/10 rounded text-muted-foreground/80 font-light italic leading-relaxed">
                    {reservation.customer_notes}
                  </p>
                </div>
              )}

              {/* Footer contact */}
              <div className="pt-4 border-t border-primary/10 text-sm text-center text-muted-foreground/50">
                {t('contactNote')}
              </div>

          </section>
          <section className={styles.history}>
            <h2>{locale === 'pl' ? 'Oś czasu statusu' : 'Status timeline'}</h2>
              <div className={styles.timeline}>
                {reservation.timeline && reservation.timeline.map((event: any, idx: number) => {
                  const eventTime = new Date(event.created_at).toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  const isLast = idx === reservation.timeline.length - 1;
                  const dotColor = isLast
                    ? (reservation.status === 'confirmed' || reservation.status === 'completed' ? 'bg-green-500 ring-4 ring-green-500/20 border-green-400' :
                       reservation.status === 'rejected' || reservation.status === 'no_show' ? 'bg-red-500 ring-4 ring-red-500/20 border-red-400' :
                       reservation.status === 'cancelled' ? 'bg-orange-500 ring-4 ring-orange-500/20 border-orange-400' :
                       'bg-amber-500 ring-4 ring-amber-500/20 border-amber-400')
                    : 'bg-primary/45 border-primary/30';

                  return (
                    <div key={idx} className="relative space-y-1">
                      {/* Timeline Dot */}
                      <span className={`absolute -left-[29px] top-1.5 w-2.5 h-2.5 rounded-full border ${dotColor}`} />
                      
                      <div className="flex flex-wrap justify-between items-center gap-2">
                        <span className={`text-sm font-sans font-semibold tracking-wide ${isLast ? 'text-foreground font-bold' : 'text-muted-foreground/75'}`}>
                          {t(`status.${event.status}` as any)}
                        </span>
                        <span className="text-sm font-mono text-muted-foreground/50">
                          {eventTime}
                        </span>
                      </div>
                      
                      <p className="text-sm text-muted-foreground/60 leading-relaxed font-light font-sans">
                        {event.status === 'pending' && (locale === 'pl' ? 'Wysłano prośbę o rezerwację stolika.' : 'Reservation request successfully submitted.')}
                        {event.status === 'confirmed' && (locale === 'pl' ? 'Stolik został pomyślnie przypisany i potwierdzony.' : 'Table assigned and booking confirmed by staff.')}
                        {event.status === 'rejected' && (locale === 'pl' ? 'Rezerwacja odrzucona przez obsługę restauracji.' : 'Reservation declined by the restaurant manager.')}
                        {event.status === 'cancelled' && (locale === 'pl' ? 'Rezerwacja anulowana.' : 'Reservation cancelled.')}
                        {event.status === 'completed' && (locale === 'pl' ? 'Wizyta zakończona pomyślnie.' : 'Visit completed successfully.')}
                        {event.status === 'no_show' && (locale === 'pl' ? 'Odnotowano brak obecności gości.' : 'Marked as guest no-show.')}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Action: Back to Home or Reservations */}
              <div className={styles.actions}>
                <Link href={`/${locale}/reservations`} className="w-full">
                  <span>
                    {locale === 'pl' ? 'Nowa Rezerwacja' : 'New Reservation'}
                  </span>
                </Link>
                <Link href={`/${locale}`} className="w-full">
                  <span>
                    {locale === 'pl' ? 'Strona Główna' : 'Home Page'}
                  </span>
                </Link>
              </div>

          </section>
        </div>
      </GuestScene>
    </PageTransition>
  );
}
