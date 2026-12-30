import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getRoleLandingPage, isValidAdminRole, type Permission, type UserRole } from '@/lib/auth/roles';

export interface AdminSessionProfile {
  userId:string; role:UserRole; permissions:Permission[]; isActive:boolean;
  fullName:string|null; email:string|null;
}

// Only memoize inside a single request. Expiry and suspension are checked by Postgres.
export const getCurrentAdminProfile=cache(async ():Promise<AdminSessionProfile|null>=>{
  const db=await createClient();
  const {data:{user},error}=await db.auth.getUser();
  if(error||!user) return null;
  const [profile,access]=await Promise.all([
    db.from('profiles').select('full_name,email,is_active,role').eq('id',user.id).single(),
    createAdminClient().rpc('team_access',{p_ids:[user.id]}).single()
  ]);
  const row=access.data as {base_role:string;permissions:Permission[]}|null;
  if (!profile.data?.is_active || !row || !isValidAdminRole(row.base_role) || profile.data.role!==row.base_role) return null;
  return {userId:user.id,role:row.base_role,permissions:row.permissions,isActive:true,
    fullName:profile.data.full_name,email:profile.data.email ?? user.email ?? null};
});

export async function requireAdminPageRoles(...required:Permission[]) {
  const profile=await getCurrentAdminProfile();
  if(!profile) redirect('/admin/login');
  if(!required.some(key=>profile.permissions.includes(key))) redirect(getRoleLandingPage(profile.role,profile.permissions));
  return profile;
}

export async function validateUserAccess() {
  const profile=await getCurrentAdminProfile();
  if(!profile) throw Error('Unauthorized');
  return profile;
}

export async function requirePermission(...required:Permission[]) {
  const user=await validateUserAccess();
  if(!required.some(key=>user.permissions.includes(key))) throw Error('Unauthorized');
  return user;
}
export async function validateAdminAccess(key:Permission='owner') {
  return (await requirePermission(key)).userId;
}
export async function validateDeliveryAccess() {return (await requirePermission('dispatch','drive')).userId}
export async function validateTableAccess() {return validateAdminAccess('tables')}
export async function validateKdsAccess() {return validateAdminAccess('kitchen')}
