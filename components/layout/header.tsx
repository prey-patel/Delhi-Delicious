'use client';
import {useEffect,useState} from 'react';
import {useLocale} from 'next-intl';
import {Link,usePathname} from '@/i18n/routing';
import {Menu,X,ShoppingBag,Globe2} from 'lucide-react';
import Image from 'next/image';

export default function Header() {
 const pl=useLocale()==='pl', path=usePathname();
 const [open,setOpen]=useState(false);
 const links=[['/', 'Start','Home'],['/menu','Menu','Menu'],['/our-story','O nas','Our story'],['/gallery','Galeria','Gallery'],['/reservations','Rezerwacje','Reservations'],['/contact','Kontakt','Contact'],['/my-status','Śledź zamówienie','Track order']];
 useEffect(()=>{setOpen(false)},[path]);
 return <header className="dd-top" data-home={path==='/'} onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
 <div className="dd-wrap">
 <Link href="/" aria-label="Delhi Delicious" className="dd-brand"><Image src="/images/logo.webp" alt="" width={60} height={60} priority/><span>Delhi Delicious<small>Kuchnia Indyjska</small></span></Link>
 <nav id="dd-links" data-open={open}>{links.map(([href,p,en])=><Link aria-current={path===href?'page':undefined} key={href} href={href} onClick={()=>setOpen(false)}>{pl?p:en}</Link>)}</nav>
 <Link className="dd-lang" href={path} locale={pl?'en':'pl'}><Globe2 size={16}/>{pl?'EN':'PL'}</Link>
 <Link href="/order" className="dd-btn"><ShoppingBag size={18}/>{pl?'Zamów':'Order'}<span>online</span></Link>
 <button className="dd-toggle" aria-label="Menu" aria-expanded={open} aria-controls="dd-links" onClick={()=>setOpen(!open)}>{open?<X/>:<Menu/>}</button>
 </div></header>
}