'use client';

import React from 'react';
import Link from 'next/link';

export default function RootNotFound() {
  return (
    <div className="min-h-screen bg-[#fffdfa] text-[#271610] flex flex-col justify-center items-center px-4 text-center relative overflow-hidden">
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[300px] h-[300px] bg-orange-200/30 rounded-full blur-[80px] pointer-events-none" />

      <div className="max-w-md w-full border border-[#eadfd6] bg-white p-8 sm:p-12 rounded-3xl relative shadow-lg space-y-6">
        <div className="absolute top-4 left-4 w-6 h-6 border-t-2 border-l-2 border-primary/40" />
        <div className="absolute top-4 right-4 w-6 h-6 border-t-2 border-r-2 border-primary/40" />
        <div className="absolute bottom-4 left-4 w-6 h-6 border-b-2 border-l-2 border-primary/40" />
        <div className="absolute bottom-4 right-4 w-6 h-6 border-b-2 border-r-2 border-primary/40" />

        <h1 className="text-3xl font-serif font-black tracking-wide text-[#52160f]">
          404 - Strona nie znaleziona
        </h1>
        <p className="text-[#5c483d] text-xs sm:text-sm leading-relaxed">
          Przepraszamy, ale strona której szukasz nie istnieje. / We are sorry, but the page you are looking for does not exist.
        </p>
        <Link
          href="/pl"
          className="inline-flex items-center justify-center font-bold uppercase tracking-widest text-xs px-6 py-3 bg-[#ff962f] text-[#271610] rounded-full hover:brightness-105 transition-all duration-300 w-full min-h-[44px]"
        >
          Powrót do strony głównej / Back to Home
        </Link>
      </div>
    </div>
  );
}
