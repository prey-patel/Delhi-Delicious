'use client';
import {beginIntent,finishIntent} from '@/lib/orders/intent';

import {Promotions,usePromotion} from '../promotions'
import TrackingCode from '@/components/public/tracking-code';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import TableService from './table-service';
import {readVisit} from '@/app/[locale]/(public)/table/service';
import { consolidateTableOrders } from '@/lib/table-service';
import { Button } from '@/components/ui/button';
import PremiumCard from '@/components/ui/premium-card';
import GoldSpinner from '@/components/ui/gold-spinner';
import StatusPill from '@/components/ui/status-pill';
import { Plus, Minus, Trash2, ShoppingBag, User, Users, CreditCard, DollarSign, Clock, AlertTriangle, ChefHat, Check, ShoppingCart, ZoomIn, ZoomOut, Maximize2, RotateCcw, X } from 'lucide-react';
import { createDineInOrderAction } from '@/app/[locale]/(public)/table/actions';
import TableOrderStatus from './table-order-status';

type Category = {
  id: string;
  name_pl: string;
  name_en: string;
  slug: string;
  display_order: number;
};

type MenuItem = {
  id: string;
  category_id: string;
  name_pl: string;
  name_en: string;
  description_pl: string | null;
  description_en: string | null;
  price: number;
  image_url: string | null;
  signed_image_url?: string | null;
  spiciness: number;
  allergens: string[];
  is_vegetarian: boolean;
  is_vegan: boolean;
  is_gluten_free: boolean;
  is_chef_special: boolean;
  is_popular: boolean;
  is_new: boolean;
  is_available: boolean;
};

type BasketItem = {
  menuItem: MenuItem;
  quantity: number;
  customerNotes: string;
};

type Props = {
  table: {
    id: string;
    table_number: number;
    qr_token: string;
  };
  categories: Category[];
  items: MenuItem[];
  dineInOrderingEnabled: boolean;
  isClosedToday: boolean;
  isOutsideHours: boolean;
  serviceHoursDisplay: string | null;
  locale: 'pl' | 'en';
  initialSession: {
    id: string;
    customerName: string;
    existingOrders: any[];
  } | null;
};

function getDineInStatusLabel(status: string, isPl: boolean): string {
  switch (status) {
    case 'pending': return isPl ? 'Oczekuje' : 'Pending';
    case 'approved': return isPl ? 'Potwierdzone' : 'Confirmed';
    case 'preparing': return isPl ? 'W przygotowaniu' : 'Preparing';
    case 'ready_for_pickup': return isPl ? 'Gotowe do podania' : 'Ready to serve';
    case 'completed': return isPl ? 'Zrealizowane' : 'Completed';
    case 'rejected': return isPl ? 'Odrzucone' : 'Rejected';
    case 'cancelled': return isPl ? 'Anulowane' : 'Cancelled';
    default: return status;
  }
}

export default function DineInOrderClient({
  table,
  categories,
  items,
  dineInOrderingEnabled,
  isClosedToday,
  isOutsideHours,
  serviceHoursDisplay,
  locale,
  initialSession
}: Props) {
  const t = useTranslations('order');
  const isPl = locale === 'pl';
  const featuredItems = items.filter(item => item.is_chef_special || item.is_popular);

  // 1. Session & Customer Identity State
  const [session, setSession] = useState<{ id: string; customerName: string } | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [isSettingName, setIsSettingName] = useState(true);

  // 2. Basket State
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const [notesModalItem, setNotesModalItem] = useState<MenuItem | null>(null);
  const [tempNotes, setTempNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash_at_table' | 'card_at_table'>('card_at_table');
  const [customerNotes, setCustomerNotes] = useState('');

  // 3. UI states
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>('featured');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'menu' | 'orders'>('menu');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latest,setLatest]=useState<{code:string;url:string}|null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => {
    if (typeof window !== 'undefined' && window.crypto && window.crypto.randomUUID) {
      return window.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  });
  
  // Existing session orders
  const [existingOrders, setExistingOrders] = useState<any[]>(initialSession?.existingOrders || []);

  // 4. Lightbox Image Zoom state
  const [lightboxItem, setLightboxItem] = useState<MenuItem | null>(null);
  const [zoomScale, setZoomScale] = useState(1);

  const handleZoomIn = () => setZoomScale(prev => Math.min(prev + 0.5, 3));
  const handleZoomOut = () => setZoomScale(prev => Math.max(prev - 0.5, 1));
  const handleResetZoom = () => setZoomScale(1);

  const handleToggleZoom = () => {
    setZoomScale(prev => (prev > 1 ? 1 : 2));
  };

  const closeLightbox = () => {
    setLightboxItem(null);
    setZoomScale(1);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeLightbox();
    };
    if (lightboxItem) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxItem]);

  // 4. Initialize Session from server
  useEffect(() => {
    if (initialSession) {
      setSession({
        id: initialSession.id,
        customerName: initialSession.customerName
      });
      setCustomerName(initialSession.customerName);
      setIsSettingName(false);
      if (!initialSession.customerName) setIsSettingName(true);
    }
  }, [initialSession, table.id]);

  const syncVisit = useCallback((visit:NonNullable<Awaited<ReturnType<typeof readVisit>>>) => {
    setSession(prev => prev?.id === visit.id ? prev : {id:visit.id,customerName:''});
    setExistingOrders(visit.orders);
  },[]);

  // Set default category
  useEffect(() => {
    if (categories && categories.length > 0 && !selectedCategoryId) {
      setSelectedCategoryId('featured');
    }
  }, [categories, selectedCategoryId]);

  // 5. Category filter helper
  const getItemsByCategory = (categoryId: string) => {
    return items.filter(item => item.category_id === categoryId);
  };

  // 6. Basket logic (enforce max 50 units per menu item across cart)
  const handleAddToBasket = (menuItem: MenuItem) => {
    setBasket(prev => {
      const existing = prev.find(i => i.menuItem.id === menuItem.id);
      if (existing) {
        if (existing.quantity >= 50) return prev;
        return prev.map(i => i.menuItem.id === menuItem.id ? { ...i, quantity: Math.min(50, i.quantity + 1) } : i);
      }
      return [...prev, { menuItem, quantity: 1, customerNotes: '' }];
    });
  };

  const handleRemoveFromBasket = (menuItem: MenuItem) => {
    setBasket(prev => {
      const existing = prev.find(i => i.menuItem.id === menuItem.id);
      if (existing && existing.quantity > 1) {
        return prev.map(i => i.menuItem.id === menuItem.id ? { ...i, quantity: i.quantity - 1 } : i);
      }
      return prev.filter(i => i.menuItem.id !== menuItem.id);
    });
  };

  const openNotesModal = (item: MenuItem, currentNotes: string) => {
    setNotesModalItem(item);
    setTempNotes(currentNotes);
  };

  const saveItemNotes = () => {
    if (notesModalItem) {
      setBasket(prev => prev.map(i => i.menuItem.id === notesModalItem.id ? { ...i, customerNotes: tempNotes } : i));
      setNotesModalItem(null);
      setTempNotes('');
    }
  };

  const promo=usePromotion(basket,'qr','',0,isPl)
  // Calculated subtotal
  const itemsSubtotal = basket.reduce((sum, item) => sum + (item.menuItem.price * item.quantity), 0);

  // 7. Submit order logic
  const handleStartSession = (e: React.FormEvent) => {
    e.preventDefault();
    if (customerName.trim().length < 2) return;
    setIsSettingName(false);
  };

  const [accepted,setAccepted]=useState(false);
  const handlePlaceOrder = async () => {
    if (!accepted) return;
    if (basket.length === 0) return;
    if (customerName.trim().length < 2) {
      setIsSettingName(true);
      return;
    }

    setLoading(true);
    setError(null);

    const payload = {
      customer_name: customerName,
      order_type: 'dine_in',promo_code:promo.code,promo_expected:promo.discount,
      payment_method: paymentMethod,
      customer_notes: customerNotes,
      table_qr_token: table.qr_token,
      table_session_id: session?.id || null,
      consent: accepted,
      displayed_total_grosz: Math.round(itemsSubtotal*100)-promo.discount,
      source_language: locale,
      items: basket.map(i => ({
        menu_item_id: i.menuItem.id,
        quantity: i.quantity,
        customer_notes: i.customerNotes || null
      })),
      idempotency_key: idempotencyKey
    };

    payload.idempotency_key=await beginIntent(payload,payload.displayed_total_grosz);
    try {
      const res = await createDineInOrderAction(payload);
      if (res.success && res.id) {
        finishIntent(payload.idempotency_key);
        if(res.referenceCode&&res.token)setLatest({code:res.referenceCode,url:'/'+locale+'/order/status?id='+res.id+'&token='+res.token});
        // Reset idempotency key for the next order in the session
        setAccepted(false);
        setIdempotencyKey(() => {
          if (typeof window !== 'undefined' && window.crypto && window.crypto.randomUUID) {
            return window.crypto.randomUUID();
          }
          return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
            const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
          });
        });

        // Save session locally
        const newSession = {
          id: res.tableSessionId || '',
          customerName
        };
        setSession(newSession);
        // Refresh through the QR-scoped server action, even with anonymous database reads disabled.
        void readVisit(table.qr_token,newSession.id).then(visit=>{if(visit)syncVisit(visit)}).catch(()=>{});

        // Reset basket and show success
        setBasket([]);
        setMobileCartOpen(false);
        setActiveTab('orders');
      } else {
        setError(res.error || 'Failed to submit order');
      }
    } catch (err: any) {
      setError(err.message || 'An error occurred');
    } finally {
      setLoading(false);
    }
  };

  // Operational state checks
  if (!dineInOrderingEnabled || isClosedToday || isOutsideHours) {
    return (
      <div className="max-w-md mx-auto text-center py-12 px-4 animate-fade-in space-y-6">
        <AlertTriangle className="w-16 h-16 text-amber-500 mx-auto" />
        <h2 className="text-xl font-serif font-bold text-foreground">
          {isPl ? 'Zamawianie przy stoliku jest obecnie niedostępne' : 'Table Ordering Currently Offline'}
        </h2>
        <p className="text-sm text-muted-foreground/80 font-light leading-relaxed">
          {isClosedToday 
            ? (isPl ? 'Restauracja jest dzisiaj zamknięta.' : 'The restaurant is closed today.')
            : isOutsideHours 
              ? (isPl 
                  ? `Zamówienia przy stoliku są możliwe tylko w godzinach: ${serviceHoursDisplay}` 
                  : `Table ordering is only available during: ${serviceHoursDisplay}`)
              : (isPl ? 'Ta usługa została tymczasowo wyłączona.' : 'Dine-in ordering has been temporarily disabled.')
          }
        </p>
        {initialSession?.id && <TableService token={table.qr_token} id={initialSession.id} pl={isPl} orders={existingOrders} update={syncVisit} assistanceOnly more={()=>{}} />}
      </div>
    );
  }

  const service = <TableService token={table.qr_token} id={session?.id || initialSession?.id || null} pl={isPl} orders={existingOrders}
    update={syncVisit} more={()=>{setActiveTab('menu');window.scrollTo({top:0,behavior:'smooth'})}} />;

  // Session onboarding/Name entry screen
  if (isSettingName) {
    return (
      <div className="max-w-md mx-auto py-3 px-4 space-y-4 animate-fade-in">
        {service}
        <PremiumCard className="border-primary/20 bg-card p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2">
            <User className="w-10 h-10 text-primary mx-auto" />
            <h2 className="text-xl font-serif font-black tracking-wide text-foreground">
              {isPl ? 'Witaj w restauracji Delhi Delicious!' : 'Welcome to Delhi Delicious!'}
            </h2>
            <p className="text-xs text-muted-foreground/60">
              {isPl 
                ? 'Wpisz swoje imię (minimum 2 znaki), abyśmy wiedzieli kogo obsługujemy przy stoliku.' 
                : 'Enter your name (at least 2 characters) so we know who is ordering at this table.'}
            </p>
          </div>

          <form onSubmit={handleStartSession} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="customerName" className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                {isPl ? 'Twoje Imię' : 'Your Name'}
              </label>
              <input
                id="customerName"
                type="text"
                required
                minLength={2}
                maxLength={50}
                placeholder={isPl ? 'np. Anna, Jan' : 'e.g. Anna, John'}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full bg-card border border-primary/20 text-foreground text-sm rounded px-3.5 py-2.5 focus:outline-none focus:border-primary/50 transition-colors"
              />
            </div>

            <Button
              type="submit"
              disabled={customerName.trim().length < 2}
              className="w-full bg-[var(--orange)] hover:bg-[#ffad52] text-foreground font-bold text-xs uppercase tracking-wider py-3"
            >
              {isPl ? 'Zacznij Zamawiać' : 'Start Browsing'}
            </Button>
          </form>
        </PremiumCard>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto flex flex-col space-y-6"><Promotions pl={isPl} channel="qr"/>
      <TableOrderStatus tableSessionId={session?.id || ''} initialOrders={existingOrders} onOrdersUpdate={setExistingOrders} />

      {service}

      {/* Mode Switch Tabs (Mobile Only) */}
      <div className="flex border-b border-primary/10 lg:hidden">
        <button
          onClick={() => setActiveTab('menu')}
          className={`flex-1 py-3 text-xs font-bold uppercase tracking-wider border-b-2 text-center transition-colors ${
            activeTab === 'menu' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'
          }`}
        >
          Menu
        </button>
        <button
          onClick={() => setActiveTab('orders')}
          className={`flex-1 py-3 text-xs font-bold uppercase tracking-wider border-b-2 text-center transition-colors relative ${
            activeTab === 'orders' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'
          }`}
        >
          {isPl ? 'Moje Zamówienia' : 'My Orders'}
          {existingOrders.length > 0 && (
            <span className="absolute top-2.5 right-6 w-2 h-2 bg-green-500 rounded-full" />
          )}
        </button>
      </div>

      {/* Main Grid Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Left Side: Menu Browser (Dine-in mode) */}
        <div className={`lg:col-span-8 space-y-6 ${activeTab !== 'menu' ? 'hidden lg:block' : ''}`}>
          {/* Category Tabs */}
          <div className="flex gap-2 overflow-x-auto pb-2 table-scroll border-b border-primary/5">
            <button
              onClick={() => setSelectedCategoryId('featured')}
              className={`px-4 py-2 text-xs font-bold uppercase tracking-wider rounded-full transition-all flex-shrink-0 cursor-pointer ${
                selectedCategoryId === 'featured'
                  ? 'bg-[var(--orange)] text-foreground border border-amber-500 shadow-sm font-black'
                  : 'bg-card border border-amber-500/20 text-primary hover:text-foreground'
              }`}
            >
              ⭐ {isPl ? 'Rekomendacje' : 'Recommendations'}
            </button>

            <button
              onClick={() => setSelectedCategoryId('all')}
              className={`px-4 py-2 text-xs font-bold uppercase tracking-wider rounded-full transition-all flex-shrink-0 cursor-pointer ${
                selectedCategoryId === 'all'
                  ? 'bg-primary text-primary-foreground font-black'
                  : 'bg-card border border-primary/10 text-muted-foreground hover:text-foreground'
              }`}
            >
              {isPl ? 'Wszystkie' : 'All Categories'}
            </button>

            {categories.map((category) => {
              let categoryItems = getItemsByCategory(category.id);
              if (selectedCategoryId === 'featured') {
                categoryItems = categoryItems.filter(item => item.is_chef_special || item.is_popular);
              }
              if (categoryItems.length === 0) return null;

              return (
                <button
                  key={category.id}
                  onClick={() => setSelectedCategoryId(category.id)}
                  className={`px-4 py-2 text-xs font-bold uppercase tracking-wider rounded-full transition-all flex-shrink-0 cursor-pointer ${
                    selectedCategoryId === category.id
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-card border border-primary/10 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {isPl ? category.name_pl : category.name_en}
                </button>
              );
            })}
          </div>

          {/* Featured Horizontal Recommendations Carousel */}
          {selectedCategoryId === 'featured' && featuredItems.length > 0 && (
            <div className="space-y-4 pt-2">
              <div className="text-left space-y-1">
                <h3 className="text-xl font-serif font-bold tracking-tight text-[var(--wine)]">
                  {isPl ? "Rekomendacje Szefa Kuchni" : "Chef's Recommendations"}
                </h3>
                <p className="text-xs text-muted-foreground/80 leading-relaxed max-w-2xl font-light">
                  {isPl 
                    ? "Popisowe receptury i ulubione potrawy gości wybrane przez nasz zespół kulinarny" 
                    : "Signature recipes and guest favorites handpicked by our culinary team"}
                </p>
              </div>

              {/* Horizontal scroll container */}
              <div className="flex gap-4 overflow-x-auto pb-4 pt-1 no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 scroll-smooth select-none">
                {featuredItems.map((item) => {
                  const basketQuantity = basket.find(b => b.menuItem.id === item.id)?.quantity || 0;
                  return (
                    <div 
                      key={`carousel-${item.id}`}
                      className="w-72 sm:w-80 flex-shrink-0 bg-card border border-amber-500/30 rounded-2xl p-4 flex flex-col justify-between relative overflow-hidden shadow-sm hover:border-amber-500/50 hover:shadow-md transition-all duration-300"
                    >
                      {/* Shimmer sweep effect */}
                      <div className="shimmer-sweep rounded-2xl" />

                      {/* Top: Image and Badges */}
                      <div className="relative aspect-[16/10] w-full rounded-xl overflow-hidden bg-secondary border border-amber-500/10 mb-3 flex items-center justify-center z-10">
                        {item.signed_image_url ? (
                          <Image 
                            src={item.signed_image_url} 
                            alt={isPl ? item.name_pl : item.name_en} 
                            width={320}
                            height={200}
                            unoptimized
                            className="w-full h-full object-cover cursor-pointer hover:scale-105 transition-transform duration-300"
                            onClick={() => setLightboxItem(item)}
                          />
                        ) : (
                          <ShoppingBag className="w-10 h-10 text-primary/60" />
                        )}
                        
                        {/* Badges Overlay */}
                        <div className="absolute top-2 left-2 flex flex-wrap gap-1.5 z-10">
                          {item.is_chef_special && (
                            <span className="bg-[var(--orange)] text-foreground text-[8px] font-sans font-black uppercase tracking-wider px-2 py-0.5 rounded-full border border-amber-400 flex items-center gap-1 shadow-md">
                              👨‍🍳 {isPl ? 'Specjał Szefa' : "Chef's Special"}
                            </span>
                          )}
                          {item.is_popular && (
                            <span className="bg-red-500 text-white text-[8px] font-sans font-black uppercase tracking-wider px-2 py-0.5 rounded-full border border-red-400 flex items-center gap-1 shadow-md">
                              🔥 {isPl ? 'Popularne' : 'Popular'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Middle: Item Details */}
                      <div className="space-y-1 text-left flex-1 flex flex-col justify-between relative z-10">
                        <div>
                          <div className="flex justify-between items-start gap-2">
                            <h4
                              translate="no"
                              className="font-serif font-bold text-foreground text-sm sm:text-base line-clamp-1 cursor-pointer hover:text-primary transition-colors"
                              onClick={() => setLightboxItem(item)}
                            >
                              {isPl ? item.name_pl : item.name_en}
                            </h4>
                            <span translate="no" className="text-xs sm:text-sm text-primary font-mono font-black whitespace-nowrap">
                              {`${item.price.toFixed(2)} PLN`}
                            </span>
                          </div>
                          <p className="text-[10px] sm:text-xs text-muted-foreground/85 line-clamp-2 leading-relaxed font-light mt-1">
                            {isPl ? item.description_pl : item.description_en}
                          </p>
                        </div>

                        {/* Bottom: Action bar */}
                        <div className="flex justify-between items-center pt-3 border-t border-amber-500/10 mt-3">
                          <div className="flex gap-0.5">
                            {Array.from({ length: item.spiciness }).map((_, i) => (
                              <span key={i} className="text-red-500 text-[10px]" title="Spiciness">🌶️</span>
                            ))}
                            {item.is_vegetarian && (
                              <span className="w-1.5 h-1.5 rounded-full bg-green-500 self-center ml-1" title="Vegetarian" />
                            )}
                          </div>

                          {basketQuantity > 0 ? (
                            <div className="flex items-center bg-card border border-amber-500/30 rounded-full px-1 py-0.5 shadow-inner">
                              <button
                                onClick={() => handleRemoveFromBasket(item)}
                                className="p-1 text-muted-foreground hover:text-foreground cursor-pointer focus:outline-none"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span translate="no" className="px-2 text-xs font-bold text-foreground font-mono">
                                {basketQuantity}
                              </span>
                              <button
                                onClick={() => handleAddToBasket(item)}
                                className="p-1 text-muted-foreground hover:text-foreground cursor-pointer focus:outline-none"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => handleAddToBasket(item)}
                              className="px-3.5 py-1.5 bg-[var(--orange)] hover:bg-[#ffad52] text-foreground rounded-full text-xs font-black uppercase tracking-wider shadow-sm hover:shadow-sm transition-all duration-300 cursor-pointer"
                            >
                              <span>{isPl ? 'Dodaj' : 'Add'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Menu Items List */}
          {selectedCategoryId && (
            <div className="space-y-8">
              {categories
                .filter((category) => (selectedCategoryId === 'featured' || selectedCategoryId === 'all') ? true : category.id === selectedCategoryId)
                .map((category) => {
                  let categoryItems = getItemsByCategory(category.id);
                  if (selectedCategoryId === 'featured') {
                    categoryItems = categoryItems.filter(item => item.is_chef_special || item.is_popular);
                  }
                  if (categoryItems.length === 0) return null;

                  return (
                    <div key={`cat-section-${category.id}`} className="space-y-4 text-left">
                      {(selectedCategoryId === 'featured' || selectedCategoryId === 'all') && (
                        <h4 className="text-sm font-serif font-black uppercase tracking-wider text-primary border-b border-primary/10 pb-1.5">
                          {isPl ? category.name_pl : category.name_en}
                        </h4>
                      )}
                      
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {categoryItems.map((item) => {
                          const basketQuantity = basket.find(b => b.menuItem.id === item.id)?.quantity || 0;
                          const isSpotlight = item.is_chef_special || item.is_popular;
                          return (
                            <div 
                              key={item.id} 
                              className={`border rounded-xl p-4 flex flex-col justify-between relative overflow-hidden transition-all duration-300 ${
                                isSpotlight 
                                  ? 'bg-card border-amber-500/30 shadow-sm hover:border-amber-500/50 hover:shadow-md'
                                  : 'bg-card border-primary/10 hover:border-primary/20'
                              }`}
                            >
                              {/* Shimmer sweep effect */}
                              {isSpotlight && <div className="shimmer-sweep rounded-xl" />}

                              <div className="flex gap-4 relative z-10">
                                {item.signed_image_url && (
                                  <div 
                                    className={`relative w-20 h-20 flex-shrink-0 cursor-pointer group overflow-hidden rounded border hover:border-primary/40 transition-colors ${isSpotlight ? 'border-amber-500/20' : 'border-primary/10'}`}
                                    onClick={() => setLightboxItem(item)}
                                    title={isPl ? 'Kliknij, aby powiększyć zdjęcie' : 'Click to expand image'}
                                  >
                                    <Image
                                      src={item.signed_image_url}
                                      alt={isPl ? item.name_pl : item.name_en}
                                      width={80}
                                      height={80}
                                      unoptimized
                                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                    />
                                    <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                                      <ZoomIn className="w-5 h-5 text-primary drop-shadow-md" />
                                    </div>

                                    {/* Overlay Badge on Image */}
                                    <div className="absolute top-1 left-1 flex flex-col gap-0.5 pointer-events-none z-10">
                                      {item.is_chef_special && (
                                        <span className="bg-[var(--orange)] text-foreground text-[7px] font-black uppercase px-1 py-0.5 rounded shadow">
                                          👨‍🍳
                                        </span>
                                      )}
                                      {item.is_popular && (
                                        <span className="bg-red-500 text-white text-[7px] font-black uppercase px-1 py-0.5 rounded shadow">
                                          🔥
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                )}
                                <div className="space-y-1 text-left flex-1">
                                  <div className="flex justify-between items-start gap-2">
                                    <h4 translate="no" className="text-sm font-serif font-black tracking-wide text-foreground">
                                      {isPl ? item.name_pl : item.name_en}
                                    </h4>
                                    {item.spiciness > 0 && (
                                      <span translate="no" className="text-[10px] text-red-500 font-mono tracking-widest font-black uppercase">
                                        {'🌶️'.repeat(item.spiciness)}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-muted-foreground/60 leading-normal line-clamp-2">
                                    {isPl ? item.description_pl : item.description_en}
                                  </p>
                                </div>
                              </div>

                              <div className="flex justify-between items-center mt-4 pt-3 border-t border-primary/5 relative z-10">
                                <span translate="no" className={`font-bold font-mono ${isSpotlight ? 'text-primary' : 'text-foreground'}`}>
                                  {`${item.price.toFixed(2)} PLN`}
                                </span>

                                {basketQuantity > 0 ? (
                                  <div className={`flex items-center rounded-full px-1 py-0.5 ${isSpotlight ? 'bg-card border border-amber-500/30' : 'bg-card border border-primary/20'}`}>
                                    <button
                                      onClick={() => handleRemoveFromBasket(item)}
                                      className="p-1.5 text-muted-foreground hover:text-foreground cursor-pointer focus:outline-none"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span translate="no" className="px-2.5 text-xs font-bold text-foreground font-mono">
                                      {basketQuantity}
                                    </span>
                                    <button
                                      onClick={() => handleAddToBasket(item)}
                                      className="p-1.5 text-muted-foreground hover:text-foreground cursor-pointer focus:outline-none"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <Button
                                    onClick={() => handleAddToBasket(item)}
                                    className={`font-bold text-[10px] uppercase tracking-wider px-4 py-1.5 rounded-full h-auto cursor-pointer transition-colors ${
                                      isSpotlight 
                                        ? 'bg-[var(--orange)] hover:bg-[#ffad52] text-foreground'
                                        : 'bg-primary hover:bg-primary/90 text-primary-foreground'
                                    }`}
                                  >
                                    <span>{isPl ? 'Dodaj' : 'Add'}</span>
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>

        {/* Right Side: Cart Summary / Table Info (Desktop Only) */}
        <div className={`lg:col-span-4 space-y-6 ${activeTab !== 'orders' ? 'hidden lg:block' : ''}`}>
          
          {/* Active Session & Table Status */}
          <PremiumCard hoverable={false} className="border-primary/20 bg-card p-5 space-y-4 text-left">
            <h3 className="text-sm font-serif font-black tracking-widest text-primary uppercase border-b border-primary/10 pb-2">
              {isPl ? 'Twoja Sesja Stolika' : 'Your Table Session'}
            </h3>
            <div className="text-xs space-y-2 text-muted-foreground">
              <div className="flex justify-between">
                <span>{isPl ? 'Stolik:' : 'Table:'}</span>
                <span className="font-bold text-foreground font-mono">#{table.table_number}</span>
              </div>
              <div className="flex justify-between">
                <span>{isPl ? 'Gość:' : 'Guest:'}</span>
                <span className="font-bold text-foreground">{customerName}</span>
              </div>
              {session && (
                <div className="flex justify-between">
                  <span>{isPl ? 'Kod sesji:' : 'Session ID:'}</span>
                  <span className="font-mono text-[10px] text-muted-foreground/60 select-all">{session.id.substring(0, 8)}...</span>
                </div>
              )}
            </div>

            <Button
              onClick={() => setIsSettingName(true)}
              className="w-full bg-card border border-primary/10 hover:bg-primary/5 text-muted-foreground hover:text-foreground text-[10px] uppercase tracking-wider py-2 font-bold"
            >
              {isPl ? 'Zmień imię / Zresetuj' : 'Change Name / Reset'}
            </Button>
          </PremiumCard>

          {/* Active Orders List (Dine-in Session orders) */}
          <div className="space-y-4">
            <h3 className="text-sm font-serif font-black tracking-widest text-primary uppercase text-left">
              {isPl ? 'Historia dzisiejszych zamówień' : 'Today\'s Order History'}
            </h3>
            {latest&&<div className="flex flex-wrap gap-3 justify-between items-center">
              <TrackingCode code={latest.code} pl={isPl}/>
              <a className="underline" href={latest.url}>{isPl?'Śledź zamówienie':'Track order'}</a>
            </div>}
            {existingOrders.length === 0 ? (
              <p className="text-xs text-muted-foreground/50 text-left italic">
                {isPl ? 'Brak zamówień w obecnej sesji.' : 'No orders in the current session.'}
              </p>
            ) : (
              <div className="space-y-3">
                {existingOrders.map((order) => (
                  <PremiumCard key={order.id} hoverable={false} className="bg-card border-primary/5 p-4 text-xs text-left space-y-3">
                    <div className="flex justify-between items-center border-b border-primary/5 pb-2 gap-2">
                      <span className="font-mono text-muted-foreground/60 select-all">
                        <TrackingCode code={order.reference_code} pl={isPl}/>
                      </span>
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {order.payment_status === 'paid' && (
                          <span
                            translate="no"
                            className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300"
                          >
                            {isPl ? 'Opłacone ✓' : 'Paid ✓'}
                          </span>
                        )}
                        <StatusPill 
                          status={
                            order.status === 'completed' || order.status === 'delivered' || order.status === 'ready_for_pickup' || order.status === 'approved' ? 'success' :
                            order.status === 'rejected' ? 'error' :
                            order.status === 'cancelled' ? 'warning' : 'info'
                          } 
                          label={getDineInStatusLabel(order.status, isPl)} 
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      {order.order_items.map((oi: any) => (
                        <div key={oi.id} className="flex justify-between gap-2">
                          <span translate="no">
                            <span>{`${oi.quantity} x `}</span>
                            <span>{isPl ? oi.item_name_pl : oi.item_name_en}</span>
                          </span>
                          <span translate="no" className="font-mono text-muted-foreground/75 whitespace-nowrap">
                            {`${(oi.quantity * oi.unit_price).toFixed(2)} PLN`}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-between items-center pt-2 border-t border-primary/5 font-bold">
                      <span>{isPl ? 'Razem:' : 'Total:'}</span>
                      <span translate="no" className="text-primary font-mono">
                        {`${Number(order.total_amount).toFixed(2)} PLN`}
                      </span>
                    </div>
                  </PremiumCard>
                ))}

                {/* Master Consolidated Table Summary (Group Payment View) */}
                {(() => {
                  const {
                    items: consolidatedItems,
                    totalItemsCount,
                    grandTotalGrosz,
                    paidTotalGrosz,
                    balanceDueGrosz,
                  } = consolidateTableOrders(existingOrders, isPl);
                  if (consolidatedItems.length === 0) return null;

                  return (
                    <PremiumCard hoverable={false} className="table-summary border-primary/20 p-5 text-sm text-left shadow-sm relative overflow-hidden mt-6">
                      <div className="absolute top-0 right-0 w-32 h-32 bg-primary/5 rounded-full blur-2xl pointer-events-none" />
                      
                      {/* Header */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-primary/15 pb-3">
                        <div className="flex items-center gap-2">
                          <Users className="w-4 h-4 text-primary" />
                          <h4 className="font-serif font-bold tracking-tight text-[var(--wine)] text-lg">
                            <span>{isPl ? `Podsumowanie Całego Stolika #${table.table_number}` : `Table #${table.table_number} Group Summary`}</span>
                          </h4>
                        </div>
                        <span className="inline-flex items-center w-fit px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-500/10 text-primary border border-amber-500/20">
                          <span>{isPl ? 'Płatność Zbiorcza' : 'Group Payment'}</span>
                        </span>
                      </div>

                      <p className="text-sm text-muted-foreground">
                        {isPl ? 'Połączone pozycje ze wszystkich zamówień przy tym stoliku (do płatności razem):' : 'Consolidated items from all orders at this table (for group payment):'}
                      </p>

                      {/* Consolidated Items List (keyed strictly by stable item key) */}
                      <div className="space-y-1.5 pt-1" translate="no">
                        {consolidatedItems.map((item) => (
                          <div key={item.key} className="flex justify-between items-baseline gap-3 py-2 border-b border-border last:border-0 [&>span:last-child]:whitespace-nowrap">
                            <span className="font-medium text-foreground">
                              <span className="text-primary font-mono font-bold mr-1.5">{`${item.quantity} x`}</span>
                              <span>{item.name}</span>
                            </span>
                            <span className="font-mono font-bold text-foreground">
                              {`${(item.totalGrosz / 100).toFixed(2)} PLN`}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Footer Totals */}
                      <div className="space-y-2.5 pt-4 border-t border-primary/20 mt-3 text-sm">
                        {paidTotalGrosz > 0 && (
                          <div className="space-y-1 rounded-lg bg-background/70 border border-border px-3 py-2 text-xs">
                            <div className="flex justify-between text-muted-foreground">
                              <span>{isPl ? 'Łącznie zamówiono:' : 'Total ordered:'}</span>
                              <span translate="no" className="font-mono font-semibold text-foreground">
                                {`${(grandTotalGrosz / 100).toFixed(2)} PLN`}
                              </span>
                            </div>
                            <div className="flex justify-between text-emerald-700 font-semibold">
                              <span>{isPl ? 'Już opłacono:' : 'Already paid:'}</span>
                              <span translate="no" className="font-mono">
                                {`-${(paidTotalGrosz / 100).toFixed(2)} PLN`}
                              </span>
                            </div>
                          </div>
                        )}
                        <div className="flex flex-wrap justify-between gap-3 items-center">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] uppercase font-bold tracking-widest text-muted-foreground">
                              {isPl ? 'Łącznie pozycji:' : 'Total items:'}
                            </span>
                            <span translate="no" className="font-mono text-xs font-bold text-primary bg-primary/10 px-2 py-0.5 rounded border border-primary/20">
                              {`${totalItemsCount} ${isPl ? 'szt.' : 'items'}`}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="text-[9px] uppercase tracking-widest text-muted-foreground block">
                              {paidTotalGrosz > 0
                                ? (isPl ? 'POZOSTAŁO DO ZAPŁATY' : 'REMAINING DUE')
                                : (isPl ? 'RAZEM CAŁY STOLIK' : 'TABLE GRAND TOTAL')}
                            </span>
                            <span translate="no" className="text-xl font-bold tabular-nums text-primary tracking-tight">
                              {`${(balanceDueGrosz / 100).toFixed(2)} PLN`}
                            </span>
                          </div>
                        </div>
                      </div>
                    </PremiumCard>
                  );
                })()}
              </div>
            )}
          </div>
        </div>

      </div>

      {/* Floating Mobile Cart / Checkout Bar */}
      {basket.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 bg-card border-t border-primary/20 p-4 z-40 flex items-center justify-between shadow-[0_-6px_24px_rgba(82,22,15,0.08)] animate-slide-up">
          <div className="text-left">
            <span className="text-[9px] uppercase tracking-wider text-muted-foreground block">
              {isPl ? 'Twój koszyk' : 'Your Basket'}
            </span>
            <span translate="no" className="text-sm font-bold text-foreground font-mono">
              {`${(itemsSubtotal-promo.discount/100).toFixed(2)} PLN (${basket.reduce((sum, i) => sum + i.quantity, 0)} ${isPl ? 'szt.' : 'items'})`}
            </span>
          </div>
          <Button
            onClick={() => setMobileCartOpen(true)}
            className="bg-[var(--orange)] hover:bg-[#ffad52] text-foreground font-bold text-xs uppercase tracking-wider px-6 py-2.5 flex items-center gap-2"
          >
            <ShoppingCart className="w-4 h-4" />
            <span>{isPl ? 'Złóż Zamówienie' : 'Place Order'}</span>
          </Button>
        </div>
      )}

      {/* Basket Details & Checkout Modal */}
      {mobileCartOpen && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex justify-end animate-fade-in">
          <div className="w-full max-w-md bg-card border-l border-primary/10 h-full flex flex-col justify-between shadow-2xl p-6 text-left">
            
            {/* Header */}
            <div className="flex justify-between items-center border-b border-primary/10 pb-4">
              <h3 className="text-lg font-serif font-black tracking-wide text-foreground flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-primary" />
                {isPl ? 'Twój Stolik - Koszyk' : 'Your Table Basket'}
              </h3>
              <button
                onClick={() => setMobileCartOpen(false)}
                className="p-1.5 rounded-full hover:bg-primary/5 text-muted-foreground hover:text-foreground"
              >
                ✕
              </button>
            </div>

            {/* Content list */}
            <div className="flex-1 overflow-y-auto py-4 space-y-4 table-scroll">
              {basket.map((item) => (
                <div key={item.menuItem.id} className="p-3 bg-card border border-primary/5 rounded space-y-2 text-xs">
                  <div className="flex justify-between items-start gap-4">
                    <span translate="no" className="font-semibold text-foreground font-sans">
                      {isPl ? item.menuItem.name_pl : item.menuItem.name_en}
                    </span>
                    <span translate="no" className="font-bold text-foreground font-mono whitespace-nowrap">
                      {`${(item.menuItem.price * item.quantity).toFixed(2)} PLN`}
                    </span>
                  </div>

                  {item.customerNotes && (
                    <div className="text-[10px] text-primary/75 italic">
                      * {item.customerNotes}
                    </div>
                  )}

                  <div className="flex justify-between items-center pt-2 border-t border-primary/5">
                    <button
                      onClick={() => openNotesModal(item.menuItem, item.customerNotes)}
                      className="text-[10px] text-muted-foreground/60 hover:text-primary transition-colors"
                    >
                      {item.customerNotes ? (isPl ? 'Edytuj uwagi' : 'Edit notes') : (isPl ? 'Dodaj uwagi' : 'Add notes')}
                    </button>

                    <div className="flex items-center bg-card border border-primary/10 rounded-full px-1">
                      <button
                        onClick={() => handleRemoveFromBasket(item.menuItem)}
                        className="p-1 text-muted-foreground hover:text-foreground"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-2 font-bold text-foreground font-mono">
                        {item.quantity}
                      </span>
                      <button
                        onClick={() => handleAddToBasket(item.menuItem)}
                        disabled={item.quantity >= 50}
                        aria-label={isPl ? 'Zwiększ ilość' : 'Increase quantity'}
                        className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              {/* Checkout Form */}
              <div className="space-y-4 pt-4 border-t border-primary/10">
                <h4 className="text-xs font-bold uppercase tracking-wider text-primary">
                  {isPl ? 'Sposób Płatności' : 'Payment Method'}
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => setPaymentMethod('card_at_table')}
                    className={`p-3 rounded border text-xs font-bold text-center flex flex-col items-center gap-1.5 transition-all ${
                      paymentMethod === 'card_at_table'
                        ? 'border-primary bg-primary/5 text-primary'
                        : 'border-primary/10 bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <CreditCard className="w-4 h-4" />
                    {isPl ? 'Karta przy stoliku' : 'Card at Table'}
                  </button>
                  <button
                    onClick={() => setPaymentMethod('cash_at_table')}
                    className={`p-3 rounded border text-xs font-bold text-center flex flex-col items-center gap-1.5 transition-all ${
                      paymentMethod === 'cash_at_table'
                        ? 'border-primary bg-primary/5 text-primary'
                        : 'border-primary/10 bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <DollarSign className="w-4 h-4" />
                    {isPl ? 'Gotówka przy stoliku' : 'Cash at Table'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="customerNotes" className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                    {isPl ? 'Uwagi do zamówienia (opcjonalnie)' : 'Order Notes (optional)'}
                  </label>
                  <textarea
                    id="customerNotes"
                    placeholder={isPl ? 'Alergie, preferencje...' : 'Allergies, preferences...'}
                    value={customerNotes}
                    onChange={(e) => setCustomerNotes(e.target.value)}
                    className="w-full bg-card border border-primary/20 text-foreground text-xs rounded px-3 py-2 h-16 focus:outline-none focus:border-primary/50 resize-none transition-colors"
                  />
                </div>
              </div>
            </div>

            {/* Error display */}
            {error && (
              <div className="p-3 mb-4 rounded border border-red-500/20 bg-red-500/5 text-xs text-red-400">
                {error}
              </div>
            )}

            {/* Footer / Place Order button */}
            <div className="border-t border-primary/10 pt-4 space-y-4">
              <div className="flex justify-between items-center text-sm font-bold">
                <span>{isPl ? 'Razem' : 'Total'}</span>
                <span translate="no" className="text-primary font-mono text-lg">{`${(itemsSubtotal-promo.discount/100).toFixed(2)} PLN`}</span>
              </div>

              {promo.field}
              <div className="flex items-start gap-3 text-sm py-2">
                <input id="qr-accept" type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={accepted} onChange={e=>setAccepted(e.target.checked)} />
                <div><label htmlFor="qr-accept">{isPl?'Akceptuję regulamin i potwierdzam zapoznanie się z polityką prywatności.':'I accept the terms and have read the privacy policy.'}</label>
                  <div className="flex gap-4 underline"><a href={`/${locale}/terms`} target="_blank" rel="noopener noreferrer">{isPl?'Regulamin':'Terms'}</a><a href={`/${locale}/privacy-policy`} target="_blank" rel="noopener noreferrer">{isPl?'Prywatność':'Privacy policy'}</a></div>
                </div>
              </div>
              <Button onClick={handlePlaceOrder}
                disabled={!accepted || loading || promo.invalid || promo.pending || basket.length === 0}
                className="w-full bg-[var(--orange)] hover:bg-[#ffad52] text-foreground font-bold text-xs uppercase tracking-wider py-3.5"
              >
                {loading ? <GoldSpinner size="sm" /> : (isPl ? 'Wyślij zamówienie do kuchni' : 'Send Order to Kitchen')}
              </Button>
            </div>

          </div>
        </div>
      )}

      {/* Item Notes Modal */}
      {notesModalItem && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-card border border-primary/20 rounded-lg p-6 space-y-4 text-left">
            <h4 className="text-sm font-serif font-black tracking-wide text-foreground">
              {isPl ? 'Dodaj uwagi do dania' : 'Add Item Notes'}
            </h4>
            <p className="text-xs text-muted-foreground">
              {isPl ? notesModalItem.name_pl : notesModalItem.name_en}
            </p>
            <textarea
              placeholder={isPl ? 'np. bez kolendry, bardzo pikantne...' : 'e.g. no coriander, extra spicy...'}
              value={tempNotes}
              onChange={(e) => setTempNotes(e.target.value)}
              className="w-full bg-card border border-primary/20 text-foreground text-xs rounded px-3 py-2 h-20 focus:outline-none focus:border-primary/50 resize-none transition-colors"
            />
            <div className="flex justify-end gap-3 pt-2">
              <Button
                onClick={() => setNotesModalItem(null)}
                className="bg-card border border-primary/10 hover:bg-primary/5 text-muted-foreground hover:text-foreground text-[10px] uppercase tracking-wider py-1.5 px-4 h-auto"
              >
                {isPl ? 'Anuluj' : 'Cancel'}
              </Button>
              <Button
                onClick={saveItemNotes}
                className="bg-primary text-primary-foreground font-bold text-[10px] uppercase tracking-wider py-1.5 px-4 h-auto"
              >
                {isPl ? 'Zapisz' : 'Save'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Fullscreen Interactive Image Lightbox & Zoom Modal */}
      {lightboxItem && lightboxItem.signed_image_url && (
        <div 
          className="fixed inset-0 z-[2000] bg-[#351a10]/85 backdrop-blur-md flex flex-col items-center justify-between p-4 sm:p-6 animate-fade-in"
          onClick={closeLightbox}
        >
          {/* Top Control Bar */}
          <div 
            className="w-full max-w-5xl flex items-center justify-between z-20 bg-card backdrop-blur-md border border-border rounded-xl p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2">
              <span className="font-serif font-bold text-sm sm:text-base text-primary tracking-wide line-clamp-1">
                {isPl ? lightboxItem.name_pl : lightboxItem.name_en}
              </span>
              <span className="text-xs font-mono font-bold text-primary bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                {lightboxItem.price.toFixed(2)} PLN
              </span>
            </div>

            {/* Zoom Controls */}
            <div className="flex items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoomScale <= 1}
                className="p-2 text-foreground hover:text-primary disabled:opacity-30 disabled:hover:text-foreground transition-colors bg-secondary hover:bg-primary/10 rounded-lg border border-border"
                title="Zoom Out (-)"
              >
                <ZoomOut className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>

              <span className="text-xs font-mono text-foreground w-12 text-center select-none font-bold">
                {Math.round(zoomScale * 100)}%
              </span>

              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoomScale >= 3}
                className="p-2 text-foreground hover:text-primary disabled:opacity-30 disabled:hover:text-foreground transition-colors bg-secondary hover:bg-primary/10 rounded-lg border border-border"
                title="Zoom In (+)"
              >
                <ZoomIn className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>

              {zoomScale > 1 && (
                <button
                  type="button"
                  onClick={handleResetZoom}
                  className="p-2 text-primary hover:text-primary transition-colors bg-amber-500/10 hover:bg-amber-500/20 rounded-lg border border-amber-500/20"
                  title="Reset Zoom"
                >
                  <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              )}

              <div className="w-[1px] h-6 bg-white/20 mx-1" />

              <button
                type="button"
                onClick={closeLightbox}
                className="p-2 text-foreground hover:text-red-400 transition-colors bg-secondary hover:bg-red-500/10 rounded-lg border border-border hover:border-red-500/30"
                title="Close (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Image Display Area with Touch & Scale transform */}
          <div 
            className="relative flex-1 w-full max-w-5xl my-4 flex items-center justify-center overflow-hidden cursor-grab active:cursor-grabbing select-none"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={handleToggleZoom}
          >
            <div 
              className="relative w-full h-full max-h-[75vh] flex items-center justify-center transition-transform duration-300 ease-out"
              style={{
                transform: `scale(${zoomScale})`,
                transformOrigin: 'center center',
              }}
            >
              <Image
                src={lightboxItem.signed_image_url}
                alt={isPl ? lightboxItem.name_pl : lightboxItem.name_en}
                fill
                unoptimized
                priority
                className="object-contain drop-shadow-2xl pointer-events-none rounded-lg"
              />
            </div>
          </div>

          {/* Bottom Info Bar */}
          <div 
            className="w-full max-w-5xl bg-card backdrop-blur-md border border-border rounded-xl p-4 text-left space-y-2 text-xs text-foreground z-20"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold">
                {isPl ? 'Kliknij dwukrotnie lub użyj przycisków, aby przybliżyć' : 'Double tap or use buttons above to zoom'}
              </span>
              {lightboxItem.spiciness > 0 && (
                <span className="text-red-400 font-mono font-bold">
                  {'🌶️'.repeat(lightboxItem.spiciness)}
                </span>
              )}
            </div>
            {(locale === 'pl' ? lightboxItem.description_pl : lightboxItem.description_en) && (
              <p className="text-muted-foreground leading-relaxed font-light text-xs sm:text-sm">
                {locale === 'pl' ? lightboxItem.description_pl : lightboxItem.description_en}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
