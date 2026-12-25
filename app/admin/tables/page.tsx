import ServiceBoard from '@/components/admin/tables/service-board';
import React from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import { DELIVERY_AND_SERVICE_ROLES } from '@/lib/auth/roles';
import { getCanonicalAppUrl } from '@/lib/seo/site-url';
import TablesWorkspaceShell from '@/components/admin/tables/tables-workspace-shell';

export const dynamic = 'force-dynamic';

export default async function AdminTablesPage() {
  const profile = await requireAdminPageRoles(DELIVERY_AND_SERVICE_ROLES);
  if (profile.role === 'staff') {
    return (
      <div className="space-y-6 text-left">
        <ServiceBoard />
      </div>
    );
  }

  const supabase = await createClient();
  const siteUrl = getCanonicalAppUrl();

  // 2. Fetch dining tables
  const { data: tables } = await supabase
    .from('dining_tables')
    .select('id, table_number, capacity, section, is_active, notes, qr_token')
    .order('table_number', { ascending: true });

  // 3. Fetch active table sessions
  const { data: activeSessions } = await supabase
    .from('table_sessions')
    .select('id, table_id, customer_name, status, started_at')
    .eq('status', 'active');

  const activeSessionIds = (activeSessions || []).map((s) => s.id);

  // 4. Fetch orders belonging strictly to currently active sessions (prevent previous guest exposure)
  const { data: activeOrders } = activeSessionIds.length > 0
    ? await supabase
        .from('orders')
        .select('id, reference_code, table_id, table_session_id, total_amount, status, payment_status')
        .eq('order_type', 'dine_in')
        .in('table_session_id', activeSessionIds)
        .not('status', 'in', '("cancelled","rejected")')
    : { data: [] };



  return (
    <div className="space-y-6 text-left">
      <div className="flex justify-between items-center border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-serif font-black tracking-widest text-primary uppercase">
            Tables & QR Codes
          </h1>
          <p className="text-xs text-muted-foreground font-light uppercase tracking-wider mt-1">
            Manage restaurant dining tables and generate ordering QR codes
          </p>
        </div>
      </div>

      <TablesWorkspaceShell
        initialTables={tables || []}
        initialSessions={activeSessions || []}
        initialOrders={activeOrders || []}
        siteUrl={siteUrl}
      />
    </div>
  );
}
