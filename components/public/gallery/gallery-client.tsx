'use client';

import {useEffect, useRef, useState, type TouchEvent} from 'react';
import {AnimatePresence, motion, useReducedMotion} from 'framer-motion';
import {ArrowDown, ArrowLeft, ArrowRight, Columns2, Grid2X2, Maximize2, Pause, Play, X} from 'lucide-react';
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
  ['chef_craft.png', 'At the tandoor', 'Przy piecu tandoor'],
  ['chicken_biryani.png', 'Chicken biryani', 'Biryani z kurczakiem'],
  ['mixed-sizzler.avif', 'Mixed sizzler', 'Skwierczący półmisek'],
  ['deepak-chef.jpg', 'Chef Deepak Kumar', 'Szef kuchni Deepak Kumar'],
  ['garlic_naan.png', 'Garlic naan', 'Naan z czosnkiem'],
  ['butter_chicken.png', 'Butter chicken', 'Butter chicken'],
  ['philosophy_curry.png', 'Spices in the kitchen', 'Przyprawy w kuchni'],
  ['hero_kebabs.png', 'Seekh kebabs', 'Kebaby seekh'],
  ['dal_makhani.png', 'Dal makhani', 'Dal makhani'],
  ['lamb-leg.avif', 'Leg of lamb', 'Udziec jagnięcy'],
] as const;

const number = (n: number) => String(n).padStart(2, '0');
const duration = 8000;

function Picture({photo, sizes, priority = false}: {photo: Photo; sizes: string; priority?: boolean}) {
  return <Image src={photo.src} alt={photo.title} fill sizes={sizes} priority={priority}
    unoptimized={!photo.src.startsWith('/')} draggable={false}/>;
}

export default function GalleryClient({locale, dbImages}: Props) {
  const pl = locale === 'pl';
  const photos: Photo[] = dbImages.length ? dbImages.map((p, i) => ({
    id: p.id, src: p.url,
    title: (pl ? p.alt_text_pl : p.alt_text_en)?.trim() || 'Delhi Delicious · ' + number(i + 1)
  })) : collection.map(([file, en, polish]) => ({
    id: file, src: '/images/' + file, title: pl ? polish : en
  }));
  const [slide, setSlide] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [grid, setGrid] = useState(false);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(false);
  const reduced = useReducedMotion();
  const cover = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef<{x: number; y: number} | null>(null);
  const count = photos.length;
  const featured = photos.slice(0, 4);
  const length = featured.length;
  const current = slide % length;
  const index = selected === null ? null : selected % count;
  const playing = visible && !paused && !reduced && index === null && length > 1;

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    if (cover.current) observer.observe(cover.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setSlide((current + 1) % length), duration);
    return () => window.clearTimeout(timer);
  }, [playing, current, length]);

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
    else setSlide((current + delta + length) % length);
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

  return <div className={styles.gallery}>
    <section className={styles.cover} ref={cover} {...swipe} aria-label={pl?'Galeria':'Gallery'}>
      <AnimatePresence initial={false}>
        <motion.div key={featured[current].id} className={styles.scene}
          initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}}
          transition={{duration:reduced ? 0 : 0.95}} data-playing={playing}>
          <Picture photo={featured[current]} sizes="100vw" priority/>
        </motion.div>
      </AnimatePresence>
      <div className={styles.intro}>
        <p className={styles.kicker}>Delhi Delicious <span/> Ząbki</p>
        <h1>Delhi <em>{pl?'w kadrach':'in frames'}</em></h1>
        <a href="#album"><ArrowDown size={18}/>{pl?'Zobacz galerię':'Explore the gallery'}</a>
      </div>
      <button className={styles.expand} onClick={()=>setSelected(current)} aria-label={pl?'Powiększ zdjęcie':'Expand photo'}><Maximize2 size={20}/></button>
      {length>1 && <div className={styles.console}>
        <div className={styles.controls}>
          {arrows}
          <span>{number(current+1)}</span>
          <div className={styles.track}><i key={current} data-playing={playing}/></div>
          <span>{number(length)}</span>
          {!reduced && <button className={styles.play} aria-label={paused?(pl?'Wznów':'Play slideshow'):(pl?'Wstrzymaj':'Pause slideshow')} onClick={()=>setPaused(!paused)}>
            {paused?<Play size={16}/>:<Pause size={16}/>}
          </button>}
        </div>
        <div className={styles.strip}>
          {featured.map((photo,i)=><button key={photo.id} aria-pressed={i===current} onClick={()=>setSlide(i)}>
            <Picture photo={photo} sizes="110px"/>
          </button>)}
        </div>
      </div>}
    </section>

    <section className={styles.album} id="album">
      <div className={styles.heading}>
        <h2>{pl?'Galeria':'Gallery'} <sup>{number(count)}</sup></h2>
        <div>
          <button aria-pressed={!grid} aria-label={pl?'Układ albumu':'Editorial layout'} onClick={()=>setGrid(false)}><Columns2 size={20}/></button>
          <button aria-pressed={grid} aria-label={pl?'Siatka zdjęć':'Photo grid'} onClick={()=>setGrid(true)}><Grid2X2 size={20}/></button>
        </div>
      </div>
      <div className={styles.wall} data-grid={grid}>
        {photos.map((photo,i)=><motion.button key={photo.id} className={styles.print}
          layout={reduced?false:'position'} transition={{duration:.48,ease:[.22,1,.36,1]}}
          onClick={()=>setSelected(i)} aria-label={photo.title}>
          <span className={styles.frame}>
            <Picture photo={photo} sizes={grid?'(max-width: 700px) 46vw, 30vw':'(max-width: 700px) 92vw, 55vw'}/>
            <span className={styles.zoom}><Maximize2 size={18}/></span>
          </span>
          <span className={styles.caption}><small>{number(i+1)}</small>{photo.title}</span>
        </motion.button>)}
      </div>
      <Link className={styles.order} href="/order">{pl?'Zobacz menu':'Explore the menu'}<ArrowRight/></Link>
    </section>

    <dialog ref={dialog} className={styles.viewer} aria-label={pl?'Podgląd zdjęcia':'Photo viewer'}
      onCancel={()=>setSelected(null)}
      onKeyDown={e=>{if(e.key==='ArrowRight')step(1);if(e.key==='ArrowLeft')step(-1)}}>
      {index!==null && <>
        <button className={styles.close} onClick={()=>setSelected(null)} aria-label={pl?'Zamknij':'Close'}><X/></button>
        <div className={styles.stage} {...swipe}>
          <motion.div key={photos[index].id} initial={reduced?false:{opacity:0,scale:.975}} animate={{opacity:1,scale:1}} transition={{duration:.32}}>
            <Picture photo={photos[index]} sizes="100vw" priority/>
          </motion.div>
        </div>
        <div className={styles.legend}>
          <div aria-live="polite"><small>{number(index+1)} / {number(count)}</small>{photos[index].title}</div>
          {count>1 && arrows}
        </div>
      </>}
    </dialog>
  </div>;
}
