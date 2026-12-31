'use client'
import {useEffect,useRef,useState,type ReactNode} from 'react'
import Image from 'next/image'
import dynamic from 'next/dynamic'
import {Link} from '@/i18n/routing'
import type {PublicMenuItem,PublicCategory} from '@/lib/supabase/menu'
import type {PublicGalleryImage} from '@/lib/supabase/gallery'
import type {OpeningHoursPayload} from '@/lib/public/opening-hours'
import {edition,regions,regionMatches,cravingMatches,type Edition} from '@/lib/home-edition'
import FoodFilm from './food-film'
import HomeQuote from './home-quote'
import './food-home.css'
const MapView=dynamic(()=>import('./contact-map'),{ssr:false})
type Props={pl:boolean;config:Edition;items:PublicMenuItem[];categories:PublicCategory[];images:PublicGalleryImage[];hours:OpeningHoursPayload;city:string;address:string;phone:string;maps:string;minimum:number;radius:number|null;coordinates?:{status:string;latitude:number|null;longitude:number|null};reviewLink:string}
export default function FoodHome({pl,config,items,categories,images,hours,city,address,phone,maps,minimum,radius,reviewLink,coordinates}:Props){
 const [draft,setDraft]=useState<Edition>(),[region,select]=useState(0),[craving,pick]=useState(0),[dish,focus]=useState(0),[map,load]=useState(false)
 useEffect(()=>{if(location.hash==='#home-preview'){try{const raw=sessionStorage.getItem('home-preview');if(raw)setDraft(edition(JSON.parse(raw)))}catch{}}},[])
 const reviewRef=useRef<HTMLAnchorElement>(null)
 const [reviews,setReviews]=useState<{rating:number,count:number|null,link:string|null}|null>(null)
 useEffect(()=>{
   const el=reviewRef.current
   if(!el)return
   const controller=new AbortController()
   const load=()=>fetch('/api/home-rating',{signal:controller.signal,cache:'no-store'})
     .then(r=>r.status===200?r.json():null).then(data=>{if(data)setReviews(data)}).catch(()=>{})
   if(typeof IntersectionObserver==='undefined'){void load();return ()=>controller.abort()}
   const observer=new IntersectionObserver(entries=>{
     if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();void load()}
   },{rootMargin:'160px'})
   observer.observe(el)
   return ()=>{observer.disconnect();controller.abort()}
 },[])
 const cfg=draft||config,lang=pl?'pl':'en',copy=(key:string,fallback='')=>cfg.text[key]?.[lang]||fallback
 const art=Object.fromEntries(Object.entries(cfg.art).map(([k,id])=>[k,images.find(i=>i.id===id)?.src||'']))
 const gallery=cfg.gallery.length?cfg.gallery.flatMap(id=>images.filter(i=>i.id===id)):images.slice(0,5)
 const name=(i:PublicMenuItem|PublicCategory)=>pl?i.name_pl:i.name_en
 const price=(i:PublicMenuItem)=>Number(i.price).toLocaleString(pl?'pl-PL':'en-GB',{style:'currency',currency:'PLN'})
 const img=(src:string,alt='',sizes='(max-width:760px) 90vw, 42vw')=><Image src={src} alt={alt} width={920} height={860} sizes={sizes} unoptimized={!src.startsWith('/images/')||src.endsWith('.avif')}/>
 const categoryArt:Record<string,string>={rice:'fe-rice.webp',salads:'fe-salads.webp',soups:'fe-soups.webp',starters:'hero_kebabs.webp',sizzlers:'mixed-sizzler.avif',curry:'butter_chicken.webp',vegetarian:'dal_makhani.webp',breads:'garlic_naan.webp',biryani:'chicken_biryani.webp'}
 const [category,showCategory]=useState('')
 const choices=categories.filter(c=>items.some(i=>i.category_id===c.id))
 const active=choices.find(c=>c.id===category)||choices[0]
 const cover=(c:PublicCategory)=>art[c.id]||(categoryArt[c.slug]?'/images/'+categoryArt[c.slug]:items.find(i=>i.category_id===c.id&&i.signed_image_url)?.signed_image_url||'/images/dining_ambience.webp')
 const dishArt:Record<string,string>={'chicken makhani':'butter_chicken','butter chicken':'butter_chicken','chicken biryani':'chicken_biryani','dal makhani':'dal_makhani','garlic naan':'garlic_naan','paneer tikka':'fe-paneer','paneer makhani':'philosophy_curry'}
 const dishPhoto=(d:PublicMenuItem)=>art[d.id]||(dishArt[d.name_en.toLowerCase()]?'/images/'+dishArt[d.name_en.toLowerCase()]+'.webp':d.signed_image_url||'/images/dining_ambience.webp')
 const byId=(id:string)=>items.find(i=>i.id===id)
 const top=cfg.dishes.length?cfg.dishes.map(byId):[/^(chicken makhani|butter chicken)$/i,/^chicken biryani$/i,/^dal makhani$/i,/^garlic naan$/i,/^paneer tikka$/i].map(re=>items.find(i=>re.test(i.name_en)))
 const featured=Array.from(new Set([...top,...items.filter(i=>i.is_chef_special||i.is_popular),...items])).filter((i):i is PublicMenuItem=>!!i).slice(0,cfg.dishes.length||5)
 const hero=featured[dish]||featured[0]
 const list=(a:PublicMenuItem[])=>a.length?<div className="fe-list">{a.slice(0,6).map(i=><Link key={i.id} href={{pathname:'/order',query:{dish:i.id}}}>{name(i)} <span>{price(i)} ↗</span></Link>)}</div>:<Link href="/menu">{pl?'Sprawdź aktualne menu':'Browse the current menu'} →</Link>
 const available=regions.map((_,i)=>regionMatches(i,items,cfg))
 const current=available[region]?.length?region:available.findIndex(a=>a.length)
 const flavours=pl?['Pikantne','Kremowe','Wegetariańskie','Ryż i biryani','Z grilla','Do podziału']:['Spicy','Rich & creamy','Vegetarian','Rice & biryani','Smoky & grilled','For sharing']
 const more=<Link href="/menu">{pl?'Całe menu':'Full menu'} ↗</Link>
 const reserve=<Link className="fe-btn" href="/reservations">{pl?'Zarezerwuj stolik':'Reserve your table'} ↗</Link>
 const answers=pl?[
 ['Czy są dania wegańskie i wegetariańskie?','Sprawdź oznaczenia w menu. Zapytaj obsługę o skład przed zamówieniem.'],
 ['Czy mogę zmienić ostrość?','Zapytaj nas przed zamówieniem. Możliwość zmiany zależy od potrawy.'],
 ['Czy dostarczacie poza '+city+'?','Wpisz adres w sekcji dostawy, aby sprawdzić zasięg.'],
 ['Ile kosztuje dostawa?','Opłatę obliczamy dla podanego adresu. Sprawdź ją przed zamówieniem.'],
 ['Czy można zarezerwować stolik online?','Tak, wybierz termin w zakładce Rezerwacje.'],
 ['Czy oferujecie catering?','Tak, oferujemy catering weselny. Podaj datę i liczbę gości, aby ustalić szczegóły.'],
 ['Gdzie sprawdzę alergeny?','Sprawdź informacje przy daniu i potwierdź alergeny z obsługą.'],
 ['Jak mogę zapłacić?','Dostępne metody zobaczysz przy składaniu zamówienia.']]:[
 ['Do you have vegetarian or vegan dishes?','Look for dietary labels in the menu and confirm ingredients with our team.'],
 ['Can I adjust the spice level?','Ask us before ordering. Adjustments depend on the dish.'],
 ['Do you deliver outside '+city+'?','Check your address in the delivery section above.'],
 ['What does delivery cost?','Enter your street and city for a route-based quote before ordering.'],
 ['Can I reserve a table online?','Yes. Choose your date and party size under Reservations.'],
 ['Do you offer catering?','Yes, we offer wedding catering. Contact us with your date and guest count.'],
 ['Where can I check allergens?','Check individual dish information and confirm allergies with our team before ordering.'],
 ['How can I pay?','Available payment options are shown at checkout.']]
 const content:Record<typeof cfg.order[number],ReactNode>={
 signature:hero&&<div className="fe-duo"><div className="fe-stage" key={hero.id}>{img(dishPhoto(hero),name(hero))}<span>{price(hero)}</span></div>
 <div><small>{pl?'Wybór szefa kuchni':'Chef’s selection'}</small><h2>{pl?'Nasze specjalności':'Signature dishes'}</h2>
 {featured.map((d,i)=><button className="fe-row" key={d.id} aria-pressed={hero.id===d.id} onClick={()=>focus(i)} onMouseEnter={()=>focus(i)} onFocus={()=>focus(i)}><span>{name(d)}</span><span aria-hidden="true">{hero.id===d.id?'✦':'↗'}</span></button>)}
 <p aria-live="polite">{pl?hero.description_pl:hero.description_en}</p>
 <p key={hero.id} translate="no">{Array.from(new Set([hero.is_vegan?(pl?'Wegańskie':'Vegan'):hero.is_vegetarian?(pl?'Wegetariańskie':'Vegetarian'):'',hero.spiciness>0?String.fromCodePoint(0x1f336).repeat(Math.min(hero.spiciness,3)):'',...(hero.allergens||[])].map(v=>v.trim()).filter(Boolean))).join(' · ')}</p>
 <Link className="fe-btn" href={{pathname:'/order',query:{dish:hero.id}}}>{pl?'Wybierz danie':'Choose dish'} ↗</Link></div></div>,
 regions:current>=0&&<div className="fe-duo">
 <figure className="fe-postcard" key={current}>
 {img('/images/'+['dal_makhani','hero_kebabs','chicken_biryani','spice-origin','philosophy_curry'][current]+'.webp')}
 <figcaption>{pl?['Pendżab','Delhi','Hajdarabad','Południe Indii','Radżastan'][current]:regions[current].name}</figcaption>
 </figure>
 <div><small>{pl?'Smaki regionów':'Regional flavours'}</small><h2>{pl?'Indie na talerzu':'India, one plate at a time'}</h2>
 <div className="fe-tabs">{regions.map((r,i)=>available[i].length>0&&<button key={r.name} aria-pressed={i===current} onClick={()=>select(i)}>{pl?['Pendżab','Delhi','Hajdarabad','Południe Indii','Radżastan'][i]:r.name}</button>)}</div>
 <p>{(pl?['Zacznij od dymnego aromatu tandooru i aksamitnych sosów z masłem.','Od ulicznych przekąsek po kremowe chicken makhani.','Pod warstwą ryżu basmati kryją się korzenne przyprawy.','Odkryj wyraziste curry z południa Indii.','Rozgrzewające przyprawy pustynnego Radżastanu.']:['Start with a wisp of tandoor smoke and the slow warmth of a buttery curry.','From the crunch of a street snack to a silky spoonful of chicken makhani.','Lift the first layer of basmati and let the fragrance of whole spices escape.','Follow the heat south with a spoonful of richly spiced curry.','Discover the warming spice blends of the desert.'])[current]}</p>
 {list(items.filter(i=>available[current].includes(i.id)))}</div></div>,
 menu:active&&<><header><h2>{pl?'Poznaj menu':'Explore our menu'}</h2>{more}</header>
 <div className="fe-cinema">
 <div className="fe-screen" key={active.id}>{img(cover(active),'','100vw')}</div>
 <div className="fe-index">{choices.map(c=><button key={c.id} aria-pressed={active.id===c.id} onMouseEnter={()=>showCategory(c.id)} onFocus={()=>showCategory(c.id)} onClick={()=>showCategory(c.id)}>{name(c)}</button>)}</div>
 <Link className="fe-open" href={{pathname:'/order',query:{category:active.slug}}}><small>{pl?'Zobacz dania':'View dishes'}</small>{name(active)} ↗</Link>
 </div><small style={{marginTop:16}}>{pl?'Zdjęcia poglądowe · część ilustracji wygenerowano z pomocą AI':'Illustrative images · includes AI-generated photography'}</small></>,
 chef:<div className="fe-duo">{img(art.chef||'/images/deepak-chef.webp','Deepak Kumar')}<div><small>{pl?'Szef kuchni · Deepak Kumar':'Head chef · Deepak Kumar'}</small>
 <h2>{pl?'Każde danie ma swoją historię.':'Behind every dish is a story.'}</h2>
 <p>{copy('bio',pl?'Najlepszy moment? Gdy na stół trafia gorący naan i każdy odrywa kawałek. Szef kuchni Deepak Kumar podaje do niego maślane curry i aromatyczne dania z tandooru. Postawcie je na środku stołu i spróbujcie wszystkiego po trochu.':'The best moment is when the first hot naan lands on the table and everyone reaches for a piece. Chef Deepak Kumar brings together smoky tandoori dishes and buttery curries made for sharing. Put them in the middle and try a little of everything.')}</p>
 {['philosophy','favourite','speciality','message'].map(k=>copy(k)&&<p key={k}>{copy(k)}</p>)}{art.signature&&<div style={{maxWidth:180}}>{img(art.signature,'Deepak Kumar')}</div>}{cfg.film&&<video controls playsInline preload="none" src={cfg.film}/>}<Link href="/our-story">{pl?'Nasza historia':'Our story'} →</Link></div></div>,
 gallery:<><header><h2>{pl?'Przy naszym stole':'At our table'}</h2>{reserve}</header><div className="fe-reel">{gallery.length?gallery.map(i=><figure key={i.id}>{img(i.src,pl?i.alt_pl:i.alt_en)}</figure>):['dining_ambience','chef_craft','garlic_naan'].map(f=><figure key={f}>{img('/images/'+f+'.webp')}</figure>)}</div><Link href="/gallery">{pl?'Galeria':'View gallery'} ↗</Link></>,
 cravings:<div className="fe-duo"><div><h2>{pl?'Na co masz ochotę?':'What are you craving today?'}</h2><div className="fe-tabs">{flavours.map((v,i)=><button key={v} onClick={()=>pick(i)} aria-pressed={craving===i}>{v}</button>)}</div></div>{list(items.filter(d=>cravingMatches(craving,d)))}</div>,
 delivery:<div className="fe-duo"><h2>{pl?'Indyjskie smaki pod Twoje drzwi.':'Your favourite Indian food, delivered.'}</h2><div><HomeQuote {...{pl,phone,city,minimum}}/></div></div>,
 events:<><h2>{pl?'Przyjęcia i spotkania':'Private events and celebrations'}</h2>
 <ul className="fe-services">{(pl?['Przyjęcia urodzinowe','Kolacje firmowe','Spotkania rodzinne','Catering weselny','Imprezy prywatne','Lunche biznesowe']:['Birthday celebrations','Corporate dinners','Family gatherings','Wedding catering','Private parties','Business lunches']).map(service=><li key={service}>{service}</li>)}</ul>
 <p>{copy('events',pl?'Podaj datę, rodzaj spotkania i liczbę gości. Pomożemy dobrać menu.':'Tell us your date, occasion and guest count. We’ll help you plan the menu.')}</p>
 <Link className="fe-btn" href="/contact">{pl?'Zapytaj o termin':'Enquire now'} →</Link></>,
 faq:<div className="fe-duo"><h2>{pl?'Częste pytania':'Before you visit'}</h2><div>{answers.map(([q,a],i)=><details key={q}><summary>{q}</summary><p>{copy('faq'+i,a)}</p></details>)}</div></div>,
 visit:<div className="fe-duo"><div><h2>{pl?'Odwiedź nas':'Visit us'}</h2><a href={maps}>{address} ↗</a><p><a href={'tel:'+phone.replace(/\s/g,'')}>{phone}</a>{hours.weeklyHours.length?' · '+hours.dineIn.hoursText:''}</p>
 <details><summary>{pl?'Godziny otwarcia':'Weekly opening hours'}</summary>{hours.weeklyHours.map(d=><p key={d.dayOfWeek}>{(pl?['Niedziela','Poniedziałek','Wtorek','Środa','Czwartek','Piątek','Sobota']:['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'])[d.dayOfWeek]} · {d.dineInHoursText}</p>)}</details><p>{copy('parking')}</p><div className="fe-links">{reserve}<Link href="/contact">{pl?'Kontakt':'Contact'} ↗</Link></div></div>
 <div>{art.exterior&&img(art.exterior,address)}{map?<MapView coordinates={coordinates} address={address} phone={phone} locale={lang}/>:<button className="fe-row" onClick={()=>load(true)}>{pl?'Pokaż mapę':'Load interactive map'} +</button>}</div></div>
 }
 return <div className="fe">{draft&&<strong>{pl?'Podgląd':'Draft preview'}</strong>}
 <FoodFilm {...{pl,city,art}} edition={cfg}/>
 <div id="discover" className="fe-info">
 <a href={cfg.hidden.includes('visit')?maps:'#visit'}><small>{pl?'Dzisiaj':'Today'}</small>{!hours.weeklyHours.length?(pl?'Sprawdź godziny':'Check hours'):hours.dineIn.isOpen?(pl?'Otwarte':'Open'):(pl?'Zamknięte':'Closed')}{hours.weeklyHours.length?' · '+hours.dineIn.hoursText:''}</a>
 <a href={cfg.hidden.includes('delivery')?'/'+lang+'/delivery':'#delivery'}><small>{pl?'Sprawdź adres':'Check address'}</small>{pl?'Dostawa':'Delivery'} {radius?'· '+radius+' km':''}</a>
 <a href={maps}><small>{pl?'Dojazd':'Directions'}</small>{city} ↗</a>
 <a ref={reviewRef} href={reviews?.link||reviewLink||maps}><small>Google Maps{reviews&&(' · '+reviews.rating.toLocaleString(lang,{minimumFractionDigits:1})+' ★')}</small>{pl?'Zobacz opinie':'Read reviews'}{reviews?.count?' ('+reviews.count.toLocaleString(lang)+')':''} ↗</a></div>
 {cfg.order.map(k=>!cfg.hidden.includes(k)&&content[k]&&<section className={'fe-block fe-'+k} id={k} key={k}>{content[k]}</section>)}</div>
}
