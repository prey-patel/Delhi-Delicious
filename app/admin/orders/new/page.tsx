import {createAdminClient} from '@/lib/supabase/admin'
import {requireAdminPageRoles} from '@/lib/auth/guards'
import ManualOrderForm from './manual-order-form'
import './pos.css'

export const dynamic='force-dynamic'
export default async function NewManualOrderPage(){
  const profile=await requireAdminPageRoles('pos','pos_table')
  const db=createAdminClient()
  const [menu,cats]=await Promise.all([
    db.from('menu_items').select('id,name_pl,name_en,price,is_available,category_id').eq('is_active',true).eq('is_deleted',false).order('name_pl'),
    db.from('categories').select('id,name_pl,name_en').order('name_pl')
  ])
  if(menu.error||cats.error)throw Error('POS menu unavailable')
  return <ManualOrderForm key={profile.userId} user={profile.userId} full={profile.permissions.includes('pos')}
    menu={menu.data} categories={cats.data}/>
}
