'use client';

import {getWarsawDateStr,addDaysWarsaw} from '@/lib/time/warsaw';
import TrackingCode from '@/components/public/tracking-code';
import React, { useState } from 'react';
import Link from 'next/link';
import { CalendarDays } from 'lucide-react';
import styles from '../guest.module.css';
import { useTranslations } from 'next-intl';
import { createReservationRequestAction } from '@/app/[locale]/(public)/reservations/actions';
import { reservationRequestSchema } from '@/lib/validation/reservations';
import { Button } from '@/components/ui/button';
import GoldSpinner from '@/components/ui/gold-spinner';
import PremiumCard from '@/components/ui/premium-card';

type ReservationFormProps = {
  locale: 'pl' | 'en';
  maxGuests?: number;
  minDate?: string;
  maxDate?: string;
};

export default function ReservationForm({ locale, maxGuests = 8, minDate, maxDate }: ReservationFormProps) {
  const t = useTranslations('reservations');

  // Form Fields State
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('18:00');
  const [guests, setGuests] = useState('2');
  const [occasion, setOccasion] = useState('');
  const [notes, setNotes] = useState('');
  const [consent, setConsent] = useState(false);

  // Status State
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successData, setSuccessData] = useState<{ id: string; referenceCode?: string; token: string } | null>(null);
  const [idempotencyKey] = useState(() => {
    if (typeof window !== 'undefined' && window.crypto && window.crypto.randomUUID) {
      return window.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  });

  // Generate date bounds in Europe/Warsaw
  const [todayStr,setToday]=useState(minDate||getWarsawDateStr());
  React.useEffect(()=>{
    const update=()=>{if(!document.hidden)setToday(getWarsawDateStr())}
    update()
    const interval=setInterval(update,60000)
    document.addEventListener('visibilitychange',update)
    return ()=>{clearInterval(interval);document.removeEventListener('visibilitychange',update)}
  },[])
  const lastDay=minDate&&maxDate?addDaysWarsaw(todayStr,Math.round((Date.parse(maxDate)-Date.parse(minDate))/86400000)):maxDate

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const payload = {
      customer_name: name,
      customer_email: email,
      customer_phone: phone,
      reservation_date: date,
      reservation_time: time,
      guests_count: parseInt(guests, 10),
      occasion: occasion || null,
      customer_notes: notes || null,
      consent,
      privacy_policy_version: '1.0.0', // baseline privacy policy
      source_language: locale,
      idempotency_key: idempotencyKey
    };

    // Client-side schema check
    const validationResult = reservationRequestSchema.safeParse(payload);
    if (!validationResult.success) {
      setError(validationResult.error.errors[0]?.message || 'Validation failed');
      setLoading(false);
      return;
    }

    try {
      const res = await createReservationRequestAction(payload);
      if (res.success && res.id && res.token) {
        setSuccessData({ id: res.id, referenceCode: res.referenceCode, token: res.token });
      } else {
        setError(res.error || 'Failed to submit reservation request.');
      }
    } catch (err: any) {
      setError(err.message || 'An unexpected error occurred.');
    } finally {
      setLoading(false);
    }
  };

  // Time Slot Selection Options
  const timeSlots = [
    '12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30',
    '16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00', '19:30',
    '20:00', '20:30', '21:00'
  ];

  // Occasions Options
  const occasions = locale === 'pl' 
    ? ['Urodziny', 'Rocznica', 'Spotkanie Biznesowe', 'Inne'] 
    : ['Birthday', 'Anniversary', 'Business Meeting', 'Other'];

  if (successData) {
    const trackingUrl = `/${locale}/reservations/status?id=${successData.id}&token=${successData.token}`;
    return (
      <PremiumCard hoverable={false} className="border-green-500/20 bg-green-500/5 p-8 text-center space-y-6 max-w-xl mx-auto">
        <div className="w-12 h-12 bg-green-500/10 border border-green-500/30 text-green-400 rounded-full flex items-center justify-center mx-auto text-xl font-bold">
          ✓
        </div>
        <div className="space-y-2">
          <h3 className="text-xl font-serif font-bold text-green-400">{t('successTitle')}</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {t('successDesc')}
          </p>
        </div>

        <div className="p-4 bg-[#fff8ee] border border-primary/20 rounded-lg space-y-3">
          <span className="text-[10px] uppercase tracking-wider text-[#5c483d] block">
            {t('trackingRef')}
          </span>
          <TrackingCode code={successData.referenceCode||''} pl={locale==='pl'}/>
          <p className="text-[10px] text-[#5c483d] leading-relaxed">
            {t('trackingText')}
          </p>
          <div className="pt-2">
            <Link href={trackingUrl}>
              <Button className="w-full bg-[#ff962f] hover:brightness-105 text-[#271610] font-bold text-xs uppercase tracking-wider py-2.5 min-h-[44px] rounded-full">
                {t('trackLinkText')}
              </Button>
            </Link>
          </div>
        </div>

        <p className="text-[10px] text-[#5c483d] pt-2 border-t border-[#eadfd6]">
          {t('contactNote')}
        </p>
      </PremiumCard>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5 bg-white p-6 sm:p-8 border border-[#eadfd6] rounded-2xl max-w-xl mx-auto font-sans text-left relative shadow-sm">
      {error && (
        <div className="p-3 text-xs bg-red-50 border border-red-200 rounded-xl text-red-900 text-center leading-relaxed">
          {error}
        </div>
      )}

      {/* Guest Name */}
      <div className="space-y-1.5">
        <label htmlFor="customer_name" className="text-xs uppercase tracking-wider text-[#52160f] font-semibold">
          {t('nameLabel')} *
        </label>
        <input
          id="customer_name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder="Jan Kowalski"
          className="w-full bg-[#fffcf8] border border-[#d9c8b9] rounded-xl px-3.5 py-2.5 text-sm text-[#271610] focus:outline-none focus:border-primary transition-colors min-h-[44px]"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Email */}
        <div className="space-y-1.5">
          <label htmlFor="customer_email" className="text-xs uppercase tracking-wider text-[#52160f] font-semibold">
            {t('emailLabel')} *
          </label>
          <input
            id="customer_email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            placeholder="jan.kowalski@email.com"
            className="w-full bg-[#fffcf8] border border-[#d9c8b9] rounded-xl px-3.5 py-2.5 text-sm text-[#271610] focus:outline-none focus:border-primary transition-colors min-h-[44px]"
          />
        </div>

        {/* Phone */}
        <div className="space-y-1.5">
          <label htmlFor="customer_phone" className="text-xs uppercase tracking-wider text-[#52160f] font-semibold">
            {t('phoneLabel')} *
          </label>
          <input
            id="customer_phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
            placeholder="+48 123 456 789"
            className="w-full bg-[#fffcf8] border border-[#d9c8b9] rounded-xl px-3.5 py-2.5 text-sm text-[#271610] focus:outline-none focus:border-primary transition-colors min-h-[44px]"
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {/* Date */}
        <div className="relative col-span-2 space-y-1.5">
          <label htmlFor="reservation_date" className="text-xs uppercase tracking-wider text-[#52160f] font-semibold">
            {t('dateLabel')} *
          </label>
          <input
            id="reservation_date"
            type="date"
            min={todayStr}
            max={lastDay}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
            className="w-full bg-[#fffcf8] border border-[#d9c8b9] rounded-xl px-3.5 py-2.5 text-sm text-[#271610] [color-scheme:light] focus:outline-none focus:border-primary transition-colors cursor-pointer min-h-[44px]"
          />
          <CalendarDays aria-hidden="true" size={19} className={styles.calendar} />
        </div>

        {/* Time */}
        <div className="space-y-1.5">
          <label htmlFor="reservation_time" className="text-xs uppercase tracking-wider text-[#52160f] font-semibold">
            {t('timeLabel')} *
          </label>
          <select
            id="reservation_time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            required
            className="w-full bg-[#fffcf8] border border-[#d9c8b9] rounded-xl px-3 py-2.5 text-sm text-[#271610] focus:outline-none focus:border-primary transition-colors cursor-pointer min-h-[44px]"
          >
            {timeSlots.map((slot) => (
              <option key={slot} value={slot}>
                {slot}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Number of Guests */}
        <div className="space-y-1.5">
          <label htmlFor="guests_count" className="text-xs uppercase tracking-wider text-[#52160f] font-semibold">
            {t('guestsLabel')} *
          </label>
          <select
            id="guests_count"
            value={guests}
            onChange={(e) => setGuests(e.target.value)}
            required
            className="w-full bg-[#fffcf8] border border-[#d9c8b9] rounded-xl px-3 py-2.5 text-sm text-[#271610] focus:outline-none focus:border-primary transition-colors cursor-pointer min-h-[44px]"
          >
            {Array.from({ length: maxGuests }).map((_, idx) => (
              <option key={idx + 1} value={idx + 1}>
                {idx + 1} {idx + 1 === 1 ? (locale === 'pl' ? 'osoba' : 'guest') : (locale === 'pl' ? 'osoby' : 'guests')}
              </option>
            ))}
          </select>
        </div>

        {/* Occasion */}
        <div className="space-y-1.5">
          <label htmlFor="occasion" className="text-xs uppercase tracking-wider text-muted-foreground font-medium">
            {t('occasionLabel')}
          </label>
          <select
            id="occasion"
            value={occasion}
            onChange={(e) => setOccasion(e.target.value)}
            className="w-full bg-white border border-primary/10 rounded px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/40 transition-colors cursor-pointer"
          >
            <option value="">--</option>
            {occasions.map((occ) => (
              <option key={occ} value={occ}>
                {occ}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Special Requests / Notes */}
      <div className="space-y-1.5">
        <label htmlFor="customer_notes" className="text-xs uppercase tracking-wider text-muted-foreground font-medium">
          {t('notesLabel')}
        </label>
        <textarea
          id="customer_notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          placeholder={locale === 'pl' ? 'np. stolik przy oknie, krzesełko dla dziecka' : 'e.g. table near window, high chair for baby'}
          className="w-full bg-white border border-primary/10 rounded px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/40 transition-colors resize-none"
        />
      </div>

      {/* Consent Checkbox */}
      <div className="space-y-1 pt-2">
        <label className="flex items-start space-x-3 text-xs text-muted-foreground leading-relaxed cursor-pointer select-none">
          <input
            id="consent"
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            required
            className="mt-1 h-4 w-4 rounded border-primary/20 bg-white text-primary focus:ring-primary/40"
          />
          <span>
            {t('consentLabel')} *
          </span>
        </label>
      </div>

      <div className="flex flex-wrap gap-4 text-sm underline">
        <Link target="_blank" rel="noopener noreferrer" href={'/'+locale+'/privacy-policy'}>{locale==='pl'?'Polityka prywatności':'Privacy policy'}</Link>
        <Link target="_blank" rel="noopener noreferrer" href={'/'+locale+'/terms'}>{locale==='pl'?'Regulamin':'Terms'}</Link>
      </div>
      {/* Pending status warning message */}
      <p className="text-[10px] text-primary/75 italic leading-relaxed text-center py-2 border-y border-primary/5">
        {t('pendingNotice')}
      </p>

      {/* Submit Button */}
      <Button
        type="submit"
        disabled={loading}
        className="w-full bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-bold tracking-wide uppercase text-xs py-3"
      >
        {loading ? <GoldSpinner size="sm" /> : t('submitButton')}
      </Button>
    </form>
  );
}
