import Image from 'next/image';
import {Link} from '@/i18n/routing';
import {ArrowRight,MapPin,Phone,Instagram,Facebook} from 'lucide-react';
import {getPublicOpeningHours} from '@/lib/public/opening-hours';
import {getPublicSystemSettings} from '@/lib/supabase/settings';
import {restaurant} from '@/config/restaurant';

export default async function ChefFeature({pl,full=false}:{pl:boolean;full?:boolean}){
 const [hours,cfg]=await Promise.all([getPublicOpeningHours(pl?'pl':'en'),getPublicSystemSettings()]);
 const address=cfg.restaurant_full_address||restaurant.address,phone=cfg.restaurant_phone||restaurant.phone;
 return <>
 {full&&<section className="origin">
 <Image priority unoptimized src="/images/delhi-table.avif" fill alt=""/>
 <div className="dd-wrap"><div className="label">Delhi Delicious &nbsp; / &nbsp; Ząbki</div>
 <h1>{pl?'Nasza historia':'Our story'}</h1>
 <p>{pl?'Zaczęło się od tęsknoty za smakami ulic Delhi. W Ząbkach stworzyliśmy miejsce, w którym można usiąść przy jednym stole i dzielić się nimi z bliskimi.':'It began with the flavours of Delhi’s busy streets. In Ząbki we wanted a place to sit together, pass dishes around and share those flavours with friends and family.'}</p></div></section>}
 <section className="dd-chef dd-wrap">
 <Image width={640} height={659} src="/images/deepak-chef.webp" alt="Deepak Kumar"/>
 <div><div className="dd-eyebrow">{pl?'Szef kuchni':'Head chef'}</div><h2>Deepak Kumar</h2>
 <p>{pl?'W kuchni Deepaka Kumara każde danie ma swój czas. Naan spędza krótką chwilę na rozgrzanej ścianie pieca tandoor. Na dal makhani z czarnej soczewicy, fasoli, masła i śmietanki trzeba poczekać kilka godzin.':'In Deepak Kumar’s kitchen, each dish has its own rhythm. Naan spends moments against the hot wall of the tandoor. Black lentils and beans simmer for hours with butter and cream for dal makhani.'}</p>
 {full&&<p>{pl?'Zamawiasz u nas po raz pierwszy? Spróbuj chicken makhani z czosnkowym naanem. Jeśli lubisz wyrazistą ostrość, wybierz vindaloo z chili i octem. O skład i alergeny zapytaj naszą obsługę przed zamówieniem.':'First visit? Try chicken makhani with garlic naan. If you like a sharper heat, choose vindaloo with chilli and vinegar. Ask our team about ingredients and allergens before ordering.'}</p>}
 <Link href={full?'/menu':'/our-story'} className="dd-btn">{full?(pl?'Poznaj menu':'Explore the menu'):(pl?'Nasza historia':'Our story')}<ArrowRight size={18}/></Link></div></section>
 <section className="tandoor">
 <Image src="/images/chef_craft.webp" fill sizes="100vw" alt="Tandoor"/>
 <div className="dd-wrap"><div className="label">{pl?'Z pieca tandoor':'From the tandoor'}</div>
 <h2>{pl?'Chrupiący brzeg.':'Crisp edges.'}<br/><em>{pl?'Miękki środek.':'A soft centre.'}</em></h2>
 <p>{pl?'Odrywaj kawałki ciepłego naanu i zanurzaj je w curry. Wybierz chlebek z masłem, czosnkiem albo świeżą kolendrą.':'Tear off a piece of warm naan and scoop up the curry. Choose butter, garlic or fresh coriander.'}</p>
 <Link href={{pathname:'/order',query:{category:'breads'}}}>{pl?'Wybierz chlebek':'Choose your bread'} <ArrowRight size={18}/></Link></div>
 </section>
 <section className="visit dd-wrap"><div><div className="dd-eyebrow">Delhi Delicious · Ząbki</div><h2>{pl?'Przy wspólnym stole':'Around our table'}</h2>
 <p>{pl?'Z tyłu restauracji czeka strefa dla rodzin z dziećmi. Spokojne czworonogi też są mile widziane. Dla grup od 8 osób prosimy o wcześniejszą rezerwację.':'There’s a family seating area at the back of the restaurant. Well-behaved pets are welcome too. Please book ahead for groups of eight or more.'}</p>
 <Link href="/reservations" className="dd-btn">{pl?'Zarezerwuj stolik':'Book a table'}<ArrowRight size={17}/></Link></div>
 <div className="visit-details">
 <a href={cfg.google_maps_link||'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(address)}><MapPin size={20}/>{address}</a>
 <a href={'tel:'+phone.replace(/\s/g,'')}><Phone size={19}/>{phone}</a>
 <details><summary>{pl?'Dzisiaj w restauracji':'Dining today'} · {hours.dineIn.hoursText}</summary>
 {hours.weeklyHours.map(d=><div key={d.dayOfWeek}>{(pl?['Niedziela','Poniedziałek','Wtorek','Środa','Czwartek','Piątek','Sobota']:['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'])[d.dayOfWeek%7]} · {d.dineInHoursText}</div>)}</details>
 <div><a href="https://instagram.com/pysznedelhi"><Instagram size={17}/> Instagram</a><a href="https://facebook.com/pysznedelhi"><Facebook size={17}/> Facebook</a></div>
 </div></section></>
}