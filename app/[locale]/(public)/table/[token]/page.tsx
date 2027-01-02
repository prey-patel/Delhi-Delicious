import {KitchenNotice} from '@/components/public/kitchen-notice';
import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import PageTransition from '@/components/ui/page-transition';
import SectionContainer from '@/components/ui/section-container';
import { getPublicMenuData } from '@/lib/supabase/menu';
import { createAdminClient } from '@/lib/supabase/admin';
import DineInOrderClient from '@/components/public/table/dine-in-order-client';
import { addDaysWarsaw, getDayOfWeekWarsaw, getWarsawParts, isTimeInWindow } from '@/lib/time/warsaw';

type Props = {
  params: Promise<{ locale: string; token: string }>;
};

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'seo' });
  return {
    title: `${t('orderTitle')} - Table Ordering`,
    description: t('orderDesc'),
    robots: {
      index: false,
      follow: false,
    }
  };
}

export default async function TableOrderingPage({ params }: Props) {
  const { locale, token } = await params;
  setRequestLocale(locale);

  const t = await getTranslations('order');
  const adminClient = createAdminClient();

  // 1. Fetch table details by QR token
  const { data: table, error: tableError } = await adminClient
    .from('dining_tables')
    .select('id, table_number, section, is_active, qr_token')
    .eq('qr_token', token)
    .maybeSingle();

  if (tableError || !table) {
    return notFound();
  }

  if (!table.is_active) {
    return (
      <PageTransition>
        <SectionContainer className="py-16">
          <div className="max-w-md mx-auto text-center space-y-4 rounded-2xl border border-amber-500/25 bg-card p-8">
            <h1 className="text-2xl font-serif font-bold text-foreground">
              {locale === 'pl' ? `Stolik ${table.table_number} jest obecnie niedostępny` : `Table ${table.table_number} is Currently Inactive`}
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {locale === 'pl'
                ? 'Ten stolik został dezaktywowany przez obsługę restauracji. Poproś kelnera o aktywny stolik lub kod QR.'
                : 'This table has been deactivated by restaurant staff. Please ask a waiter for an active table or QR code.'}
            </p>
          </div>
        </SectionContainer>
      </PageTransition>
    );
  }

  // 3. Check service hours & holidays in Europe/Warsaw
  const nowParts = getWarsawParts();
  const todayStr = nowParts.dateStr;
  const yesterdayStr = addDaysWarsaw(todayStr, -1);
  const dayOfWeek = getDayOfWeekWarsaw(todayStr);
  const yesterdayDow = getDayOfWeekWarsaw(yesterdayStr);

  const [{ data: opStatus }, { data: holidays }, { data: serviceHours }, { data: activeSession }, { categories, items }] = await Promise.all([
    adminClient
      .from('operational_status')
      .select('dine_in_ordering_enabled, dine_in_status, kitchen_busy_mode, estimated_delay_minutes')
      .single(),
    adminClient
      .from('holiday_closures')
      .select('date, affected_service, is_closed, custom_open_time, custom_close_time')
      .in('date', [todayStr, yesterdayStr])
      .in('affected_service', ['all', 'dine_in']),
    adminClient
      .from('service_hours')
      .select('day_of_week, open_time, close_time, is_closed')
      .eq('service_type', 'dine_in')
      .in('day_of_week', [dayOfWeek, yesterdayDow]),
    adminClient
      .from('table_sessions')
      .select('id, customer_name, status')
      .eq('table_id', table.id)
      .eq('status', 'active')
      .maybeSingle(),
    getPublicMenuData(),
  ]);

  const todayHoliday = (holidays || []).find((h: any) => h.date === todayStr);
  const yesterdayHoliday = (holidays || []).find((h: any) => h.date === yesterdayStr);
  const todaySlots = (serviceHours || []).filter((h: any) => h.day_of_week === dayOfWeek);
  const yesterdaySlots = (serviceHours || []).filter((h: any) => h.day_of_week === yesterdayDow);

  const isHolidayClosed = !!todayHoliday?.is_closed;
  const hasHolidayCustomHours = !!(todayHoliday && !todayHoliday.is_closed && todayHoliday.custom_open_time && todayHoliday.custom_close_time);
  const activeTodaySlots = todaySlots.filter((h: any) => !h.is_closed);

  const isClosedToday =
    isHolidayClosed ||
    opStatus?.dine_in_status === 'closed' ||
    (!hasHolidayCustomHours && todaySlots.length > 0 && activeTodaySlots.length === 0);

  const isOpenTodayNow = hasHolidayCustomHours && todayHoliday
    ? isTimeInWindow(nowParts.timeMinutes, todayHoliday.custom_open_time, todayHoliday.custom_close_time)
    : activeTodaySlots.length === 0
      ? todaySlots.length === 0
      : activeTodaySlots.some((s: any) => isTimeInWindow(nowParts.timeMinutes, s.open_time, s.close_time));

  const isCarryoverOpen = yesterdayHoliday
    ? (!yesterdayHoliday.is_closed && !!yesterdayHoliday.custom_open_time && !!yesterdayHoliday.custom_close_time &&
        isTimeInWindow(nowParts.timeMinutes, yesterdayHoliday.custom_open_time, yesterdayHoliday.custom_close_time, true))
    : yesterdaySlots.some((s: any) =>
        !s.is_closed && isTimeInWindow(nowParts.timeMinutes, s.open_time, s.close_time, true)
      );

  const isOutsideHours = !isClosedToday && !isOpenTodayNow && !isCarryoverOpen;

  const serviceHoursDisplay = hasHolidayCustomHours && todayHoliday
    ? `${todayHoliday.custom_open_time.substring(0, 5)} - ${todayHoliday.custom_close_time.substring(0, 5)}`
    : activeTodaySlots.length > 0
      ? `${activeTodaySlots[0].open_time.substring(0, 5)} - ${activeTodaySlots[0].close_time.substring(0, 5)}`
      : null;

  const availableItems = items.filter(item => item.is_available);

  // Fetch existing orders only for this table session.

  let existingOrders: any[] = [];
  if (activeSession) {
    const { data: orders } = await adminClient
      .from('orders')
      .select(`
        id, reference_code,
        status,
        created_at,
        total_amount,
        payment_status,
        payment_method,
        order_items (
          id,
          menu_item_id,
          item_name_pl,
          item_name_en,
          quantity,
          unit_price
        )
      `)
      .eq('table_session_id', activeSession.id)
      .order('created_at', { ascending: false });

    existingOrders = orders || [];
  }

  return (
    <PageTransition>
      <section className="relative overflow-hidden bg-gradient-to-b from-[#fff1de] to-background py-8 text-center border-b border-primary/15">
        <div className="max-w-3xl mx-auto px-4 relative z-10 space-y-4">
          {/* Table Badge and Section Indicator */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="inline-flex items-center px-3.5 py-1 rounded-full border border-primary/20 bg-white text-primary text-xs font-semibold uppercase tracking-widest">
              {locale === 'pl' ? `Stolik ${table.table_number}` : `Table ${table.table_number}`}
            </span>
            {table.section && (
              <span className="inline-flex items-center px-3 py-1 rounded-full border border-primary/20 bg-primary/5 text-muted-foreground text-[9px] font-semibold uppercase tracking-wider">
                {locale === 'pl' ? `Sala: ${table.section}` : `Section: ${table.section}`}
              </span>
            )}
            <span className="inline-flex items-center rounded-full border border-primary/20 bg-white p-0.5 text-[11px] font-bold" translate="no">
              <Link
                href={`/pl/table/${encodeURIComponent(token)}`}
                className={`px-2.5 py-0.5 rounded-full transition-colors ${locale === 'pl' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                PL
              </Link>
              <Link
                href={`/en/table/${encodeURIComponent(token)}`}
                className={`px-2.5 py-0.5 rounded-full transition-colors ${locale === 'en' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                EN
              </Link>
            </span>
          </div>

          {/* Title */}
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif font-bold tracking-tight text-[var(--wine)]">
              {t('dine_in')}
            </h1>
            <div className="w-12 h-0.5 bg-[var(--orange)] mx-auto mt-2" />
          </div>

          <p className="text-sm text-muted-foreground leading-relaxed max-w-sm mx-auto">
            {locale === 'pl' 
              ? 'Wybierz ulubione dania z naszego menu i złóż zamówienie bezpośrednio do swojego stolika.' 
              : 'Browse our menu, add your favorites, and place your order directly to your table.'}
          </p>
        </div>
      </section>

      <SectionContainer className="py-6">
        <KitchenNotice status={opStatus} pl={locale==='pl'}/>
        <DineInOrderClient
          table={{
            id: table.id,
            table_number: table.table_number,
            qr_token: table.qr_token || ''
          }}
          categories={categories}
          items={availableItems}
          dineInOrderingEnabled={opStatus?.dine_in_ordering_enabled ?? true}
          isClosedToday={isClosedToday}
          isOutsideHours={isOutsideHours}
          serviceHoursDisplay={serviceHoursDisplay}
          locale={locale as 'pl' | 'en'}
          initialSession={activeSession ? {
            id: activeSession.id,
            customerName: activeSession.customer_name || '',
            existingOrders
          } : null}
        />
      </SectionContainer>
    </PageTransition>
  );
}
