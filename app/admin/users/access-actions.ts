'use server';
import {requirePermission} from '@/lib/auth/guards';
import {createClient} from '@/lib/supabase/server';
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {capabilities} from '@/lib/auth/roles';

export async function changeAccess(input:unknown) {
  await requirePermission('owner');
  const v=z.object({
    kind:z.enum(['create','edit','remove','grant','revoke']),
    id:z.string().max(48).default(''), title:z.string().trim().max(48).default(''),
    target:z.string().uuid().optional(), expires:z.string().datetime().optional(),
    permissions:z.array(z.string().refine(k=>Object.hasOwn(capabilities,k))).max(Object.keys(capabilities).length).default([])
  }).parse(input);
  const {error}=await (await createClient()).rpc('team_change',{
    p_kind:v.kind,p_id:v.id,p_title:v.title,p_target:v.target??null,p_expiry:v.expires??null,p_permissions:v.permissions
  });
  if(error)return false;
  revalidatePath('/admin','layout');
  return true;
}
