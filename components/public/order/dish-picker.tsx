'use client';
import {memo,useMemo,useEffect,useRef,useState} from 'react';
import {Heart,Minus,Plus,X,Leaf,ShoppingBag,ArrowRight} from 'lucide-react';
import Image from 'next/image';
import type {MenuItem,BasketItem,Category} from './ordering-workflow-client';

type Props={
 pl:boolean;items:MenuItem[];categories:Category[];basket:BasketItem[];
 query:string;selected:string|null;filter:(id:string|null)=>void;
 add:(item:MenuItem)=>void;remove:(id:string)=>void;
 save:(item:MenuItem,qty:number,note:string)=>void;
 review:()=>void;total:number;phone:string;
};
export const DishPicker = memo(function DishPicker({pl,items,categories,basket,query,selected,filter,add,remove,save,review,total,phone}:Props){
 const [favorites,setFavorites]=useState<string[]>([]);
 const [active,setActive]=useState('');
 const [qty,setQty]=useState(1);
 const [note,setNote]=useState('');
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{try{const ids=JSON.parse(localStorage.getItem('dd-saved')||'[]');if(Array.isArray(ids))setFavorites(ids)}catch{}},[]);
 function favorite(id:string){
   const next=favorites.includes(id)?favorites.filter(i=>i!==id):[...favorites,id];
   setFavorites(next);try{localStorage.setItem('dd-saved',JSON.stringify(next))}catch{}
 }
 const dish=items.find(i=>i.id===active);
 const amount=(n:number)=>n.toFixed(2).replace('.',pl?',':'.')+' zł';
 const name=(i:MenuItem|Category)=>pl?i.name_pl:i.name_en;
 const byId=useMemo(()=>new Map(basket.map(b=>[b.menuItem.id,b] as const)),[basket]);
 const line=(i:MenuItem)=>byId.get(i.id);
 function open(i:MenuItem){
   setActive(i.id);setQty(line(i)?.quantity||1);setNote(line(i)?.customerNotes||'');
   dialog.current?.showModal()
 }
 const term=query.trim().toLowerCase();
 const found=useMemo(()=>!term?items:items.filter(i=>[i.name_en,i.name_pl,i.description_en,i.description_pl,i.name_en==='Chicken Makhani'?'butter chicken':''].join(' ').toLowerCase().includes(term)),[term,items]);
 const special=found.filter(i=>i.is_chef_special||i.is_popular);
 const saved=found.filter(i=>favorites.includes(i.id));
 const veg=found.filter(i=>i.is_vegetarian||i.is_vegan);
 const groups=categories.map(c=>({id:c.id,title:name(c),list:found.filter(i=>i.category_id===c.id)})).filter(c=>c.list.length);
 const options=[{id:'favorites',title:pl?'Ulubione':'Saved',list:saved},{id:'veg',title:pl?'Bez mięsa':'Meat-free',list:veg},{id:'featured',title:pl?'Polecane':'Featured',list:special},...groups];
 const shown=selected?options.filter(c=>c.id===selected):groups;
 function change(id:string|null,el:HTMLElement){
   filter(id);el.scrollIntoView({block:'nearest',inline:'center'});
   const y=document.getElementById('catalog-start')?.getBoundingClientRect().top;
   if(y!==undefined)window.scrollBy(0,y);
 }
 function controls(i:MenuItem){
   const n=line(i)?.quantity||0;
   return <div className="counter">{n>0&&<><button aria-label={(pl?'Odejmij ':'Remove ')+name(i)} onClick={()=>remove(i.id)}><Minus size={16}/></button><b key={n}>{n}</b></>}
   <button disabled={n===50} aria-label={(pl?'Dodaj ':'Add ')+name(i)} onClick={()=>add(i)}><Plus size={19}/></button></div>
 }
 function heart(i:MenuItem){
   return <button className="save-heart" aria-label={(pl?'Ulubione · ':'Save · ')+name(i)} aria-pressed={favorites.includes(i.id)} onClick={()=>favorite(i.id)}><Heart size={17} fill={favorites.includes(i.id)?'currentColor':'none'}/></button>
 }
 function card(i:MenuItem,hero=false){
   const desc=pl?i.description_pl:i.description_en;
   return <article className={hero?'signature':'meal'} key={i.id}>
    <button className="dish-open" aria-label={name(i)+' · '+amount(i.price)} onClick={()=>open(i)}>
    {i.signed_image_url&&<Image src={i.signed_image_url} alt="" width={400} height={260} sizes="(max-width:760px) 24vw, 120px" unoptimized={i.signed_image_url.endsWith('.avif')}/>}
    <span><strong>{name(i)}</strong>{!hero&&desc&&<small>{desc}</small>}
    {!hero&&(i.is_vegetarian||i.is_vegan)&&<small className="herb"><Leaf size={13}/> {i.is_vegan?'Vegan':'Vege'}</small>}
    <b>{amount(i.price)}</b></span></button>
    {heart(i)}{controls(i)}
   </article>
 }
 return <>
 <div className="cuisine-list">
 {[{id:null,title:pl?'Wszystkie':'All'},...options].map(({id,title})=><button key={id||'all'} aria-pressed={selected===id} onClick={e=>change(id,e.currentTarget)}>{id==='favorites'&&<Heart size={15}/>}{title}</button>)}
 </div>
 <div className="market">
 <div className="shelves">
 {!term&&!selected&&special.length>0&&<section><h2>{pl?'Polecamy na dziś':'Today’s picks'}</h2><div className="specials">{special.map(i=>card(i,true))}</div></section>}
 {!shown.some(g=>g.list.length>0)&&<div className="no-match" role="status">{selected==='favorites'?(pl?'Dotknij serca przy daniu, aby je tu zapisać.':'Tap a heart to save a dish here.'):(pl?'Brak pasujących dań.':'No matching dishes.')} <button onClick={()=>filter(null)}>{pl?'Pokaż menu':'Show menu'}</button></div>}
 {shown.map(g=><section key={g.id}><h2>{g.title} <small>{g.list.length}</small></h2>
 <div className="meals">{g.list.map(i=>card(i))}</div></section>)}
 </div>
 <aside className="order-rail"><h2><ShoppingBag size={22}/>{pl?'Twój koszyk':'Your basket'}</h2>
 {!basket.length?<p>{pl?'Dodaj wybrane dania przyciskiem + lub otwórz danie, żeby dodać uwagi.':'Tap + to add a dish or open a dish to add a note.'}</p>:<>
 <div className="rail-lines">{basket.map(({menuItem:i,customerNotes})=><div key={i.id}><button onClick={()=>open(i)}>{name(i)}<small>{customerNotes}</small></button>{controls(i)}</div>)}</div>
 <button className="dd-btn" onClick={review}>{pl?'Sprawdź koszyk':'Review basket'} · {amount(total)}<ArrowRight size={17}/></button></>}
 <p>{pl?'Alergie? Zapytaj o skład przed zamówieniem.':'Allergies? Ask before ordering.'} <a href={'tel:'+phone}>{phone}</a></p></aside>
 </div>
 <dialog ref={dialog} onClose={()=>setActive('')} onClick={e=>{if(e.target===dialog.current)dialog.current.close()}} aria-label={dish?name(dish):'Menu'} className="dish-sheet">
 {dish&&<div><button className="dismiss" aria-label={pl?'Zamknij':'Close'} onClick={()=>dialog.current?.close()}><X/></button>
 {dish.signed_image_url&&<Image src={dish.signed_image_url} width={600} height={320} sizes="(max-width:600px) 94vw, 560px" alt={name(dish)} unoptimized={dish.signed_image_url.endsWith('.avif')}/>}
 <div className="sheet-content"><h2>{name(dish)}</h2><p>{pl?dish.description_pl:dish.description_en}</p>
 <p>{dish.allergens?.length ? (pl?'Alergeny · ':'Allergens · ')+dish.allergens.join(', ') : (pl?'Brak potwierdzonej listy alergenów.':'Allergen details have not been verified.')}</p>
 <p>{pl?'W sprawie alergii zadzwoń przed zamówieniem.':'For allergies, call before ordering.'} <a href={'tel:'+phone}>{phone}</a></p>
 <label>{pl?'Uwagi dla kuchni':'Kitchen notes'}<textarea rows={2} maxLength={200} value={note} onChange={e=>setNote(e.target.value)} placeholder={pl?'Np. sos osobno':'E.g. sauce on the side'}/></label>
 </div><div className="sheet-end"><div className="counter"><button disabled={qty<=1} onClick={()=>setQty(qty-1)} aria-label="-"><Minus size={18}/></button><b>{qty}</b><button aria-label="+" disabled={qty>=50} onClick={()=>setQty(qty+1)}><Plus size={18}/></button></div>
 <button className="dd-btn" onClick={()=>{save(dish,qty,note);dialog.current?.close()}}>{line(dish)?(pl?'Zapisz':'Update'):(pl?'Dodaj':'Add')} · {amount(qty*dish.price)}</button></div>
 </div>}</dialog>
 </>
});
