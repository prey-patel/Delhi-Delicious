'use client';

import React, { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Unhandled view error', error.digest);
  }, [error]);

  const pl=typeof window!=='undefined' && window.location.pathname.startsWith('/pl/');
  return (
    <div className="min-h-[80vh] w-full bg-[#fffdfa] text-[#271610] flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border border-primary/20 p-8 rounded-2xl shadow-lg text-center space-y-6">
        <div className="w-16 h-16 bg-red-50 border border-red-200 text-red-700 rounded-full flex items-center justify-center mx-auto text-2xl font-bold">
          !
        </div>
        <div className="space-y-2">
          <h2 className="text-xl font-serif font-bold text-[#52160f]">{pl?'Coś poszło nie tak':'Something went wrong'}</h2>
          <p className="text-sm text-[#5c483d]">
            {pl?'Nie udało się wyświetlić strony. Spróbuj ponownie.':'We could not load this page. Please try again.'}
          </p>
        </div>
        <button
          onClick={() => reset()}
          className="w-full py-2.5 px-4 bg-[#ff962f] text-[#271610] font-semibold rounded-full hover:brightness-105 transition-all text-sm min-h-[44px]"
        >
          {pl?'Spróbuj ponownie':'Try again'}
        </button>
      </div>
    </div>
  );
}
