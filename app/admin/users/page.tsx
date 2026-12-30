import AccessPanel from './access-panel';
import React from 'react';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import { addDaysWarsaw, formatWarsawTime, getWarsawDateStr } from '@/lib/time/warsaw';
import UsersDashboard from '@/components/admin/users/users-dashboard';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Użytkownicy i Uprawnienia / Users & Roles — Delhi Delicious Admin',
  robots: { index: false, follow: false },
};

function formatLastLogin(dateStr: string | undefined | null): string | null {
  if (!dateStr) return null;
  try {
    const date = new Date(dateStr);
    const loginDateStr = getWarsawDateStr(date);
    const todayDateStr = getWarsawDateStr();
    const yesterdayDateStr = addDaysWarsaw(todayDateStr, -1);
    const timeStr = formatWarsawTime(date);

    if (loginDateStr === todayDateStr) {
      return `Today, ${timeStr}`;
    }
    if (loginDateStr === yesterdayDateStr) {
      return `Yesterday, ${timeStr}`;
    }

    return date.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Europe/Warsaw',
    });
  } catch {
    return null;
  }
}

export default async function AdminUsersPage() {
  const profile = await requireAdminPageRoles('team');
  const currentUser = { id: profile.userId, role: profile.role };

  if(profile.role!=='owner'){
    const {data}=await createAdminClient().from('profiles').select('id,full_name,role,is_active').order('full_name');
    return <section><h1>Team / Zespół</h1>{data?.map(p=><p className="py-3 border-b" key={p.id}>{p.full_name} · {p.role} {p.is_active?'':'(inactive / nieaktywny)'}</p>)}</section>;
  }
  // 3. Fetch data using secure server-only admin client
  let users: any[] = [];
  let maintenanceSettings: any = null;
  try {
    const adminClient = createAdminClient();
    const [profilesResult, authUsersResult, maintenanceResult] = await Promise.all([
      adminClient.from('profiles').select('id, email, role, full_name, phone, is_active, created_at').order('created_at', { ascending: true }),
      adminClient.auth.admin.listUsers(),
      adminClient.from('system_settings').select('value').eq('key', 'maintenance_mode').maybeSingle()
    ]);

    maintenanceSettings = maintenanceResult.data?.value || null;
    const rawProfiles = profilesResult.data || [];
    const authUsers = authUsersResult.data?.users || [];

    // Merge profile and auth details
    users = rawProfiles.map((p: any) => {
      const authUser = authUsers.find((au: any) => au.id === p.id);
      return {
        id: p.id,
        email: p.email,
        role: p.role,
        full_name: p.full_name,
        phone: p.phone,
        is_active: p.is_active,
        created_at: p.created_at,
        last_login: authUser ? formatLastLogin(authUser.last_sign_in_at) : null,
      };
    });
  } catch (err) {
    console.error('Failed to load users for dashboard:', err);
  }

  const db=createAdminClient();
  const [roles,grants,logs]=await Promise.all([
    db.from('team_roles').select('*').order('title'),
    db.from('team_grants').select('*'),
    db.from('team_audit').select('*').order('id',{ascending:false}).limit(40)
  ]);
  if(roles.error||grants.error||logs.error)throw Error('Access directory unavailable');
  return (<>
    <UsersDashboard
      initialUsers={users}
      maintenanceSettings={maintenanceSettings}
      caller={{
        id: currentUser.id,
        role: currentUser.role as 'owner' | 'manager',
      }}
    />
    <AccessPanel users={users.map(({id,full_name,role,is_active})=>({id,full_name,role,is_active}))}
      roles={roles.data} grants={grants.data} logs={logs.data}/>
  </>);
}
