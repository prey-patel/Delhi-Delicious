'use client';

import Image from 'next/image';
import Link from 'next/link';
import {useLocale} from 'next-intl';
import {ArrowUpRight} from 'lucide-react';
import AdminLanguageSwitcher from '@/components/admin/admin-language-switcher';
import LoginForm from './login-form';

export default function AdminLoginPage() {
  const locale=useLocale();
  const pl=locale==='pl';
  return <main className="dd-entry">
    <div className="dd-scene">
      <Image src="/images/delhi-table.avif" alt="" fill priority sizes="100vw" className="object-cover"/>
      
    </div>
    <div className="dd-access">
      <div className="flex items-center justify-between">
        <Link href={'/'+locale} className="flex items-center gap-1 text-sm">{pl?'Restauracja':'Restaurant'} <ArrowUpRight size={16}/></Link>
        <AdminLanguageSwitcher/>
      </div>
      <section>
        <Image src="/images/logo.webp" alt="Delhi Delicious" width={76} height={76} priority/>
        <small>{pl?'Panel zespołu':'Staff portal'}</small>
        <h1>{pl?'Witaj ponownie':'Welcome back'}</h1>
        <LoginForm/>
      </section>
    </div>
  </main>
}
