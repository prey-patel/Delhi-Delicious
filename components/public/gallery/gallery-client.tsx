'use client';

import {useEffect, useRef, useState, type TouchEvent} from 'react';
import {LazyMotion, domAnimation, m, useReducedMotion} from 'framer-motion';
import {ArrowLeft, ArrowRight, GalleryHorizontalEnd, Grid3X3, Maximize2, X} from 'lucide-react';
import Image from 'next/image';
import {Link} from '@/i18n/routing';
import styles from './gallery.module.css';

type Photo = {id: string; src: string; title: string};
type Props = {
  locale: string;
  dbImages: {id: string; url: string; alt_text_en: string | null; alt_text_pl: string | null}[];
};

const collection = [
  ['delhi-table.avif', 'At our table', 'Przy naszym stole'],
  ['chef_craft.webp', 'At the tandoor', 'Przy piecu tandoor'],
  ['chicken_biryani.webp', 'Chicken biryani', 'Biryani z kurczakiem'],
  ['mixed-sizzler.avif', 'Mixed sizzler', 'Skwierczący półmisek'],
  ['deepak-chef.webp', 'Chef Deepak Kumar', 'Szef kuchni Deepak Kumar'],
  ['garlic_naan.webp', 'Garlic naan', 'Naan z czosnkiem'],
  ['butter_chicken.webp', 'Butter chicken', 'Butter chicken'],
  ['philosophy_curry.webp', 'Spices in the kitchen', 'Przyprawy w kuchni'],
  ['hero_kebabs.webp', 'Seekh kebabs', 'Kebaby seekh'],
  ['dal_makhani.webp', 'Dal makhani', 'Dal makhani'],
  ['lamb-leg.avif', 'Leg of lamb', 'Udziec jagnięcy'],
] as const;

const number = (n: number) => String(n).padStart(2, '0');

// Fill the opening spread with existing site photography when the album is small.
function openingSpread(album: Photo[], local: Photo[]) {
  if (album.length >= 4) return album;
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const matches = (file: string) => album.some(photo => {
    const name = normalize(file.split('.')[0]);
    return normalize(photo.title).includes(name) || normalize(photo.src.split('?')[0]).includes(name);
  });
  const extras = ['delhi-table.avif', 'mixed-sizzler.avif', 'garlic_naan.webp', 'lamb-leg.avif',
    'chicken_biryani.webp', 'butter_chicken.webp', 'dal_makhani.webp']
    .filter(file => !matches(file))
    .map(file => local.find(photo => photo.id === file))
    .filter((photo): photo is Photo => Boolean(photo));
  return [...album, ...extras.slice(0, 4 - album.length)];
}

function Picture({photo, sizes, priority = false}: {photo: Photo; sizes: string; priority?: boolean}) {
  return <Image src={photo.src} alt={photo.title} fill sizes={sizes} priority={priority}
    unoptimized={photo.src.endsWith('.avif')} draggable={false}/>;
}

export default function GalleryClient({locale, dbImages}: Props) {
  const pl = locale === 'pl';
  const local = collection.map(([file, en, polish]) => ({
    id: file, src: '/images/' + file, title: pl ? polish : en
  }));
  const album: Photo[] = dbImages.length ? dbImages.map((p, i) => ({
    id: p.id, src: p.url,
    title: (pl ? p.alt_text_pl : p.alt_text_en)?.trim() || 'Delhi Delicious · ' + number(i + 1)
  })) : local;
  const [selected, setSelected] = useState<number | null>(null);
  const [compact, setCompact] = useState(false);
  const photos = compact ? album : openingSpread(album, local);
  const reduced = useReducedMotion();
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef<{x: number; y: number} | null>(null);
  const count = photos.length;
  const index = selected === null ? null : selected % count;
  const open = selected !== null;
  useEffect(() => {
    if (!open) return;
    const node = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    node.showModal();
    return () => {
      node.close();
      document.body.style.overflow = overflow;
    };
  }, [open]);

  function step(delta: number) {
    if (index !== null) setSelected((index + delta + count) % count);
  }

  const swipe = {
    onTouchStart(e: TouchEvent) {
      const first = e.touches[0];
      touch.current = e.touches.length === 1 ? {x:first.clientX, y:first.clientY} : null;
    },
    onTouchEnd(e: TouchEvent) {
      if (!touch.current) return;
      const dx = e.changedTouches[0].clientX - touch.current.x;
      const dy = e.changedTouches[0].clientY - touch.current.y;
      touch.current = null;
      if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.6) step(dx < 0 ? 1 : -1);
    }
  };

  const arrows = <>
    <button className={styles.circle} aria-label={pl?'Poprzednie zdjęcie':'Previous photo'} onClick={()=>step(-1)}><ArrowLeft/></button>
    <button className={styles.circle} aria-label={pl?'Następne zdjęcie':'Next photo'} onClick={()=>step(1)}><ArrowRight/></button>
  </>;

  return <LazyMotion features={domAnimation}><div className={styles.gallery}>
    <section className={styles.album} id="album">
      <div className={styles.heading}>
        <h1>{pl ? 'Smaki' : 'A Taste'} <em>{pl ? 'Delhi' : 'of Delhi'}</em></h1>
        <p>{pl
          ? 'Od pierwszego placka naan z pieca tandoor po ostatnią łyżkę curry. Zajrzyj do naszej kuchni w Ząbkach.'
          : 'From the first naan out of the tandoor to the last spoonful of curry. A glimpse inside our kitchen in Ząbki.'}</p>
        <div className={styles.density} role="group" aria-label={pl ? 'Układ galerii' : 'Gallery layout'}>
          <button aria-pressed={!compact} title={pl ? 'Album' : 'Album'} onClick={()=>setCompact(false)}><GalleryHorizontalEnd size={18}/></button>
          <button aria-pressed={compact} title={pl ? 'Miniatury' : 'Thumbnails'} onClick={()=>setCompact(true)}><Grid3X3 size={18}/></button>
        </div>
      </div>
      <div className={styles.wall} data-compact={compact} data-spread={!compact && count >= 4}>
        {photos.map((photo,i)=><m.button key={photo.id} className={styles.print}
          layout={reduced?false:'position'} transition={{duration:.48,ease:[.22,1,.36,1]}}
          onClick={()=>setSelected(i)} aria-label={photo.title}>
          <span className={styles.frame}>
            <Picture photo={photo} priority={i < 3} sizes={compact
              ? '(max-width: 640px) 30vw, (max-width: 920px) 23vw, 200px'
              : '(max-width: 640px) 46vw, (max-width: 1120px) 30vw, 324px'}/>
            <span className={styles.zoom}><Maximize2 size={18}/></span>
          </span>
          <span className={styles.caption}><small>{number(i+1)}</small>{photo.title}</span>
        </m.button>)}
      </div>
      <Link className={styles.order} href="/order">{pl?'Zobacz menu':'Explore the menu'}<ArrowRight/></Link>
    </section>

    <dialog ref={dialog} className={styles.viewer} aria-label={pl?'Podgląd zdjęcia':'Photo viewer'}
      onCancel={()=>setSelected(null)}
      onKeyDown={e=>{if(e.key==='ArrowRight')step(1);if(e.key==='ArrowLeft')step(-1)}}>
      {index!==null && <>
        <button className={styles.close} onClick={()=>setSelected(null)} aria-label={pl?'Zamknij':'Close'}><X/></button>
        <div className={styles.stage} {...swipe}>
          <m.div key={photos[index].id} initial={reduced?false:{opacity:0,scale:.975}} animate={{opacity:1,scale:1}} transition={{duration:.32}}>
            <Picture photo={photos[index]} sizes="100vw" priority/>
          </m.div>
        </div>
        <div className={styles.legend}>
          <div aria-live="polite"><small>{number(index+1)} / {number(count)}</small>{photos[index].title}</div>
          {count>1 && arrows}
        </div>
      </>}
    </dialog>
  </div></LazyMotion>;
}
