'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useAdminAlerts } from '@/components/admin/alerts/admin-alerts-context';
import { createClient } from '@/lib/supabase/client';
import { isValidAdminRole, type UserRole } from '@/lib/auth/roles';

export type { UserRole };

export function useAdminSidebarBadges(initialRole: UserRole | null = null) {
  const [role, setRole] = useState<UserRole | null>(initialRole);
  const [isActive, setIsActive] = useState<boolean>(initialRole !== null);
  const [loading, setLoading] = useState(initialRole === null);

  const { pendingCount: ordersApprovalCount } = useAdminAlerts();
  const [kdsCount, setKdsCount] = useState<number>(0);
  const [reservationsCount, setReservationsCount] = useState<number>(0);
  const [deliveryCount, setDeliveryCount] = useState<number>(0);
  const [inquiriesCount, setInquiriesCount] = useState<number>(0);

  const channelStatusRef = useRef<string>('INITIAL');
  const ordersDebounceRef = useRef<NodeJS.Timeout | null>(null);
  const reservationsDebounceRef = useRef<NodeJS.Timeout | null>(null);
  const inquiriesDebounceRef = useRef<NodeJS.Timeout | null>(null);

  const supabase = createClient();

  useEffect(() => {
    if (initialRole !== null) {
      setRole(initialRole);
      setIsActive(true);
      setLoading(false);
    }
  }, [initialRole]);

  // 1. Fetch user role and activity state on mount (when initialRole absent) & handle auth changes
  useEffect(() => {
    let active = true;

    const fetchProfile = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          if (active) {
            setRole(null);
            setIsActive(false);
            setLoading(false);
          }
          return;
        }

        const { data: profile, error } = await supabase
          .from('profiles')
          .select('role, is_active')
          .eq('id', user.id)
          .single();

        if (!active) return;

        if (error || !profile || !profile.is_active || !isValidAdminRole(profile.role)) {
          setRole(null);
          setIsActive(false);
        } else {
          setRole(profile.role);
          setIsActive(profile.is_active);
        }
        setLoading(false);
      } catch (err) {
        console.error('[Sidebar Badges] Error fetching user profile:', err);
        if (active) setLoading(false);
      }
    };

    // If server already passed initialRole, only listen for explicit sign-out or user switch
    let timer: ReturnType<typeof setTimeout>;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (initialRole !== null && event === 'INITIAL_SESSION') return;
      clearTimeout(timer);
      timer = setTimeout(fetchProfile, 0);
    });

    if (initialRole === null) {
      timer = setTimeout(fetchProfile, 0);
    }

    return () => {
      active = false;
      clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [initialRole, supabase]);

  // 2. Count Fetching Functions
  const fetchKdsCount = useCallback(async () => {
    try {
      const { count, error } = await supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'approved');

      if (!error && count !== null) {
        setKdsCount(count);
      }
    } catch (err) {
      console.error('[Sidebar Badges] Error fetching KDS count:', err);
    }
  }, [supabase]);

  const fetchDeliveryCount = useCallback(async () => {
    try {
      const { count, error } = await supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'ready_for_pickup')
        .eq('order_type', 'delivery');

      if (!error && count !== null) {
        setDeliveryCount(count);
      }
    } catch (err) {
      console.error('[Sidebar Badges] Error fetching delivery count:', err);
    }
  }, [supabase]);

  const fetchReservationsCount = useCallback(async () => {
    try {
      const { count, error } = await supabase
        .from('reservations')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');

      if (!error && count !== null) {
        setReservationsCount(count);
      }
    } catch (err) {
      console.error('[Sidebar Badges] Error fetching pending reservations count:', err);
    }
  }, [supabase]);

  const fetchInquiriesCount = useCallback(async () => {
    try {
      const { count, error } = await supabase
        .from('contact_inquiries')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'new');

      if (!error && count !== null) {
        setInquiriesCount(count);
      }
    } catch (err) {
      console.error('[Sidebar Badges] Error fetching inquiries count:', err);
    }
  }, [supabase]);

  // 3. Debounced Refetch triggers
  const refreshAllVisibleBadges = useCallback(async () => {
    if (role === 'owner' || role === 'manager') {
      await Promise.all([
        fetchKdsCount(),
        fetchReservationsCount(),
        fetchDeliveryCount(),
        fetchInquiriesCount(),
      ]);
    } else if (role === 'kitchen') {
      await fetchKdsCount();
    } else if (role === 'staff') {
      await fetchDeliveryCount();
    }
  }, [role, fetchKdsCount, fetchReservationsCount, fetchDeliveryCount, fetchInquiriesCount]);

  const pendingRefreshRef = useRef(false);

  const triggerOrdersRefetch = useCallback(() => {
    if (document.hidden) {
      pendingRefreshRef.current = true;
      return;
    }
    if (ordersDebounceRef.current) clearTimeout(ordersDebounceRef.current);
    ordersDebounceRef.current = setTimeout(() => {
      if (role === 'owner' || role === 'manager') {
        void Promise.all([fetchKdsCount(), fetchDeliveryCount()]);
      } else if (role === 'kitchen') {
        void fetchKdsCount();
      } else if (role === 'staff') {
        void fetchDeliveryCount();
      }
    }, 600);
  }, [role, fetchKdsCount, fetchDeliveryCount]);

  const triggerReservationsRefetch = useCallback(() => {
    if (document.hidden) {
      pendingRefreshRef.current = true;
      return;
    }
    if (reservationsDebounceRef.current) clearTimeout(reservationsDebounceRef.current);
    reservationsDebounceRef.current = setTimeout(() => {
      if (role === 'owner' || role === 'manager') {
        void fetchReservationsCount();
      }
    }, 600);
  }, [role, fetchReservationsCount]);

  const triggerInquiriesRefetch = useCallback(() => {
    if (document.hidden) {
      pendingRefreshRef.current = true;
      return;
    }
    if (inquiriesDebounceRef.current) clearTimeout(inquiriesDebounceRef.current);
    inquiriesDebounceRef.current = setTimeout(() => {
      if (role === 'owner' || role === 'manager') {
        void fetchInquiriesCount();
      }
    }, 600);
  }, [role, fetchInquiriesCount]);

  // 4. Set up Realtime listener & Polling fallback
  useEffect(() => {
    if (loading || !isActive || !role) return;

    // Run initial fetches concurrently
    void refreshAllVisibleBadges();

    const channel = supabase.channel('admin-sidebar-badges-channel');

    const canSeeOrders = ['owner', 'manager', 'kitchen', 'staff'].includes(role);
    const canSeeReservations = ['owner', 'manager'].includes(role);

    if (canSeeOrders) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        () => {
          triggerOrdersRefetch();
        }
      );
    }

    if (canSeeReservations) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reservations' },
        () => {
          triggerReservationsRefetch();
        }
      );
    }

    const canSeeInquiries = ['owner', 'manager'].includes(role);
    if (canSeeInquiries) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'contact_inquiries' },
        () => {
          triggerInquiriesRefetch();
        }
      );
    }

    channel.subscribe((status) => {
      channelStatusRef.current = status;
    });

    const handleVisibilityChange = () => {
      if (!document.hidden && pendingRefreshRef.current) {
        pendingRefreshRef.current = false;
        void refreshAllVisibleBadges();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Polling fallback runs only if tab is visible and realtime channel is disconnected
    const interval = setInterval(() => {
      if (document.hidden) return;
      if (channelStatusRef.current !== 'SUBSCRIBED') {
        void refreshAllVisibleBadges();
      }
    }, 20000); // 20 seconds polling fallback

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (ordersDebounceRef.current) clearTimeout(ordersDebounceRef.current);
      if (reservationsDebounceRef.current) clearTimeout(reservationsDebounceRef.current);
      if (inquiriesDebounceRef.current) clearTimeout(inquiriesDebounceRef.current);
      clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [
    role,
    isActive,
    loading,
    refreshAllVisibleBadges,
    triggerOrdersRefetch,
    triggerReservationsRefetch,
    triggerInquiriesRefetch
  ]);

  return {
    ordersApprovalCount: (role === 'owner' || role === 'manager') ? ordersApprovalCount : 0,
    kdsCount: ['owner', 'manager', 'kitchen'].includes(role || '') ? kdsCount : 0,
    reservationsCount: (role === 'owner' || role === 'manager') ? reservationsCount : 0,
    deliveryCount: ['owner', 'manager', 'staff'].includes(role || '') ? deliveryCount : 0,
    inquiriesCount: (role === 'owner' || role === 'manager') ? inquiriesCount : 0,
    role,
    loading
  };
}
