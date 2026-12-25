import { cookies } from 'next/headers';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import { MANAGEMENT_ROLES } from '@/lib/auth/roles';
import { createAdminClient } from '@/lib/supabase/admin';
import HealthPanel from './panel';

export const dynamic = 'force-dynamic';

export default async function HealthPage() {
  await requireAdminPageRoles(MANAGEMENT_ROLES);
  const pl = (await cookies()).get('NEXT_LOCALE')?.value !== 'en';
  const admin = createAdminClient();
  const since = new Date(Date.now() - 86400000).toISOString();
  const older = new Date(Date.now() - 300000).toISOString();
  const onlineSince = new Date(Date.now() - 210000).toISOString();

  async function count(query: PromiseLike<{ count: number | null; error: unknown }>) {
    try {
      const result = await query;
      return result.error ? null : result.count;
    } catch {
      return null;
    }
  }

  const exact = { head: true, count: 'exact' } as const;
  const [devices, onlineDevices, pushFailures, emailFailures, waiting, stalled, queuedRetries] =
    await Promise.all([
      count(admin.from('push_subscriptions').select('id', exact).eq('is_active', true)),
      count(
        admin
          .from('push_subscriptions')
          .select('id', exact)
          .eq('is_active', true)
          .eq('is_online', true)
          .gte('last_heartbeat_at', onlineSince)
      ),
      count(
        admin
          .from('push_notification_logs')
          .select('id', exact)
          .eq('status', 'failed')
          .gte('created_at', since)
      ),
      count(
        admin
          .from('email_logs')
          .select('id', exact)
          .eq('status', 'failed')
          .gte('created_at', since)
      ),
      count(admin.from('orders').select('id', exact).eq('status', 'pending').lt('created_at', older)),
      count(
        admin
          .from('push_notification_logs')
          .select('id', exact)
          .in('status', ['pending', 'queued'])
          .lt('created_at', older)
          .gte('created_at', since)
      ),
      count(admin.from('alert_jobs').select('id', exact)),
    ]);

  return (
    <HealthPanel
      pl={pl}
      data={{
        devices,
        onlineDevices,
        pushFailures,
        emailFailures,
        waiting,
        stalled,
        queuedRetries,
        at: Date.now(),
      }}
    />
  );
}
