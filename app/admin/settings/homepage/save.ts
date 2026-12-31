'use server'
import {validateAdminAccess} from '@/lib/auth/guards'
import {createAdminClient} from '@/lib/supabase/admin'
import {editionSchema} from '@/lib/home-edition'
import {revalidateTag,revalidatePath} from 'next/cache'
export async function publishHome(raw:unknown,revision:string|null){
 const updated_by=await validateAdminAccess('owner')
 const checked=editionSchema.safeParse(raw)
 if(!checked.success||JSON.stringify(checked.data).length>64000)return null
 const content={key:'home_edition',value_pl:checked.data,value_en:checked.data,updated_by}
 const db=createAdminClient().from('site_content')
 const q=revision?db.update(content).eq('key','home_edition').eq('updated_at',revision):db.insert(content)
 const {data,error}=await q.select('updated_at').single()
 if(error||!data)return null
 revalidateTag('site-content')
 for(const path of ['/en','/pl','/admin/settings/homepage'])revalidatePath(path)
 return data.updated_at as string
}
