import {normalizeReference} from '@/lib/tracking';
import React from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import { MANAGEMENT_ROLES } from '@/lib/auth/roles';
import { getWarsawDateStr, getWarsawDayUtcBounds } from '@/lib/time/warsaw';
import { sanitizePostgrestSearchTerm } from '@/lib/security/postgrest';
import ReservationsDashboard from '@/components/admin/reservations/reservations-dashboard';

export const dynamic = 'force-dynamic';

type Props = {
  searchParams: Promise<{
    status?: string;
    date?: string;
    query?: string;
  }>;
};

export default async function AdminReservationsPage({ searchParams }: Props) {
  await requireAdminPageRoles(MANAGEMENT_ROLES);
  const supabase = await createClient();

  // 3. Load active dining tables for manual allocation
  const tableQuery = supabase
    .from('dining_tables')
    .select('id, table_number, capacity, section, is_active')
    .eq('is_active', true)
    .order('table_number', { ascending: true });

  // 4. Calculate timezone bounds for metrics in Europe/Warsaw
  const todayLocalDate = getWarsawDateStr();
  const { startUtcIso: todayStart, endExclusiveUtcIso } = getWarsawDayUtcBounds(todayLocalDate);
  const todayEnd = new Date(Date.parse(endExclusiveUtcIso) - 1).toISOString();
  const nowString = new Date().toISOString();

  // 5. Gather global statistics
  const counts = Promise.all([
    supabase
      .from('reservations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending'),
    supabase
      .from('reservations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'confirmed')
      .gte('reservation_start_at', todayStart)
      .lte('reservation_start_at', todayEnd),
    supabase
      .from('reservations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'confirmed')
      .gte('reservation_start_at', nowString),
    supabase
      .from('reservations')
      .select('id', { count: 'exact', head: true })
      .in('status', ['cancelled', 'rejected'])
  ]);

  // 6. Build the filtered list query
  const resolvedSearchParams = await searchParams;
  const status = resolvedSearchParams.status || 'all';
  const date = resolvedSearchParams.date || '';
  const query = resolvedSearchParams.query || '';

  let queryBuilder = supabase
    .from('reservations')
    .select(`
      id,
      reference_code,
      customer_name,
      customer_email,
      customer_phone,
      reservation_start_at,
      reservation_end_at,
      timezone,
      guests_count,
      status,
      rejection_reason,
      cancellation_reason,
      customer_notes,
      admin_notes,
      table_id,
      created_at,
      updated_at,
      dining_tables (
        table_number,
        capacity,
        section
      )
    `)
    .order('reservation_start_at', { ascending: true });

  if (status !== 'all') {
    queryBuilder = queryBuilder.eq('status', status);
  }

  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const { startUtcIso, endExclusiveUtcIso } = getWarsawDayUtcBounds(date);
    queryBuilder = queryBuilder.gte('reservation_start_at', startUtcIso).lt('reservation_start_at', endExclusiveUtcIso);
  }

  if (query) {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const cleanQuery = query.replace(/^#/, '').trim();
    const isUuid = uuidRegex.test(cleanQuery);
    const isShortCode = /^[0-9a-f]{8}$/i.test(cleanQuery);

    const reference=normalizeReference(cleanQuery);
    if(reference){
      queryBuilder=queryBuilder.eq('reference_code',reference);
    } else if (isUuid) {
      queryBuilder = queryBuilder.or(`id.eq.${cleanQuery},token.eq.${cleanQuery}`);
    } else if (isShortCode) {
      const lowerQuery = cleanQuery.toLowerCase();
      const startUuid = `${lowerQuery}-0000-0000-0000-000000000000`;
      const endUuid = `${lowerQuery}-ffff-ffff-ffff-ffffffffffff`;
      queryBuilder = queryBuilder.or(`and(id.gte.${startUuid},id.lte.${endUuid}),and(token.gte.${startUuid},token.lte.${endUuid})`);
    } else {
      const safeQuery = sanitizePostgrestSearchTerm(query);
      if (safeQuery) {
        queryBuilder = queryBuilder.or(`customer_name.ilike.%${safeQuery}%,customer_email.ilike.%${safeQuery}%,customer_phone.ilike.%${safeQuery}%`);
      }
    }
  }

  const [[pendingRes, confirmedTodayRes, upcomingRes, cancelledRejectedRes], { data: reservations, error: resError }, { data: tables }] =
    await Promise.all([counts, queryBuilder, tableQuery]);

  const metrics = {
    pendingCount: pendingRes.count || 0,
    confirmedToday: confirmedTodayRes.count || 0,
    upcomingCount: upcomingRes.count || 0,
    cancelledCount: cancelledRejectedRes.count || 0,
  };

  if (resError) {
    console.error('Error fetching reservations list in admin grid:', resError);
  }

  return (
    <ReservationsDashboard
      initialReservations={(reservations || []) as any[]}
      tables={tables || []}
      metrics={metrics}
      filters={{
        status,
        date,
        query
      }}
    />
  );
}
