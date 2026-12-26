'use client';

import { menuName } from '@/lib/admin/menu-name';
import React, { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  ChefHat,
  Truck,
  ShoppingBag,
  Clock,
  Timer,
  AlertTriangle,
  Flame,
  MessageSquare,
  Check,
  ChevronDown,
  ChevronUp,
  Layers,
} from 'lucide-react';
import {
  groupKitchenTickets,
  isServedKitchenStatus,
  type KdsOrder,
  type KdsOrderItem,
  type KdsTicketGroup,
} from '@/lib/kds/ticket-groups';

export type { KdsOrder, KdsOrderItem };

type Props = {
  group?: KdsTicketGroup;
  order?: KdsOrder;
  onStartPreparing: (id: string) => void;
  onMarkReady: (id: string) => void;
  onAcknowledgeOrder?: (id: string) => void;
  isOffline?: boolean;
  isPending?: boolean;
  pendingOrderIds?: Set<string>;
  newOrderIds?: Set<string>;
  unseenOrderIds?: Set<string>;
  isNew?: boolean;
  isUnseen?: boolean;
  theme?: 'dark' | 'light';
};

/** Spice level indicator */
function SpiceIndicator({ level }: { level: number }) {
  if (level <= 0) return null;
  return (
    <span className="inline-flex items-center gap-0.5 text-orange-400" title={`Spice: ${level}/5`}>
      {Array.from({ length: Math.min(level, 5) }).map((_, i) => (
        <Flame key={i} className="w-3 h-3" />
      ))}
    </span>
  );
}

function formatElapsed(startTime: string | null): string {
  if (!startTime) return '0m';
  const diff = Math.max(0, Date.now() - new Date(startTime).getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

/** Elapsed time display */
function useElapsedTime(startTime: string | null) {
  const [elapsed, setElapsed] = useState(() => formatElapsed(startTime));

  useEffect(() => {
    if (!startTime) return;
    setElapsed(formatElapsed(startTime));
    const interval = setInterval(() => {
      setElapsed(formatElapsed(startTime));
    }, 15000);
    return () => clearInterval(interval);
  }, [startTime]);

  return elapsed;
}

/** ETA countdown */
function useEtaCountdown(estimatedTime: string | null) {
  const [eta, setEta] = useState<{ text: string; isOverdue: boolean; minsLeft: number }>({
    text: '',
    isOverdue: false,
    minsLeft: Infinity,
  });

  useEffect(() => {
    if (!estimatedTime) return;

    const update = () => {
      const diff = new Date(estimatedTime).getTime() - Date.now();
      const minsLeft = Math.round(diff / 60000);
      const isOverdue = minsLeft < 0;
      const absMins = Math.abs(minsLeft);
      const hrs = Math.floor(absMins / 60);
      const remainMins = absMins % 60;
      const text = hrs > 0 ? `${hrs}h ${remainMins}m` : `${remainMins}m`;

      setEta({
        text: isOverdue ? `${text} overdue` : text,
        isOverdue,
        minsLeft,
      });
    };

    update();
    const interval = setInterval(update, 30000);
    return () => clearInterval(interval);
  }, [estimatedTime]);

  return eta;
}

function RoundBlock({
  round,
  roundIndex,
  totalRounds,
  isGroupedSession,
  isLight,
  borderClass,
  subBgClass,
  qtyBgClass,
  offsetRingClass,
  isDelivery,
  isDineIn,
  isPending,
  isOffline,
  isNewRound,
  isUnseenRound,
  onStartPreparing,
  onMarkReady,
  onAcknowledgeOrder,
}: {
  round: KdsOrder;
  roundIndex: number;
  totalRounds: number;
  isGroupedSession: boolean;
  isLight: boolean;
  borderClass: string;
  subBgClass: string;
  qtyBgClass: string;
  offsetRingClass: string;
  isDelivery: boolean;
  isDineIn: boolean;
  isPending: boolean;
  isOffline: boolean;
  isNewRound: boolean;
  isUnseenRound: boolean;
  onStartPreparing: (id: string) => void;
  onMarkReady: (id: string) => void;
  onAcknowledgeOrder?: (id: string) => void;
}) {
  const locale = useLocale();
  const t = useTranslations('kds');
  const elapsed = useElapsedTime(round.approved_at || round.created_at);
  const eta = useEtaCountdown(round.estimated_time);
  const isServed = isServedKitchenStatus(round.status);
  const isAddOn = isGroupedSession && roundIndex > 0 && !isServed;
  const roundRef = `#${round.reference_code}`;

  return (
    <div
      className={`kitchen-round ${isServed ? 'kitchen-round-served' : ''} ${
        isUnseenRound && !isServed ? 'bg-amber-500/10' : ''
      }`}
      data-round-stage={round.status}
    >
      {/* Round Header Ribbon (shown for add-ons, served history, or multi-round visits) */}
      {(isGroupedSession && totalRounds > 1) || isServed ? (
        <div className="px-3 pt-2">
          {isServed ? (
            <div className="kitchen-served-banner">
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                <span>
                  {t('servedLabel')} · {t('roundLabel')} {roundIndex + 1} ({roundRef})
                </span>
              </span>
              <span className="font-mono text-[11px] opacity-80">{elapsed}</span>
            </div>
          ) : isAddOn ? (
            <div className={`kitchen-addon-banner ${isNewRound || isUnseenRound ? 'animate-pulse' : ''}`}>
              <span>
                {t('addOnRound')} · {t('roundLabel')} {roundIndex + 1} ({roundRef})
              </span>
              <span className="font-mono flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {elapsed}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Time Bar (single-round or Round 1 active header) */}
      {!isServed && !(isGroupedSession && roundIndex > 0) && (
        <div className={`ticket-time px-3 py-1.5 flex items-center justify-between text-xs ${subBgClass} border-b ${borderClass}`}>
          <div className="flex items-center gap-1.5 text-muted-foreground/70">
            <Clock className="w-3.5 h-3.5" />
            <span>
              {t('elapsed')}:{' '}
              <strong className={isLight ? 'text-foreground font-bold' : 'text-white/80'}>{elapsed}</strong>
            </span>
            {isGroupedSession && totalRounds > 1 && (
              <span className="ml-2 text-[11px] font-mono opacity-75">
                · {t('roundLabel')} {roundIndex + 1} ({roundRef})
              </span>
            )}
          </div>

          {round.estimated_time && (
            <div
              className={`flex items-center gap-1.5 font-mono font-bold ${
                eta.isOverdue ? 'text-red-400' : eta.minsLeft <= 10 ? 'text-orange-400' : 'text-green-400/80'
              }`}
            >
              <Timer className="w-3.5 h-3.5" />
              <span>{eta.text}</span>
              {eta.isOverdue && <AlertTriangle className="w-3.5 h-3.5 text-red-400" />}
            </div>
          )}
        </div>
      )}

      {/* Items List */}
      <div className="ticket-dishes px-3 py-2.5 space-y-1.5">
        {round.items.map((item) => (
          <div key={item.id} className="flex items-start gap-2.5">
            <span className={`flex-shrink-0 w-7 h-7 rounded flex items-center justify-center text-sm font-black ${qtyBgClass}`}>
              {item.quantity}
            </span>

            <div className="flex-1 min-w-0">
              <p className={`ticket-name text-sm font-semibold leading-tight ${isLight ? 'text-foreground' : 'text-white'}`}>
                {menuName(locale, item.item_name_en, item.item_name_pl)}
              </p>

              {!isServed && (
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  {item.allergens_snapshot && item.allergens_snapshot.length > 0 && (
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded ${
                        isLight ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-red-500/10 text-red-400/90'
                      }`}
                    >
                      ⚠ {item.allergens_snapshot.join(', ')}
                    </span>
                  )}
                  <SpiceIndicator level={item.spice_level_snapshot} />
                </div>
              )}

              {(item.customer_notes || item.kitchen_notes) && (
                <div className="mt-1 space-y-0.5">
                  {item.customer_notes && (
                    <p className={`text-[11px] italic flex items-start gap-1 ${isLight ? 'text-amber-800' : 'text-amber-300/80'}`}>
                      <MessageSquare className="w-3 h-3 mt-0.5 flex-shrink-0" />
                      {item.customer_notes}
                    </p>
                  )}
                  {item.kitchen_notes && (
                    <p className={`text-[11px] italic flex items-start gap-1 ${isLight ? 'text-cyan-800' : 'text-cyan-300/80'}`}>
                      <ChefHat className="w-3 h-3 mt-0.5 flex-shrink-0" />
                      {item.kitchen_notes}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Round Customer Notes */}
      {round.customer_notes && !isServed && (
        <div className="px-3 pb-2">
          <div
            className={`p-2 rounded text-[11px] italic ${
              isLight ? 'bg-amber-50 border border-amber-200 text-amber-800' : 'bg-amber-500/5 border border-amber-500/15 text-amber-300/80'
            }`}
          >
            <span className="font-bold text-amber-600 dark:text-amber-400 uppercase text-[9px] tracking-wider block mb-0.5 not-italic">
              {t('customerNote')}
            </span>
            {round.customer_notes}
          </div>
        </div>
      )}

      {/* Action Button (instant optimistic per-round) */}
      {!isServed && (
        <div className={`px-3 pb-3 pt-2 border-t ${borderClass} space-y-1.5`}>
          {isUnseenRound && onAcknowledgeOrder && (
            <button
              type="button"
              onClick={() => onAcknowledgeOrder(round.id)}
              className="w-full py-2 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors"
            >
              <Check className="w-4 h-4" />
              <span>{locale === 'pl' ? 'Potwierdź odbiór alertu' : 'Acknowledge Ticket Alert'}</span>
            </button>
          )}
          {round.status === 'approved' && (
            <button
              type="button"
              onClick={() => onStartPreparing(round.id)}
              disabled={isPending || isOffline}
              className={`kitchen-round-action w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-black font-black text-sm uppercase tracking-widest transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-amber-400 focus:ring-offset-2 ${offsetRingClass}`}
              aria-label={`${t('startPreparing')} ${roundRef}`}
            >
              <span className="flex items-center justify-center gap-2">
                <ChefHat className="w-5 h-5" />
                <span>{t('startPreparing')}</span>
              </span>
            </button>
          )}

          {round.status === 'preparing' && (
            <button
              type="button"
              onClick={() => onMarkReady(round.id)}
              disabled={isPending || isOffline}
              className={`kitchen-round-action w-full py-2.5 rounded-lg font-black text-sm uppercase tracking-widest transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-offset-2 ${offsetRingClass} ${
                isDelivery
                  ? 'bg-blue-500 hover:bg-blue-600 active:bg-blue-700 text-white focus:ring-blue-400'
                  : isDineIn
                    ? 'bg-purple-600 hover:bg-purple-700 active:bg-purple-800 text-white focus:ring-purple-500'
                    : 'bg-green-500 hover:bg-green-600 active:bg-green-700 text-white focus:ring-green-400'
              }`}
              aria-label={`${isDineIn ? t('readyToServe') : t('markReady')} ${roundRef}`}
            >
              <span className="flex items-center justify-center gap-2">
                {isDelivery ? (
                  <Truck className="w-5 h-5" />
                ) : isDineIn ? (
                  <ChefHat className="w-5 h-5" />
                ) : (
                  <ShoppingBag className="w-5 h-5" />
                )}
                <span>{isDineIn ? t('readyToServe') : t('markReady')}</span>
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function KdsOrderCard({
  group: groupProp,
  order: orderProp,
  onStartPreparing,
  onMarkReady,
  onAcknowledgeOrder,
  isPending = false,
  isOffline = false,
  pendingOrderIds,
  newOrderIds,
  unseenOrderIds,
  isNew = false,
  isUnseen = false,
  theme = 'light',
}: Props) {
  const t = useTranslations('kds');
  const [showAllServed, setShowAllServed] = useState(false);

  const resolvedGroup =
    groupProp ||
    (orderProp ? groupKitchenTickets([orderProp], false)[0] : undefined);

  if (!resolvedGroup) return null;

  const isDelivery = resolvedGroup.orderType === 'delivery';
  const isDineIn = resolvedGroup.orderType === 'dine_in';
  const rounds = resolvedGroup.rounds;
  const primaryActive = resolvedGroup.activeRounds[0] ?? rounds[rounds.length - 1];
  const cardStage = resolvedGroup.hasNew ? 'approved' : primaryActive.status;
  const headerRef = `#${primaryActive.reference_code}`;

  const groupHasUnseen =
    isUnseen || Boolean(unseenOrderIds && rounds.some((r) => unseenOrderIds.has(r.id)));
  const groupHasNewAnim =
    isNew || Boolean(newOrderIds && rounds.some((r) => newOrderIds.has(r.id)));

  const servedCount = resolvedGroup.servedRounds.length;
  const hiddenServedCount = !showAllServed && servedCount > 2 ? servedCount - 1 : 0;
  const visibleRounds = rounds.filter((r, idx) => {
    if (!isServedKitchenStatus(r.status)) return true;
    if (showAllServed || servedCount <= 2) return true;
    // Always display at least the most recently served round crossed out for context
    const servedIdx = resolvedGroup.servedRounds.findIndex((sr) => sr.id === r.id);
    return servedIdx >= servedCount - 1 || idx === rounds.length - 1;
  });

  const isLight = theme === 'light';
  const bgClass = isLight
    ? 'bg-card border border-border text-foreground rounded-lg'
    : 'bg-[#38251d] border border-white/10 text-white rounded-lg';
  const borderClass = isLight ? 'border-border' : 'border-white/5';
  const textClass = isLight ? 'text-foreground font-semibold' : 'text-white font-mono font-black';
  const subBgClass = isLight ? 'bg-muted/30' : 'bg-white/[0.02]';
  const qtyBgClass = isLight ? 'bg-muted text-foreground' : 'bg-white/10 text-white';
  const offsetRingClass = isLight ? 'focus:ring-offset-white' : 'focus:ring-offset-[#0B1128]';

  return (
    <div
      className={`
        ${bgClass} overflow-hidden
        border-l-4 ${
          resolvedGroup.hasNew ? 'border-l-amber-400' : 'border-l-blue-500'
        }
        ${
          groupHasUnseen
            ? 'ring-2 ring-amber-500 shadow-[0_0_15px_rgba(245,158,11,0.45)] border-amber-500/50'
            : groupHasNewAnim
              ? 'ring-2 ring-amber-400/50 animate-pulse-once'
              : ''
        }
        transition-all duration-150
      `}
      role="article"
      data-stage={cardStage}
      aria-label={`${t('order')} ${headerRef} — ${
        isDineIn
          ? resolvedGroup.tableNumber
            ? `Table ${resolvedGroup.tableNumber}`
            : 'Dine-In'
          : isDelivery
            ? t('delivery')
            : t('takeaway')
      }`}
    >
      <div className="kitchen-stage">
        {resolvedGroup.hasNew ? t('columnNew') : resolvedGroup.hasPreparing ? t('columnPreparing') : null}
      </div>

      {/* Header */}
      <div className={`ticket-heading px-3 py-2 flex items-center justify-between gap-2 border-b ${borderClass}`}>
        <div className="flex items-center gap-2 flex-wrap">
          {resolvedGroup.isGroupedSession && resolvedGroup.tableNumber != null ? (
            <>
              <span className={`text-xl tracking-wider ${textClass}`}>
                {`${t('dineIn')} #${resolvedGroup.tableNumber}`}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-purple-500/15 text-purple-400 border border-purple-500/30">
                <Layers className="w-3.5 h-3.5" />
                {rounds.length > 1
                  ? `${rounds.length} ${t('roundsCount')}`
                  : headerRef}
              </span>
            </>
          ) : (
            <>
              <span className={`text-xl tracking-wider ${textClass}`}>{headerRef}</span>
              {isDineIn ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-purple-500/15 text-purple-400 border border-purple-500/30">
                  <ChefHat className="w-3.5 h-3.5" />
                  {resolvedGroup.tableNumber ? `${t('dineIn')} #${resolvedGroup.tableNumber}` : t('dineIn')}
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${
                    isDelivery
                      ? 'bg-blue-500/15 text-blue-400 border border-blue-500/30'
                      : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                  }`}
                >
                  {isDelivery ? <Truck className="w-3.5 h-3.5" /> : <ShoppingBag className="w-3.5 h-3.5" />}
                  {isDelivery ? t('delivery') : t('takeaway')}
                </span>
              )}
            </>
          )}
        </div>

        {resolvedGroup.customerFirstName && (
          <span className="text-xs text-muted-foreground/60 font-medium truncate max-w-[90px]">
            {resolvedGroup.customerFirstName}
          </span>
        )}
      </div>

      {/* Collapsible indicator if many older served rounds exist */}
      {hiddenServedCount > 0 || (showAllServed && servedCount > 2) ? (
        <div className={`px-3 py-1 border-b ${borderClass} ${subBgClass}`}>
          <button
            type="button"
            className="kitchen-collapse-btn"
            onClick={() => setShowAllServed((prev) => !prev)}
          >
            <span>
              {t('previousServedSummary')} ({servedCount})
            </span>
            {showAllServed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      ) : null}

      {/* Chronological Rounds (served crossed-out at top, active & add-ons below) */}
      <div>
        {visibleRounds.map((round) => {
          const roundIdx = rounds.findIndex((r) => r.id === round.id);
          return (
            <RoundBlock
              key={round.id}
              round={round}
              roundIndex={roundIdx}
              totalRounds={rounds.length}
              isGroupedSession={resolvedGroup.isGroupedSession}
              isLight={isLight}
              borderClass={borderClass}
              subBgClass={subBgClass}
              qtyBgClass={qtyBgClass}
              offsetRingClass={offsetRingClass}
              isDelivery={isDelivery}
              isDineIn={isDineIn}
              isPending={isPending || Boolean(pendingOrderIds?.has(round.id))}
              isOffline={isOffline}
              isNewRound={Boolean(newOrderIds?.has(round.id))}
              isUnseenRound={Boolean(unseenOrderIds?.has(round.id))}
              onStartPreparing={onStartPreparing}
              onMarkReady={onMarkReady}
              onAcknowledgeOrder={onAcknowledgeOrder}
            />
          );
        })}
      </div>
    </div>
  );
}
