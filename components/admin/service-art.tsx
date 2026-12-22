import type {ReactNode} from 'react';

type Scene = 'orders'|'kitchen'|'delivery'|'bookings'|'reports'|'menu'|'people';

export function DelhiSkyline(){
  return <svg className="delhi-sky" viewBox="0 0 640 230" aria-hidden="true" fill="none">
    <circle cx="384" cy="142" r="115" fill="#ffb267"/>
    <path d="M22 131H590M74 151h554M156 167h459" stroke="#fff1d9" strokeWidth="2"/>
    <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M126 85q9-8 18 2 6-14 19-9M490 33q8-7 16 2 9-12 17-8M516 51q9-8 17 2 8-11 16-8M215 44q6-4 12 1 5-9 13-6"/>
      <path d="M6 203h628M38 211h358m24 0h187M117 220h222M76 190v-14h44v-19h32v24h64v-39h32v48h225v-55h24v45h40v-32h33v33h39v22" fill="#ffe1b9"/>
      {[180,466,554].map((x,i)=><g key={x} transform={'translate('+x+' 202) scale('+(i===0?1:.8)+')'}>
        <path fill="#fff1dc" d="M-23 0v-52h46V0M-29-52h58l-5-7h-48zM-22-59c-8-22 19-24 22-38 3 14 30 16 22 38ZM0-97v-11"/>
        <path d="M-14 0v-31q0-9 14-14 14 5 14 14V0M-9 0v-32M9 0v-32M-7-100H7"/>
      </g>)}
      <path d="M260 202v-10h12V92l-9-11h13V59h15V44h31q14-14 28 0h31v15h15v22h13l-9 11v100h12v10Z" fill="#ffebce"/>
      <path d="M265 81h142M272 92h128M276 59h120m-104-8h88m-123 141h157M260 202h154M285 191v-93h102v93M293 192v-87h86v87M281 65h109v10H281z"/>
      <path d="M312 202v-57a24 24 0 0 1 48 0v57" fill="#ffaf59"/>
      <path d="M305 192v-47a31 31 0 0 1 62 0v47M301 145h14m42 0h15"/>
      {[106,232,436,512,592].map(x=><g key={x} transform={'translate('+x+' 202)'}><path d="M-11-12c-21-19 10-53 20-29 19 13 9 35-5 33Z" fill="#f3bd82"/><path d="M0 0v-27m0 12-8-6m8 2 6-6"/></g>)}
    </g>
  </svg>
}

export function ServiceArt({scene}:{scene:Scene}){
  return <svg className="service-art" viewBox="0 0 240 162" fill="none" aria-hidden="true">
    <circle cx="122" cy="79" r="70" fill="currentColor" opacity=".075"/>
    <circle cx="122" cy="79" r="60" stroke="currentColor" strokeDasharray="1 6" opacity=".48"/>
    <g stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M35 135h170m-126 8h74m33-108v14m-7-7h14M49 66v10m-5-5h10"/>
      {scene==='orders'&&<>
        <path d="M78 56h78l12 77H67z" fill="#ffcb8f"/><path d="M156 56l-4 77m0 0 8-10 8 10M98 65V44a19 19 0 0 1 38 0v21"/>
        <path d="M88 55V31h50v24" fill="#fffbef"/><path d="M98 40h29m-29 7h15"/>
        <circle cx="113" cy="96" r="22" fill="#fff4e2"/><path d="M97 101h32m-29-4a13 13 0 0 1 26 0m-13-13v-4m-3 0h6"/>
      </>}
      {(scene==='kitchen'||scene==='menu')&&<>
        <path d="M61 86h118c-6 28-29 44-44 44h-30c-19 0-39-21-44-44Z" fill="#ffbf7c"/>
        <path d="M62 94H50a8 8 0 1 1 7-11l7 6m114 5h12a8 8 0 1 0-7-11l-7 6M81 105h78m-70 9h62"/>
        <g transform="rotate(-13 120 64)"><path d="M68 65q52-48 104 0Z" fill="#fff6e9"/><path d="M61 65h118m-60-24V32m-7 0h15"/></g>
        <path d="M111 78c8-6-4-7 2-12m19 10c6-7-3-7 3-13m18 13q6-5 1-10"/>
      </>}
      {scene==='delivery'&&<>
        {[83,166].map(x=><g key={x}><circle cx={x} cy="115" r="19" fill="#fff6ec"/><circle cx={x} cy="115" r="8" fill="#ffbc7e"/></g>)}
        <path d="M53 109q0-32 31-32h23l11 22h13l14-37h9l12 29q-17 1-24 22H53Z" fill="#ffbc7e"/>
        <rect x="57" y="46" width="46" height="31" rx="4" fill="#fff7ec"/>
        <path d="M56 59h47m-25 0v6h6v-6m50-12h11l21 67M35 89h12m-19 11h16m59-24h11"/>
        <path d="M144 50q6-11 16-8v14h-14Z" fill="#fff4e0"/>
      </>}
      {scene==='bookings'&&<>
        <rect x="68" y="41" width="106" height="88" rx="12" fill="#fff7ec"/><path d="M68 64h106M91 33v17m60-17v17M91 91l19 17 37-30"/>
      </>}
      {scene==='reports'&&<><path d="M74 133V97h19v36m15 0V80h19v53m15 0V58h19v75" fill="#ffbc7e"/><path d="M66 79l35-27 21 5 41-28m-16 0h16v16"/></>}
      {scene==='people'&&<><circle cx="120" cy="60" r="27" fill="#ffe1b8"/><path d="M65 132c6-58 105-58 110 0Z" fill="#ffbc7e"/></>}
    </g>
  </svg>
}

export function QuietState({scene,title,children}:{scene:Scene;title:string;children?:ReactNode}){
  return <div className="quiet-state"><ServiceArt scene={scene}/><h2>{title}</h2>{children}</div>
}
