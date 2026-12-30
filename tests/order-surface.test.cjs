const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const ts=require('typescript')
const {createElement}=require('react')
const {renderToStaticMarkup}=require('react-dom/server')
let locale='en'
const noop=()=>null
const mocks={
  'next-intl':{useLocale:()=>locale,useTranslations:()=>key=>{
    const value=key.split('.').reduce((obj,k)=>obj?.[k],require('../messages/'+locale+'.json').adminOrders)
    if(!value)throw Error('Missing translation '+key)
    return value
  }},
  'next/navigation':{useRouter:()=>({})},
  'next/link':({href,children})=>createElement('a',{href},children),
  'lucide-react':new Proxy({},{get:()=>noop}),
  'framer-motion':{LazyMotion:noop,AnimatePresence:noop},
  '@/lib/supabase/client':{},'@/components/ui/button':{Button:({children})=>createElement('button',{},children)},
  '@/components/ui/status-pill':({label})=>label,
  '@/components/ui/premium-card':noop,'@/components/ui/gold-spinner':noop,
  '@/app/admin/orders/actions':{},'./order-modals':{},'../service-art':{},
  '@/components/admin/alerts/admin-alerts-context':{useAdminAlerts:()=>({})},
  '@/components/admin/alerts/notification-permission-card':{default:noop,PushWarning:noop},
  '@/components/admin/alerts/order-alert-banner':noop
}
for(const name of ['next/link','@/components/ui/status-pill','@/components/ui/premium-card','@/components/ui/gold-spinner','@/components/admin/alerts/order-alert-banner']){
  mocks[name]={default:mocks[name]}
}
function load(file){
  const out={}
  const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  new Function('exports','require',js)(out,k=>mocks[k]??require(k))
  return out
}
mocks['@/lib/admin/menu-name']=load('lib/admin/menu-name.ts')
mocks['./order-ticket']=load('components/admin/orders/order-ticket.tsx')
const details=load('components/admin/orders/order-details-client.tsx').default
const dashboard=load('components/admin/orders/orders-dashboard.tsx').default
const order={reference_code:'M261230A2X',id:'example',customer_name:'Test',customer_phone:'123456789',
  order_type:'delivery',delivery_address:'Example 1',driver_name:'Example Driver',
  payment_status:'paid',payment_method:'split_cash_card',pos_cash:10,pos_card:15.5,
  items_subtotal:20,packaging_total:0,delivery_fee:5.5,total_amount:25.5,
  status:'completed',created_at:'2026-12-30T12:00:00Z',completed_at:'2026-12-30T12:23:00Z'}
const items=[{id:'one',quantity:2,unit_price:10,line_total:20,item_name_pl:'Ryż',item_name_en:'Rice',customer_notes:'Extra hot · '}]
for(const lang of ['en','pl']){
 test('closed delivery shows breakdown and no action placeholder '+lang,()=>{
   locale=lang
   const html=renderToStaticMarkup(createElement(details,{order,items,timeline:[{id:'end',new_status:'completed',created_at:order.completed_at}]}))
   for(const pattern of [/Extra hot/,/15[.,]50 zł/,/10[.,]00 zł/,/25[.,]50 zł/,/Example Driver/,/23 min/,/tel:123456789/,/maps\/dir/,lang==='pl'?/Ryż/:/Rice/])assert.match(html,pattern)
   assert.doesNotMatch(html,/ot-actions|No further actions|Extra hot ·/)
 })
 test('dashboard keeps separate preview and full page controls '+lang,()=>{
   locale=lang
   const html=renderToStaticMarkup(createElement(dashboard,{initialOrders:[order],metrics:{},filters:{query:'',date:'',type:'all',status:'all'},historyPage:1}))
   assert.match(html,/aria-haspopup="dialog"/)
   assert.match(html,/href="\/admin\/orders\/example"/)
   assert.match(html,lang==='pl'?/Podgląd/:/Quick view/)
 })
 test('pending tickets keep action controls and quick view omits staff notes '+lang,()=>{
   locale=lang
   const pending={...order,order_type:'takeaway',status:'pending',completed_at:null,admin_notes:'internal only'}
   const html=renderToStaticMarkup(createElement(details,{order:pending,items,timeline:[]}))
   assert.match(html,/ot-actions/)
   assert.match(html,/internal only/)
   assert.doesNotMatch(html,/maps\/dir/)
   const preview=renderToStaticMarkup(createElement(mocks['./order-ticket'].QuickView,{order:pending,status:'pending',close:noop}))
   assert.doesNotMatch(preview,/internal only/)
 })
}
