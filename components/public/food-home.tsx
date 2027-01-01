'use client'
import {useEffect,useRef,useState,type ReactNode} from 'react'
import Image from 'next/image'
import dynamic from 'next/dynamic'
import {Link} from '@/i18n/routing'
import type {PublicMenuItem,PublicCategory} from '@/lib/supabase/menu'
import type {PublicGalleryImage} from '@/lib/supabase/gallery'
import type {OpeningHoursPayload} from '@/lib/public/opening-hours'
import type {PublicOfferCard} from '@/lib/public/promotions'
import {edition,cravingMatches,type Edition} from '@/lib/home-edition'
import {Promotions} from './promotions'
import FoodFilm from './food-film'
import HomeQuote from './home-quote'
import './food-home.css'
const MapView=dynamic(()=>import('./contact-map'),{ssr:false})
type Props={pl:boolean;config:Edition;items:PublicMenuItem[];categories:PublicCategory[];images:PublicGalleryImage[];initialOffers?:PublicOfferCard[];hours:OpeningHoursPayload;city:string;address:string;phone:string;maps:string;minimum:number;radius:number|null;coordinates?:{status:string;latitude:number|null;longitude:number|null};reviewLink:string}
export default function FoodHome({pl,config,items,categories,images,initialOffers,hours,city,address,phone,maps,minimum,radius,reviewLink,coordinates}:Props){
 const [draft,setDraft]=useState<Edition>(),[craving,pick]=useState(-1),[dish,focus]=useState(0)
 useEffect(()=>{if(location.hash==='#home-preview'){try{const raw=sessionStorage.getItem('home-preview');if(raw)setDraft(edition(JSON.parse(raw)))}catch{}}},[])
 const reviewRef=useRef<HTMLAnchorElement>(null)
 const [reviews,setReviews]=useState<{rating:number,count:number|null,link:string|null;stories?:{author:string;url:string;text:string;uri:string}[]}|null>(null)
 useEffect(()=>{
   const el=reviewRef.current
   if(!el)return
   const controller=new AbortController()
   const loadRating=()=>fetch('/api/home-rating?lang='+(pl?'pl':'en'),{signal:controller.signal,cache:'no-store'})
     .then(r=>r.status===200?r.json():null).then(data=>{if(data)setReviews(data)}).catch(()=>{})
   if(typeof IntersectionObserver==='undefined'){void loadRating();return ()=>controller.abort()}
   const observer=new IntersectionObserver(entries=>{
     if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();void loadRating()}
   },{rootMargin:'160px'})
   observer.observe(el)
   return ()=>{observer.disconnect();controller.abort()}
 },[pl])
 const cfg=draft||config,lang=pl?'pl':'en',copy=(key:string,fallback='')=>cfg.text[key]?.[lang]||fallback
 const art=Object.fromEntries(Object.entries(cfg.art).map(([k,id])=>[k,images.find(i=>i.id===id)?.src||'']))
 const gallery=cfg.gallery.length?cfg.gallery.flatMap(id=>images.filter(i=>i.id===id)):images.slice(0,5)
 const galleryCards=gallery.length
  ? gallery.map(i=>{
      const rawAlt=(pl?i.alt_pl:i.alt_en)||''
      const cleanAlt=/^file\s+[0-9a-f]{8,}/i.test(rawAlt.trim())?'':rawAlt.trim()
      return {id:i.id,src:i.src,alt:cleanAlt||(pl?'Delhi Delicious — wnętrze i potrawy':'Delhi Delicious — interior and dishes')}
    })
  : [
      {id:'delhi-table',src:'/images/delhi-table.avif',alt:pl?'Przy naszym stole':'At our table'},
      {id:'dining_ambience',src:'/images/dining_ambience.webp',alt:pl?'Wnętrze restauracji':'Restaurant interior'},
      {id:'chef_craft',src:'/images/chef_craft.webp',alt:pl?'Przy piecu tandoor':'At the clay tandoor'},
      {id:'garlic_naan',src:'/images/garlic_naan.webp',alt:pl?'Świeży naan z czosnkiem':'Fresh garlic naan'},
      {id:'mixed-sizzler',src:'/images/mixed-sizzler.avif',alt:pl?'Skwierczący półmisek z tandooru':'Mixed tandoori sizzler'},
    ]
 const galleryLead=galleryCards.slice(0,5)
 const galleryExtra=galleryCards.slice(5)
 const name=(i:PublicMenuItem|PublicCategory)=>pl?i.name_pl:i.name_en
 const price=(i:PublicMenuItem)=>Number(i.price).toLocaleString(pl?'pl-PL':'en-GB',{style:'currency',currency:'PLN'})
 const img=(src:string,alt='',sizes='(max-width:760px) 90vw, 42vw')=><Image src={src} alt={alt} width={920} height={860} sizes={sizes} unoptimized={src.endsWith('.avif')}/>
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
 const list=(a:PublicMenuItem[])=>a.length?<div className="fe-list">{a.slice(0,6).map(i=><Link key={i.id} href={{pathname:'/order',query:{dish:i.id}}}><b>{name(i)}</b><span>{price(i)} ↗</span></Link>)}</div>:<Link className="fe-link-light" href="/menu">{pl?'Sprawdź aktualne menu':'Browse the current menu'} →</Link>
 const flavours=pl?['Pikantne','Kremowe','Wegetariańskie','Ryż i biryani','Z grilla','Do podziału']:['Spicy','Rich & creamy','Vegetarian','Rice & biryani','Smoky & grilled','For sharing']
 const more=<Link className="fe-pill-link" href="/menu">{pl?'Całe menu':'Full menu'} ↗</Link>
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
 const eventCards=pl?[
  ['Przyjęcia urodzinowe','Świąteczne uczty przy wspólnym stole z menu dobranym do gości.'],
  ['Kolacje firmowe','Spokojna przestrzeń, pełne menu i profesjonalna obsługa.'],
  ['Spotkania rodzinne','Łagodne curry dla najmłodszych i sycące półmiski do dzielenia.'],
  ['Catering weselny','Autentyczne bufety indyjskie i serwis ciepłych dań na uroczystości.'],
  ['Imprezy prywatne','Elastyczne pakiety na jubileusze, chrzciny i wieczory specjalne.'],
  ['Lunche biznesowe','Szybkie, wyraziste dania na spotkania i zestawy biurowe.']
 ]:[
  ['Birthday celebrations','Festive shared feasts curated around your table and tastes.'],
  ['Corporate dinners','Warm atmosphere, attentive service and group-friendly courses.'],
  ['Family gatherings','Gentle, kid-friendly dishes alongside classic sharing platters.'],
  ['Wedding catering','Authentic multi-course Indian spreads prepared for milestone days.'],
  ['Private parties','Tailored dining and buffet options for anniversaries and evenings.'],
  ['Business lunches','Crisp service and aromatic plates suited for midday meetings.']
 ]
 const heroChips=hero?Array.from(new Set([hero.is_vegan?(pl?'Wegańskie':'Vegan'):hero.is_vegetarian?(pl?'Wegetariańskie':'Vegetarian'):'',hero.is_gluten_free?(pl?'Bezglutenowe':'Gluten-free'):'',hero.spiciness>0?String.fromCodePoint(0x1f336).repeat(Math.min(hero.spiciness,3)):'',...(hero.allergens||[])].map(v=>v.trim()).filter(Boolean))):[]
 const chefNotes=[
  {k:'philosophy',label:pl?'Filozofia kuchni':'Kitchen philosophy'},
  {k:'favourite',label:pl?'Ulubione danie':'Chef’s favourite'},
  {k:'speciality',label:pl?'Specjalność pieca':'House speciality'},
  {k:'message',label:pl?'Słowo do gości':'Note from the chef'},
 ].map(n=>({...n,text:copy(n.k)})).filter(n=>n.text)
 const deliveryZones=[city,'Marki','Zielonka','Targówek','Rembertów']
 const heroCat=hero?categories.find(c=>c.id===hero.category_id):undefined
 const content:Record<typeof cfg.order[number],ReactNode>={
 signature:hero&&<div className="fe-duo"><div className="fe-stage" key={hero.id}>{img(dishPhoto(hero),name(hero),'(max-width:760px) 92vw, 480px')}<div className="fe-stage-cap"><small>{(heroCat?name(heroCat):'')||(pl?'Polecane':'Chef pick')}</small><span>{price(hero)}</span></div></div>
 <div className="fe-tasting"><small>{pl?'Wybór szefa kuchni':'Chef’s selection'}</small><h2>{pl?'Nasze specjalności':'Signature dishes'}</h2>
 <div className="fe-rows">{featured.map((d,i)=><button type="button" className="fe-row" key={d.id} aria-pressed={hero.id===d.id} onClick={()=>focus(i)} onMouseEnter={()=>focus(i)} onFocus={()=>focus(i)}><span>{name(d)}</span><span className="fe-row-meta">{price(d)}<i aria-hidden="true">{hero.id===d.id?'✦':'↗'}</i></span></button>)}</div>
 <div className="fe-dish-card">
  {(pl?hero.description_pl:hero.description_en)&&<p aria-live="polite">{pl?hero.description_pl:hero.description_en}</p>}
  {heroChips.length>0&&<div className="fe-chips" key={hero.id} translate="no">{heroChips.map(c=><span key={c}>{c}</span>)}</div>}
  <Link className="fe-btn fe-btn-gold" href={{pathname:'/order',query:{dish:hero.id}}}>{pl?'Wybierz danie':'Choose dish'} ↗</Link>
 </div></div></div>,
 story:<div className="fe-duo"><div className="fe-story-copy"><small>{pl?'Nasza historia':'Our story'} · <span translate="no">{city}</span></small>
 <h2>{copy('storyTitle',pl?'Przy jednym stole':'A table in Ząbki')}</h2>
 <p className="fe-lead">{copy('storyBody',pl?'W Delhi Delicious najpierw słychać stuk talerzy, a chwilę później czuć zapach chleba z tandooru. Tu, w Ząbkach, spotykamy się przy indyjskim stole. Przysuń krzesło, podaj dalej miskę ryżu i zostań na dłużej.':'At Delhi Delicious, the first thing you notice might be the scent of bread coming out of the tandoor. Here in Ząbki, we bring the Indian tradition of sharing a meal to the neighbourhood. Pull up a chair, pass the rice and stay a little longer.')}</p>
 <div className="fe-pillars"><div><b>480°C</b><span>{pl?'Piec tandoor':'Clay tandoor'}</span></div><div><b>8h+</b><span>{pl?'Wolno duszone sosy':'Slow-simmered curries'}</span></div><div><b>100%</b><span>{pl?'Świeżo mielone przyprawy':'Fresh whole spices'}</span></div></div>
 <Link className="fe-link-arrow" href="/our-story">{pl?'Poznaj nas':'Meet the team'} →</Link></div><div className="fe-media-card">{img(art.story||'/images/dining_ambience.webp',pl?'Wnętrze restauracji':'Restaurant dining room','(max-width:760px) 92vw, 540px')}</div></div>,
 reviews:<div className="fe-reviews-wrap"><small>Google Maps</small><h2>{pl?'Głosy naszych gości':'Customer stories'}</h2>
 {reviews&&<p className="fe-rating-pill" translate="no"><strong>{reviews.rating.toLocaleString(lang,{minimumFractionDigits:1})} ★</strong>{reviews.count?<span>· {reviews.count.toLocaleString(lang)} {pl?'opinii':'reviews'}</span>:null}</p>}
 {reviews?.stories?.length?<div className="fe-stories">{reviews.stories.map(r=><blockquote key={r.uri||r.author}><div className="fe-stars" aria-hidden="true">★★★★★</div><p>“{r.text}”</p><cite><a href={r.url||r.uri||reviewLink} target="_blank" rel="noopener noreferrer">{r.author} ↗</a></cite></blockquote>)}</div>
 :<p className="fe-reviews-sub">{pl?'Sprawdź autentyczne oceny naszych gości z Ząbek i okolic bezpośrednio w Mapach Google.':'Read verified dining and delivery impressions from guests in Ząbki and Warsaw on Google Maps.'}</p>}
 <a className="fe-btn" href={reviews?.link||reviewLink||maps} target="_blank" rel="noopener noreferrer">{pl?'Przeczytaj opinie w Google Maps':'Read reviews on Google Maps'} ↗</a></div>,
 menu:active&&<><header className="fe-menu-head"><div><small>{pl?'Kuchnia i karta dań':'The kitchen menu'}</small><h2>{pl?'Poznaj menu':'Explore our menu'}</h2></div>{more}</header>
 <div className="fe-moodbar" role="region" aria-label={pl?'Na co masz ochotę?':'What are you craving today?'}>
  <span className="fe-mood-label">{pl?'Na co masz ochotę?':'What are you craving today?'}</span>
  <div className="fe-tabs">{flavours.map((v,i)=><button type="button" key={v} onClick={()=>pick(craving===i?-1:i)} aria-pressed={craving===i}>{v}</button>)}</div>
  {craving>=0&&list(items.filter(d=>cravingMatches(craving,d)))}
 </div>
 <div className="fe-cinema">
 <div className="fe-screen" key={active.id}>{img(cover(active),name(active),'(max-width:760px) 100vw, 78vw')}</div>
 <div className="fe-index">{choices.map(c=><button type="button" key={c.id} aria-pressed={active.id===c.id} onMouseEnter={()=>showCategory(c.id)} onFocus={()=>showCategory(c.id)} onClick={()=>showCategory(c.id)}>{name(c)} <em>{items.filter(i=>i.category_id===c.id).length}</em></button>)}</div>
 <Link className="fe-open" href={{pathname:'/order',query:{category:active.slug}}}><small>{pl?'Zobacz dania':'View dishes'} · {items.filter(i=>i.category_id===active.id).length}</small>{name(active)} ↗</Link>
 </div><small className="fe-footnote">{pl?'Zdjęcia poglądowe · część ilustracji wygenerowano z pomocą AI':'Illustrative images · includes AI-generated photography'}</small></>,
 chef:<div className="fe-duo"><div className="fe-portrait">{img(art.chef||'/images/deepak-chef.webp','Deepak Kumar','(max-width:760px) 92vw, 480px')}</div><div className="fe-chef-copy"><small>{pl?'Szef kuchni · Deepak Kumar':'Head chef · Deepak Kumar'}</small>
 <h2>{pl?'Każde danie ma swoją historię.':'Behind every dish is a story.'}</h2>
 <p>{copy('bio',pl?'Najlepszy moment? Gdy na stół trafia gorący naan i każdy odrywa kawałek. Szef kuchni Deepak Kumar podaje do niego maślane curry i aromatyczne dania z tandooru. Postawcie je na środku stołu i spróbujcie wszystkiego po trochu.':'The best moment is when the first hot naan lands on the table and everyone reaches for a piece. Chef Deepak Kumar brings together smoky tandoori dishes and buttery curries made for sharing. Put them in the middle and try a little of everything.')}</p>
 {chefNotes.length>0&&<div className="fe-notes">{chefNotes.map(n=><div key={n.k}><small>{n.label}</small><p>{n.text}</p></div>)}</div>}
 {art.signature&&<div className="fe-signature-img">{img(art.signature,'Deepak Kumar','180px')}</div>}
 {cfg.film&&<div className="fe-video-wrap"><video controls playsInline preload="none" src={cfg.film}/></div>}
 <Link className="fe-link-arrow" href="/our-story">{pl?'Nasza historia':'Our story'} →</Link></div></div>,
 gallery:<><header className="fe-gallery-head"><div><small>{pl?'Wnętrze i potrawy':'Interior and dishes'}</small><h2>{pl?'Przy naszym stole':'At our table'}</h2></div><div className="fe-gallery-actions"><Link className="fe-link-arrow" href="/gallery">{pl?'Cała galeria':'Full gallery'} ↗</Link>{reserve}</div></header><div className="fe-mosaic" data-count={galleryLead.length}>{galleryLead.map((g,idx)=><figure key={g.id} className={idx===0?'fe-tile fe-tile-lead':'fe-tile'}><Link href="/gallery" aria-label={g.alt}>{img(g.src,g.alt,idx===0?'(max-width:760px) 92vw, 50vw':'(max-width:760px) 46vw, 25vw')}</Link></figure>)}</div>{galleryExtra.length>0&&<div className="fe-mosaic-extra">{galleryExtra.map(g=><figure key={g.id} className="fe-tile"><Link href="/gallery" aria-label={g.alt}>{img(g.src,g.alt,'(max-width:760px) 46vw, 24vw')}</Link></figure>)}</div>}</>,
 delivery:<div className="fe-duo"><div className="fe-delivery-intro"><small>{pl?'Zamów bezpośrednio · bez prowizji portali':'Order direct · zero middleman markups'}</small><h2>{pl?'Dostawa czy odbiór?':'Delivery or takeaway?'}</h2>
 <p>{pl?`Dowozimy gorące dania do ${radius||20} km od Ząbek albo przygotujemy zamówienie do szybkiego odbioru przy ul. Sikorskiego 33/48.`:`Hot delivery up to ${radius||20} km from Ząbki, or fresh pickup ready right on ul. Sikorskiego 33/48.`}</p>
 <div className="fe-zones">{deliveryZones.map(z=><span key={z} translate="no">{z}</span>)}</div>
 <div className="fe-links"><Link className="fe-btn" href="/order?mode=takeaway">{pl?'Zamów na wynos':'Order for pickup'} →</Link><Link className="fe-link-arrow" href="/delivery">{pl?'Strefy i ceny':'Areas and fees'} ↗</Link></div></div><div className="fe-quote-box"><HomeQuote {...{pl,phone,city,minimum}}/></div></div>,
 events:<><div className="fe-events-head"><div><small>{pl?'Gościnność i okazje':'Hospitality & occasions'}</small><h2>{pl?'Przyjęcia i spotkania':'Private events and celebrations'}</h2><p>{copy('events',pl?'Podaj datę, rodzaj spotkania i liczbę gości. Pomożemy dobrać menu.':'Tell us your date, occasion and guest count. We’ll help you plan the menu.')}</p></div><Link className="fe-btn" href="/contact">{pl?'Zapytaj o termin':'Enquire now'} →</Link></div>
 <ul className="fe-services">{eventCards.map(([title,desc])=><li key={title}><strong>{title}</strong><span>{desc}</span></li>)}</ul></>,
 faq:<div className="fe-duo"><div className="fe-faq-intro"><small>{pl?'Praktyczne informacje':'Helpful guide'}</small><h2>{pl?'Częste pytania':'Before you visit'}</h2><p>{pl?'Odpowiedzi na najczęstsze pytania o składniki, ostrość, alergeny i dowóz.':'Quick answers on dietary options, spice heat, allergens and delivery.'}</p></div><div className="fe-faq-list">{answers.map(([q,a],i)=><details key={q}><summary>{q}</summary><p>{copy('faq'+i,a)}</p></details>)}</div></div>,
 visit:<div className="fe-duo"><div className="fe-visit-card"><small>{pl?'Zapraszamy do restauracji':'Restaurant location'}</small><h2>{pl?'Odwiedź nas':'Visit us'}</h2><a className="fe-visit-addr" href={maps} target="_blank" rel="noopener noreferrer">{address} ↗</a><p className="fe-visit-tel"><a href={'tel:'+phone.replace(/\s/g,'')}>{phone}</a>{hours.weeklyHours.length?' · '+hours.dineIn.hoursText:''}</p>
 <details><summary>{pl?'Godziny otwarcia':'Weekly opening hours'}</summary><div className="fe-hours-rows">{hours.weeklyHours.map(d=><p key={d.dayOfWeek}>{(pl?['Niedziela','Poniedziałek','Wtorek','Środa','Czwartek','Piątek','Sobota']:['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'])[d.dayOfWeek]} · {d.dineInHoursText}</p>)}</div></details>{copy('parking')&&<p className="fe-parking">{copy('parking')}</p>}<div className="fe-links">{reserve}<Link className="fe-link-arrow" href="/contact">{pl?'Kontakt':'Contact'} ↗</Link></div></div>
 <div className="fe-visit-media">{art.exterior&&<div className="fe-media-card">{img(art.exterior,address,'(max-width:760px) 92vw, 540px')}</div>}<div className="fe-map-shell"><MapView coordinates={coordinates} address={address} phone={phone} locale={lang}/></div></div></div>
 }
 return <div className="fe">{draft&&<strong className="fe-draft-pill">{pl?'Podgląd':'Draft preview'}</strong>}
 <FoodFilm {...{pl,city,art}} edition={cfg}/>
 <div className="fe-info-wrap"><div id="discover" className="fe-info">
 <a href={cfg.hidden.includes('visit')?maps:'#visit'}><small>{pl?'Dzisiaj':'Today'}</small><b><i className={hours.dineIn.isOpen?'fe-dot-open':'fe-dot-closed'} aria-hidden="true"/>{!hours.weeklyHours.length?(pl?'Sprawdź godziny':'Check hours'):hours.dineIn.isOpen?(pl?'Otwarte':'Open'):(pl?'Zamknięte':'Closed')}</b><span>{hours.weeklyHours.length?hours.dineIn.hoursText:''}</span></a>
 <a href={cfg.hidden.includes('delivery')?'/'+lang+'/delivery':'#delivery'}><small>{pl?'Sprawdź adres':'Check address'}</small><b>{pl?'Dostawa':'Delivery'} {radius?'· '+radius+' km':''}</b><span>{minimum>0?(pl?'Min. ':'Min. ')+minimum+' zł':city}</span></a>
 <a href={maps} target="_blank" rel="noopener noreferrer"><small>{pl?'Dojazd':'Directions'}</small><b>{city} ↗</b><span>ul. Sikorskiego 33/48</span></a>
 <a ref={reviewRef} href={reviews?.link||reviewLink||maps} target="_blank" rel="noopener noreferrer"><small>Google Maps</small><b>{reviews?(reviews.rating.toLocaleString(lang,{minimumFractionDigits:1})+' ★ '):''}{pl?'Zobacz opinie':'Read reviews'}</b><span>{reviews?.count?reviews.count.toLocaleString(lang)+(pl?' opinii':' reviews'):(pl?'Sprawdź oceny':'See rating')} ↗</span></a></div></div>
 <Promotions pl={pl} initialOffers={initialOffers}/>
 {cfg.order.map(k=>!cfg.hidden.includes(k)&&content[k]&&<section className={'fe-block fe-'+k} id={k} key={k}>{content[k]}</section>)}</div>
}
