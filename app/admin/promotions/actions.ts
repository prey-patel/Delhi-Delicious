'use server'
import {validateAdminAccess} from '@/lib/auth/guards'
import {createAdminClient} from '@/lib/supabase/admin'
import {promoSchema} from '@/lib/promotions'
import {z} from 'zod'
import {revalidatePath,revalidateTag} from 'next/cache'
export async function savePromotion(input:unknown){
 const editor=await validateAdminAccess('owner')
 const result=z.object({id:z.string().uuid().optional(),revision:z.number().int(),state:z.enum(['draft','published','paused','archived']),spec:promoSchema}).safeParse(input)
 if(!result.success)return {error:result.error.issues[0].message}
 const {id,revision,state,spec}=result.data
 const table=createAdminClient().from('restaurant_promotions')
 const payload={state,spec:{...spec,gift:spec.kind==='gift'?spec.gift:''},editor}
 const query=id?table.update(payload).eq('id',id).eq('revision',revision):table.insert(payload)
 const {data,error}=await query.select('id').maybeSingle()
 if(error||!data)return {error:error?.code==='23505'?'Another published campaign already uses this code.':'Save failed or another owner changed this offer. Refresh before retrying.'}
 revalidatePath('/admin/promotions')
 revalidatePath('/pl')
 revalidatePath('/en')
 if(typeof revalidateTag==='function')revalidateTag('public-promotions')
 return {error:''}
}
