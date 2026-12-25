"use client";
import {useLocale, useTranslations} from 'next-intl';
import {menuName} from '@/lib/admin/menu-name';

import { restaurant } from "@/config/restaurant";
import React, { useState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { 
  ArrowLeft, Search, Trash2, Plus, Minus, ShoppingBag, 
  MapPin, CreditCard, Check, AlertCircle, Info, Calendar, 
  User, Phone, Mail, Globe 
} from "lucide-react";
import { Button } from "@/components/ui/button";
import PremiumCard from "@/components/ui/premium-card";
import GoldSpinner from "@/components/ui/gold-spinner";

import { 
  createManualOrderAction, 
  calculateManualOrderTotalsAction, 
  lookupPostalCodeAction 
} from "./actions";

interface MenuItem {
  id: string;
  name_pl: string;
  name_en: string;
  price: string;
  is_available: boolean;
  is_active: boolean;
  is_deleted: boolean;
  category_id: string;
}

interface Category {
  id: string;
  name_pl: string;
  name_en: string;
}

interface BasketItem {
  menu_item_id: string;
  name_pl: string;
  name_en: string;
  price: number;
  quantity: number;
  customer_notes: string;
}

interface Props {
  menuItems: MenuItem[];
  categories: Category[];
}

export default function ManualOrderForm({ menuItems, categories }: Props) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('manualOrder');
  const [isPending, startTransition] = useTransition();

  // 1. Customer Details State
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerLanguage, setCustomerLanguage] = useState<"pl" | "en">("pl");

  // 2. Order Settings State
  const [orderType, setOrderType] = useState<"takeaway" | "delivery">("takeaway");
  const [orderSource, setOrderSource] = useState<"phone" | "walk_in" | "admin" | "catering">("phone");
  const [customerNotes, setCustomerNotes] = useState("");
  const [adminNotes, setAdminNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash_on_pickup" | "card_on_pickup" | "cash_on_delivery" | "card_on_delivery">("cash_on_pickup");
  const [orderStatus, setOrderStatus] = useState<"approved" | "pending">("approved");
  const [sendCustomerEmail, setSendCustomerEmail] = useState(true);

  // 3. Basket State
  const [basket, setBasket] = useState<BasketItem[]>([]);

  // 4. Fulfillment Details State
  const [prepTimeMinutes, setPrepTimeMinutes] = useState<number>(30); // Default 30 min ETA
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryPostalCode, setDeliveryPostalCode] = useState("");
  const [deliveryCity, setDeliveryCity] = useState(restaurant.city);
  const [deliveryFee, setDeliveryFee] = useState<number>(0);
  const [isFeeManuallySet, setIsFeeManuallySet] = useState(false);

  // 5. Menu Search & Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("all");

  // 6. Live Totals (Server Calculated)
  const [totals, setTotals] = useState({ subtotal: 0, packagingTotal: 0, totalAmount: 0 });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isCalculating, setIsCalculating] = useState(false);
  const [feeStatus, setFeeStatus] = useState<{
    calculated: boolean;
    loading: boolean;
    error: string | null;
    distanceKm: number | null;
    durationMinutes: number | null;
    walkDistanceKm: number | null;
    walkDurationMinutes: number | null;
    zoneName: string | null;
    action: 'allow' | 'contact' | 'block' | null;
  }>({
    calculated: false,
    loading: false,
    error: null,
    distanceKm: null,
    durationMinutes: null,
    walkDistanceKm: null,
    walkDurationMinutes: null,
    zoneName: null,
    action: null
  });

  // Update default payment method when order type changes
  useEffect(() => {
    if (orderType === "takeaway") {
      setPaymentMethod("cash_on_pickup");
    } else {
      setPaymentMethod("cash_on_delivery");
    }
  }, [orderType]);

  // Format postal code dynamically as XX-XXX
  const handlePostalCodeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let val = e.target.value.replace(/\D/g, "");
    if (val.length > 5) val = val.substring(0, 5);
    if (val.length > 2) {
      val = val.substring(0, 2) + "-" + val.substring(2);
    }
    setDeliveryPostalCode(val);
  };

  // Real-time Delivery Distance & Fee Lookup (Matches Customer Website)
  useEffect(() => {
    if (orderType !== "delivery") {
      setFeeStatus({
        calculated: false,
        loading: false,
        error: null,
        distanceKm: null,
        durationMinutes: null,
        walkDistanceKm: null,
        walkDurationMinutes: null,
        zoneName: null,
        action: null
      });
      return;
    }

    // Check if minimum fields required for Google Maps API driving route are present
    const hasAddress = deliveryAddress.trim().length >= 4;
    const hasPostalCode = /^\d{2}-\d{3}$/.test(deliveryPostalCode);
    const hasCity = deliveryCity.trim().length >= 2;

    if (!hasAddress || !hasPostalCode || !hasCity) {
      setFeeStatus(prev => ({ ...prev, calculated: false, error: null }));
      return;
    }

    if (isFeeManuallySet) {
      return;
    }

    setFeeStatus(prev => ({ ...prev, loading: true, error: null }));

    const delayDebounce = setTimeout(async () => {
      try {
        const res = await fetch("/api/delivery-fee", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            street: deliveryAddress,
            postalCode: deliveryPostalCode,
            city: deliveryCity
          })
        });

        const data = await res.json();

        if (data.success) {
          setDeliveryFee(data.fee);
          setFeeStatus({
            calculated: true,
            loading: false,
            error: null,
            distanceKm: data.distanceKm,
            durationMinutes: data.durationMinutes,
            walkDistanceKm: data.walkDistanceKm,
            walkDurationMinutes: data.walkDurationMinutes,
            zoneName: data.zoneName,
            action: data.action
          });
        } else {
          // Fallback to local DB postal code lookup if API fails/excludes address
          const fallback = await lookupPostalCodeAction(deliveryPostalCode);
          if (fallback.success && fallback.fee !== undefined) {
            setDeliveryFee(fallback.fee);
            setFeeStatus({
              calculated: true,
              loading: false,
              error: null,
              distanceKm: null,
              durationMinutes: null,
              walkDistanceKm: null,
              walkDurationMinutes: null,
              zoneName: fallback.fee === 0 ? t('freeZone') : t('zone'),
              action: "allow"
            });
          } else {
            setDeliveryFee(0);
            setFeeStatus({
              calculated: false,
              loading: false,
              error: data.code === 'NO_ZONE' ? t('zoneError') : t('routeError'),
              distanceKm: null,
              durationMinutes: null,
              walkDistanceKm: null,
              walkDurationMinutes: null,
              zoneName: null,
              action: "block"
            });
          }
        }
      } catch (err) {
        // Fallback to local DB postal code lookup on connection issues
        const fallback = await lookupPostalCodeAction(deliveryPostalCode);
        if (fallback.success && fallback.fee !== undefined) {
          setDeliveryFee(fallback.fee);
          setFeeStatus({
            calculated: true,
            loading: false,
            error: null,
            distanceKm: null,
            durationMinutes: null,
            walkDistanceKm: null,
            walkDurationMinutes: null,
            zoneName: t('offlineZone'),
            action: "allow"
          });
        } else {
          setFeeStatus({
            calculated: false,
            loading: false,
            error: t('routeError'),
            distanceKm: null,
            durationMinutes: null,
            walkDistanceKm: null,
            walkDurationMinutes: null,
            zoneName: null,
            action: null
          });
        }
      }
    }, 800);

    return () => clearTimeout(delayDebounce);
  }, [deliveryAddress, deliveryPostalCode, deliveryCity, orderType, isFeeManuallySet, t]);

  // Recalculate totals server-side when basket changes or delivery fee changes
  useEffect(() => {
    if (basket.length === 0) {
      setTotals({ subtotal: 0, packagingTotal: 0, totalAmount: 0 });
      return;
    }

    setIsCalculating(true);
    const delayDebounce = setTimeout(() => {
      startTransition(async () => {
        const items = basket.map(item => ({
          menu_item_id: item.menu_item_id,
          quantity: item.quantity
        }));
        const res = await calculateManualOrderTotalsAction(items, orderType, deliveryFee);
        setIsCalculating(false);
        if (res.success && res.subtotal !== undefined) {
          setTotals({
            subtotal: res.subtotal,
            packagingTotal: res.packagingTotal || 0,
            totalAmount: res.totalAmount || 0
          });
        } else {
          setErrorMsg(locale === 'en' && res.error || t('totalsError'));
        }
      });
    }, 400);

    return () => clearTimeout(delayDebounce);
  }, [basket, orderType, deliveryFee, t, locale]);

  // Disable customer email if email is empty
  useEffect(() => {
    if (!customerEmail.trim()) {
      setSendCustomerEmail(false);
    } else {
      setSendCustomerEmail(true);
    }
  }, [customerEmail]);

  // Basket Handlers
  const handleAddToBasket = (item: MenuItem) => {
    const existing = basket.find(b => b.menu_item_id === item.id);
    if (existing) {
      setBasket(basket.map(b => b.menu_item_id === item.id 
        ? { ...b, quantity: Math.min(50, b.quantity + 1) } 
        : b
      ));
    } else {
      setBasket([...basket, {
        menu_item_id: item.id,
        name_pl: item.name_pl,
        name_en: item.name_en,
        price: Number(item.price),
        quantity: 1,
        customer_notes: ""
      }]);
    }
  };

  const handleRemoveFromBasket = (itemId: string) => {
    setBasket(basket.filter(b => b.menu_item_id !== itemId));
  };

  const handleUpdateQuantity = (itemId: string, increment: boolean) => {
    setBasket(basket.map(b => {
      if (b.menu_item_id === itemId) {
        const nextQty = increment ? b.quantity + 1 : b.quantity - 1;
        return { ...b, quantity: Math.max(1, Math.min(50, nextQty)) };
      }
      return b;
    }));
  };

  const handleUpdateItemNotes = (itemId: string, notes: string) => {
    setBasket(basket.map(b => b.menu_item_id === itemId 
      ? { ...b, customer_notes: notes } 
      : b
    ));
  };

  // Submit Handler
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (basket.length === 0) {
      setErrorMsg(t('selectFirst'));
      return;
    }

    const payload = {
      customer_name: customerName,
      customer_language: customerLanguage,
      customer_email: customerEmail.trim() || null,
      customer_phone: customerPhone,
      order_type: orderType,
      source: orderSource,
      customer_notes: customerNotes || null,
      admin_notes: adminNotes || null,
      payment_method: paymentMethod,
      delivery_address: orderType === "delivery" ? deliveryAddress : null,
      delivery_postal_code: orderType === "delivery" ? deliveryPostalCode : null,
      delivery_city: orderType === "delivery" ? deliveryCity : null,
      delivery_fee: orderType === "delivery" ? deliveryFee : 0,
      estimated_time_minutes: prepTimeMinutes,
      status: orderStatus,
      send_customer_email: sendCustomerEmail,
      items: basket.map(b => ({
        menu_item_id: b.menu_item_id,
        quantity: b.quantity,
        customer_notes: b.customer_notes || null
      }))
    };

    startTransition(async () => {
      const res = await createManualOrderAction(payload);
      if (res.success) {
        const refSuffix = 'referenceCode' in res && res.referenceCode ? ` (#${res.referenceCode})` : '';
        setSuccessMsg(`${t('success')}${refSuffix}`);
        setBasket([]);
        setTimeout(() => {
          router.push("/admin/orders");
        }, 1500);
      } else {
        const fields: Record<string, string> = {
          customer_name: t('name'), customer_email: t('email'), customer_phone: t('phone'),
          delivery_address: t('street'), delivery_postal_code: t('postal'), delivery_city: t('city'),
          delivery_fee: t('fee'), payment_method: t('payment'), customer_notes: t('notes'),
          admin_notes: t('internal'), items: t('basket')
        };
        const field = 'invalidField' in res && typeof res.invalidField === 'string' ? fields[res.invalidField] : undefined;
        setErrorMsg(locale === 'en' && res.error ? res.error : field ? t('checkField', {field}) : t('failed'));
      }
    });
  };

  // Filter Menu Items
  const filteredMenuItems = menuItems.filter(item => {
    const matchesSearch = 
      item.name_en?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.name_pl?.toLowerCase().includes(searchQuery.toLowerCase());
    
    const matchesCategory = 
      selectedCategoryId === "all" || 
      item.category_id === selectedCategoryId;

    return matchesSearch && matchesCategory;
  });

  return (
    <form onSubmit={handleSubmit} className="max-w-6xl mx-auto space-y-6">
      
      {/* Top Navigation */}
      <div className="flex items-center justify-between border-b border-[#EAE3D2] pb-4 gap-4">
        <div className="flex items-center gap-3">
          <Link href="/admin/orders">
            <Button type="button" variant="outline" className="h-9 w-9 p-0 border-[#EAE3D2] bg-white text-[#5C4D3C] hover:bg-[#FAF9F5]">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-[#3D2C1E]">
              {t('title')}
            </h1>
            <p className="text-xs text-muted-foreground">{t('subtitle')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button 
            type="submit" 
            disabled={isPending || basket.length === 0}
            className="bg-[#9E690A] hover:bg-[#855807] active:bg-[#6C4705] text-white font-semibold text-sm px-6 h-10 shadow-sm disabled:opacity-50"
          >
            {isPending ? <GoldSpinner className="w-4 h-4 mr-2" /> : <ShoppingBag className="w-4 h-4 mr-2" />}
            {t('save')}
          </Button>
        </div>
      </div>

      {/* Notifications */}
      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 text-sm rounded-lg flex items-start gap-2.5 shadow-xs">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <p>{errorMsg}</p>
        </div>
      )}
      {successMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm rounded-lg flex items-start gap-2.5 shadow-xs">
          <Check className="w-4 h-4 mt-0.5 shrink-0 animate-bounce" />
          <p>{successMsg}</p>
        </div>
      )}

      {/* Main Grid */}
      <div className="edit-canvas sales-pad">
        
        {/* Left column (Form sections & Menu) */}
        <div className="space-y-6">
          
          {/* Card 3: Menu Item Selection */}
          <PremiumCard hoverable={false} className="border-[#EAE3D2] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#FAF9F5] pb-2">
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-[#9E690A]" />
                <h2 className="text-sm font-serif font-black uppercase tracking-wider text-[#3D2C1E]">{t('select')}</h2>
              </div>
              
              {/* Category selector */}
              <div className="flex flex-wrap gap-1 max-w-[60%] justify-end">
                <Button 
                  type="button"
                  onClick={() => setSelectedCategoryId("all")}
                  className={`h-7 px-2.5 text-[10px] uppercase font-bold rounded-full ${selectedCategoryId === "all" ? "bg-[#9E690A] text-white" : "bg-[#FAF9F5] text-[#5C4D3C] hover:bg-[#EAE3D2]"}`}
                >
                  {t('all')}
                </Button>
                {categories.map(cat => (
                  <Button 
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`h-7 px-2.5 text-[10px] uppercase font-bold rounded-full ${selectedCategoryId === cat.id ? "bg-[#9E690A] text-white" : "bg-[#FAF9F5] text-[#5C4D3C] hover:bg-[#EAE3D2]"}`}
                  >
                    {menuName(locale, cat.name_en, cat.name_pl)}
                  </Button>
                ))}
              </div>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <input 
                type="text" 
                placeholder={t('search')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-10 pl-9 pr-3 border border-[#EAE3D2] rounded-md text-sm focus:outline-none focus:border-[#9E690A] bg-white text-black"
              />
            </div>

            {/* Menu Items List */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[300px] overflow-y-auto pr-1">
              {filteredMenuItems.map(item => {
                const isAvailable = item.is_available && item.is_active && !item.is_deleted;
                return (
                  <div 
                    key={item.id}
                    className={`p-3 border rounded-lg flex items-center justify-between gap-3 bg-[#FAF9F5]/40 transition-all ${
                      isAvailable ? "border-[#EAE3D2] hover:border-[#9E690A]" : "border-[#EAE3D2]/40 opacity-50"
                    }`}
                  >
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-[#3D2C1E]">
                        {menuName(locale, item.name_en, item.name_pl)}
                      </p>
                      <p className="text-[11px] font-semibold text-[#9E690A]">
                        {Number(item.price).toFixed(2)} PLN
                      </p>
                    </div>
                    <Button
                      type="button"
                      disabled={!isAvailable}
                      onClick={() => handleAddToBasket(item)}
                      className="h-8 px-3 border border-[#9E690A] text-[#9E690A] bg-white hover:bg-[#9E690A] hover:text-white text-xs font-bold transition-all disabled:opacity-50"
                    >
                      {t('add')}
                    </Button>
                  </div>
                );
              })}
              {filteredMenuItems.length === 0 && (
                <p className="text-xs text-muted-foreground text-center col-span-2 py-6">{t('noResults')}</p>
              )}
            </div>
          </PremiumCard>

          {/* Card 1: Customer Details */}
          <PremiumCard hoverable={false} className="border-[#EAE3D2] bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#FAF9F5] pb-2">
              <User className="w-4 h-4 text-[#9E690A]" />
              <h2 className="text-sm font-serif font-black uppercase tracking-wider text-[#3D2C1E]">{t('customer')}</h2>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground block">{t('name')}</label>
                <input 
                  type="text" 
                  required
                  placeholder={t('exampleName')}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full h-10 px-3 border border-[#EAE3D2] rounded-md text-sm focus:outline-none focus:border-[#9E690A] focus:ring-1 focus:ring-[#9E690A] bg-white text-black"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground block">{t('phone')}</label>
                <input 
                  type="text" 
                  required
                  placeholder={t('examplePhone')}
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="w-full h-10 px-3 border border-[#EAE3D2] rounded-md text-sm focus:outline-none focus:border-[#9E690A] focus:ring-1 focus:ring-[#9E690A] bg-white text-black"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground block">{t('email')}</label>
                <input 
                  type="email" 
                  placeholder={t('exampleEmail')}
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  className="w-full h-10 px-3 border border-[#EAE3D2] rounded-md text-sm focus:outline-none focus:border-[#9E690A] focus:ring-1 focus:ring-[#9E690A] bg-white text-black"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground block">{t('language')}</label>
                <div className="flex gap-2">
                  <Button 
                    type="button"
                    onClick={() => setCustomerLanguage("pl")}
                    className={`flex-1 h-10 text-xs border ${customerLanguage === "pl" ? "bg-[#9E690A] text-white border-[#9E690A]" : "bg-white text-[#3D2C1E] border-[#EAE3D2] hover:bg-[#FAF9F5]"} font-semibold flex items-center justify-center gap-1.5`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    {t('polish')}
                  </Button>
                  <Button 
                    type="button"
                    onClick={() => setCustomerLanguage("en")}
                    className={`flex-1 h-10 text-xs border ${customerLanguage === "en" ? "bg-[#9E690A] text-white border-[#9E690A]" : "bg-white text-[#3D2C1E] border-[#EAE3D2] hover:bg-[#FAF9F5]"} font-semibold flex items-center justify-center gap-1.5`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    {t('english')}
                  </Button>
                </div>
              </div>
            </div>
          </PremiumCard>

          {/* Card 2: Order Type & Source */}
          <PremiumCard hoverable={false} className="border-[#EAE3D2] bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#FAF9F5] pb-2">
              <Info className="w-4 h-4 text-[#9E690A]" />
              <h2 className="text-sm font-serif font-black uppercase tracking-wider text-[#3D2C1E]">{t('settings')}</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground block">{t('type')}</label>
                <div className="flex gap-2">
                  <Button 
                    type="button"
                    onClick={() => setOrderType("takeaway")}
                    className={`flex-1 h-10 text-xs border ${orderType === "takeaway" ? "bg-[#9E690A] text-white border-[#9E690A]" : "bg-white text-[#3D2C1E] border-[#EAE3D2] hover:bg-[#FAF9F5]"} font-semibold`}
                  >
                    {t('pickup')}
                  </Button>
                  <Button 
                    type="button"
                    onClick={() => setOrderType("delivery")}
                    className={`flex-1 h-10 text-xs border ${orderType === "delivery" ? "bg-[#9E690A] text-white border-[#9E690A]" : "bg-white text-[#3D2C1E] border-[#EAE3D2] hover:bg-[#FAF9F5]"} font-semibold`}
                  >
                    {t('delivery')}
                  </Button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground block">{t('source')}</label>
                <select 
                  value={orderSource}
                  onChange={(e) => setOrderSource(e.target.value as any)}
                  className="w-full h-10 px-3 border border-[#EAE3D2] rounded-md text-sm focus:outline-none focus:border-[#9E690A] bg-white text-black"
                >
                  <option value="phone">{t('call')}</option>
                  <option value="walk_in">{t('walkIn')}</option>
                  <option value="admin">{t('admin')}</option>
                  <option value="catering">{t('catering')}</option>
                </select>
              </div>
            </div>
          </PremiumCard>


        </div>

        {/* Right column (Basket, Fulfillment, Totals) */}
        <div className="editor-preview space-y-6">
          
          {/* Card 4: Basket */}
          <PremiumCard hoverable={false} className="border-[#EAE3D2] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#FAF9F5] pb-2">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#9E690A]" />
                <h2 className="text-sm font-serif font-black uppercase tracking-wider text-[#3D2C1E]">{t('basket')}</h2>
              </div>
              <span className="text-[11px] font-bold bg-[#FAF9F5] text-[#9E690A] px-2 py-0.5 rounded-full border border-[#EAE3D2]">
                {t('count', {count: basket.reduce((sum, b) => sum + b.quantity, 0)})}
              </span>
            </div>

            {/* Basket items list */}
            <div className="space-y-4 max-h-[250px] overflow-y-auto pr-1">
              {basket.map(item => (
                <div key={item.menu_item_id} className="border-b border-[#FAF9F5] pb-3 space-y-2 last:border-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-[#3D2C1E]">
                        {menuName(locale, item.name_en, item.name_pl)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {(item.price * item.quantity).toFixed(2)} {t('lineTotal')}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center border border-[#EAE3D2] rounded bg-white">
                        <button 
                          type="button" 
                          onClick={() => handleUpdateQuantity(item.menu_item_id, false)}
                          className="h-7 w-7 flex items-center justify-center hover:bg-[#FAF9F5] text-muted-foreground hover:text-black transition-all"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-8 text-center text-xs font-bold">{item.quantity}</span>
                        <button 
                          type="button" 
                          onClick={() => handleUpdateQuantity(item.menu_item_id, true)}
                          className="h-7 w-7 flex items-center justify-center hover:bg-[#FAF9F5] text-muted-foreground hover:text-black transition-all"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <button 
                        type="button" 
                        onClick={() => handleRemoveFromBasket(item.menu_item_id)}
                        className="h-7 w-7 flex items-center justify-center text-rose-600 hover:bg-rose-50 border border-transparent rounded hover:border-rose-100 transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  
                  {/* Item notes input */}
                  <input 
                    type="text" 
                    placeholder={t('itemNotes')}
                    value={item.customer_notes}
                    onChange={(e) => handleUpdateItemNotes(item.menu_item_id, e.target.value)}
                    className="w-full h-8 px-2 border border-[#EAE3D2] rounded text-[11px] focus:outline-none focus:border-[#9E690A] bg-[#FAF9F5]/20 text-black"
                  />
                </div>
              ))}
              {basket.length === 0 && (
                <div className="py-8 text-center text-xs text-muted-foreground space-y-1">
                  <p>{t('empty')}</p>
                  <p className="text-[10px]">{t('hint')}</p>
                </div>
              )}
            </div>
          </PremiumCard>

          {/* Card 5: Fulfillment Details */}
          <PremiumCard hoverable={false} className="border-[#EAE3D2] bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#FAF9F5] pb-2">
              <Calendar className="w-4 h-4 text-[#9E690A]" />
              <h2 className="text-sm font-serif font-black uppercase tracking-wider text-[#3D2C1E]">{t('address')}</h2>
            </div>

            {/* ETA Picker */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground block">
                {orderType === "delivery" ? t('deliveryEta') : t('pickupEta')} {t('minutes')}
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {[15, 30, 45, 60, 90].map(mins => (
                  <Button 
                    key={mins}
                    type="button"
                    onClick={() => setPrepTimeMinutes(mins)}
                    className={`h-8 text-xs border ${prepTimeMinutes === mins ? "bg-[#9E690A] text-white border-[#9E690A]" : "bg-white text-[#3D2C1E] border-[#EAE3D2] hover:bg-[#FAF9F5]"} font-semibold p-0`}
                  >
                    {mins}m
                  </Button>
                ))}
              </div>
            </div>

            {/* Address fields (Conditional on Delivery) */}
            <div className={orderType === "delivery" ? "space-y-3 pt-2 border-t border-[#FAF9F5]" : "hidden"}>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground block">{t('street')}</label>
                <input 
                  type="text" 
                  required={orderType === "delivery"}
                  placeholder={t('exampleStreet')}
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  autoComplete="new-password"
                  className="w-full h-10 px-3 border border-[#EAE3D2] rounded-md text-sm focus:outline-none focus:border-[#9E690A] bg-white text-black"
                />
              </div>
              
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground block">{t('postal')}</label>
                  <input 
                    type="text" 
                    required={orderType === "delivery"}
                    placeholder={t('examplePostal')}
                    value={deliveryPostalCode}
                    onChange={handlePostalCodeChange}
                    autoComplete="new-password"
                    className="w-full h-10 px-3 border border-[#EAE3D2] rounded-md text-sm focus:outline-none focus:border-[#9E690A] bg-white text-black"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground block">{t('city')}</label>
                  <input 
                    type="text" 
                    required={orderType === "delivery"}
                    placeholder={t('exampleCity')}
                    value={deliveryCity}
                    onChange={(e) => setDeliveryCity(e.target.value)}
                    autoComplete="new-password"
                    className="w-full h-10 px-3 border border-[#EAE3D2] rounded-md text-sm focus:outline-none focus:border-[#9E690A] bg-white text-black"
                  />
                </div>
              </div>

              {/* Delivery Fee Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-muted-foreground block">{t('fee')}</label>
                  <div className="flex gap-1.5 items-center">
                    {feeStatus.loading && (
                      <span className="text-[9px] font-bold text-muted-foreground animate-pulse">
                        {t('calculating')}
                      </span>
                    )}
                    {feeStatus.calculated && !isFeeManuallySet && (
                      <span className="text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full">
                        {feeStatus.zoneName || t('match')}
                      </span>
                    )}
                    {isFeeManuallySet && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsFeeManuallySet(false);
                          setDeliveryFee(0);
                        }}
                        className="text-[9px] font-bold text-[#9E690A] hover:underline bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full"
                      >
                        {t('reset')}
                      </button>
                    )}
                  </div>
                </div>
                <div className="relative">
                  <input 
                    type="number" 
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={deliveryFee || ""}
                    onChange={(e) => {
                      setDeliveryFee(Number(e.target.value));
                      setIsFeeManuallySet(true);
                    }}
                    autoComplete="new-password"
                    className="w-full h-10 pl-3 pr-10 border border-[#EAE3D2] rounded-md text-sm focus:outline-none focus:border-[#9E690A] bg-white text-black"
                  />
                  <span className="absolute right-3 top-3 text-xs text-muted-foreground">PLN</span>
                </div>
                {feeStatus.calculated && !feeStatus.loading && (
                  <div className="text-[10px] text-emerald-700 font-medium space-y-0.5 mt-1 bg-emerald-50/50 p-2 rounded border border-emerald-100">
                    <p className="flex justify-between">
                      <span>{t('driving')}</span>
                      <span className="font-mono">{feeStatus.distanceKm ? `${feeStatus.distanceKm.toFixed(2)} km (${feeStatus.durationMinutes} min)` : "\u2014"}</span>
                    </p>
                    {feeStatus.walkDistanceKm !== null && (
                      <p className="flex justify-between">
                        <span>{t('walking')}</span>
                        <span className="font-mono">{`${feeStatus.walkDistanceKm.toFixed(2)} km (${feeStatus.walkDurationMinutes} min)`}</span>
                      </p>
                    )}
                    {feeStatus.action === "block" && (
                      <p className="text-rose-700 font-bold mt-1">
                        {t('outside')}
                      </p>
                    )}
                  </div>
                )}
                {feeStatus.error && !feeStatus.loading && (
                  <p className="text-[10px] text-amber-700 flex items-center gap-1 mt-1">
                    <Info className="w-3 h-3" />
                    {feeStatus.error} {t('manual')}
                  </p>
                )}
              </div>
            </div>

            {/* Payment Method Selector */}
            <div className="space-y-1 pt-2 border-t border-[#FAF9F5]">
              <label className="text-xs font-semibold text-muted-foreground block">{t('payment')}</label>
              <div className="relative">
                <CreditCard className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <select 
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                  className="w-full h-10 pl-9 pr-3 border border-[#EAE3D2] rounded-md text-sm focus:outline-none focus:border-[#9E690A] bg-white text-black"
                >
                  {orderType === "takeaway" ? (
                    <>
                      <option value="cash_on_pickup">{t('cashPickup')}</option>
                      <option value="card_on_pickup">{t('cardPickup')}</option>
                    </>
                  ) : (
                    <>
                      <option value="cash_on_delivery">{t('cashDelivery')}</option>
                      <option value="card_on_delivery">{t('cardDelivery')}</option>
                    </>
                  )}
                </select>
              </div>
            </div>
          </PremiumCard>

          {/* Card 6: Totals & Submit */}
          <PremiumCard hoverable={false} className="border-[#EAE3D2] bg-white p-5 space-y-4 shadow-sm">
            <div className="flex items-center gap-2 border-b border-[#FAF9F5] pb-2">
              <Info className="w-4 h-4 text-[#9E690A]" />
              <h2 className="text-sm font-serif font-black uppercase tracking-wider text-[#3D2C1E]">{t('confirmation')}</h2>
            </div>

            {/* Totals Summary */}
            <div className="space-y-2 text-sm">
              <div className="flex items-center justify-between text-muted-foreground">
                <span>{t('subtotal')}</span>
                <span className="font-bold text-[#3D2C1E]">{totals.subtotal.toFixed(2)} PLN</span>
              </div>
              <div className="flex items-center justify-between text-muted-foreground">
                <span>{t('packaging')}</span>
                <span className="font-bold text-[#3D2C1E]">{totals.packagingTotal.toFixed(2)} PLN</span>
              </div>
              {orderType === "delivery" ? (
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>{t('deliveryFee')}</span>
                  <span className="font-bold text-[#3D2C1E]">{deliveryFee.toFixed(2)} PLN</span>
                </div>
              ) : null}
              
              <div className="flex items-center justify-between border-t border-[#EAE3D2] pt-2 text-base font-serif font-black text-[#3D2C1E]">
                <span>{t('total')}</span>
                <div className="flex items-center gap-2">
                  {isCalculating && <GoldSpinner className="w-4 h-4" />}
                  <span>{totals.totalAmount.toFixed(2)} PLN</span>
                </div>
              </div>
            </div>

            {/* Notes Section */}
            <div className="space-y-3 pt-2 border-t border-[#FAF9F5]">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground block">{t('notes')}</label>
                <input 
                  type="text" 
                  placeholder={t('exampleNotes')}
                  value={customerNotes}
                  onChange={(e) => setCustomerNotes(e.target.value)}
                  className="w-full h-10 px-3 border border-[#EAE3D2] rounded-md text-sm focus:outline-none focus:border-[#9E690A] bg-white text-black"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground block">{t('internal')}</label>
                <input 
                  type="text" 
                  placeholder={t('exampleInternal')}
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  className="w-full h-10 px-3 border border-[#EAE3D2] rounded-md text-sm focus:outline-none focus:border-[#9E690A] bg-white text-black"
                />
              </div>
            </div>

            {/* Actions checkboxes */}
            <div className="space-y-2 pt-2 border-t border-[#FAF9F5]">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#5C4D3C] cursor-pointer">
                <input 
                  type="checkbox"
                  disabled={!customerEmail.trim()}
                  checked={sendCustomerEmail}
                  onChange={(e) => setSendCustomerEmail(e.target.checked)}
                  className="rounded border-[#EAE3D2] text-[#9E690A] focus:ring-[#9E690A] h-4 w-4"
                />
                {t('send')}
              </label>

              <div className="flex items-center justify-between pt-1 text-xs">
                <span className="font-semibold text-muted-foreground">{t('approval')}</span>
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-1 cursor-pointer font-bold text-emerald-800">
                    <input 
                      type="radio"
                      name="order_status_toggle"
                      checked={orderStatus === "approved"}
                      onChange={() => setOrderStatus("approved")}
                      className="text-[#9E690A] focus:ring-[#9E690A]"
                    />
                    {t('approved')}
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer font-bold text-amber-800">
                    <input 
                      type="radio"
                      name="order_status_toggle"
                      checked={orderStatus === "pending"}
                      onChange={() => setOrderStatus("pending")}
                      className="text-[#9E690A] focus:ring-[#9E690A]"
                    />
                    {t('pending')}
                  </label>
                </div>
              </div>
            </div>

            {/* Error messaging inside Card */}
            {basket.length === 0 && (
              <p className="text-[10px] text-rose-700 leading-normal text-center mt-2 flex items-center justify-center gap-1">
                <Info className="w-3 h-3" />
                {t('addFirst')}
              </p>
            )}

          </PremiumCard>

        </div>

      </div>

    </form>
  );
}
