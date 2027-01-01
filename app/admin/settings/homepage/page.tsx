import {requireAdminPageRoles} from '@/lib/auth/guards'
import {createAdminClient} from '@/lib/supabase/admin'
import {getPublicGalleryImages} from '@/lib/supabase/gallery'
import {getStoreMenu} from '@/lib/store-menu'
import {edition} from '@/lib/home-edition'
import Editor from './editor'
export default async function HomepageSettings(){
 await requireAdminPageRoles('owner')
 const [{data,error},menu,photos]=await Promise.all([createAdminClient().from('site_content').select('value_en,updated_at').eq('key','home_edition').maybeSingle(),getStoreMenu(),getPublicGalleryImages()])
 if(error)return <p>Homepage settings unavailable. Try again later.</p>
 return <Editor initial={edition(data?.value_en)} revision={data?.updated_at??null} dishes={menu.items.map(d=>({id:d.id,name:d.name_en}))} categories={menu.categories.map(c=>({id:c.id,name:c.name_en}))} photos={photos.map(p=>({id:p.id,name:p.alt_en||p.alt_pl||p.id,src:p.src}))}/>
}
