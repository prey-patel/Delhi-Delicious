import {requireAdminPageRoles} from '@/lib/auth/guards'
import {createAdminClient} from '@/lib/supabase/admin'
import {getPublicGalleryImages} from '@/lib/supabase/gallery'
import {getStoreMenu} from '@/lib/store-menu'
import Manager from './manager'
export default async function PromotionsDesk(){
 await requireAdminPageRoles('owner')
 const db=createAdminClient()
 const [rows,history,metrics,menu,photos]=await Promise.all([db.from('restaurant_promotions').select('*').order('updated_at',{ascending:false}),db.from('promotion_versions').select('*').order('changed_at',{ascending:false}),db.rpc('promotion_metrics'),getStoreMenu(),getPublicGalleryImages()])
 if(rows.error||history.error||metrics.error)return <p>Promotions unavailable. Please reload.</p>
 return <Manager rows={rows.data} history={history.data} metrics={metrics.data} dishes={menu.items.map(d=>({id:d.id,name:d.name_en,price:Number(d.price)}))} categories={menu.categories.map(c=>({id:c.id,name:c.name_en}))} photos={photos.map(p=>({id:p.id,name:p.alt_en||p.alt_pl||p.id,src:p.src}))}/>
}