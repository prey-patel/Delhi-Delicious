'use client'
import {useEffect,useMemo,useState} from 'react'
import {SlidersHorizontal, RotateCcw, Plus} from 'lucide-react'
import type {MenuItem,BasketItem} from './ordering-workflow-client'
import {empty,parseLines,type Filters,type Past,type Line} from '@/lib/orders/shopping'

type SetFilters=(next:Filters)=>void
export function FoodFilters({items,pl,value:f,change,count}:{items:MenuItem[];pl:boolean;value:Filters;change:SetFilters;count:number}){
  const allergens=useMemo(()=>Array.from(new Set(items.flatMap(i=>i.allergens||[]).map(a=>a.trim().toLowerCase()).filter(Boolean))).sort(),[items])
  const levels=useMemo(()=>Array.from(new Set(items.map(i=>i.spiciness))).sort(),[items])
  const active=f.exclude.length+[f.gf,f.veg,f.vegan,f.spice,f.max].filter(Boolean).length
  return <details className="shop-tools">
    <summary><SlidersHorizontal size={17}/>{pl?'Filtry':'Food filters'}{active>0 && ' ('+active+')'}<small>{count} {pl?'dań':'dishes'}</small></summary>
    <div className="shop-options">
      {([['veg',pl?'Wegetariańskie':'Vegetarian'],['vegan',pl?'Wegańskie':'Vegan'],['gf',pl?'Bez glutenu':'Gluten-free']] as const).map(([key,title])=>
        <button key={key} type="button" aria-pressed={f[key]} onClick={()=>change({...f,[key]:!f[key]})}>{title}</button>)}
      <select aria-label={pl?'Cena':'Price'} value={f.max} onChange={e=>change({...f,max:e.target.value})}>
        <option value="">{pl?'Każda cena':'Any price'}</option>
        {[20,30,40,50].map(n=><option key={n} value={n}>{pl?'Do ':'Up to '}{n} zł</option>)}
      </select>
      <select aria-label={pl?'Ostrość':'Spice level'} disabled={levels.length<2} value={f.spice} onChange={e=>change({...f,spice:e.target.value})}>
        <option value="">{levels.length<2?(pl?'Ostrość niedostępna':'Spice level unavailable'):(pl?'Ostrość':'Spice level')}</option>
        {levels.map(n=><option key={n} value={n}>{pl?'Poziom ':'Level '}{n}</option>)}
      </select>
      {!!active && <button type="button" onClick={()=>change(empty)}>{pl?'Wyczyść':'Reset'}</button>}
    </div>
    {!allergens.length&&<p>{pl?'Brak danych o alergenach.':'Allergen details unavailable.'}</p>}
    {!!allergens.length && <fieldset><legend>{pl?'Wyklucz alergeny i dania bez informacji':'Exclude allergens and dishes with missing labels'}</legend>
      <div className="shop-options">{allergens.map(a=><button type="button" key={a} aria-pressed={f.exclude.includes(a)}
        onClick={()=>change({...f,exclude:f.exclude.includes(a)?f.exclude.filter(x=>x!==a):[...f.exclude,a]})}>{a}</button>)}</div></fieldset>}
    <p>{pl?'Filtry bazują na oznaczeniach menu. W przypadku alergii potwierdź skład z obsługą.':'Filters use menu labels. If you have an allergy, confirm ingredients with staff.'}</p>
  </details>
}

export const historyKey='dd-orders-v1'
export function readHistory():Past[]{
  try {
    const data=JSON.parse(localStorage.getItem(historyKey)||'[]')
    if(!Array.isArray(data))return []
    return data.slice(0,5).map(x=>({time:x?.time,lines:parseLines(x?.lines)}))
      .filter(x=>Number.isSafeInteger(x.time)&&x.time>0&&x.time<=Date.now()&&x.lines.length)
  } catch {return []}
}

export function RepeatOrders({pl,items,basket,restore}:{pl:boolean;items:MenuItem[];basket:BasketItem[];restore:(lines:Line[])=>void}){
  const [past,setPast]=useState<Past[]>([])
  const [shared,setShared]=useState<Line[]>([])
  useEffect(()=>{
    setPast(readHistory())
    function checkLink(){
      if(!location.hash.startsWith('#repeat='))return
      try{
        const rows=parseLines(JSON.parse(decodeURIComponent(location.hash.slice(8))))
        if(rows.length)setShared(rows)
      }catch{}
    }
    checkLink()
    window.addEventListener('hashchange',checkLink)
    return ()=>window.removeEventListener('hashchange',checkLink)
  },[])
  function save(list:Past[]){
    setPast(list)
    try{localStorage.setItem(historyKey,JSON.stringify(list))}catch{}
  }
  function dismiss(){
    setShared([])
    if(location.hash.startsWith('#repeat='))history.replaceState(history.state,'',location.pathname+location.search)
  }
  if(!past.length&&!shared.length)return null
  return <details className="shop-tools" open={shared.length>0 || undefined}>
    <summary><RotateCcw size={17}/>{pl?'Zamów ponownie':'Order again'}<small>{shared.length?(pl?'Z wiadomości':'From email'):(pl?'Na tym urządzeniu':'On this device')}</small></summary>
    <p>{pl?'Aktualne ceny. Dodamy dania do koszyka bez poprzednich uwag. Limit 50 szt. na danie.':'Current prices. Items will be added to your basket without previous notes. Limit 50 per dish.'}</p>
    {(shared.length?[{time:0,lines:shared},...past]:past).map(({time,lines})=>{
      const available=lines.filter(l=>items.some(i=>i.id===l.id && i.is_available))
      return <section className="repeat-ticket" key={time}>
        <strong>{time?new Date(time).toLocaleString(pl?'pl-PL':'en-GB',{dateStyle:'medium',timeStyle:'short'}):(pl?'Zamówienie z e-maila':'Order from email')}</strong>
        {lines.map(l=>{
          const i=items.find(i=>i.id===l.id && i.is_available)
          return i?<button className="repeat-row" key={l.id} onClick={()=>restore([l])} disabled={basket.some(b=>b.menuItem.id===l.id&&b.quantity>=50)}>
            <span>{l.qty} × {pl?i.name_pl:i.name_en} {l.price!==i.price && <small>{pl?'Nowa cena':'Price changed'}</small>}</span>
            <b>{(i.price*l.qty).toFixed(2)} zł</b><Plus size={16}/></button>:<p key={l.id}>{l.qty} × {pl?'Danie niedostępne':'Dish unavailable'}</p>
        })}
        <div className="shop-options">
          <button type="button" aria-pressed="true" disabled={!available.length} onClick={()=>{restore(available);if(!time)dismiss()}}>{pl?'Dodaj dostępne dania':'Add available dishes'}</button>
          <button type="button" onClick={()=>time?save(past.filter(x=>x.time!==time)):dismiss()}>{pl?'Usuń':'Remove'}</button>
        </div>
      </section>
    })}
    {past.length>1&&<button className="underline" onClick={()=>save([])}>{pl?'Wyczyść historię':'Clear history'}</button>}
  </details>
}
