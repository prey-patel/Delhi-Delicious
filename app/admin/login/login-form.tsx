'use client';

import React, { useState } from 'react';
import {useLocale} from 'next-intl';
import {Eye, EyeOff, ArrowRight} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import GoldSpinner from '@/components/ui/gold-spinner';

export default function LoginForm() {
  const pl=useLocale()==='pl';
  const [visible,setVisible]=useState(false);
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const emailInput = form.elements.namedItem('email') as HTMLInputElement | null;
    const passwordInput = form.elements.namedItem('password') as HTMLInputElement | null;
    // Read DOM values directly so Android WebView IME / autofill entries never get wiped on re-render.
    const resolvedEmail = (emailInput?.value ?? email).trim();
    const resolvedPassword = passwordInput?.value ?? password;
    if (resolvedEmail !== email) setEmail(resolvedEmail);
    if (resolvedPassword !== password) setPassword(resolvedPassword);

    if (!resolvedEmail || !resolvedPassword) {
      setError(
        pl
          ? 'Wpisz adres e-mail i hasło.'
          : 'Please enter both your email address and password.'
      );
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const supabase = createClient();
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: resolvedEmail,
        password: resolvedPassword,
      });

      if (authError) {
        setError(authError.message);
        setLoading(false);
        return;
      }

      // Check if user has admin/manager role
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('role, is_active')
        .eq('id', data.user.id)
        .single();

      if (profileError || !profile) {
        // Sign out to not leave orphaned session if user is not authorized
        await supabase.auth.signOut();
        setError('Unauthorized: Admin profile not found.');
        setLoading(false);
        return;
      }

      if (!profile.is_active) {
        await supabase.auth.signOut();
        setError('Unauthorized: Admin account is inactive.');
        setLoading(false);
        return;
      }

      const targetPath =
        profile.role === 'owner' || profile.role === 'manager'
          ? '/admin'
          : profile.role === 'kitchen'
          ? '/admin/kds'
          : profile.role === 'staff'
          ? '/admin/delivery'
          : null;

      if (!targetPath) {
        await supabase.auth.signOut();
        setError('Unauthorized: Insufficient permissions.');
        setLoading(false);
        return;
      }

      // Route each active role to its authorized default workspace
      router.push(targetPath);
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'An unexpected error occurred.');
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleLogin} className="space-y-4 font-sans text-left">
      {error && (
        <div role="alert" className="p-3 text-xs bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/50 rounded text-red-600 dark:text-red-400 text-center leading-relaxed">
          {error}
        </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor="email" className="text-xs uppercase tracking-wider text-muted-foreground font-medium">
          {pl?'Adres e-mail':'Email address'}
        </label>
        <input
          id="email"
          name="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          type="email"
          defaultValue=""
          onChange={(e) => setEmail(e.target.value)}
          onInput={(e) => setEmail(e.currentTarget.value)}
          onBlur={(e) => setEmail(e.currentTarget.value)}
          required
          placeholder="admin@example.com"
          className="w-full bg-background border border-border rounded px-3 py-2 text-sm text-foreground placeholder-muted-foreground/45 focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="password" className="text-xs uppercase tracking-wider text-muted-foreground font-medium">
          {pl?'Hasło':'Password'}
        </label>
        <div className="relative"><input
          id="password"
          name="password"
          type={visible?"text":"password"}
          autoComplete="current-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          defaultValue=""
          onChange={(e) => setPassword(e.target.value)}
          onInput={(e) => setPassword(e.currentTarget.value)}
          onBlur={(e) => setPassword(e.currentTarget.value)}
          required
          placeholder="••••••••"
          className="w-full bg-background border border-border rounded px-3 py-2 text-sm text-foreground placeholder-muted-foreground/45 focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors"
        /><button className="absolute inset-y-0 right-0 px-4" type="button" aria-label={pl?"Pokaż hasło":"Show password"} aria-pressed={visible} onClick={()=>setVisible(!visible)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button></div>
      </div>

      <Button
        type="submit"
        disabled={loading}
        className="w-full mt-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-medium tracking-wide"
      >
        {loading ? <GoldSpinner size="sm" /> : <>{pl?"Zaloguj się":"Sign in"} <ArrowRight size={18}/></>}
      </Button>
    </form>
  );
}
