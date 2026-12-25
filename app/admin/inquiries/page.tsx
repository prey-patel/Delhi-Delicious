import React from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import { MANAGEMENT_ROLES } from '@/lib/auth/roles';
import { sanitizePostgrestSearchTerm } from '@/lib/security/postgrest';
import InquiriesDashboard from '@/components/admin/inquiries/inquiries-dashboard';

export const dynamic = 'force-dynamic';

type Props = {
  searchParams: Promise<{
    status?: string;
    query?: string;
  }>;
};

export default async function AdminInquiriesPage({ searchParams }: Props) {
  await requireAdminPageRoles(MANAGEMENT_ROLES);
  const supabase = await createClient();

  // 3. Gather statistics
  const counts = Promise.all([
    supabase
      .from('contact_inquiries')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'new'),
    supabase
      .from('contact_inquiries')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'replied'),
    supabase
      .from('contact_inquiries')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'archived'),
    supabase
      .from('contact_inquiries')
      .select('id', { count: 'exact', head: true })
  ]);

  // 4. Build the query
  const resolvedSearchParams = await searchParams;
  const status = resolvedSearchParams.status || 'all';
  const query = resolvedSearchParams.query || '';

  let queryBuilder = supabase
    .from('contact_inquiries')
    .select(`
      id, name, email, phone, subject, message, status, source_language, 
      admin_reply, replied_at, replied_by, created_at, updated_at
    `)
    .order('created_at', { ascending: false });

  if (status !== 'all') {
    queryBuilder = queryBuilder.eq('status', status);
  }

  if (query) {
    const safeQuery = sanitizePostgrestSearchTerm(query);
    if (safeQuery) {
      queryBuilder = queryBuilder.or(
        `name.ilike.%${safeQuery}%,email.ilike.%${safeQuery}%,subject.ilike.%${safeQuery}%,message.ilike.%${safeQuery}%`
      );
    }
  }

  const [[newInq, repliedInq, archivedInq, allInq], { data: inquiries, error: dbError }] =
    await Promise.all([counts, queryBuilder]);

  const metrics = {
    newCount: newInq.count || 0,
    repliedCount: repliedInq.count || 0,
    archivedCount: archivedInq.count || 0,
    totalCount: allInq.count || 0,
  };

  if (dbError) {
    console.error('Error fetching inquiries list:', dbError);
  }

  return (
    <InquiriesDashboard
      initialInquiries={(inquiries || []) as any[]}
      metrics={metrics}
      filters={{
        status,
        query
      }}
    />
  );
}
