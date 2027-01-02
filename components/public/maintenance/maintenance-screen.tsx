'use client';

import { restaurant } from "@/config/restaurant";
import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Phone, MapPin, Wrench, Clock, ShieldAlert, ArrowRight } from 'lucide-react';
import { MaintenanceModeSetting } from '@/lib/supabase/settings';

interface Props {
  initialLocale: string;
  settings?: MaintenanceModeSetting;
  restaurantPhone: string;
  restaurantAddress: string;
}

export default function MaintenanceScreen({
  initialLocale,
  settings,
  restaurantPhone,
  restaurantAddress,
}: Props) {
  const [lang, setLang] = useState<'pl' | 'en'>(initialLocale === 'en' ? 'en' : 'pl');

  const headline = lang === 'pl' 
    ? (settings?.headline_pl || 'Przerwa Techniczna')
    : (settings?.headline_en || 'Scheduled Maintenance');

  const message = lang === 'pl'
    ? (settings?.message_pl || 'Nasza strona internetowa przechodzi obecnie zaplanowaną przerwę techniczną. Wkrótce wrócimy! W sprawach pilnych prosimy o kontakt telefoniczny.')
    : (settings?.message_en || 'Our website is temporarily undergoing scheduled maintenance. We will be back online shortly! For immediate phone orders or inquiries, please call us.');

  const phone = settings?.phone || restaurantPhone || restaurant.phone;
  const cleanPhone = phone.replace(/\s+/g, '');

  return (
    <div className="relative min-h-screen bg-[#07111F] text-[#F3F4F6] flex flex-col justify-between selection:bg-[#C5A880]/30 selection:text-white">
      {/* Background Ambient Glow */}
      <div 
        aria-hidden="true" 
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[700px] h-[500px] bg-[#C5A880]/10 rounded-full blur-[140px]" />
        <div className="absolute -bottom-40 left-1/2 -translate-x-1/2 w-[600px] h-[450px] bg-[#B33928]/10 rounded-full blur-[130px]" />
        <div 
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage: `radial-gradient(circle at 1px 1px, #C5A880 1px, transparent 0)`,
            backgroundSize: '32px 32px'
          }}
        />
      </div>

      {/* Top Header Bar */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-6 py-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="relative w-10 h-10 rounded-full overflow-hidden border border-[#C5A880]/30 bg-[#0A192F] shadow-lg flex items-center justify-center p-1">
            <Image
              src="/images/logo.webp"
              alt="Delhi Delicious Logo"
              width={36}
              height={36}
              className="object-contain"
              priority
            />
          </div>
          <div>
            <span className="font-serif text-lg font-bold tracking-wide text-[#E8D7B8] block leading-tight">
              DELHI DELICIOUS
            </span>
            <span className="text-[10px] uppercase tracking-widest text-[#9CA3AF] block font-mono">
              Indian Restaurant • Ząbki
            </span>
          </div>
        </div>

        {/* Language Switcher */}
        <div className="flex items-center bg-[#0D2038]/80 border border-[#C5A880]/20 rounded-full p-1 text-xs">
          <button
            onClick={() => setLang('pl')}
            className={`px-3 py-1 rounded-full font-medium transition-all ${
              lang === 'pl'
                ? 'bg-[#C5A880] text-[#07111F] font-bold shadow-sm'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            Polski
          </button>
          <button
            onClick={() => setLang('en')}
            className={`px-3 py-1 rounded-full font-medium transition-all ${
              lang === 'en'
                ? 'bg-[#C5A880] text-[#07111F] font-bold shadow-sm'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            English
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 w-full max-w-2xl mx-auto px-6 py-12 flex-1 flex flex-col justify-center items-center text-center">
        {/* Pulsing Status Badge */}
        <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold uppercase tracking-wider mb-8 shadow-sm">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
          </span>
          <Wrench className="w-3.5 h-3.5" />
          <span>{lang === 'pl' ? 'Przerwa Techniczna w Toku' : 'Maintenance in Progress'}</span>
        </div>

        {/* Logo Emblem */}
        <div className="relative mb-6">
          <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-[#0F2642] to-[#0A192F] border border-[#C5A880]/40 flex items-center justify-center shadow-2xl p-4">
            <Image
              src="/images/logo.webp"
              alt="Delhi Delicious"
              width={72}
              height={72}
              className="object-contain"
            />
          </div>
        </div>

        {/* Headline & Description */}
        <h1 className="text-3xl sm:text-4xl md:text-5xl font-serif font-bold text-[#F3F4F6] tracking-tight mb-4 leading-tight">
          {headline}
        </h1>
        <p className="text-base sm:text-lg text-[#9CA3AF] max-w-xl font-light leading-relaxed mb-8">
          {message}
        </p>

        {/* Estimated Reopening Notice if provided */}
        {settings?.estimated_return && (
          <div className="w-full max-w-md bg-[#0F2642]/60 border border-[#C5A880]/30 rounded-xl p-4 mb-8 flex items-center justify-center gap-3 text-sm text-[#E8D7B8]">
            <Clock className="w-5 h-5 text-[#C5A880] flex-shrink-0" />
            <div className="text-left">
              <span className="text-[11px] uppercase tracking-wider text-[#9CA3AF] block font-semibold">
                {lang === 'pl' ? 'Przewidywany powrót' : 'Estimated Reopening'}
              </span>
              <span className="font-medium text-white">{settings.estimated_return}</span>
            </div>
          </div>
        )}

        {/* Call-to-Actions for Customers */}
        <div className="w-full max-w-md space-y-3">
          {/* Direct Phone Call Button */}
          <a
            href={`tel:${cleanPhone}`}
            className="w-full group inline-flex items-center justify-center gap-3 bg-gradient-to-r from-[#C5A880] to-[#DFCAAA] hover:from-[#DFCAAA] hover:to-[#C5A880] text-[#07111F] font-bold text-sm uppercase tracking-wider px-6 py-4 rounded-xl shadow-lg hover:shadow-xl transition-all duration-200 transform hover:-translate-y-0.5"
          >
            <Phone className="w-4 h-4 transition-transform group-hover:scale-110" />
            <span>
              {lang === 'pl' ? 'Zadzwoń do nas:' : 'Call Restaurant:'} {phone}
            </span>
          </a>

          {/* Restaurant Address Box */}
          <div className="flex items-center justify-center gap-2 text-xs text-[#9CA3AF] py-2">
            <MapPin className="w-3.5 h-3.5 text-[#C5A880]" />
            <span>{restaurantAddress}</span>
          </div>
        </div>
      </main>

      {/* Footer with Discreet Admin Link */}
      <footer className="relative z-10 w-full max-w-6xl mx-auto px-6 py-6 border-t border-white/5 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#6B7280]">
        <p>© {new Date().getFullYear()} Delhi Delicious. Ząbki.</p>
        <Link
          href="/admin/login"
          className="inline-flex items-center gap-1.5 text-[#9CA3AF] hover:text-[#C5A880] transition-colors"
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>{lang === 'pl' ? 'Panel Zarządzania (Właściciel)' : 'Admin Portal (Owner)'}</span>
          <ArrowRight className="w-3 h-3" />
        </Link>
      </footer>
    </div>
  );
}
