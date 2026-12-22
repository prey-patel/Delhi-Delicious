'use client';

import {useId,useState,type ReactNode} from 'react';
import {useLocale} from 'next-intl';

type Section={label:[string,string];content:ReactNode};

export default function WorkSections({sections}:{sections:Section[]}){
  const [active,setActive]=useState(0);
  const lang=useLocale()==='pl'?1:0;
  const id=useId();
  return <div className="work-sections">
    <nav className="folio-tabs" aria-label={lang?'Widoki':'Views'}>
      {sections.map(({label},i)=><button type="button" key={label[0]} aria-controls={id+i} aria-pressed={i===active} onClick={()=>setActive(i)}>{label[lang]}</button>)}
    </nav>
    {sections.map(({label,content},i)=><section id={id+i} hidden={i!==active} key={label[0]} aria-label={label[lang]}>{content}</section>)}
  </div>
}
