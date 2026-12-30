'use client';

import {Receipt, Address, Payment, channel, money} from './order-ticket';
import {menuName} from '@/lib/admin/menu-name';
import { useLocale } from 'next-intl';

import React, { useState, useTransition, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import StatusPill from '@/components/ui/status-pill';
import PremiumCard from '@/components/ui/premium-card';
import GoldSpinner from '@/components/ui/gold-spinner';
import { createClient } from '@/lib/supabase/client';
import { AnimatePresence, LazyMotion, domAnimation, m } from 'framer-motion';
import {
  confirmOrderAction,
  rejectOrderAction,
  cancelOrderAction,
  markOrderReadyAction,
  completeOrderAction,
  updateOrderEtaAction,
  startPreparingOrderAction,
  recalculateOrderDistanceAction,
} from '@/app/admin/orders/actions';
import {
  ConfirmOrderModal,
  RejectOrderModal,
  CancelOrderModal,
  CompleteOrderModal,
  UpdateEtaModal,
} from './order-modals';
import {
  ArrowLeft,
  User,
  Phone,
  Mail,
  MapPin,
  ShoppingBag,
  CreditCard,
  Clock,
  Calendar,
  MessageSquare,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Timer,
  ShieldCheck,
  Download,
  X,
  Star
} from 'lucide-react';

type Order = {
  has_driver?:boolean;
  driver_name?:string|null;
  pos_cash?:number|null;
  pos_card?:number|null;
  reference_code: string;
  id: string;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string | null;
  order_type: 'delivery' | 'takeaway' | 'dine_in';
  status: string;
  delivery_address: string | null;
  delivery_postal_code: string | null;
  delivery_city: string | null;
  delivery_apartment?: string | null;
  delivery_fee: number;
  items_subtotal: number;
  packaging_total: number;
  total_amount: number;
  other_charges_total?: number;
  discount_total?: number;
  payment_status: string;
  payment_method: string;
  estimated_time: string | null;
  rejection_reason: string | null;
  cancellation_reason: string | null;
  customer_notes: string | null;
  admin_notes: string | null;
  created_at: string;
  approved_at: string | null;
  preparing_at: string | null;
  ready_at: string | null;
  dispatched_at: string | null;
  completed_at: string | null;
  delivery_geocoded_address?: string | null;
  delivery_geocoding_status?: string | null;
  delivery_distance_car_meters?: number | null;
  delivery_duration_car_seconds?: number | null;
  delivery_distance_walk_meters?: number | null;
  delivery_duration_walk_seconds?: number | null;
  delivery_distance_calculated_at?: string | null;
  delivery_distance_error?: string | null;
  suggested_delivery_fee_amount?: number | null;
  delivery_latitude?: number | null;
  delivery_longitude?: number | null;
  table_number?: number | null;
};

type OrderItem = {
  id: string;
  menu_item_id: string;
  item_name_en: string;
  item_name_pl: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  customer_notes: string | null;
};

type TimelineEvent = {
  id: string;
  new_status: string;
  created_at: string;
  metadata?: any;
  profiles?: {
    full_name: string;
    role: string;
  } | null;
};

type Props = {
  itemError?:boolean;
  order: Order;
  items: OrderItem[];
  timeline: TimelineEvent[];
  crmStats?: {
    totalOrders: number;
    ltv: number;
    aov: number;
  };
  pastOrders?: {
    reference_code: string;
    id: string;
    created_at: string;
    order_type: 'delivery' | 'takeaway' | 'dine_in';
    total_amount: number;
    status: string;
    delivery_fee: number;
    payment_method: string;
    payment_status: string;
  }[];
  favoriteDishes?: {
    nameEn: string;
    namePl: string;
    count: number;
  }[];
  review?: {
    rating: number;
    comment: string | null;
  } | null;
};

export default function OrderDetailsClient({
  order,
  items,
  itemError,
  timeline,
  crmStats,
  pastOrders,
  favoriteDishes,
  review
}: Props) {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations('adminOrders');
  const [isPending, startTransition] = useTransition();

  // Past order details drawer states
  const [activePastOrderId, setActivePastOrderId] = useState<string | null>(null);
  const [pastOrderLoading, setPastOrderLoading] = useState(false);
  const [pastOrderDetail, setPastOrderDetail] = useState<any | null>(null);
  const [pastOrderItems, setPastOrderItems] = useState<any[]>([]);

  useEffect(() => {
    if (!activePastOrderId) {
      setPastOrderDetail(null);
      setPastOrderItems([]);
      return;
    }

    const fetchPastOrderDetails = async () => {
      setPastOrderLoading(true);
      try {
        const supabase = createClient();
        const { data: orderData, error: orderErr } = await supabase
          .from('orders')
          .select(
            'id, reference_code, customer_name, customer_email, customer_phone, order_type, status, delivery_address, delivery_postal_code, delivery_city, delivery_fee, items_subtotal, packaging_total, total_amount, other_charges_total, discount_total, payment_status, payment_method, estimated_time, rejection_reason, cancellation_reason, customer_notes, admin_notes, created_at, approved_at, preparing_at, ready_at, dispatched_at, completed_at'
          )
          .eq('id', activePastOrderId)
          .single();

        if (orderErr) throw orderErr;

        const { data: itemsData, error: itemsErr } = await supabase
          .from('order_items')
          .select('id, menu_item_id, item_name_en, item_name_pl, quantity, unit_price, line_total, customer_notes')
          .eq('order_id', activePastOrderId);

        if (itemsErr) throw itemsErr;

        setPastOrderDetail(orderData);
        setPastOrderItems(itemsData || []);
      } catch (err) {
        console.error('Error fetching past order details:', err);
      } finally {
        setPastOrderLoading(false);
      }
    };

    fetchPastOrderDetails();
  }, [activePastOrderId]);

  // Modal states
  const [modalType, setModalType] = useState<
    'confirm' | 'reject' | 'cancel' | 'updateEta' | 'complete' | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isRecalculating, setIsRecalculating] = useState(false);

  const handleRecalculateDistance = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsRecalculating(true);
    try {
      const res = await recalculateOrderDistanceAction(order.id);
      if (res.success) {
        setSuccessMessage('Delivery distance calculated successfully!');
        router.refresh();
      } else {
        setErrorMessage(res.error || 'Failed to calculate distance.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'An unexpected error occurred.');
    } finally {
      setIsRecalculating(false);
    }
  };

  // Map database status to translation-ready keys
  const mapDbStatusToKey = (status: string): string => {
    return status === 'approved' ? 'confirmed' : status;
  };

  const getStatusPillType = (
    status: string
  ): 'pending' | 'success' | 'warning' | 'error' | 'info' | 'neutral' => {
    switch (status) {
      case 'pending':
        return 'pending';
      case 'approved':
      case 'confirmed':
        return 'success';
      case 'preparing':
        return 'info';
      case 'ready_for_pickup':
        return 'success';
      case 'out_for_delivery':
        return 'info';
      case 'completed':
        return 'success';
      case 'rejected':
        return 'error';
      case 'cancelled':
        return 'warning';
      default:
        return 'neutral';
    }
  };

  const isTakeaway = order.order_type === 'takeaway';
  const mappedStatus = mapDbStatusToKey(order.status);


  const getLoyaltyTier = (orderCount: number) => {
    if (orderCount >= 50) {
      return {
        label: 'VIP / Gold',
        badgeClass: 'border-yellow-500 bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 font-bold uppercase tracking-wider'
      };
    }
    if (orderCount >= 20) {
      return {
        label: 'Silver',
        badgeClass: 'border-slate-300 bg-slate-300/10 text-slate-700 dark:text-slate-300 font-bold uppercase tracking-wider'
      };
    }
    if (orderCount >= 5) {
      return {
        label: 'Bronze',
        badgeClass: 'border-amber-700 bg-amber-700/10 text-amber-800 dark:text-amber-600 font-bold uppercase tracking-wider'
      };
    }
    return {
      label: 'Regular',
      badgeClass: 'border-border bg-muted/40 text-muted-foreground font-semibold uppercase tracking-wider'
    };
  };

  const handleExportCSV = () => {
    if (!pastOrders || pastOrders.length === 0) return;

    const headers = [
      'Order ID',
      'Date & Time (Europe/Warsaw)',
      'Order Type',
      'Total Amount (PLN)',
      'Delivery Fee (PLN)',
      'Payment Method',
      'Payment Status',
      'Status'
    ];

    const rows = pastOrders.map(o => {
      const orderIdShort = o.reference_code;
      const dateFormatted = formatDateTime(o.created_at);
      const orderType = o.order_type === 'delivery' ? 'Delivery' : 'Takeaway';
      const totalAmount = Number(o.total_amount).toFixed(2);
      const deliveryFee = Number(o.delivery_fee).toFixed(2);
      const paymentMethod = o.payment_method ? o.payment_method.replace(/_/g, ' ').toUpperCase() : 'N/A';
      const paymentStatus = o.payment_status ? o.payment_status.toUpperCase() : 'PENDING';
      const status = o.status ? o.status.toUpperCase() : 'PENDING';

      return [
        orderIdShort,
        dateFormatted,
        orderType,
        totalAmount,
        deliveryFee,
        paymentMethod,
        paymentStatus,
        status
      ];
    });

    const csvContent = [
      headers.map(h => `"${h.replace(/"/g, '""')}"`).join(','),
      ...rows.map(row => row.map(val => `"${val.replace(/"/g, '""')}"`).join(','))
    ].join('\r\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const customerNameSlug = order.customer_name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    link.setAttribute('download', `order_history_${customerNameSlug}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Action handlers
  const handleStartPreparing = () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    startTransition(async () => {
      const res = await startPreparingOrderAction(order.id);
      if (res.success) {
        setSuccessMessage(t('successUpdate'));
        router.refresh();
      } else {
        setErrorMessage(res.error || t('errorUpdate'));
      }
    });
  };

  const handleMarkReady = () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    startTransition(async () => {
      const res = await markOrderReadyAction(order.id);
      if (res.success) {
        setSuccessMessage(t('successUpdate'));
        router.refresh();
      } else {
        setErrorMessage(res.error || t('errorUpdate'));
      }
    });
  };

  const handleModalSubmit = async (data: any) => {
    if (!modalType) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    startTransition(async () => {
      let res: { success: boolean; error?: string } = { success: false };

      if (modalType === 'confirm') {
        res = await confirmOrderAction(order.id, data as number);
      } else if (modalType === 'reject') {
        res = await rejectOrderAction(order.id, data as string);
      } else if (modalType === 'cancel') {
        res = await cancelOrderAction(order.id, data as string);
      } else if (modalType === 'updateEta') {
        res = await updateOrderEtaAction(order.id, data as number);
      } else if (modalType === 'complete') {
        res = await completeOrderAction(order.id, data as boolean);
      }

      if (res.success) {
        setSuccessMessage(t('successUpdate'));
        setModalType(null);
        router.refresh();
      } else {
        setErrorMessage(res.error || t('errorUpdate'));
      }
    });
  };

  // Format dates
  const formatDateTime = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleString(locale==='pl'?'pl-PL':'en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Europe/Warsaw',
    });
  };

  const formatTime = (dateStr: string) => {
    return new Date(dateStr).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Europe/Warsaw',
    });
  };


  const pl=locale==='pl'
  const txt=(en:string,pol:string)=>pl?pol:en
  const delivery=order.order_type==='delivery'
  const terminal=['completed','rejected','cancelled'].includes(order.status)
  const elapsed=(start:string|null,end:string|null)=>{
    if(!start||!end)return '—'
    const seconds=Math.round((Date.parse(end)-Date.parse(start))/1000)
    if(seconds<0||!Number.isFinite(seconds))return '—'
    return seconds<60?seconds+' s':Math.round(seconds/60)+' min'
  }
  const difference=order.estimated_time&&order.completed_at?
    Math.round((Date.parse(order.completed_at)-Date.parse(order.estimated_time))/60000):null
  const typeLabel=channel(order,pl)
  const actionable=!terminal&&!(delivery&&order.status==='ready_for_pickup')
  return (
    <div className="ot-details">
      <Link className="ot-back" href="/admin/orders"><ArrowLeft size={17}/>{t('backToOrders')}</Link>
      <header className="ot-row ot-heading">
        <div>
          <div className="ot-row">
            <h1>{txt('Order','Zamówienie')} {order.reference_code}</h1>
            <StatusPill status={getStatusPillType(order.status)} label={t(('status.'+mappedStatus) as any)}/>
          </div>
          <p>{typeLabel} · {formatDateTime(order.created_at)}</p>
        </div>
        <div className="ot-amount"><strong>{money(order.total_amount,pl)}</strong><Payment order={order}/></div>
      </header>
      {/* Alerts */}
      {errorMessage && (
        <div className="p-3 text-xs bg-red-500/10 border border-red-500/30 rounded text-red-600 [.admin-theme_&]:text-red-800 dark:text-red-400 text-center leading-relaxed">
          {errorMessage}
        </div>
      )}
      {successMessage && (
        <div className="p-3 text-xs bg-green-500/10 border border-green-500/30 rounded text-green-600 [.admin-theme_&]:text-green-800 dark:text-green-400 text-center leading-relaxed">
          {successMessage}
        </div>
      )}

      {/* Loading state */}
      {isPending && (
        <div className="flex justify-center py-4">
          <GoldSpinner />
        </div>
      )}


      {actionable&&<div className="ot-controls ot-actions">
              {/* Confirm */}
              {order.status === 'pending' && (
                <>
                  <Button
                    onClick={() => setModalType('confirm')}
                    disabled={isPending}
                    className="bg-green-600 hover:bg-green-700 text-white font-bold text-[10px] uppercase tracking-wider px-4 py-2"
                  >
                    {t('confirmButton')}
                  </Button>
                  <Button
                    onClick={() => setModalType('reject')}
                    disabled={isPending}
                    variant="outline" className="border border-red-500/25 bg-transparent hover:bg-red-500/10 text-red-400 font-bold text-[10px] uppercase tracking-wider px-4 py-2"
                  >
                    {t('rejectButton')}
                  </Button>
                </>
              )}

              {/* Start Preparing */}
              {order.status === 'approved' && (
                <Button
                  onClick={handleStartPreparing}
                  disabled={isPending}
                  className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10px] uppercase tracking-wider px-4 py-2"
                >
                  {t('startPreparing')}
                </Button>
              )}

              {/* Mark Ready / Dispatch */}
              {(order.status === 'approved' || order.status === 'preparing') && (
                <Button
                  onClick={handleMarkReady}
                  disabled={isPending}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-[10px] uppercase tracking-wider px-4 py-2"
                >
                  {t('markReady')}
                </Button>
              )}

              {/* Complete */}
              {(((isTakeaway || order.order_type === 'dine_in') && order.status === 'ready_for_pickup') ||
                (order.order_type === 'delivery' && order.status === 'out_for_delivery')) && (
                <Button
                  onClick={() => setModalType('complete')}
                  disabled={isPending}
                  className="bg-green-600 hover:bg-green-700 text-white font-bold text-[10px] uppercase tracking-wider px-4 py-2"
                >
                  {order.order_type === 'dine_in' ? (locale === 'pl' ? 'Podano' : 'Mark Served') : t('completeButton')}
                </Button>
              )}

              {/* Update ETA */}
              {(order.status === 'approved' || order.status === 'preparing') && (
                <Button
                  onClick={() => setModalType('updateEta')}
                  disabled={isPending}
                  className="border border-primary/20 bg-transparent hover:bg-primary/5 text-primary font-bold text-[10px] uppercase tracking-wider px-4 py-2"
                >
                  {t('updateEta')}
                </Button>
              )}

              {/* Cancel */}
              {['approved', 'preparing', 'pending'].includes(order.status) && (
                <Button
                  onClick={() => setModalType('cancel')}
                  disabled={isPending}
                  variant="outline" className="border border-red-500/25 bg-transparent hover:bg-red-500/10 text-red-400 font-bold text-[10px] uppercase tracking-wider px-4 py-2"
                >
                  {t('cancelButton')}
                </Button>
              )}

      </div>}
      <div className="ot-columns">
        <section className="ot-sheet ot-guest">
          <h2><User size={19}/>{order.customer_name}</h2>
          {order.customer_phone&&<a className="ot-link" href={'tel:'+order.customer_phone}><Phone size={16}/>{order.customer_phone}</a>}
          {order.customer_email&&<a className="ot-link" href={'mailto:'+order.customer_email}><Mail size={16}/>{order.customer_email}</a>}
          <Address order={order}/>
          {delivery&&<>
            <div className="ot-row ot-route">
              <strong>{txt('Driver','Kierowca')} · {order.driver_name||(order.has_driver?txt('Assigned','Przypisany'):txt('Unassigned','Nieprzypisany'))}</strong>
              {order.delivery_distance_car_meters!=null&&<span>{(order.delivery_distance_car_meters/1000).toFixed(1)} km
                {order.delivery_duration_car_seconds!=null&&' · '+Math.ceil(order.delivery_duration_car_seconds/60)+' min'}</span>}
            </div>
            {order.status==='ready_for_pickup'&&<Link className="ot-button solid" href="/admin/delivery">{txt('Open dispatch','Przejdź do dostaw')}</Link>}
            <details><summary>{txt('Route details','Szczegóły trasy')}</summary>
              <p>{order.delivery_geocoded_address}</p>
              {order.delivery_latitude!=null&&order.delivery_longitude!=null&&<p>{order.delivery_latitude}, {order.delivery_longitude}</p>}
              {order.delivery_distance_walk_meters!=null&&<p>{txt('Walking','Pieszo')} · {(order.delivery_distance_walk_meters/1000).toFixed(1)} km
                {order.delivery_duration_walk_seconds!=null&&' · '+Math.ceil(order.delivery_duration_walk_seconds/60)+' min'}</p>}
              {order.suggested_delivery_fee_amount!=null&&<p>{txt('Suggested fee','Sugerowana opłata')} · {money(order.suggested_delivery_fee_amount,pl)}</p>}
              {order.delivery_distance_error&&<p role="alert">{order.delivery_distance_error}</p>}
              {order.delivery_distance_calculated_at&&<small>{formatDateTime(order.delivery_distance_calculated_at)}</small>}
              <button className="ot-button" onClick={handleRecalculateDistance} disabled={isRecalculating}>
                {isRecalculating?'…':txt('Recalculate distance','Przelicz odległość')}
              </button>
            </details>
          </>}
        </section>
        <div className="ot-bill">
          <Receipt items={itemError?null:items} order={order}/>
          {order.admin_notes&&<p className="ot-note"><b>{t('adminNotes')}</b>{order.admin_notes}</p>}
          {(order.rejection_reason||order.cancellation_reason)&&<p className="ot-note"><b>{txt('Reason','Powód')}</b>{order.rejection_reason||order.cancellation_reason}</p>}
          {review&&<section className="ot-sheet"><h2><Star size={18}/>{txt('Customer review','Ocena klienta')} · {review.rating}/5</h2>{review.comment&&<p>{review.comment}</p>}</section>}
        </div>
        <section className="ot-sheet ot-events">
          <h2><Clock size={18}/>{t('orderTimeline')}</h2>
          <ol>
            <li><div>{t('orderCreated')}<time dateTime={order.created_at}>{formatTime(order.created_at)}</time></div></li>
            {timeline.map(event=><li key={event.id}>
              <div>{t(('status.'+mapDbStatusToKey(event.new_status)) as any)}
                <time dateTime={event.created_at} title={formatDateTime(event.created_at)}>{formatTime(event.created_at)}</time>
              </div>
              {event.profiles&&<small>{event.profiles.full_name} · {event.profiles.role}</small>}
            </li>)}
          </ol>
          <dl>
            {order.estimated_time&&<div><dt>{txt('Target time','Planowany czas')}</dt><dd>{formatTime(order.estimated_time)}</dd></div>}
            {order.ready_at&&<div><dt>{txt('Preparation','Przygotowanie')}</dt><dd>{elapsed(order.preparing_at||order.approved_at,order.ready_at)}</dd></div>}
            {delivery&&order.dispatched_at&&order.completed_at&&<div><dt>{txt('On the road','W drodze')}</dt><dd>{elapsed(order.dispatched_at,order.completed_at)}</dd></div>}
            {order.completed_at&&<div><dt>{txt('Total time','Całkowity czas')}</dt><dd>{elapsed(order.created_at,order.completed_at)}</dd></div>}
            {difference!=null&&<div><dt>{txt('Timing','Terminowość')}</dt><dd>{difference===0?txt('On time','Na czas'):Math.abs(difference)+' min '+(difference>0?txt('late','później'):txt('early','wcześniej'))}</dd></div>}
          </dl>
          <details><summary>{txt('Technical ID','Identyfikator techniczny')}</summary><code>{order.id}</code></details>
        </section>
      </div>
      {order.customer_email&&<details className="ot-sheet ot-history"><summary>{txt('Customer history','Historia klienta')}</summary>
          {crmStats && (
            <PremiumCard hoverable={false} className="border-primary/25 bg-card p-6 space-y-5">
              <div className="flex justify-between items-center border-b border-border pb-2">
                <h3 className="text-lg font-serif font-bold text-primary tracking-wide">
                  {txt('Customer summary','Podsumowanie klienta')}
                </h3>
                <span className={`text-[10px] uppercase font-bold tracking-widest px-2.5 py-1 rounded border ${getLoyaltyTier(crmStats.totalOrders).badgeClass}`}>
                  {getLoyaltyTier(crmStats.totalOrders).label} Tier
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {/* Total Orders */}
                <div className="p-3.5 bg-background border border-border rounded-lg space-y-1">
                  <span className="text-[9px] uppercase tracking-wider text-muted-foreground/60 block font-semibold">Total Completed Orders</span>
                  <span className="text-xl font-bold text-foreground font-mono">{crmStats.totalOrders}</span>
                </div>

                {/* Lifetime Value */}
                <div className="p-3.5 bg-background border border-border rounded-lg space-y-1">
                  <span className="text-[9px] uppercase tracking-wider text-muted-foreground/60 block font-semibold">Lifetime Value (LTV)</span>
                  <span className="text-xl font-bold text-primary font-mono">{crmStats.ltv.toFixed(2)} PLN</span>
                </div>

                {/* Average Order Value */}
                <div className="p-3.5 bg-background border border-border rounded-lg space-y-1">
                  <span className="text-[9px] uppercase tracking-wider text-muted-foreground/60 block font-semibold">Average Order Value (AOV)</span>
                  <span className="text-xl font-bold text-foreground font-mono">{crmStats.aov.toFixed(2)} PLN</span>
                </div>
              </div>

              {/* Favorite Dishes */}
              {favoriteDishes && favoriteDishes.length > 0 && (
                <div className="space-y-2 pt-2">
                  <span className="text-[9px] uppercase tracking-wider text-muted-foreground/60 block font-semibold">Favorite Dishes</span>
                  <div className="grid grid-cols-1 gap-2">
                    {favoriteDishes.map((dish, i) => (
                      <div key={i} className="flex justify-between items-center px-3 py-2 bg-background border border-border rounded text-xs">
                        <span className="font-semibold text-foreground/90">{menuName(locale, dish.nameEn, dish.namePl)}</span>
                        <span className="font-mono text-primary font-bold text-[10px] px-2 py-0.5 rounded bg-primary/10 border border-primary/10">{dish.count} ordered</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </PremiumCard>
          )}
      {/* Historical Order Table */}
      {pastOrders && pastOrders.length > 0 && (
        <PremiumCard hoverable={false} className="border-border bg-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-border pb-3 gap-3">
            <div>
              <h3 className="text-lg font-serif font-bold text-primary tracking-wide">
                {txt('Order history','Historia zamówień')}
              </h3>
              <p className="text-xs text-muted-foreground/60 mt-0.5">
                {txt('Previous orders','Poprzednie zamówienia')}
              </p>
            </div>
            <Button
              onClick={handleExportCSV}
              className="border border-primary/20 bg-primary/5 hover:bg-primary/10 text-primary text-xs font-bold uppercase tracking-wider px-4 py-2 flex items-center gap-2 self-start sm:self-center"
            >
              <Download className="w-4 h-4" />
              Export to CSV
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="dd-records w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/30 text-muted-foreground uppercase tracking-widest text-[9px] font-bold">
                  <th className="p-3">Order ID</th>
                  <th className="p-3">Date & Time</th>
                  <th className="p-3">Type</th>
                  <th className="p-3">Total Amount</th>
                  <th className="p-3">Payment Method</th>
                  <th className="p-3">Payment Status</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pastOrders.map((o) => {
                  const orderIdShort = o.reference_code;
                  const dateFormatted = formatDateTime(o.created_at);
                  const totalFormatted = `${Number(o.total_amount).toFixed(2)} PLN`;
                  const paymentMethod = o.payment_method ? o.payment_method.replace(/_/g, ' ') : 'N/A';
                  
                  return (
                    <tr
                      key={o.id}
                      onClick={() => setActivePastOrderId(o.id)}
                      className="hover:bg-muted/40 transition-colors cursor-pointer"
                    >
                      <td data-label="Order ID" className="p-3 font-mono font-bold text-foreground">#{orderIdShort}</td>
                      <td data-label="Date & Time" className="p-3 text-muted-foreground">{dateFormatted}</td>
                      <td data-label="Type" className="p-3 capitalize text-foreground">{o.order_type}</td>
                      <td data-label="Total Amount" className="p-3 font-mono font-semibold text-primary">{totalFormatted}</td>
                      <td data-label="Payment Method" className="p-3 capitalize text-muted-foreground">{paymentMethod}</td>
                      <td data-label="Payment Status" className="p-3">
                        <span className={`text-[10px] font-semibold uppercase tracking-wider ${
                          o.payment_status === 'paid' ? 'text-green-500' : 'text-yellow-500'
                        }`}>
                          {o.payment_status}
                        </span>
                      </td>
                      <td data-label="Status" className="p-3">
                        <StatusPill
                          status={getStatusPillType(o.status)}
                          label={t(`status.${o.status === 'approved' ? 'confirmed' : o.status}` as any)}
                        />
                      </td>
                      <td data-label="Actions" className="p-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActivePastOrderId(o.id);
                          }}
                          className="text-primary hover:text-primary-foreground hover:bg-primary/20 text-xs font-semibold px-2.5 py-1.5 h-auto"
                        >
                          View Details
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </PremiumCard>
      )}
      </details>}
      {/* Past Order Side Drawer */}
      <LazyMotion features={domAnimation}>
        <AnimatePresence>
          {activePastOrderId && (
            <>
              {/* Backdrop */}
              <m.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.6 }}
                exit={{ opacity: 0 }}
                onClick={() => setActivePastOrderId(null)}
                className="fixed inset-0 bg-black backdrop-blur-xs z-50 cursor-pointer"
              />

              {/* Sliding Panel */}
              <m.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                className="fixed inset-y-0 right-0 w-full max-w-lg bg-card border-l border-border shadow-2xl z-50 flex flex-col h-full font-sans"
              >
              {/* Drawer Header */}
              <div className="flex justify-between items-center px-6 py-4 border-b border-border bg-muted/20">
                <div>
                  <h3 className="text-lg font-serif font-bold text-primary">
                    Past Order Details
                  </h3>
                  <p className="text-[10px] text-muted-foreground/60 font-mono mt-0.5 select-all">
                    Order ID: #{pastOrders?.find(o=>o.id===activePastOrderId)?.reference_code}
                  </p>
                </div>
                <Button
                  onClick={() => setActivePastOrderId(null)}
                  variant="ghost"
                  className="w-8 h-8 rounded-full p-0 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  <X className="w-5 h-5" />
                </Button>
              </div>

              {/* Drawer Body */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6 select-text">
                {pastOrderLoading ? (
                  <div className="flex justify-center items-center h-48">
                    <GoldSpinner />
                  </div>
                ) : pastOrderDetail ? (
                  <>
                    {/* Status Overview */}
                    <div className="flex justify-between items-center bg-background border border-border rounded-lg p-4">
                      <div>
                        <span className="text-[9px] uppercase tracking-wider text-muted-foreground/60 block">Order Status</span>
                        <div className="mt-1">
                          <StatusPill
                            status={getStatusPillType(pastOrderDetail.status)}
                            label={t(`status.${pastOrderDetail.status === 'approved' ? 'confirmed' : pastOrderDetail.status}` as any)}
                          />
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-[9px] uppercase tracking-wider text-muted-foreground/60 block">Order Type</span>
                        <span className="text-sm font-semibold capitalize text-foreground mt-1 block">
                          {pastOrderDetail.order_type}
                        </span>
                      </div>
                    </div>

                    {/* Timeline Info */}
                    <div className="space-y-2.5 bg-background border border-border rounded-lg p-4 text-xs">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Order Date:</span>
                        <span className="font-medium text-foreground">{formatDateTime(pastOrderDetail.created_at)}</span>
                      </div>
                      {pastOrderDetail.completed_at && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Completed Date:</span>
                          <span className="font-medium text-foreground">{formatDateTime(pastOrderDetail.completed_at)}</span>
                        </div>
                      )}
                      {pastOrderDetail.approved_at && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Confirmed Date:</span>
                          <span className="font-medium text-foreground">{formatDateTime(pastOrderDetail.approved_at)}</span>
                        </div>
                      )}
                    </div>

                    {/* Order Items */}
                    <div className="space-y-3 bg-background border border-border rounded-lg p-4">
                      <span className="text-[9px] uppercase tracking-wider text-muted-foreground/60 block font-bold">Items Ordered</span>
                      <div className="divide-y divide-border/60">
                        {pastOrderItems.map((item) => (
                          <div key={item.id} className="py-2.5 first:pt-0 last:pb-0 flex justify-between text-xs">
                            <div className="space-y-0.5 pr-2">
                              <span className="font-semibold text-foreground">{menuName(locale, item.item_name_en, item.item_name_pl)}</span>
                              <span className="text-[10px] font-mono text-muted-foreground/60 block">
                                {item.quantity} × {Number(item.unit_price).toFixed(2)} PLN
                              </span>
                              {item.spice_level_snapshot !== null && item.spice_level_snapshot !== undefined && (
                                <span className="text-[10px] text-amber-500 font-semibold block">Spice level: {item.spice_level_snapshot}/5</span>
                              )}
                            </div>
                            <span className="font-mono text-foreground font-semibold whitespace-nowrap">
                              {Number(item.line_total).toFixed(2)} PLN
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Delivery details if applicable */}
                    {pastOrderDetail.order_type === 'delivery' && (
                      <div className="p-4 bg-background border border-border rounded-lg space-y-2 text-xs">
                        <span className="text-[9px] uppercase tracking-wider text-muted-foreground/60 block font-bold">Delivery Location</span>
                        <div className="flex gap-2.5 items-start">
                          <MapPin className="w-4 h-4 text-primary flex-shrink-0 mt-0.5" />
                          <div>
                            <span className="font-medium text-foreground leading-relaxed">
                              {pastOrderDetail.delivery_address}
                              {pastOrderDetail.delivery_apartment && `, ${pastOrderDetail.delivery_apartment}`}
                              {pastOrderDetail.delivery_postal_code && `, ${pastOrderDetail.delivery_postal_code}`}
                              {pastOrderDetail.delivery_city && ` ${pastOrderDetail.delivery_city}`}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Payment Info */}
                    <div className="grid grid-cols-2 gap-4">
                      <div className="p-3.5 bg-background border border-border rounded-lg text-xs space-y-1">
                        <span className="text-[9px] uppercase tracking-wider text-muted-foreground/60 block">Payment Method</span>
                        <span className="font-semibold capitalize text-foreground font-sans block">
                          {pastOrderDetail.payment_method ? pastOrderDetail.payment_method.replace(/_/g, ' ') : 'N/A'}
                        </span>
                      </div>
                      <div className="p-3.5 bg-background border border-border rounded-lg text-xs space-y-1">
                        <span className="text-[9px] uppercase tracking-wider text-muted-foreground/60 block">Payment Status</span>
                        <span className={`font-bold uppercase tracking-wider text-xs block ${
                          pastOrderDetail.payment_status === 'paid' ? 'text-green-500' : 'text-yellow-500'
                        }`}>
                          {pastOrderDetail.payment_status || 'pending'}
                        </span>
                      </div>
                    </div>

                    {/* Pricing details */}
                    <div className="p-4 bg-background border border-border rounded-lg text-xs space-y-2">
                      <div className="flex justify-between text-muted-foreground">
                        <span>Items Subtotal</span>
                        <span className="font-mono">{Number(pastOrderDetail.items_subtotal).toFixed(2)} PLN</span>
                      </div>
                      {Number(pastOrderDetail.packaging_total) > 0 && (
                        <div className="flex justify-between text-muted-foreground">
                          <span>Packaging Fee</span>
                          <span className="font-mono">{Number(pastOrderDetail.packaging_total).toFixed(2)} PLN</span>
                        </div>
                      )}
                      {pastOrderDetail.order_type === 'delivery' && (
                        <div className="flex justify-between text-muted-foreground">
                          <span>Delivery Fee</span>
                          <span className="font-mono">{Number(pastOrderDetail.delivery_fee).toFixed(2)} PLN</span>
                        </div>
                      )}
                      <div className="flex justify-between text-foreground font-bold text-sm pt-2.5 border-t border-border/60">
                        <span>Total Amount</span>
                        <span className="text-primary font-mono text-base font-bold">
                          {Number(pastOrderDetail.total_amount).toFixed(2)} PLN
                        </span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="text-center text-muted-foreground py-8">
                    Failed to load order details.
                  </div>
                )}
              </div>
              </m.div>
            </>
          )}
        </AnimatePresence>
      </LazyMotion>

      {/* Modals */}
      {modalType === 'confirm' && (
        <ConfirmOrderModal
          isOpen={true}
          onClose={() => setModalType(null)}
          orderType={order.order_type}
          onSubmit={handleModalSubmit}
          order={order}
        />
      )}

      {modalType === 'reject' && (
        <RejectOrderModal
          isOpen={true}
          onClose={() => setModalType(null)}
          onSubmit={handleModalSubmit}
        />
      )}

      {modalType === 'cancel' && (
        <CancelOrderModal
          isOpen={true}
          onClose={() => setModalType(null)}
          onSubmit={handleModalSubmit}
        />
      )}

      {modalType === 'updateEta' && (
        <UpdateEtaModal
          isOpen={true}
          onClose={() => setModalType(null)}
          orderType={order.order_type}
          onSubmit={handleModalSubmit}
        />
      )}

      {modalType === 'complete' && (
        <CompleteOrderModal
          isOpen={true}
          onClose={() => setModalType(null)}
          orderType={order.order_type}
          onSubmit={handleModalSubmit}
        />
      )}
    </div>
  );
}
