import React from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import { MANAGEMENT_ROLES } from '@/lib/auth/roles';
import ReviewsDashboard from '@/components/admin/reviews/reviews-dashboard';

export const dynamic = 'force-dynamic';

export default async function AdminReviewsPage() {
  await requireAdminPageRoles(MANAGEMENT_ROLES);
  const supabase = await createClient();

  // 3. Fetch reviews from db
  const { data: reviews, error: dbError } = await supabase
    .from('reviews')
    .select(`
      id,
      rating,
      comment,
      created_at,
      order_id,
      orders (
        id,
        reference_code,
        customer_name,
        customer_email,
        customer_phone,
        order_type,
        status,
        total_amount
      )
    `)
    .order('created_at', { ascending: false });

  if (dbError) {
    console.error('Error fetching reviews:', dbError);
  }

  return (
    <ReviewsDashboard
      initialReviews={(reviews || []) as any[]}
    />
  );
}
