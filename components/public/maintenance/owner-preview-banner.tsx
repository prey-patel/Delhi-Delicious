'use client';

import React from 'react';
import Link from 'next/link';
import { AlertTriangle, Power, ArrowRight } from 'lucide-react';

interface Props {
  locale: string;
}

export default function OwnerPreviewBanner({ locale }: Props) {
  const isPl = locale === 'pl';

  return (
    <div className="sticky top-0 z-50 bg-gradient-to-r from-amber-950 via-amber-900 to-amber-950 text-amber-100 border-b border-amber-600/40 px-4 py-2.5 shadow-md">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="flex h-2.5 w-2.5 relative">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500"></span>
          </span>
          <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
          <span className="font-semibold text-white">
            {isPl ? 'TRYB PRZERWY TECHNICZNEJ JEST AKTYWNY' : 'MAINTENANCE MODE IS ACTIVE'}:
          </span>
          <span className="text-amber-200">
            {isPl 
              ? 'Wszyscy goście widzą planszę techniczną. Widzisz stronę, bo jesteś zalogowany jako administrator.' 
              : 'Public visitors see the maintenance screen. You are viewing the site as an authorized admin.'}
          </span>
        </div>

        <Link
          href="/admin/users"
          className="inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold px-3 py-1 rounded text-[11px] uppercase tracking-wider transition-all flex-shrink-0"
        >
          <Power className="w-3.5 h-3.5" />
          <span>{isPl ? 'Zarządzaj w Panelu' : 'Manage in Admin'}</span>
          <ArrowRight className="w-3 h-3" />
        </Link>
      </div>
    </div>
  );
}
