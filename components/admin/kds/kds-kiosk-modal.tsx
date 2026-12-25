'use client';

import React, { useState } from 'react';
import { Lock, KeyRound, ShieldAlert, X, Delete } from 'lucide-react';
import { useLocale } from 'next-intl';
import { verifyKioskExitAction } from '@/app/admin/kds/kiosk-actions';
import { Button } from '@/components/ui/button';

interface Props {
  open: boolean;
  onClose: () => void;
  onUnlocked: () => void;
}

export default function KdsKioskModal({ open, onClose, onUnlocked }: Props) {
  const pl = useLocale() === 'pl';
  const [mode, setMode] = useState<'pin' | 'password'>('pin');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const appendDigit = (digit: string) => {
    if (pin.length >= 6 || busy) return;
    setError(null);
    setPin((prev) => prev + digit);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await verifyKioskExitAction(
        mode === 'pin' ? { mode: 'pin', pin } : { mode: 'password', email, password }
      );
      if (res.unlocked) {
        setPin('');
        setPassword('');
        onUnlocked();
      } else {
        setError(res.error || (pl ? 'Nieprawidłowe dane.' : 'Verification failed.'));
      }
    } catch {
      setError(pl ? 'Błąd połączenia z serwerem.' : 'Server verification unavailable.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={pl ? 'Odblokuj tryb kiosku' : 'Unlock KDS Kiosk Mode'}
    >
      <div className="w-full max-w-md rounded-2xl bg-card text-foreground border border-border shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-muted/40">
          <div className="flex items-center gap-2.5">
            <Lock className="w-5 h-5 text-primary" />
            <h2 className="font-bold text-base">
              {pl ? 'Wyjście z trybu kiosku KDS' : 'Exit KDS Kiosk Mode'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
            aria-label={pl ? 'Zamknij' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-muted">
            <button
              type="button"
              onClick={() => {
                setMode('pin');
                setError(null);
              }}
              className={`py-2 px-3 rounded-md text-xs font-bold transition-colors ${
                mode === 'pin' ? 'bg-background shadow text-foreground' : 'text-muted-foreground'
              }`}
            >
              {pl ? 'PIN Kuchni (6 cyfr)' : '6-Digit Kitchen PIN'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('password');
                setError(null);
              }}
              className={`py-2 px-3 rounded-md text-xs font-bold transition-colors ${
                mode === 'password' ? 'bg-background shadow text-foreground' : 'text-muted-foreground'
              }`}
            >
              {pl ? 'Hasło menedżera' : 'Manager Password'}
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'pin' ? (
              <>
                <div className="flex justify-center gap-2 py-2" aria-live="polite">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className={`w-10 h-12 rounded-lg border-2 flex items-center justify-center text-lg font-mono font-bold ${
                        idx < pin.length
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-background text-muted-foreground'
                      }`}
                    >
                      {idx < pin.length ? '●' : ''}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                    <button
                      key={digit}
                      type="button"
                      onClick={() => appendDigit(digit)}
                      className="h-12 rounded-lg border border-border bg-background hover:bg-muted font-bold text-lg active:scale-95 transition"
                    >
                      {digit}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setPin('')}
                    className="h-12 rounded-lg border border-border bg-muted/50 text-xs font-bold uppercase"
                  >
                    {pl ? 'Wyczyść' : 'Clear'}
                  </button>
                  <button
                    type="button"
                    onClick={() => appendDigit('0')}
                    className="h-12 rounded-lg border border-border bg-background hover:bg-muted font-bold text-lg active:scale-95 transition"
                  >
                    0
                  </button>
                  <button
                    type="button"
                    onClick={() => setPin((p) => p.slice(0, -1))}
                    className="h-12 rounded-lg border border-border bg-muted/50 flex items-center justify-center"
                    aria-label="Backspace"
                  >
                    <Delete className="w-5 h-5" />
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {pl ? 'E-mail menedżera / właściciela' : 'Manager / Owner Email'}
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="manager@delhidelicious.pl"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {pl ? 'Hasło' : 'Password'}
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm"
                  />
                </div>
              </div>
            )}

            <Button
              type="submit"
              disabled={busy || (mode === 'pin' && pin.length !== 6)}
              className="w-full py-3 font-bold text-sm"
            >
              <KeyRound className="w-4 h-4 mr-2" />
              {busy
                ? pl
                  ? 'Weryfikacja…'
                  : 'Verifying…'
                : pl
                  ? 'Odblokuj i wyjdź'
                  : 'Unlock & Exit Kiosk'}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
