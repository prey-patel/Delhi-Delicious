const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),ts=require('typescript'),React=require('react')
const {renderToStaticMarkup}=require('react-dom/server')
function load(path,extra={}){
 const mod={}
 const js=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText
 Function('exports','require',js)(mod,id=>extra[id]||require(id))
 return mod
}
const home=load('lib/home-edition.ts')
test('home defaults and content boundaries',()=>{
 const initial=home.edition(null)
 assert.deepEqual(initial.hidden,[])
 assert.equal(home.editionSchema.safeParse({film:'javascript:alert(1)'}).success,false)
 assert.equal(home.editionSchema.safeParse({order:Array(10).fill('menu')}).success,false)
 assert.equal(home.editionSchema.safeParse({text:{bio:{en:'x'.repeat(801),pl:''}}}).success,false)
 assert.equal(home.scenes[2][4],'deepak-chef')
})
test('menu-driven discovery and regional overrides',()=>{
 const d={id:'a',name_en:'Chicken Biryani'}
 assert.deepEqual(home.regionMatches(2,[d],home.edition({})),['a'])
 assert.deepEqual(home.regionMatches(2,[d],home.edition({regions:{Hyderabad:['b']}})),[])
 assert.equal(home.cravingMatches(3,d),true)
 assert.equal(home.cravingMatches(2,d),false)
 assert.equal(home.cravingMatches(2,{...d,is_vegan:true}),true)
})
function render(pl=false,raw={}){
 const deps={'./promotions':{Promotions:()=>null},'@/lib/home-edition':home,'next/image':{default:({src,alt,style})=>React.createElement('img',{src,alt,style})},'@/i18n/routing':{Link:({href,children,...rest})=>React.createElement('a',{...rest,href:typeof href==='string'?href:href.pathname},children)},'next/dynamic':{default:()=>()=>null},'./food-home.css':{}}
 deps['./spice-stage']=load('components/public/spice-stage.ts')
 deps['./food-film']=load('components/public/food-film.tsx',deps)
 deps['./home-quote']=load('components/public/home-quote.tsx',{...deps,'./order/street-input':{StreetInput:()=>null}})
 const Page=load('components/public/food-home.tsx',deps).default
 const items=['Chicken Makhani','Chicken Biryani','Dal Makhani','Garlic Naan'].map((name,i)=>({name_en:name,name_pl:name,id:String(i),category_id:'one',price:39,signed_image_url:'/images/'+['butter_chicken','chicken_biryani','dal_makhani','garlic_naan'][i]+'.webp'}))
 return renderToStaticMarkup(React.createElement(Page,{pl,config:home.edition(raw),items,images:[],categories:[{name_pl:'Menu',name_en:'Menu',id:'one',slug:'menu'}],hours:{weeklyHours:[],dineIn:{hoursText:'12–22',isOpen:true}},address:'Street',phone:'123',maps:'https://maps.google.com',city:'Ząbki',radius:20,minimum:0}))
}
test('both locales render, events enabled and no invented ratings',()=>{
 const html=render()
 assert.match(html,/Delhi Delicious/)
 assert.match(html,/Chicken Makhani/)
 for(const service of ['Birthday celebrations','Corporate dinners','Family gatherings','Wedding catering','Private parties','Business lunches'])assert.ok(html.includes(service))
 assert.match(html,/Google Maps<\/small>/)
 assert.match(render(true),/Catering weselny/)
 assert.doesNotMatch(render(false,{hidden:['events']}),/Private events and celebrations/)
 assert.match(render(true),/Indyjskie smaki/)
 assert.match(render(false,{hidden:[]}),/Private events and celebrations/)
 assert.doesNotMatch(render(false,{hidden:['signature']}),/Signature dishes/)
})
module.exports={render}

test('homepage uses a dish cover, unnumbered selectors and a photo menu',()=>{
 const html=render()
 assert.equal(home.scenes[0][4],'chicken_biryani')
 assert.match(html,/fe-cinema/)
 assert.match(html,/class="fe-row"[^>]*><span>Chicken Makhani<\/span>/)
 assert.doesNotMatch(html,/fe-india|fe-grid|>01<|>01\s+Chicken/)
 const css=fs.readFileSync('components/public/food-home.css','utf8')
 assert.match(css,/\.fe-frame\{position:sticky/)
 assert.doesNotMatch(css,/\.fe-frame\{position:relative|\.fe-film\{height:auto/)
})
test('scrolling a short viewport advances and reverses the hero with either motion setting',t=>{
 for(const reduced of [true,false]){
   let top=0,paint,step=0,cleanup
   const el={style:{setProperty(){}},getBoundingClientRect:()=>({height:2520,top}),firstElementChild:{clientHeight:600}}
   const hooks={...React,useState:()=>[step,i=>{step=i}],useRef:()=>({current:el}),useEffect:f=>{cleanup=f()}}
   const noop=()=>{}
   const screen={innerHeight:600,addEventListener:(type,fn)=>{if(type==='scroll')paint=fn},removeEventListener:noop}
   const original=Object.getOwnPropertyDescriptors(global)
   Object.assign(global,{window:screen,matchMedia:()=>({matches:reduced,addEventListener:noop,removeEventListener:noop}),requestAnimationFrame:fn=>{fn();return 0},cancelAnimationFrame:noop})
   try {
     const film=load('components/public/food-film.tsx',{react:hooks,'next/image':{},'@/i18n/routing':{},'@/lib/home-edition':home,'./spice-stage':{drawSpices:noop}})
     film.default({pl:false,city:'Test',edition:home.edition({}),art:{}})
     for(const i of [0,1,2,3,4,3,2,1,0]){top=-480*i;paint();assert.equal(step,i)}
   } finally {
     cleanup?.()
     for(const key of ['window','matchMedia','requestAnimationFrame','cancelAnimationFrame']){
       if(original[key])Object.defineProperty(global,key,original[key])
       else delete global[key]
     }
   }
 }
})

test('homepage rating keeps keys private, rejects bad data and limits paid calls',async t=>{
 const original=process.env
 process.env={GOOGLE_MAPS_API_KEY:'test-key',ORDER_IP_HASH_SECRET:'secret'}
 t.after(()=>{process.env=original})
 let limited=false,payload={rating:4.7,userRatingCount:123,googleMapsLinks:{reviewsUri:'https://www.google.com/maps/test'}}
 const {GET}=load('app/api/home-rating/route.ts',{
   '@/lib/home-facts':{placeId:'test-place'},
   '@/lib/security/rate-limit':{hashRateLimitIdentifier:()=>'',isRateLimited:async()=>({limited})}
 })
 const fetchMock=t.mock.method(global,'fetch',async()=>Response.json(payload))
 const req=new Request('https://example.org/api/home-rating')
 const result=await GET(req)
 assert.deepEqual(await result.json(),{rating:4.7,count:123,link:'https://www.google.com/maps/test'})
 assert.match(result.headers.get('cache-control'),/no-store/)
 const [url,options]=fetchMock.mock.calls[0].arguments
 assert.equal(url,'https://places.googleapis.com/v1/places/test-place?languageCode=en')
 assert.equal(options.headers['X-Goog-Api-Key'],'test-key')
 payload.googleMapsLinks.reviewsUri='javascript:alert(1)'
 assert.equal((await (await GET(req)).json()).link,null)
 payload.rating=6
 assert.equal((await GET(req)).status,204)
 fetchMock.mock.mockImplementation(async()=>{throw Error('offline')})
 assert.equal((await GET(req)).status,503)
 limited=true
 assert.equal((await GET(req)).status,429)
 assert.equal(fetchMock.mock.callCount(),4)
})

test('hero assets exist and scrolling backwards retraces the spice spiral',()=>{
 for(const scene of home.scenes)assert.ok(fs.existsSync('public/images/'+scene[4]+'.webp'))
 const {spiceFrame}=load('components/public/spice-stage.ts')
 const first=spiceFrame(1,54)
 const last=spiceFrame(3.4,54)
 assert.ok(last.every(p=>Math.abs(p.y)<.16&&Math.abs(p.x)<.35))
 assert.notDeepEqual(first,last)
 assert.deepEqual(spiceFrame(1,54),first)
})

test('FoodHome optimizes Supabase gallery images and preserves hero styling untouched',()=>{
 const recorded=[]
 const deps={
  './promotions':{Promotions:({initialOffers})=>React.createElement('div',{'data-offers':initialOffers?.length??0})},
  '@/lib/home-edition':home,
  'next/image':{default:({src,alt,unoptimized})=>{recorded.push({src,unoptimized:!!unoptimized});return React.createElement('img',{src,alt})}},
  '@/i18n/routing':{Link:({href,children,...rest})=>React.createElement('a',{...rest,href:typeof href==='string'?href:href.pathname},children)},
  'next/dynamic':{default:()=>()=>null},
  './food-home.css':{}
 }
 deps['./spice-stage']=load('components/public/spice-stage.ts')
 deps['./food-film']=load('components/public/food-film.tsx',deps)
 deps['./home-quote']=load('components/public/home-quote.tsx',{...deps,'./order/street-input':{StreetInput:()=>null}})
 const Page=load('components/public/food-home.tsx',deps).default
 const html=renderToStaticMarkup(React.createElement(Page,{
  pl:false,
  config:home.edition({}),
  items:[{id:'d1',category_id:'c1',name_en:'Special Curry',name_pl:'Curry',price:42,signed_image_url:'https://demo.supabase.co/storage/v1/object/sign/menu-images/x.webp'}],
  categories:[{id:'c1',name_en:'Curries',name_pl:'Curry',slug:'curry'}],
  images:[{id:'g1',src:'https://demo.supabase.co/storage/v1/object/sign/gallery-images/room.jpg',alt_en:'Dining room',alt_pl:'Sala'}],
  initialOffers:[{id:'o1',en:'Lunch Offer',pl:'Oferta',descEn:'',descPl:'',badge:'Lunch',channels:['delivery'],until:'16:00',minimum:0,kind:'percent',value:15,first:false,cap:0,codeRequired:false}],
  hours:{weeklyHours:[],dineIn:{hoursText:'12–22',isOpen:true}},
  address:'Street',phone:'123',maps:'https://maps.google.com',city:'Ząbki',radius:20,minimum:0,reviewLink:'https://maps.google.com'
 }))
 assert.match(html,/data-offers="1"/)
 assert.ok(recorded.some(r=>r.src.includes('gallery-images/room.jpg') && r.unoptimized===false))
 assert.match(html,/fe-mosaic/)
 assert.doesNotMatch(html,/fe-map-btn|<figcaption>/)
 const css=fs.readFileSync('components/public/food-home.css','utf8')
 assert.match(css,/var\(--font-playfair/)
 assert.match(css,/\.fe-reviews\{background:linear-gradient\(180deg,#fffdf9/)
 assert.match(css,/\.fe-block \.leaflet-container img/)
})

test('FoodHome renders map directly without Show map button and strips raw gallery filenames',()=>{
 let mapRendered=0
 const deps={
  './promotions':{Promotions:()=>null},
  '@/lib/home-edition':home,
  'next/image':{default:({src,alt})=>React.createElement('img',{src,alt})},
  '@/i18n/routing':{Link:({href,children,...rest})=>React.createElement('a',{...rest,href:typeof href==='string'?href:href.pathname},children)},
  'next/dynamic':{default:()=>function MockMap(){mapRendered++;return React.createElement('div',{'data-direct-map':'yes'})}},
  './food-home.css':{}
 }
 deps['./spice-stage']=load('components/public/spice-stage.ts')
 deps['./food-film']=load('components/public/food-film.tsx',deps)
 deps['./home-quote']=load('components/public/home-quote.tsx',{...deps,'./order/street-input':{StreetInput:()=>null}})
 const Page=load('components/public/food-home.tsx',deps).default
 const html=renderToStaticMarkup(React.createElement(Page,{
  pl:false,config:home.edition({}),items:[],categories:[],
  images:[{id:'g1',src:'https://demo.supabase.co/storage/v1/object/sign/gallery-images/x.jpg',alt_en:'file 0000000030f081f4be8222665827bcd4 (1)',alt_pl:'file 0000000030f081f4be8222665827bcd4 (1)'}],
  hours:{weeklyHours:[],dineIn:{hoursText:'12–22',isOpen:true}},
  address:'Street',phone:'123',maps:'https://maps.google.com',city:'Ząbki',radius:20,minimum:0,reviewLink:'https://maps.google.com'
 }))
 assert.equal(mapRendered,1)
 assert.match(html,/data-direct-map="yes"/)
 assert.doesNotMatch(html,/0000000030f081f4be8222665827bcd4/)
})
