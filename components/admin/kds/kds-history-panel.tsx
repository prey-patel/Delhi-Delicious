'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  History,
  RotateCcw,
  Search,
  UtensilsCrossed,
  X,
  XCircle,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { fetchKdsHistoryAction } from '@/app/admin/kds/history-actions';
import {
  computePrepMinutes,
  type KdsHistoryOrder,
  type KdsHistoryOrderTypeFilter,
  type KdsHistoryStatusFilter,
} from '@/lib/kds/history';
import { menuName } from '@/lib/admin/menu-name';
import { formatWarsawDateTime, formatWarsawTime, getWarsawDateStr } from '@/lib/time/warsaw';

type KdsHistoryPanelProps = {
  refreshSignal?: number;
};

function getHistoryStage(status: string): 'ready' | 'completed' | 'void' {
  if (status === 'ready_for_pickup' || status === 'out_for_delivery') return 'ready';
  if (status === 'cancelled' || status === 'rejected') return 'void';
  return 'completed';
}

export default function KdsHistoryPanel({ refreshSignal = 0 }: KdsHistoryPanelProps) {
  const locale = useLocale();
  const pl = locale === 'pl';
  const t = useTranslations('kds');

  const [todayWarsaw] = useState(() => getWarsawDateStr());
  const [day, setDay] = useState<string>('today');
  const [searchInput, setSearchInput] = useState<string>('');
  const [appliedQuery, setAppliedQuery] = useState<string>('');
  const [orderType, setOrderType] = useState<KdsHistoryOrderTypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<KdsHistoryStatusFilter>('all');

  const [orders, setOrders] = useState<KdsHistoryOrder[]>([]);
  const [activeDay, setActiveDay] = useState<string | null>(todayWarsaw);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);

  const loadHistory = useCallback(
    async (targetPage: number, append: boolean) => {
      const reqId = ++requestSeqRef.current;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await fetchKdsHistoryAction({
          day,
          query: appliedQuery,
          orderType,
          statusFilter,
          page: targetPage,
        });

        if (reqId !== requestSeqRef.current) return;

        if (!res.success || !res.orders) {
          setError(res.error || (pl ? 'Nie udało się pobrać historii.' : 'Failed to load history.'));
          return;
        }

        setOrders((prev) => (append ? [...prev, ...res.orders!] : res.orders!));
        setHasMore(Boolean(res.hasMore));
        setActiveDay(res.activeDay ?? null);
        setPage(targetPage);
      } catch (err: any) {
        if (reqId !== requestSeqRef.current) return;
        setError(err?.message || (pl ? 'Błąd połączenia.' : 'Connection error.'));
      } finally {
        if (reqId === requestSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [day, appliedQuery, orderType, statusFilter, pl]
  );

  useEffect(() => {
    void loadHistory(1, false);
  }, [loadHistory, refreshSignal]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextQuery = searchInput.trim();
    if (nextQuery === appliedQuery) {
      void loadHistory(1, false);
      return;
    }
    setAppliedQuery(nextQuery);
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setAppliedQuery('');
  };

  const handleClearAllFilters = () => {
    setDay('today');
    setSearchInput('');
    setAppliedQuery('');
    setOrderType('all');
    setStatusFilter('all');
  };

  const isCustomDay = day !== 'today' && day !== 'yesterday' && day !== 'all';
  const hasNonDefaultFilters =
    day !== 'today' ||
    appliedQuery.length > 0 ||
    orderType !== 'all' ||
    statusFilter !== 'all';

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'ready_for_pickup':
        return t('historyStatusReadyPickup');
      case 'out_for_delivery':
        return t('historyStatusOutForDelivery');
      case 'picked_up':
        return t('historyStatusPickedUp');
      case 'delivered':
        return t('historyStatusDelivered');
      case 'completed':
        return t('historyStatusCompletedBadge');
      case 'cancelled':
        return t('historyStatusCancelledBadge');
      case 'rejected':
        return t('historyStatusRejectedBadge');
      default:
        return status;
    }
  };

  const getOrderTypeLabel = (type: KdsHistoryOrder['order_type'], tableNum: number | null) => {
    if (type === 'dine_in') {
      return tableNum !== null
        ? `${t('historyTypeDineIn')} #${tableNum}`
        : t('historyTypeDineIn');
    }
    if (type === 'delivery') return t('historyTypeDelivery');
    return t('historyTypeTakeaway');
  };

  return (
    <div className="kitchen-history" translate="no">
      <div className="kitchen-history-toolbar">
        <div className="kitchen-history-row">
          <div
            className="kitchen-history-pills"
            role="group"
            aria-label={t('historyDayFilterLabel')}
          >
            <button
              type="button"
              aria-pressed={day === 'today'}
              onClick={() => setDay('today')}
            >
              {t('historyDayToday')}
            </button>
            <button
              type="button"
              aria-pressed={day === 'yesterday'}
              onClick={() => setDay('yesterday')}
            >
              {t('historyDayYesterday')}
            </button>
            <button
              type="button"
              aria-pressed={day === 'all'}
              onClick={() => setDay('all')}
            >
              {t('historyDayAll')}
            </button>
            <label
              className="kitchen-history-date"
              data-active={isCustomDay ? 'true' : 'false'}
            >
              <Calendar size={15} aria-hidden="true" />
              <span className="sr-only">{t('historyCustomDate')}</span>
              <input
                type="date"
                aria-label={t('historyCustomDate')}
                max={todayWarsaw}
                value={isCustomDay ? day : activeDay || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val) setDay(val);
                }}
              />
            </label>
          </div>

          <form className="kitchen-history-search" onSubmit={handleSearchSubmit}>
            <div className="kitchen-history-search-box">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('historySearchPlaceholder')}
                aria-label={t('historySearchLabel')}
                maxLength={64}
              />
              {(searchInput || appliedQuery) && (
                <button
                  type="button"
                  className="kitchen-history-search-clear"
                  onClick={handleClearSearch}
                  aria-label={t('historyClearSearch')}
                >
                  <X size={15} />
                </button>
              )}
            </div>
            <button type="submit" className="kitchen-history-search-btn">
              {t('historySearchBtn')}
            </button>
          </form>
        </div>

        <div className="kitchen-history-row kitchen-history-row-secondary">
          <div
            className="kitchen-history-pills"
            role="group"
            aria-label={t('historyTypeFilterLabel')}
          >
            {(
              [
                ['all', t('historyTypeAll')],
                ['dine_in', t('historyTypeDineIn')],
                ['takeaway', t('historyTypeTakeaway')],
                ['delivery', t('historyTypeDelivery')],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={orderType === value}
                onClick={() => setOrderType(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            className="kitchen-history-pills"
            role="group"
            aria-label={t('historyStatusFilterLabel')}
          >
            {(
              [
                ['all', t('historyStatusAll')],
                ['ready', t('historyStatusReady')],
                ['completed', t('historyStatusCompleted')],
                ['void', t('historyStatusVoid')],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={statusFilter === value}
                onClick={() => setStatusFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="kitchen-history-summary">
            {activeDay && (
              <span className="kitchen-history-day-badge">
                {activeDay} · Warsaw
              </span>
            )}
            <span className="kitchen-history-count">
              {t('historyResultsCount', { count: orders.length })}
              {hasMore ? '+' : ''}
            </span>
            <button
              type="button"
              className="kitchen-history-refresh-btn"
              onClick={() => void loadHistory(1, false)}
              disabled={loading}
              aria-label={t('refresh')}
              title={t('refresh')}
            >
              <RotateCcw size={15} />
            </button>
          </div>
        </div>
      </div>

      {error ? (
        <div className="kitchen-clear" role="alert">
          <XCircle size={44} />
          <h2>{t('historyErrorTitle')}</h2>
          <p>{error}</p>
          <button type="button" onClick={() => void loadHistory(1, false)}>
            <RotateCcw size={16} /> {t('historyRetry')}
          </button>
        </div>
      ) : loading ? (
        <div className="kitchen-history-grid" aria-busy="true">
          {[1, 2, 3].map((n) => (
            <div key={n} className="kitchen-history-skeleton" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="kitchen-clear" role="status">
          <History size={48} strokeWidth={1.8} />
          <h2>{t('historyEmptyTitle')}</h2>
          <p>{t('historyEmptyHint')}</p>
          <div className="kitchen-history-empty-actions">
            {appliedQuery && day !== 'all' && (
              <button type="button" onClick={() => setDay('all')}>
                {t('historySearchAllDays')}
              </button>
            )}
            {hasNonDefaultFilters && (
              <button type="button" onClick={handleClearAllFilters}>
                {t('historyClearFilters')}
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="kitchen-history-grid">
            {orders.map((order) => {
              const stage = getHistoryStage(order.status);
              const prepMinutes = computePrepMinutes(
                order.preparing_at || order.approved_at || order.created_at,
                order.ready_at || order.completed_at
              );
              const finishTime = order.ready_at || order.completed_at || order.created_at;

              return (
                <article
                  key={order.id}
                  className="kitchen-history-card"
                  data-history-stage={stage}
                >
                  <header className="kitchen-history-card-stage">
                    <span className="kitchen-history-stage-badge">
                      {stage === 'void' ? (
                        <XCircle size={15} aria-hidden="true" />
                      ) : (
                        <CheckCircle2 size={15} aria-hidden="true" />
                      )}
                      {getStatusLabel(order.status)}
                    </span>
                    <span className="kitchen-history-stage-time">
                      {formatWarsawTime(finishTime)}
                    </span>
                  </header>

                  <div className="kitchen-history-card-body">
                    <div className="kitchen-history-card-head">
                      <div>
                        <h3 className="kitchen-history-ref">#{order.reference_code}</h3>
                        <p className="kitchen-history-meta-line">
                          <span className="kitchen-history-type-pill">
                            <UtensilsCrossed size={13} aria-hidden="true" />
                            {getOrderTypeLabel(order.order_type, order.table_number)}
                          </span>
                          <span className="kitchen-history-guest">
                            {order.customer_first_name}
                          </span>
                        </p>
                      </div>
                      {prepMinutes !== null && stage !== 'void' && (
                        <span className="kitchen-history-prep-pill">
                          <Clock size={13} aria-hidden="true" />
                          {t('historyPrepTime', { minutes: prepMinutes })}
                        </span>
                      )}
                    </div>

                    <div className="kitchen-history-times">
                      <span>
                        {t('historyPlacedAt')}:{' '}
                        <strong>{formatWarsawDateTime(order.created_at)}</strong>
                      </span>
                      {order.preparing_at && (
                        <span>
                          {t('historyStartedAt')}:{' '}
                          <strong>{formatWarsawTime(order.preparing_at)}</strong>
                        </span>
                      )}
                      {order.ready_at && (
                        <span>
                          {t('historyReadyAt')}:{' '}
                          <strong>{formatWarsawTime(order.ready_at)}</strong>
                        </span>
                      )}
                    </div>

                    <ul className="kitchen-history-items">
                      {order.items.map((item) => {
                        const title = menuName(locale, item.item_name_en, item.item_name_pl);
                        return (
                          <li key={item.id} className="kitchen-history-item">
                            <span className="kitchen-history-qty">{item.quantity}</span>
                            <div className="kitchen-history-item-text">
                              <div className="kitchen-history-item-name">{title}</div>
                              {item.spice_level_snapshot > 0 && (
                                <div className="kitchen-history-item-tag">
                                  {t('historySpice')}: {'🌶️'.repeat(Math.min(item.spice_level_snapshot, 4))}
                                </div>
                              )}
                              {item.allergens_snapshot.length > 0 && (
                                <div className="kitchen-history-item-tag">
                                  {t('historyAllergens')}: {item.allergens_snapshot.join(', ')}
                                </div>
                              )}
                              {item.kitchen_notes && (
                                <div className="kitchen-history-item-note">
                                  {t('historyKitchenNote')}: {item.kitchen_notes}
                                </div>
                              )}
                              {item.customer_notes && (
                                <div className="kitchen-history-item-note">
                                  {item.customer_notes}
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    {order.customer_notes && (
                      <div className="kitchen-history-order-note">
                        <strong>{t('historyGuestNote')}:</strong> {order.customer_notes}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {hasMore && (
            <div className="kitchen-history-more">
              <button
                type="button"
                className="kitchen-history-more-btn"
                disabled={loadingMore}
                onClick={() => void loadHistory(page + 1, true)}
              >
                {loadingMore ? t('historyLoading') : t('historyLoadMore')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
