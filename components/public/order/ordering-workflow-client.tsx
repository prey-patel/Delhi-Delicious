'use client';
import {beginIntent,finishIntent} from '@/lib/orders/intent';

import TrackingCode from '@/components/public/tracking-code';
import { restaurant } from "@/config/restaurant";
import './shopping.css';
import {StreetInput} from './street-input';
import {useCurrentLocation} from './current-location';
import {SavedAddress} from './saved-address';
import {FoodFilters, RepeatOrders, readHistory, historyKey} from './shopping-tools';
import {snapshot,empty,matches,mergeBasket,pairings} from '@/lib/orders/shopping';
import {DishPicker} from './dish-picker';
import Image from 'next/image';
import {useSearchParams} from 'next/navigation';
import {Search,Bike} from 'lucide-react';
import React, { Suspense, useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { createOrderRequestAction } from '@/app/[locale]/(public)/order/actions';
import { orderRequestSchema } from '@/lib/validation/orders';
import {Promotions,usePromotion} from '../promotions'
import { saveOfflineOrder } from '@/lib/pwa/indexed-db';
import { Button } from '@/components/ui/button';
import PremiumCard from '@/components/ui/premium-card';
import GoldSpinner from '@/components/ui/gold-spinner';
import StatusPill from '@/components/ui/status-pill';
import { Plus, Minus, Trash2, ShoppingBag, MapPin, Phone, User, Mail, CreditCard, DollarSign, Clock, ArrowLeft, X } from 'lucide-react';
import { type ServiceStatusInfo } from '@/lib/public/opening-hours';
import DeliveryHoursCard from '@/components/public/opening-hours/delivery-hours-card';

export type Category = {
  id: string;
  name_pl: string;
  name_en: string;
  slug: string;
  display_order: number;
};

export type MenuItem = {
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

export type BasketItem = {
  menuItem: MenuItem;
  quantity: number;
  customerNotes: string;
};

type PackagingRule = {
  id: string;
  name_pl: string;
  name_en: string;
  fee_type: 'food_container' | 'beverage_cup' | 'bag' | 'custom';
  amount: number | string;
  applies_to_delivery: boolean;
  applies_to_takeaway: boolean;
  is_active: boolean;
};

type MenuItemPackagingRule = {
  menu_item_id: string;
  packaging_fee_rule_id: string;
  default_quantity: number;
  is_required: boolean;
};

type Props = {
  preview:boolean;
  routingConfigured:boolean;
  categories: Category[];
  items: MenuItem[];
  operationalStatus: {
    delivery_enabled: boolean;
    takeaway_enabled: boolean;
  };
  locale: 'pl' | 'en';
  restaurantInfo: {
    address: string;
    phone: string;
  };
  deliveryHours: ServiceStatusInfo;
  deliveryMinimumOrderValue?: number;
  packagingRules: PackagingRule[];
  menuItemPackagingRules: MenuItemPackagingRule[];
};

function OrderSearchParamsSync({
  onSync,
}: {
  onSync: (params: {
    dish: string | null;
    category: string | null;
    q: string | null;
    mode: string | null;
  }) => void;
}) {
  const search = useSearchParams();
  const dish = search.get('dish');
  const category = search.get('category');
  const q = search.get('q');
  const mode = search.get('mode');

  useEffect(() => {
    onSync({ dish, category, q, mode });
  }, [dish, category, q, mode, onSync]);

  return null;
}

export default function OrderingWorkflowClient({
  preview,
  routingConfigured,
  categories,
  items,
  operationalStatus,
  locale,
  restaurantInfo,
  deliveryHours,
  deliveryMinimumOrderValue = 0,
  packagingRules,
  menuItemPackagingRules,
}: Props) {
  const t = useTranslations('order');

  // Order Type State (defaults to delivery or whichever is enabled)
  const defaultOrderType = operationalStatus.delivery_enabled ? 'delivery' : 'takeaway';
  const [orderType, setOrderType] = useState<'delivery' | 'takeaway'>(defaultOrderType);

  useEffect(()=>{
    if(orderType==='delivery'&&!operationalStatus.delivery_enabled&&operationalStatus.takeaway_enabled)setOrderType('takeaway')
    if(orderType==='takeaway'&&!operationalStatus.takeaway_enabled&&operationalStatus.delivery_enabled)setOrderType('delivery')
  },[orderType,operationalStatus.delivery_enabled,operationalStatus.takeaway_enabled]);
  // Workflow Step State ('menu' | 'checkout')
  const [workflowStep, setWorkflowStep] = useState<'menu' | 'checkout'>('menu');
  // State for side drawer cart (desktop & mobile)
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);

  // Form Fields State
  const [consent,setConsent]=useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');

  // Delivery Fields State
  const [streetAddress, setStreetAddress] = useState('');
  const [apartment, setApartment] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [city, setCity] = useState(restaurant.city);
  const [needNumber,setNeedNumber]=useState(false);
  const [detected,setDetected]=useState<'google'|'osm'|false>(false);
  useEffect(()=>{
    if(new URLSearchParams(location.search).get('quote')!=='home')return
    try{
      const payload=sessionStorage.getItem('home-delivery')
      sessionStorage.removeItem('home-delivery')
      if(!payload)return
      const a=JSON.parse(payload)
      if(!Number.isFinite(a.at)||a.at>Date.now()||Date.now()-a.at>120000||
        ![a.street,a.city,a.postal].every(v=>typeof v==='string'&&v.length<=200))return
      setStreetAddress(a.street);setCity(a.city);setPostalCode(a.postal)
    }catch{/* Storage is optional. Checkout always recalculates the fee. */}
  },[])
  const streetProps={
    pl:locale==='pl',enabled:!preview&&routingConfigured,
    choose:(a:{street:string;city:string;postal:string;number?:boolean})=>{
      setDetected(false)
      setStreetAddress(a.street);setPostalCode(a.postal);setCity(a.city);setApartment('');setNeedNumber(a.number===false)
    }
  };
  const addresses = !preview && <SavedAddress pl={locale==='pl'} street={streetAddress} city={city} postal={postalCode}
    choose={streetProps.choose}/>

  // Basket State
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const pl=locale==='pl';
  const [query,setQuery]=useState('');
  const syncSearchParams = useCallback(
    ({
      dish,
      category,
      q,
      mode,
    }: {
      dish: string | null;
      category: string | null;
      q: string | null;
      mode: string | null;
    }) => {
      if (mode === 'takeaway' && operationalStatus.takeaway_enabled) setOrderType('takeaway');
      if (mode === 'delivery' && operationalStatus.delivery_enabled) setOrderType('delivery');
      const selected = items.find((i) => i.id === dish);
      setQuery(selected ? (pl ? selected.name_pl : selected.name_en) : q || '');
      setSelectedCategoryId(categories.find((c) => c.slug === category)?.id || null);
    },
    [operationalStatus.takeaway_enabled, operationalStatus.delivery_enabled, items, pl, categories]
  );
  const key=preview?'dd-preview-v1':'dd-cart-v1';
  const [readyKey,setReadyKey]=useState('');
  const [filters,setFilters]=useState(empty);
  const filtered=React.useMemo(()=>items.filter(i=>matches(i,filters)),[items,filters]);
  const suggestions=React.useMemo(()=>pairings(filtered,categories,basket),[filtered,categories,basket]);
  const [cartNotice,setCartNotice]=useState(false);
  useEffect(()=>{
    if(readyKey===key){
      setBasket(prev=>prev.flatMap(b=>{
        const current=items.find(i=>i.id===b.menuItem.id&&i.is_available);
        return current?[{...b,menuItem:current}]:[];
      }));
      return;
    }
    try {
      const storage=preview?sessionStorage:localStorage;
      const data=JSON.parse(storage.getItem(key)??sessionStorage.getItem(key)??'{}')||{};
      const notes=JSON.parse(sessionStorage.getItem(key+'-notes')||'{}');
      const saved=items.filter(i=>i.is_available && Number.isInteger(data[i.id])&&data[i.id]>0)
        .map(menuItem=>({menuItem,quantity:Math.min(data[menuItem.id],50),customerNotes:typeof notes?.[menuItem.id]==='string'?notes[menuItem.id].slice(0,200):''}));
      setBasket(saved);
      setCartNotice(Object.keys(data).length>saved.length);
    } catch {setBasket([])}
    setReadyKey(key);
  },[key,preview,items,readyKey]);
  useEffect(()=>{
    if(readyKey!==key)return;
    try{
      const storage=preview?sessionStorage:localStorage;
      if(basket.length){
        storage.setItem(key,JSON.stringify(Object.fromEntries(basket.map(b=>[b.menuItem.id,b.quantity]))));
        sessionStorage.setItem(key+'-notes',JSON.stringify(Object.fromEntries(basket.map(b=>[b.menuItem.id,b.customerNotes]))));
      }else{
        storage.removeItem(key);
        sessionStorage.removeItem(key+'-notes');
      }
      if(!preview)sessionStorage.removeItem(key);
    }catch{}
  },[basket,readyKey,key,preview]);
  useEffect(()=>{
    if(!cartDrawerOpen)return;
    const previous=document.activeElement as HTMLElement|null;
    const panel=document.querySelector<HTMLElement>('.basket-sheet');
    panel?.querySelector('button')?.focus();
    const close=(e:KeyboardEvent)=>{
      if(e.key==='Escape')setCartDrawerOpen(false)
      if(e.key==='Tab'&&panel){
        const nodes=panel.querySelectorAll<HTMLElement>('button:not(:disabled),input,a[href]');
        const first=nodes[0],last=nodes[nodes.length-1];
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}
        if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}
      }
    };
    document.addEventListener('keydown',close);
    return ()=>{document.removeEventListener('keydown',close);previous?.focus({preventScroll:true})}
  },[cartDrawerOpen]);

  // Submission & Message States
  const [loading, setLoading] = useState(false);
  const locationLookup=useCurrentLocation(pl,
    JSON.stringify([streetAddress,postalCode,city,apartment,workflowStep,orderType,preview,routingConfigured]),
    (address,source)=>{streetProps.choose(address);setDetected(source)})
  const locationButton=streetProps.enabled&&!loading&&<>
    {locationLookup.button}
    {detected&&<p role="status" className="text-sm font-medium text-primary">
      {detected==='google'?'Google Maps':<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>}
      {' · '}{pl?'Sprawdź adres, szczególnie numer budynku.':'Check the address, especially the building number.'}
    </p>}
  </>
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey] = useState(() => {
    if (typeof window !== 'undefined' && window.crypto && window.crypto.randomUUID) {
      return window.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  });
  const [successData, setSuccessData] = useState<{
    id: string;
    referenceCode?: string; token: string;
    itemsSubtotal?: number;
    packagingTotal?: number;
    deliveryFee?: number;
    totalAmount?: number;
    orderType?: 'delivery' | 'takeaway' | 'dine_in';
    deliveryZoneAction?: 'allow' | 'contact' | 'block' | null;
    customerName?: string;
    customerPhone?: string;
    deliveryAddress?: string | null;
    deliveryPostalCode?: string | null;
    deliveryCity?: string | null;
    items?: { name_pl: string; name_en: string; quantity: number; price: number }[];
    isOffline?: boolean;
  } | null>(null);

  // Real-time delivery fee state
  const [deliveryFeeInfo, setDeliveryFeeInfo] = useState<{
    routeProof?: string;
    fee: number;
    distanceKm: number;
    durationMinutes: number;
    zoneName: string;
    action: 'allow' | 'contact' | 'block';
    geocodedAddress: string;
    loading: boolean;
    error: string | null;
    errorCode: string | null;
  } | null>(null);

  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Set default payment method when order type changes
  useEffect(() => {
    if (orderType === 'takeaway') {
      setPaymentMethod('cash_on_pickup');
      setDeliveryFeeInfo(null); // Clear delivery fee when switching to takeaway
    } else {
      setPaymentMethod('cash_on_delivery');
    }
  }, [orderType]);

  // Real-time delivery fee lookup — debounced, fires when address fields are filled
  const lookupDeliveryFee = useCallback(async (street: string, postal: string, city: string, signal: AbortSignal) => {
    if (!street || street.length < 3 || !/^\d{2}-\d{3}$/.test(postal) || !city || city.length < 2) {
      setDeliveryFeeInfo(null);
      return;
    }

    setDeliveryFeeInfo(prev => ({
      fee: prev?.fee ?? 0,
      distanceKm: prev?.distanceKm ?? 0,
      durationMinutes: prev?.durationMinutes ?? 0,
      zoneName: prev?.zoneName ?? '',
      action: prev?.action ?? 'allow',
      geocodedAddress: prev?.geocodedAddress ?? '',
      loading: true,
      error: null,
      errorCode: null,
    }));


    try {
      const res = await fetch('/api/delivery-fee', {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ street, postalCode: postal, city, includeWalking: false }),
      });

      const data = await res.json();
      if(signal.aborted)return;

      if (data.success) {
        setDeliveryFeeInfo({
          routeProof:data.routeProof,
          fee: data.fee,
          distanceKm: data.distanceKm,
          durationMinutes: data.durationMinutes,
          zoneName: data.zoneName,
          action: data.action,
          geocodedAddress: data.geocodedAddress,
          loading: false,
          error: null,
          errorCode: null,
        });
      } else {
        setDeliveryFeeInfo(prev => ({
          ...(prev ?? { fee: 0, distanceKm: 0, durationMinutes: 0, zoneName: '', action: 'allow' as const, geocodedAddress: '', errorCode: null }),
          loading: false,
          error: data.error ?? (locale === 'pl' ? 'Nie można obliczyć kosztu dostawy.' : 'Could not calculate delivery fee.'),
          errorCode: data.code ?? null,
        }));
      }
    } catch {
      if(signal.aborted)return;
      setDeliveryFeeInfo(prev => ({
        ...(prev ?? { fee: 0, distanceKm: 0, durationMinutes: 0, zoneName: '', action: 'allow' as const, geocodedAddress: '', errorCode: null }),
        loading: false,
        error: locale === 'pl' ? 'Błąd połączenia. Spróbuj ponownie.' : 'Connection error. Please try again.',
        errorCode: 'CONNECTION_ERROR',
      }));
    }
  }, [locale]);

  useEffect(() => {
    setDeliveryFeeInfo(null);
    if (orderType !== 'delivery' || !routingConfigured || preview || needNumber) return;
    const controller=new AbortController();

    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(() => {
      lookupDeliveryFee(streetAddress, postalCode, city,controller.signal);
    }, 600);

    return () => {
      controller.abort();
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [streetAddress, postalCode, city, orderType, lookupDeliveryFee, preview,routingConfigured,needNumber]);


  // Add to basket helper
  const handleAddToBasket = useCallback((menuItem: MenuItem) => {
    setBasket(prev => {
      const existing = prev.find(i => i.menuItem.id === menuItem.id);
      if (existing) {
        return prev.map(i => i.menuItem.id === menuItem.id ? { ...i, quantity: Math.min(i.quantity + 1, 50) } : i);
      }
      return [...prev, { menuItem, quantity: 1, customerNotes: '' }];
    });
  }, []);

  // Decrease quantity helper
  const handleDecreaseQuantity = useCallback((itemId: string) => {
    setBasket(prev => {
      const existing = prev.find(i => i.menuItem.id === itemId);
      if (existing && existing.quantity > 1) {
        return prev.map(i => i.menuItem.id === itemId ? { ...i, quantity: i.quantity - 1 } : i);
      }
      return prev.filter(i => i.menuItem.id !== itemId);
    });
  }, []);


  const filterDishes = useCallback((id: string | null) => {
    setQuery('');
    setSelectedCategoryId(id);
  }, []);
  const saveDish = useCallback((menuItem: MenuItem, quantity: number, customerNotes: string) => {
    setBasket(prev => [...prev.filter(i => i.menuItem.id !== menuItem.id), { menuItem, quantity, customerNotes }]);
  }, []);
  const reviewBasket = useCallback(() => setCartDrawerOpen(true), []);
  // Update item notes helper
  const handleUpdateItemNotes = (itemId: string, noteText: string) => {
    setBasket(prev => prev.map(i => i.menuItem.id === itemId ? { ...i, customerNotes: noteText } : i));
  };

  // Calculate Subtotal
  const itemsSubtotal = basket.reduce((sum, item) => sum + item.menuItem.price * item.quantity, 0);
  const isBelowMinimumOrder = orderType === 'delivery' && itemsSubtotal < deliveryMinimumOrderValue && basket.length > 0;
  const liveDeliveryFee = orderType === 'delivery' && deliveryFeeInfo && !deliveryFeeInfo.loading && !deliveryFeeInfo.error && deliveryFeeInfo.action !== 'block'
    ? deliveryFeeInfo.fee
    : 0;

  // Calculate Packaging Total client-side
  const packagingTotal = (() => {
    let total = 0;
    const appliedBagRules = new Set<string>();

    basket.forEach((item) => {
      const maps = menuItemPackagingRules.filter(m => m.menu_item_id === item.menuItem.id && m.is_required);
      maps.forEach((map) => {
        const rule = packagingRules.find(r => r.id === map.packaging_fee_rule_id && r.is_active);
        if (rule) {
          const applies = orderType === 'delivery' ? rule.applies_to_delivery : rule.applies_to_takeaway;
          if (applies) {
            const ruleAmount = Number(rule.amount);
            if (rule.fee_type === 'bag') {
              if (!appliedBagRules.has(rule.id)) {
                total += ruleAmount * (map.default_quantity || 1);
                appliedBagRules.add(rule.id);
              }
            } else {
              total += ruleAmount * (map.default_quantity || 1) * item.quantity;
            }
          }
        }
      });
    });

    return total;
  })();

  const promo=usePromotion(basket,orderType,phone,liveDeliveryFee,pl)
  const estimatedTotal = (Math.round((itemsSubtotal + packagingTotal + liveDeliveryFee)*100)-promo.discount)/100;
  const isDeliveryBlocked = orderType==='delivery' && (locationLookup.busy || needNumber || !routingConfigured || !deliveryFeeInfo || deliveryFeeInfo.loading || !!deliveryFeeInfo.error || deliveryFeeInfo.action!=='allow');

  // Submit Handler
  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if(promo.pending||promo.invalid){setError(promo.message||null);return}
    if(preview || !basket.length || isDeliveryBlocked || isBelowMinimumOrder || loading || (orderType==='delivery' && !deliveryHours.isOpen)) return;
    setError(null);
    setLoading(true);

    if (basket.length === 0) {
      setError(locale === 'pl' ? 'Twój koszyk jest pusty!' : 'Your basket is empty!');
      setLoading(false);
      return;
    }

    const payload = {
      customer_name: name,
      customer_email: email,
      customer_phone: phone,promo_code:promo.code,promo_expected:promo.discount,
      order_type: orderType,
      customer_notes: notes || null,
      payment_method: paymentMethod as any,
      delivery_address: orderType === 'delivery' ? `${streetAddress}${apartment ? `, apt. ${apartment}` : ''}` : null,
      delivery_postal_code: orderType === 'delivery' ? postalCode : null,
      delivery_city: orderType === 'delivery' ? city : null,
      items: basket.map(i => ({
        menu_item_id: i.menuItem.id,
        quantity: i.quantity,
        customer_notes: i.customerNotes || null
      })),
      consent,
      source_language: locale,
      idempotency_key: idempotencyKey
    };

    // Client-side schema check
    const validationResult = orderRequestSchema.safeParse(payload);
    if (!validationResult.success) {
      setError(validationResult.error.errors[0]?.message || t('errors.validation'));
      setLoading(false);
      return;
    }

    payload.idempotency_key=await beginIntent(payload,Math.round(estimatedTotal*100));
    const handleOfflineFallback = async () => {
      try {
        const basketDetails = basket.map(b => ({
          name_pl: b.menuItem.name_pl,
          name_en: b.menuItem.name_en,
          quantity: b.quantity,
          price: b.menuItem.price
        }));

        await saveOfflineOrder({...payload,expected_total_grosz:Math.round(estimatedTotal*100)}, basketDetails, locale);

        setSuccessData({
          id: 'offline',
          token: 'offline',
          itemsSubtotal: itemsSubtotal,
          packagingTotal: packagingTotal,
          deliveryFee: liveDeliveryFee,
          totalAmount: estimatedTotal,
          orderType: orderType,
          deliveryZoneAction: deliveryFeeInfo?.action as any,
          customerName: payload.customer_name,
          customerPhone: payload.customer_phone,
          deliveryAddress: payload.delivery_address,
          deliveryPostalCode: payload.delivery_postal_code,
          deliveryCity: payload.delivery_city,
          items: basketDetails,
          isOffline: true
        });
        setBasket([]);
      } catch (dbErr: any) {
        setError(locale === 'pl' ? 'Wystąpił błąd podczas zapisu zamówienia offline.' : 'Failed to save offline order locally.');
      }
    };

    if (typeof window !== 'undefined' && !navigator.onLine) {
      await handleOfflineFallback();
      setLoading(false);
      return;
    }

    try {
      const res = await createOrderRequestAction({...payload,displayed_total_grosz:Math.round(estimatedTotal*100),route_proof:orderType==='delivery'?deliveryFeeInfo?.routeProof:undefined});
      if (res.success && res.id && res.token) {
        finishIntent(payload.idempotency_key);
        if(!preview)try {
          localStorage.setItem(historyKey,JSON.stringify([{time:Date.now(),lines:snapshot(basket)},...readHistory()].slice(0,5)));
        } catch {}
        setSuccessData({
          id: res.id,
          referenceCode: res.referenceCode, token: res.token,
          itemsSubtotal: res.itemsSubtotal,
          packagingTotal: res.packagingTotal,
          deliveryFee: res.deliveryFee,
          totalAmount: res.totalAmount,
          orderType: res.orderType,
          deliveryZoneAction: res.deliveryZoneAction as any,
          customerName: payload.customer_name,
          customerPhone: payload.customer_phone,
          deliveryAddress: payload.delivery_address,
          deliveryPostalCode: payload.delivery_postal_code,
          deliveryCity: payload.delivery_city,
          items: basket.map(b => ({
            name_pl: b.menuItem.name_pl,
            name_en: b.menuItem.name_en,
            quantity: b.quantity,
            price: b.menuItem.price
          }))
        });
        setBasket([]);
      } else {
        setError(res.error || (locale === 'pl' ? 'Nie udało się zapisać zamówienia.' : 'Failed to submit order request.'));
      }
    } catch (err: any) {
      const isNetworkError = !navigator.onLine || 
        err.message?.includes('fetch') || 
        err.message?.includes('NetworkError') || 
        err.message?.includes('connection');

      if (isNetworkError) {
        await handleOfflineFallback();
      } else {
        setError(err.message || 'Server error');
      }
    } finally {
      setLoading(false);
    }
  };

  // Check if ordering is closed completely
  const isOrderingClosed = !operationalStatus.takeaway_enabled && !operationalStatus.delivery_enabled;

  if (isOrderingClosed) {
    return (
      <PremiumCard hoverable={false} className="border-red-500/20 bg-red-500/5 p-8 text-center max-w-xl mx-auto space-y-4">
        <h3 className="text-xl font-serif font-bold text-red-400">{t('errors.disabled')}</h3>
        <p className="text-xs text-muted-foreground leading-relaxed">
          {locale === 'pl' 
            ? 'Zamówienia online w naszej restauracji są obecnie wstrzymane. Zapraszamy do kontaktu telefonicznego w celu uzyskania informacji.' 
            : 'Online ordering is currently suspended at our restaurant. Please contact us by phone for inquiries.'}
        </p>
        <p className="text-sm text-primary font-bold">{restaurantInfo.phone}</p>
      </PremiumCard>
    );
  }

  // Success view
  if (successData) {
    const trackingUrl = `/${locale}/order/status?id=${successData.id}&token=${successData.token}`;
    return (
      <div className="relative overflow-hidden bg-white border border-amber-500/25 rounded-2xl shadow-2xl p-8 max-w-xl mx-auto text-center space-y-6 font-sans gold-border-glow">
        
        {/* Decorative elements representing traditional Indian patterns */}
        <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500" />
        <div className="absolute -top-12 -right-12 w-28 h-28 bg-primary/5 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute -bottom-12 -left-12 w-28 h-28 bg-primary/5 rounded-full blur-2xl pointer-events-none" />

        {/* Success Icon */}
        {successData.isOffline ? (
          <div className="flex items-center justify-center w-16 h-16 rounded-full bg-gradient-to-br from-amber-500/10 to-yellow-500/15 border border-amber-500/30 text-amber-400 mx-auto animate-pulse shadow-[0_0_15px_rgba(245,158,11,0.1)]">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-7 h-7">
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.284 16.284A3 3 0 0 0 12 15a3 3 0 0 0 3.716 1.284M6.168 14.168A6 6 0 0 1 12 12a6 6 0 0 1 5.832 2.168m-9.9-9.9A10.5 10.5 0 0 1 12 9c2.333 0 4.49.756 6.232 2.032M3.75 20.25L20.25 3.75" />
            </svg>
          </div>
        ) : (
          <div className="flex items-center justify-center w-16 h-16 rounded-full bg-gradient-to-br from-green-500/10 to-emerald-500/15 border border-green-500/30 text-green-400 mx-auto animate-pulse shadow-[0_0_15px_rgba(34,197,94,0.1)]">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-8 h-8">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
            </svg>
          </div>
        )}

        {/* Title & Description */}
        <div className="space-y-2">
          <h3 className="text-2xl font-serif font-black tracking-wide text-amber-950 uppercase">
            {successData.isOffline 
              ? (locale === 'pl' ? 'Zamówienie w Kolejce' : 'Order Queued')
              : t('successTitle')}
          </h3>
          <p className="text-xs text-muted-foreground/80 leading-relaxed max-w-md mx-auto">
            {successData.isOffline 
              ? (locale === 'pl' 
                  ? 'Brak połączenia. Twoje zamówienie zostało zapisane na tym urządzeniu i wyśle się automatycznie, gdy tylko odzyskasz Internet.' 
                  : 'Offline. We will retry for up to 2 minutes.')
              : t('successDesc')}
          </p>
        </div>

        {/* Customer & Address Details */}
        <div className="p-4 bg-[#0a0f26] border border-primary/10 rounded-xl space-y-3 text-xs text-left max-w-md mx-auto">
          <span className="text-[10px] font-bold text-amber-500/70 tracking-widest uppercase block border-b border-primary/5 pb-1.5 mb-1.5">
            {locale === 'pl' ? 'Szczegóły Odbiorcy' : 'Customer Details'}
          </span>
          <div className="grid grid-cols-2 gap-2 text-muted-foreground">
            <div>
              <span className="text-[9px] uppercase tracking-wider text-muted-foreground/50 block">{t('nameLabel')}</span>
              <span className="text-foreground font-medium text-[11px]">{successData.customerName}</span>
            </div>
            <div>
              <span className="text-[9px] uppercase tracking-wider text-muted-foreground/50 block">{t('phoneLabel')}</span>
              <span className="text-foreground font-medium text-[11px]">{successData.customerPhone}</span>
            </div>
          </div>
          {successData.orderType === 'delivery' && successData.deliveryAddress && (
            <div className="pt-2 border-t border-primary/5">
              <span className="text-[9px] uppercase tracking-wider text-muted-foreground/50 block">{t('addressHeader')}</span>
              <span className="text-foreground font-medium text-[11px] flex items-center gap-1.5">
                <span className="text-amber-500">📍</span>
                {successData.deliveryAddress}, {successData.deliveryPostalCode} {successData.deliveryCity}
              </span>
            </div>
          )}
        </div>

        {/* Dishes Ordered Section */}
        {successData.items && successData.items.length > 0 && (
          <div className="p-4 bg-[#fffcf8] border border-[#eadfd6] rounded-xl space-y-2.5 text-xs text-left max-w-md mx-auto">
            <span className="text-[10px] font-bold text-[#963d14] tracking-widest uppercase block border-b border-[#eadfd6] pb-1.5 mb-1.5">
              {locale === 'pl' ? 'Zamówione Pozycje' : 'Dishes Ordered'}
            </span>
            <div className="space-y-2 max-h-[160px] overflow-y-auto pr-1">
              {successData.items.map((item, idx) => (
                <div key={idx} className="flex justify-between items-center text-[11px] text-[#5c483d]">
                  <div className="flex flex-col text-left">
                    <span className="text-[#271610] font-medium">
                      {locale === 'pl' ? item.name_pl : item.name_en}
                    </span>
                    <span className="text-[10px] text-[#5c483d]">
                      {item.quantity} × {item.price.toFixed(2)} PLN
                    </span>
                  </div>
                  <span className="font-mono text-[#271610] font-semibold">
                    {(item.quantity * item.price).toFixed(2)} PLN
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Order Totals Summary */}
        {successData.itemsSubtotal !== undefined && (
          <div className="p-4 bg-[#fff8ee] border border-[#eadfd6] rounded-xl space-y-2.5 text-xs text-left max-w-md mx-auto">
            <span className="text-[10px] font-bold text-[#963d14] tracking-widest uppercase block border-b border-[#eadfd6] pb-1.5 mb-1.5">
              {locale === 'pl' ? 'Podsumowanie Kosztów' : 'Payment Summary'}
            </span>
            <div className="flex justify-between text-[#5c483d]">
              <span>{t('subtotal')}</span>
              <span className="font-mono">{successData.itemsSubtotal.toFixed(2)} PLN</span>
            </div>
            {successData.itemsSubtotal && successData.totalAmount!==undefined&&successData.itemsSubtotal+(successData.deliveryFee||0)+(successData.packagingTotal||0)-successData.totalAmount>0.005?<p>{pl?'Rabat':'Discount'} −{(successData.itemsSubtotal+(successData.deliveryFee||0)+(successData.packagingTotal||0)-successData.totalAmount).toFixed(2)} PLN</p>:null}
                  {successData.packagingTotal !== undefined && successData.packagingTotal > 0 && (
              <div className="flex justify-between text-[#5c483d]">
                <span>{t('packagingFee')}</span>
                <span className="font-mono">{successData.packagingTotal.toFixed(2)} PLN</span>
              </div>
            )}
            {successData.orderType === 'delivery' && (
              <div className="flex flex-col space-y-1 pt-1.5 border-t border-[#eadfd6]">
                <div className="flex justify-between text-[#5c483d]">
                  <span>{t('deliveryFee')}</span>
                  {successData.deliveryZoneAction === 'contact' ? (
                    <span className="text-amber-700 font-medium italic">{t('deliveryFeeTbd')}</span>
                  ) : (
                    <span className="font-mono text-[#271610] font-medium">
                      {successData.deliveryFee === 0 
                        ? (locale === 'pl' ? 'Bezpłatna' : 'Free') 
                        : `${successData.deliveryFee?.toFixed(2)} PLN`}
                    </span>
                  )}
                </div>
                {successData.deliveryZoneAction === 'contact' && (
                  <p className="text-[10px] text-amber-800 italic leading-tight">
                    {t('deliveryFeeNotice')}
                  </p>
                )}
              </div>
            )}
            <div className="flex justify-between text-[#271610] font-bold text-sm pt-2.5 border-t border-[#eadfd6]">
              <span>
                {successData.orderType === 'delivery' ? t('estimatedTotal') : t('finalTotal')}
              </span>
              <span className="text-primary font-mono text-base font-black">
                {Number(successData.totalAmount || 0).toFixed(2)} PLN
              </span>
            </div>
          </div>
        )}

        {/* Tracking Information Box / Offline Box */}
        {successData.isOffline ? (
          <div className="p-4 bg-[#fff8ee] border border-amber-300 rounded-xl space-y-2.5 max-w-md mx-auto text-left">
            <span className="text-[10px] uppercase tracking-widest text-amber-900 block font-bold border-b border-amber-200 pb-1.5">
              {locale === 'pl' ? 'Status Kolejkowania' : 'Sync Status'}
            </span>
            <div className="flex items-center gap-2 text-xs text-amber-950">
              <span className="flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-600"></span>
              </span>
              <span className="font-semibold select-none">
                {locale === 'pl' ? 'Oczekiwanie na połączenie...' : 'Waiting for network...'}
              </span>
            </div>
            <p className="text-xs text-[#5c483d] leading-relaxed">
              {locale === 'pl'
                ? 'Możesz bezpiecznie opuścić tę stronę lub wyłączyć przeglądarkę. Nasz system automatycznie prześle zamówienie w tle gdy tylko połączysz się z siecią.'
                : 'Keep this page open. Check for confirmation before ordering again.'}
            </p>
          </div>
        ) : (
          <div className="p-4 bg-[#fffcf8] border border-[#eadfd6] rounded-xl space-y-3 max-w-md mx-auto">
            <span className="text-[10px] uppercase tracking-widest text-[#5c483d] block font-semibold">
              {t('trackingRef')}
            </span>
            <TrackingCode code={successData.referenceCode||''} pl={locale==='pl'}/>
            <p className="text-xs text-[#5c483d] leading-relaxed">
              {t('trackingText')}
            </p>
            <div className="pt-2">
              <Link href={trackingUrl} className="block">
                <Button className="w-full bg-[#ff962f] hover:brightness-105 text-[#271610] font-bold text-xs uppercase tracking-wider py-3 min-h-[44px] rounded-full shadow-sm transition-all duration-300">
                  {t('trackLinkText')}
                </Button>
              </Link>
            </div>
          </div>
        )}

        <p className="text-[10px] text-muted-foreground/50 pt-2 border-t border-primary/5 max-w-md mx-auto">
          {t('contactNote')}
        </p>
      </div>
    );
  }

  return (
    <div className="w-full relative font-sans">
      <Suspense fallback={null}>
        <OrderSearchParamsSync onSync={syncSearchParams} />
      </Suspense>
      {preview && <p className="dd-alert">{pl?'Podgląd lokalny · wysyłanie zamówień wyłączone':'Local preview · submission disabled'}</p>}
      {!routingConfigured && orderType==='delivery' && <p className="dd-alert">{pl?'Dostawę zamów telefonicznie.':'Call to order delivery.'} <a className="underline" href={'tel:'+restaurantInfo.phone}>{restaurantInfo.phone}</a> {operationalStatus.takeaway_enabled && <button className="underline font-semibold" onClick={()=>setOrderType('takeaway')}>{pl?'Wybierz odbiór':'Switch to pickup'}</button>}</p>}
      {workflowStep === 'menu' ? (
        <div className="store">
 <div className="order-cover"><Image src="/images/delhi-table.avif" alt="" fill unoptimized priority/>
 <div><div className="label">Delhi Delicious · Ząbki</div><h1>{pl?'Co dziś zamawiasz?':'What’s for dinner?'}</h1>
 <a href={'/'+locale+'/my-status'}>{pl?'Śledź zamówienie':'Track an order'} →</a></div></div>
 <div className="fulfill">
 <div className="dd-modes">
 {operationalStatus.delivery_enabled&&<button aria-pressed={orderType==='delivery'} onClick={()=>setOrderType('delivery')}><Bike size={18}/>{pl?'Dostawa':'Delivery'}</button>}
 {operationalStatus.takeaway_enabled&&<button aria-pressed={orderType==='takeaway'} onClick={()=>setOrderType('takeaway')}><ShoppingBag size={18}/>{pl?'Odbiór':'Pickup'}</button>}
 </div>
 {orderType==='delivery'?<div><b>{deliveryHours.isOpen?(pl?'Dostawa dzisiaj':'Delivery today'):(pl?'Dostawa zamknięta':'Delivery closed')} · {deliveryHours.hoursText}</b>
 {deliveryMinimumOrderValue>0&&<small>Min. {deliveryMinimumOrderValue} zł</small>}</div>:<div><b>{restaurantInfo.address}</b></div>}
 <a href={'tel:'+restaurantInfo.phone}><Phone size={16}/> {restaurantInfo.phone}</a></div>
 {orderType==='delivery' && routingConfigured && !preview && <details className="early-address"><summary><MapPin size={18}/>{pl?'Sprawdź koszt dostawy':'Check delivery cost'} {deliveryFeeInfo?.action==='allow'&&!deliveryFeeInfo.error&&!deliveryFeeInfo.loading&&' · '+deliveryFeeInfo.fee.toFixed(2)+' zł'}</summary>
 {locationButton}
 <div><StreetInput {...streetProps} aria-label={t('streetLabel')} placeholder={t('streetLabel')} autoComplete="address-line1" value={streetAddress} onChange={e=>{setStreetAddress(e.target.value);if(/\d/.test(e.target.value))setNeedNumber(false)}}/>
 <input aria-label={t('postalCodeLabel')} placeholder="00-000" autoComplete="postal-code" value={postalCode} onChange={e=>setPostalCode(e.target.value)}/>
 <input aria-label={t('cityLabel')} placeholder={t('cityLabel')} autoComplete="address-level2" value={city} onChange={e=>setCity(e.target.value)}/></div>
 {needNumber&&<p role="status">{pl?'Dodaj numer budynku.':'Add the house number.'}</p>}{addresses}
 <p role="status">{deliveryFeeInfo?.loading?(pl?'Sprawdzamy adres…':'Checking address…'):deliveryFeeInfo?.error||deliveryFeeInfo?.action==='block'?(pl?'Nie możemy potwierdzić dostawy. Sprawdź adres lub wybierz odbiór.':'Delivery unavailable. Check your address or choose pickup.'):deliveryFeeInfo?.action==='contact'?(pl?'Zadzwoń, aby potwierdzić dostawę.':'Call to confirm delivery.'):!deliveryFeeInfo?(pl?'Wpisz ulicę z numerem, kod pocztowy i miejscowość.':'Enter street and number, postal code and town.'):null}</p></details>}
 {cartNotice&&<p role="status">{pl?'Usunięto niedostępne dania z koszyka.':'Unavailable dishes were removed from your basket.'}</p>}
 {!preview&&<RepeatOrders pl={pl} items={items} basket={basket} restore={lines=>{
   setBasket(prev=>mergeBasket(prev,lines,items));setCartDrawerOpen(true)
 }}/>}
 <Promotions pl={pl} channel={orderType}/>
 <FoodFilters items={items} pl={pl} value={filters} count={filtered.length} change={next=>{setFilters(next);setSelectedCategoryId(null);setQuery('')}}/>
 <div className="catalog-start" id="catalog-start">
 <label className="find-dish"><Search size={20}/><input type="search" aria-label={pl?'Szukaj':'Search'} placeholder={pl?'Szukaj dania lub składnika':'Search dishes or ingredients'} value={query} onChange={e=>{setQuery(e.target.value);setSelectedCategoryId(null)}}/></label>
 <DishPicker items={filtered} categories={categories} basket={basket} pl={pl} query={query} selected={selectedCategoryId} filter={filterDishes} add={handleAddToBasket} remove={handleDecreaseQuantity} save={saveDish} review={reviewBasket} total={estimatedTotal} phone={restaurantInfo.phone}/>
 </div></div>
      ) : (
        // ================= CHECKOUT STEP =================
        <div className="order-checkout space-y-6 animate-fade-in text-left">
          <h1>{pl?'Finalizacja zamówienia':'Checkout'}</h1>
          <button 
            onClick={() => {setWorkflowStep('menu');window.scrollTo(0,0)}}
            className="flex items-center gap-2 text-xs font-extrabold text-primary uppercase tracking-wider hover:text-foreground transition-colors cursor-pointer focus:outline-none"
          >
            <ArrowLeft className="w-4 h-4" />
            {locale === 'pl' ? 'Wróć do karty dań' : 'Back to menu'}
          </button>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start relative max-w-6xl mx-auto">
            {/* Left Column: Form details (8 cols) */}
            <div className="lg:col-span-7 xl:col-span-8 space-y-6">
              <section className="space-y-6">
                <h2 className="text-2xl font-serif font-bold text-primary tracking-wide">
                  {t('detailsHeader')}
                </h2>

                <form id="checkout-form" onSubmit={handleSubmitOrder} className="space-y-5 bg-[#050B1E] p-6 sm:p-8 border border-primary/20 rounded-lg text-left">
                  {error && (
                    <div className="p-3 text-xs bg-red-500/10 border border-red-500/30 rounded text-red-400 text-center leading-relaxed">
                      {error}
                    </div>
                  )}

                  {/* Order Type Tabs */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                      {t('typeLabel')}
                    </label>
                    <div className="grid grid-cols-2 gap-2 p-1 bg-[#070B1E] border border-primary/10 rounded-md">
                      <button
                        type="button"
                        disabled={!operationalStatus.takeaway_enabled}
                        onClick={() => setOrderType('takeaway')}
                        className={`py-2 text-xs font-bold uppercase tracking-wider rounded transition-colors ${
                          orderType === 'takeaway' 
                            ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-white shadow-md' 
                            : 'text-muted-foreground hover:text-foreground hover:bg-primary/5'
                        } ${!operationalStatus.takeaway_enabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                      >
                        {t('takeaway')} {!operationalStatus.takeaway_enabled && `(${locale === 'pl' ? 'Wyłączone' : 'Disabled'})`}
                      </button>
                      <button
                        type="button"
                        disabled={!operationalStatus.delivery_enabled}
                        onClick={() => setOrderType('delivery')}
                        className={`py-2 text-xs font-bold uppercase tracking-wider rounded transition-colors ${
                          orderType === 'delivery' 
                            ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-white shadow-md' 
                            : 'text-muted-foreground hover:text-foreground hover:bg-primary/5'
                        } ${!operationalStatus.delivery_enabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                      >
                        {t('delivery')} {!operationalStatus.delivery_enabled && `(${locale === 'pl' ? 'Wyłączone' : 'Disabled'})`}
                      </button>
                    </div>
                  </div>

                  {/* Customer Contact Details */}
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label htmlFor="customer_name" className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-primary" />
                        {t('nameLabel')} *
                      </label>
                      <input
                        id="customer_name" autoComplete="name"
                        type="text"
                        required
                        placeholder="Jan Kowalski"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full bg-[#070B1E] border border-primary/10 rounded px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary/35"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label htmlFor="customer_phone" className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-primary" />
                          {t('phoneLabel')} *
                        </label>
                        <input
                          id="customer_phone" autoComplete="tel"
                          type="tel"
                          required
                          placeholder="+48 123 456 789"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          className="w-full bg-[#070B1E] border border-primary/10 rounded px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary/35"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="customer_email" className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                          <Mail className="w-3.5 h-3.5 text-primary" />
                          {t('emailLabel')} *
                        </label>
                        <input
                          id="customer_email" autoComplete="email"
                          type="email"
                          required
                          placeholder="jan.kowalski@email.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full bg-[#070B1E] border border-primary/10 rounded px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary/35"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Delivery Address (only shown if delivery is selected) */}
                  {orderType === 'delivery' && (
                    <div className="space-y-4 pt-4 border-t border-primary/10">
                      <DeliveryHoursCard delivery={deliveryHours} />
                      <h3 className="text-sm font-bold uppercase tracking-wider text-primary">
                        {t('addressHeader')}
                      </h3>
                      {locationButton}
                      
                      <div className="grid grid-cols-3 gap-4">
                        <div className="col-span-2 space-y-1.5">
                          <label htmlFor="street_address" className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-primary" />
                            {t('streetLabel')} *
                          </label>
                          <StreetInput {...streetProps}
                            id="street_address" autoComplete="address-line1"
                            type="text"
                            required={orderType === 'delivery'}
                            placeholder="ul. Władysława Sikorskiego 33/48"
                            value={streetAddress}
                            onChange={(e) => {setStreetAddress(e.target.value);if(/\d/.test(e.target.value))setNeedNumber(false)}}
                            className="w-full bg-[#070B1E] border border-primary/10 rounded px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary/35"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="apartment" className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                            {t('apartmentLabel')}
                          </label>
                          <input
                            id="apartment" autoComplete="address-line2"
                            type="text"
                            placeholder="12"
                            value={apartment}
                            onChange={(e) => setApartment(e.target.value)}
                            className="w-full bg-[#070B1E] border border-primary/10 rounded px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary/35"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label htmlFor="postal_code" className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                            {t('postalCodeLabel')} *
                          </label>
                          <input
                            id="postal_code" autoComplete="postal-code" pattern="[0-9]{2}-[0-9]{3}"
                            type="text"
                            required={orderType === 'delivery'}
                            placeholder={restaurant.postalCode}
                            value={postalCode}
                            onChange={(e) => setPostalCode(e.target.value)}
                            className="w-full bg-[#070B1E] border border-primary/10 rounded px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary/35"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="city" className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                            {t('cityLabel')} *
                          </label>
                          <input
                            id="city" autoComplete="address-level2"
                            type="text"
                            required={orderType === 'delivery'}
                            placeholder={restaurant.city}
                            value={city}
                            onChange={(e) => setCity(e.target.value)}
                            className="w-full bg-[#070B1E] border border-primary/10 rounded px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary/35"
                          />
                        </div>
                      </div>
                      {needNumber&&<p role="status">{pl?'Dodaj numer budynku.':'Add the house number.'}</p>}{addresses}
                      {detected&&<label className="flex items-center gap-2 text-sm" key={JSON.stringify([streetAddress,postalCode,city,apartment])}>
                        <input type="checkbox" required className="accent-primary"/>
                        {pl?'Potwierdzam adres dostawy':'I confirm the delivery address'}
                      </label>}
                    </div>
                  )}

                  {/* Special instructions notes */}
                  <div className="space-y-1.5 pt-2 border-t border-primary/10">
                    <label htmlFor="order_notes" className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                      {t('notesLabel')}
                    </label>
                    <textarea
                      id="order_notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      rows={3}
                      placeholder={locale === 'pl' ? 'np. sos na boku, bez kolendry' : 'e.g. sauce on side, no cilantro'}
                      className="w-full bg-[#070B1E] border border-primary/10 rounded px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary/35 resize-none"
                    />
                  </div>

                  <label className="flex items-start gap-3 text-sm">
                    <input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)} className="mt-1 h-5 w-5 shrink-0"/>
                    {pl?'Zgadzam się na przetwarzanie moich danych w celu realizacji zamówienia.':'I agree to my data being used to fulfil this order.'}
                  </label>
                  <label className="block">{pl?'Płatność przy odbiorze':'Payment on receipt'}
                  <select className="block w-full p-3 border rounded-xl" value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)}>
                   {['cash','card'].map(method=><option key={method} value={method+'_on_'+(orderType==='delivery'?'delivery':'pickup')}>{method==='cash'?(pl?'Gotówka':'Cash'):(pl?'Karta':'Card')}</option>)}
                  </select></label>
                  <div className="p-3 bg-primary/5 border border-primary/15 rounded text-xs space-y-1.5 text-primary/80">
                    <p className="font-semibold">{t('noOnlinePayment')}</p>
                    <p className="text-[10px] italic leading-normal font-sans font-light">
                      {t('pendingNotice')}
                    </p>
                  </div>
                </form>
              </section>
            </div>

            {/* Right Column: Checkout summary & place order (4 cols) */}
            <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-28 space-y-6 text-left animate-fade-in">
              <div className="flex justify-between items-end h-[36px]">
                <h2 className="text-2xl font-serif font-bold text-primary tracking-wide">
                  {locale === 'pl' ? 'Podsumowanie' : 'Summary'}
                </h2>
                <span className="text-xs bg-primary/20 text-primary border border-primary/30 px-2.5 py-1 rounded-full font-mono font-bold select-none mb-1">
                  {basket.reduce((sum, i) => sum + i.quantity, 0)} {locale === 'pl' ? 'szt.' : 'items'}
                </span>
              </div>
              
              <PremiumCard hoverable={false} className="border-primary/20 bg-[#050B1E]/60 p-6 space-y-6 mt-0">

                {/* Listing cart items */}
                <div className="space-y-3 max-h-[30vh] overflow-y-auto pr-1">
                  {basket.map((item) => (
                    <div key={item.menuItem.id} className="text-xs pb-3 border-b border-primary/5 space-y-1">
                      <div className="flex justify-between items-start gap-1">
                        <div className="font-medium text-foreground">
                          <span className="font-bold text-primary mr-1.5">{item.quantity}×</span>
                          {locale === 'pl' ? item.menuItem.name_pl : item.menuItem.name_en}
                        </div>
                        <span className="font-mono text-foreground font-semibold">
                          {(item.menuItem.price * item.quantity).toFixed(2)} PLN
                        </span>
                      </div>
                      {item.customerNotes && (
                        <p className="text-[10px] text-muted-foreground/60 italic leading-tight pl-5">
                          &ldquo;{item.customerNotes}&rdquo;
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                {/* Surcharge & totals details */}
                <div className="space-y-2.5 text-xs pt-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>{t('subtotal')}</span>
                    <span className="font-mono">{itemsSubtotal.toFixed(2)} PLN</span>
                  </div>

                  {packagingTotal > 0 && (
                    <div className="flex justify-between text-muted-foreground">
                      <span>{t('packagingFee')}</span>
                      <span className="font-mono">{packagingTotal.toFixed(2)} PLN</span>
                    </div>
                  )}

                  {orderType === 'delivery' && (
                    <div className="flex justify-between items-start gap-1">
                      <span className="flex flex-col text-muted-foreground">
                        <span>{t('deliveryFee')}</span>
                        {deliveryFeeInfo && !deliveryFeeInfo.loading && !deliveryFeeInfo.error && (
                          <span className="text-[9px] text-primary/75 leading-tight">
                            {deliveryFeeInfo.distanceKm.toFixed(1)} km &bull; ~{deliveryFeeInfo.durationMinutes} min
                          </span>
                        )}
                      </span>

                      {!deliveryFeeInfo || (!deliveryFeeInfo.loading && !deliveryFeeInfo.error && !deliveryFeeInfo.action) ? (
                        <span className="text-primary font-bold italic">{t('deliveryFeeTbd')}</span>
                      ) : deliveryFeeInfo.loading ? (
                        <span className="text-primary/60 italic text-[10px] animate-pulse">
                          {locale === 'pl' ? 'Obliczam...' : 'Calculating...'}
                        </span>
                      ) : deliveryFeeInfo.error ? (
                        <span className="text-primary font-bold italic">{t('deliveryFeeTbd')}</span>
                      ) : deliveryFeeInfo.action === 'block' ? (
                        <span className="text-red-400 font-medium text-[10px]">
                          {locale === 'pl' ? 'Poza zasięgiem' : 'Out of range'}
                        </span>
                      ) : deliveryFeeInfo.action === 'contact' ? (
                        <span className="text-amber-400 font-medium italic text-[10px]">
                          {locale === 'pl' ? 'Do ustalenia' : 'To confirm'}
                        </span>
                      ) : (
                        <span className="text-primary font-bold">
                          {deliveryFeeInfo.fee === 0 ? (locale === 'pl' ? 'Bezpłatna' : 'Free') : `${deliveryFeeInfo.fee.toFixed(2)} PLN`}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Delivery routing info */}
                  {orderType === 'delivery' && deliveryFeeInfo && !deliveryFeeInfo.loading && (
                    <>
                      {/* Routing errors */}
                      {deliveryFeeInfo.error && deliveryFeeInfo.errorCode !== 'NO_ZONE' && (
                        <div className="p-2 bg-amber-500/10 border border-amber-500/25 text-amber-300 rounded text-[10px] leading-normal">
                          {pl?'Nie udało się wycenić dostawy. Sprawdź adres, wybierz odbiór lub zadzwoń.':'Unable to quote delivery. Check the address, choose pickup or call.'} <a className="underline" href={'tel:'+restaurantInfo.phone}>{restaurantInfo.phone}</a>
                        </div>
                      )}

                      {/* Out of zone */}
                      {(deliveryFeeInfo.errorCode === 'NO_ZONE' || (!deliveryFeeInfo.error && deliveryFeeInfo.action === 'block')) && (
                        <div className="p-3 bg-red-500/10 border border-red-500/25 text-red-200 rounded text-[10px] leading-relaxed space-y-1.5">
                          <p className="font-bold text-red-300">
                            {locale === 'pl' ? 'Nie dostarczamy pod ten adres.' : 'We cannot deliver to this address.'}
                          </p>
                          <p>
                            {locale === 'pl' ? 'Zadzwoń: ' : 'Call us: '}
                            <a href={`tel:${restaurantInfo.phone}`} className="font-bold text-primary underline">
                              {restaurantInfo.phone}
                            </a>
                          </p>
                        </div>
                      )}

                      {/* Contact zone */}
                      {!deliveryFeeInfo.error && deliveryFeeInfo.action === 'contact' && (
                        <div className="p-2.5 bg-amber-500/10 border border-amber-500/25 text-amber-200 rounded text-[10px] leading-relaxed space-y-1">
                          <p className="font-bold text-amber-300">
                            {locale === 'pl' ? 'Dostawa do potwierdzenia' : 'Delivery needs confirmation'}
                          </p>
                          <p>
                            {locale === 'pl'
                              ? 'Skontaktuj się z nami w celu potwierdzenia dostawy.'
                              : 'Please contact the restaurant regarding delivery.'}
                          </p>
                        </div>
                      )}
                    </>
                  )}

                  {promo.field}
                  <div className="flex justify-between text-foreground font-bold text-sm pt-2 border-t border-primary/15">
                    <span>
                      {orderType === 'delivery' ? t('estimatedTotal') : t('finalTotal')}
                    </span>
                    <span className="text-primary font-mono font-black text-base">
                      {estimatedTotal.toFixed(2)} PLN
                    </span>
                  </div>
                </div>

                {/* Below minimum order alert */}
                {isBelowMinimumOrder && (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-200 rounded text-xs space-y-1">
                    <p className="font-bold flex items-center gap-1.5 text-red-400">
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
                      {locale === 'pl' ? 'Dostawa od ' : 'Delivery from '}{deliveryMinimumOrderValue.toFixed(2)} PLN
                    </p>
                    <p className="text-[10px] text-red-300 font-light leading-normal">
                      {locale === 'pl'
                        ? `Do dostawy brakuje ${(deliveryMinimumOrderValue - itemsSubtotal).toFixed(2)} PLN.`
                        : `Add ${(deliveryMinimumOrderValue - itemsSubtotal).toFixed(2)} PLN more to order.`}
                    </p>
                  </div>
                )}

                {/* Place Order submit trigger */}
                <Button
                  type="submit"
                  form="checkout-form"
                  disabled={preview || loading || basket.length === 0 || (orderType === 'delivery' && !deliveryHours.isOpen) || isBelowMinimumOrder || !!isDeliveryBlocked}
                  className="w-full bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-bold tracking-wide uppercase text-xs py-3.5 shadow-md hover:shadow-lg transition-all rounded-xl"
                >
                  {loading ? <GoldSpinner size="sm" /> : t('submitButton')}
                </Button>
              </PremiumCard>
            </div>
          </div>
        </div>
      )}

      {/* Sticky Bottom Bar for Mobile Viewports */}
      {workflowStep === 'menu' && basket.length > 0 && (
        <div className="dd-cart fixed bottom-0 left-0 right-0 z-40 bg-[#050B1E] border-t border-primary/20 shadow-2xl p-4 flex justify-between items-center gap-4">
          <div className="text-left">
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground block font-bold">
              {t('basketHeader')} ({basket.reduce((sum, i) => sum + i.quantity, 0)})
            </span>
            <span className="text-sm font-bold text-primary font-mono">
              {(itemsSubtotal + packagingTotal).toFixed(2)} PLN
            </span>
          </div>

          <Button 
            onClick={() => setCartDrawerOpen(true)}
            className="bg-primary hover:bg-primary/95 text-[#050B1E] font-black text-xs uppercase tracking-wider px-5 py-2.5 flex items-center gap-1.5 shadow"
          >
            <ShoppingBag className="w-4 h-4" />
            {locale === 'pl' ? 'Zobacz koszyk' : 'View basket'}
          </Button>
        </div>
      )}

      {/* Slide-over Side Drawer Cart (Desktop & Mobile viewports) */}
      {cartDrawerOpen && (
        <div role="dialog" aria-modal="true" aria-label={t("basketHeader")} className="basket-sheet fixed inset-0 z-50 overflow-hidden font-sans">
          {/* Backdrop Overlay */}
          <div 
            className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity duration-300"
            onClick={() => setCartDrawerOpen(false)}
          />
          
          {/* Sliding Cart Panel */}
          <div className="absolute inset-y-0 right-0 max-w-md w-full bg-white border-l border-primary/20 shadow-2xl z-50 flex flex-col animate-slide-in-right">
            {/* Header */}
            <div className="p-4 border-b border-primary/10 flex justify-between items-center bg-primary/5">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-serif font-bold text-primary uppercase tracking-wider">
                  {t('basketHeader')} ({basket.reduce((sum, i) => sum + i.quantity, 0)})
                </h3>
              </div>
              <button 
                onClick={() => setCartDrawerOpen(false)}
                className="text-muted-foreground hover:text-foreground p-1 hover:bg-white/5 rounded-full transition-colors focus:outline-none"
                aria-label={pl?"Zamknij koszyk":"Close cart"}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Cart Items List */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {basket.length>0&&<button type="button" className="text-sm underline" onClick={()=>setBasket([])}>{pl?'Opróżnij koszyk':'Clear basket'}</button>}
              {basket.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-3 py-12">
                  <ShoppingBag className="w-12 h-12 text-muted-foreground/30 animate-pulse" />
                  <p className="text-xs text-muted-foreground/60 italic">
                    {t('emptyBasket')}
                  </p>
                </div>
              ) : (
                basket.map((item) => (
                  <div key={item.menuItem.id} className="space-y-2 pb-4 border-b border-primary/5 text-xs text-left">
                    <div className="flex justify-between items-start gap-3">
                      <div className="font-semibold text-foreground text-sm">
                        {locale === 'pl' ? item.menuItem.name_pl : item.menuItem.name_en}
                      </div>
                      <div className="font-mono font-bold text-primary text-sm whitespace-nowrap">
                        {(item.menuItem.price * item.quantity).toFixed(2)} PLN
                      </div>
                    </div>
                    
                    <p className="text-[10px] text-muted-foreground/70 font-light leading-normal line-clamp-2">
                      {locale === 'pl' ? item.menuItem.description_pl : item.menuItem.description_en}
                    </p>

                    <div className="flex justify-between items-center pt-1.5 gap-2">
                      {/* Quantity Selector */}
                      <div className="flex items-center gap-2.5 bg-primary/10 border border-primary/25 px-2.5 py-0.5 rounded-full">
                        <button 
                          type="button"
                          onClick={() => handleDecreaseQuantity(item.menuItem.id)}
                          className="text-primary hover:text-foreground p-0.5 transition-colors focus:outline-none"
                          title={pl?"Odejmij":"Reduce"}
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-bold font-mono text-xs text-foreground w-4 text-center">{item.quantity}</span>
                        <button 
                          type="button"
                          onClick={() => handleAddToBasket(item.menuItem)}
                          className="text-primary hover:text-foreground p-0.5 transition-colors focus:outline-none"
                          title={pl?"Dodaj":"Increase"}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Custom note for this item */}
                      <input
                        type="text"
                        placeholder={t('itemNotePlaceholder')}
                        maxLength={200} value={item.customerNotes}
                        onChange={(e) => handleUpdateItemNotes(item.menuItem.id, e.target.value)}
                        className="flex-1 bg-[#fffcf8] border border-[#d9c8b9] rounded px-2.5 py-1 text-xs text-[#271610] focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                ))
              )}
              {suggestions.length>0&&<section className="pair-with">
                <h3>{pl?'Do Twojego zamówienia':'Pairs with your order'}</h3>
                {suggestions.map(i=><button type="button" className="repeat-row" key={i.id} onClick={()=>handleAddToBasket(i)}>
                  <span>{pl?i.name_pl:i.name_en}</span><b>{i.price.toFixed(2)} zł</b><Plus size={16}/>
                </button>)}
              </section>}
            </div>

            {/* Cart drawer footer (totals & checkout trigger) */}
            {basket.length > 0 && (
              <div className="p-4 border-t border-[#eadfd6] bg-white space-y-4">
                <div className="space-y-2 text-xs text-left">
                  <div className="flex justify-between text-muted-foreground">
                    <span>{t('subtotal')}</span>
                    <span className="font-mono">{itemsSubtotal.toFixed(2)} PLN</span>
                  </div>
                  {packagingTotal > 0 && (
                    <div className="flex justify-between text-muted-foreground">
                      <span>{t('packagingFee')}</span>
                      <span className="font-mono">{packagingTotal.toFixed(2)} PLN</span>
                    </div>
                  )}
                  {orderType === 'delivery' && (
                    <div className="flex justify-between text-muted-foreground">
                      <span>{t('deliveryFee')}</span>
                      {deliveryFeeInfo?.loading ? (
                        <span className="text-primary animate-pulse">...</span>
                      ) : !deliveryFeeInfo || deliveryFeeInfo.error || deliveryFeeInfo.action!=='allow' ? (
                        <span className="text-amber-500 font-medium italic">{pl?"Do ustalenia":"To confirm"}</span>
                      ) : (
                        <span className="font-mono">{liveDeliveryFee.toFixed(2)} PLN</span>
                      )}
                    </div>
                  )}
                  
                  {promo.field}
                  <div className="flex justify-between text-foreground font-bold text-sm pt-2 border-t border-primary/10">
                    <span>{t('estimatedTotal')}</span>
                    <span className="text-primary font-mono font-black">{estimatedTotal.toFixed(2)} PLN</span>
                  </div>
                </div>

                {isBelowMinimumOrder && (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-200 rounded text-xs text-left space-y-1 font-sans">
                    <p className="font-bold flex items-center gap-1.5 text-red-400">
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
                      {locale === 'pl' ? 'Dostawa od ' : 'Delivery from '}{deliveryMinimumOrderValue.toFixed(2)} PLN
                    </p>
                    <p className="text-[10px] text-red-300 font-light leading-normal">
                      {locale === 'pl'
                        ? `Do dostawy brakuje ${(deliveryMinimumOrderValue - itemsSubtotal).toFixed(2)} PLN.`
                        : `Add ${(deliveryMinimumOrderValue - itemsSubtotal).toFixed(2)} PLN more to order.`}
                    </p>
                  </div>
                )}

                {orderType==='delivery'&&!routingConfigured&&<a href={'tel:'+restaurantInfo.phone} className="block text-center underline">{pl?'Zamów dostawę telefonicznie':'Call for delivery'} · {restaurantInfo.phone}</a>}
                <Button
                  onClick={() => {
                    setCartDrawerOpen(false);
                    if(orderType==='delivery' && !routingConfigured && operationalStatus.takeaway_enabled)setOrderType('takeaway');
                    setWorkflowStep('checkout'); window.scrollTo(0,0);
                  }}
                  className="w-full bg-[#ff962f] hover:brightness-105 text-[#271610] font-black text-xs uppercase tracking-wider py-3 min-h-[46px] transition-all duration-300 rounded-full"
                >
                  {orderType==='delivery' && !routingConfigured && operationalStatus.takeaway_enabled ? (pl?'Przejdź do odbioru osobistego':'Continue with pickup') : (pl?'Przejdź do kasy':'Go to checkout')}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
