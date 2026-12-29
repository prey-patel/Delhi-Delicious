import {readRoute} from '@/lib/orders/route-proof';
import "server-only";
import { createAdminClient } from '@/lib/supabase/admin';
import { geocodeRestaurantAddress, type PricedRoute } from '@/lib/delivery/distance';
import { geocodeAddressGoogle, calculateRouteGoogle } from '@/lib/delivery/google-maps';

/** Normalise DB rule_action enum to client-facing action string */
function normaliseAction(raw: string): 'allow' | 'contact' | 'block' {
  const v = raw.toLowerCase();
  if (v === 'allow') return 'allow';
  if (v === 'block') return 'block';
  return 'contact'; // 'contact_restaurant' and any other contact variant
}

export interface PriceCalculationItem {
  menu_item_id: string;
  quantity: number;
}

export interface PriceCalculationResult {
  pricedRoute?: PricedRoute;
  itemsSubtotal: number; // decimal (PLN)
  packagingTotal: number; // decimal (PLN)
  deliveryFee: number; // decimal (PLN)
  isDeliveryFeeCalculated: boolean;
  deliveryDistanceKm: number | null;
  deliveryDurationMinutes: number | null;
  deliveryZoneAction: 'allow' | 'contact' | 'block' | null;
  totalAmount: number; // decimal (PLN)
  dbItemsSnapshots: Record<string, {
    priceGrosz: number;
    name_pl: string;
    name_en: string;
    allergens: string[];
    spiciness: number;
  }>;
  packagingGrosz: number;
}

export interface DeliveryAddressInput {
  street: string;
  postalCode?: string | null;
  city?: string | null;
}

/**
 * Server-side trusted pricing calculator.
 * Prevents client-side price manipulation by fetching raw database values.
 * Performs all arithmetic using grosz integers (cents) to avoid rounding issues.
 *
 * When deliveryAddress is provided and orderType is 'delivery', calculates
 * the real delivery fee by geocoding the customer address and matching
 * against admin-configured distance zone rules.
 */
export async function calculateOrderTotalServerSide(
  items: PriceCalculationItem[],
  orderType: 'delivery' | 'takeaway' | 'dine_in',
  deliveryAddress?: DeliveryAddressInput | null,
  routeProof?: string
): Promise<PriceCalculationResult> {
  const adminClient = createAdminClient();

  if (!items || items.length === 0) {
    throw new Error('Order must include at least one item');
  }

  const quantityByItem = new Map<string, number>();
  for (const item of items) {
    if (!item.menu_item_id || !Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error('Invalid item quantity');
    }
    const nextQty = (quantityByItem.get(item.menu_item_id) || 0) + item.quantity;
    if (nextQty > 50) {
      throw new Error('Maximum quantity of 50 per menu item exceeded');
    }
    quantityByItem.set(item.menu_item_id, nextQty);
  }

  const uniqueItemIds = Array.from(quantityByItem.keys());

  const delivery=orderType==='delivery' && !!deliveryAddress?.street;
  const [{ data: dbItems, error: itemsError }, { data: packagingRules,error:packagingError }, { data: itemPackagingMaps,error:mapError },origin,ruleResult] =
    await Promise.all([
      adminClient
        .from('menu_items')
        .select('id, name_pl, name_en, price, is_available, is_active, is_deleted, allergens, spiciness')
        .in('id', uniqueItemIds),
      adminClient
        .from('packaging_fee_rules')
        .select('id, fee_type, amount, applies_to_delivery, applies_to_takeaway, applies_to_dine_in')
        .eq('is_active', true),
      adminClient
        .from('menu_item_packaging_rules')
        .select('menu_item_id, packaging_fee_rule_id, default_quantity')
        .in('menu_item_id', uniqueItemIds)
        .eq('is_required', true),
      delivery ? geocodeRestaurantAddress() : null,
      delivery ? adminClient.from('delivery_fee_rules')
        .select('fee_amount, rule_action, min_distance_km, max_distance_km')
        .eq('is_active', true).order('min_distance_km', { ascending: true }) : null,
    ]);

  if(packagingError || mapError || ruleResult?.error)throw Error("Pricing unavailable");
  if (itemsError || !dbItems || dbItems.length !== uniqueItemIds.length) {
    throw new Error('Some selected items are not available or do not exist');
  }

  // Double check item states
  for (const dbItem of dbItems) {
    if (!dbItem.is_active || dbItem.is_deleted || !dbItem.is_available) {
      throw new Error(`Item ${dbItem.name_en || dbItem.id} is currently unavailable`);
    }
  }

  // Map database items for quick retrieval
  const dbItemsSnapshots: Record<string, {
    priceGrosz: number;
    name_pl: string;
    name_en: string;
    allergens: string[];
    spiciness: number;
  }> = {};

  dbItems.forEach(item => {
    dbItemsSnapshots[item.id] = {
      priceGrosz: Math.round(Number(item.price) * 100),
      name_pl: item.name_pl,
      name_en: item.name_en,
      allergens: item.allergens || [],
      spiciness: item.spiciness || 0,
    };
  });

  // 3. Compute items subtotal in grosz (cents)
  let subtotalGrosz = 0;
  for (const item of items) {
    const dbItem = dbItemsSnapshots[item.menu_item_id];
    subtotalGrosz += dbItem.priceGrosz * item.quantity;
  }

  // 4. Compute packaging total in grosz
  let packagingGrosz = 0;
  const appliedBagRules = new Set<string>();
  if (packagingRules && itemPackagingMaps && itemPackagingMaps.length > 0) {
    for (const item of items) {
      const maps = itemPackagingMaps.filter(m => m.menu_item_id === item.menu_item_id);
      for (const map of maps) {
        const rule = packagingRules.find(r => r.id === map.packaging_fee_rule_id);
        if (rule) {
          // Check if rule applies to the selected order type
          const applies = orderType === 'delivery' 
            ? rule.applies_to_delivery 
            : orderType === 'takeaway' 
              ? rule.applies_to_takeaway 
              : rule.applies_to_dine_in;
          if (applies) {
            const ruleAmountGrosz = Math.round(Number(rule.amount) * 100);
            if (rule.fee_type === 'bag') {
              if (!appliedBagRules.has(rule.id)) {
                packagingGrosz += ruleAmountGrosz * (map.default_quantity || 1);
                appliedBagRules.add(rule.id);
              }
            } else {
              packagingGrosz += ruleAmountGrosz * (map.default_quantity || 1) * item.quantity;
            }
          }
        }
      }
    }
  }

  // 5. Delivery fee calculation
  let pricedRoute: PricedRoute | undefined;
  let deliveryFeeGrosz = 0;
  let isDeliveryFeeCalculated = false;
  let deliveryDistanceKm: number | null = null;
  let deliveryDurationMinutes: number | null = null;
  let deliveryZoneAction: 'allow' | 'contact' | 'block' | null = null;

  if (orderType === 'delivery' && deliveryAddress?.street) {
    try {

      if (origin) {
        const street = deliveryAddress.street.split(', apt. ')[0].trim();
        const locality = [deliveryAddress.postalCode,deliveryAddress.city].filter(Boolean).join(' ');
        const customerAddressStr = [street,locality,'Poland'].filter(Boolean).join(', ');

        const verified=readRoute(routeProof,origin,{...deliveryAddress,street});
        const customerGeo = verified?.geo ?? await geocodeAddressGoogle(customerAddressStr);
        const route = verified?.drive ?? await calculateRouteGoogle(origin, customerGeo, 'driving');
        const rules=ruleResult?.data;
        pricedRoute = { ...deliveryAddress, origin, geo: customerGeo, drive: route };
        deliveryDistanceKm = parseFloat((route.distanceMeters / 1000).toFixed(2));
        deliveryDurationMinutes = Math.ceil(route.durationSeconds / 60);

        if (rules && rules.length > 0) {
          const distanceKm = route.distanceMeters / 1000;
          const matchingRule = rules.find((rule) => {
            const min = Number(rule.min_distance_km);
            const max = rule.max_distance_km !== null ? Number(rule.max_distance_km) : null;
            return distanceKm >= min && (max === null || distanceKm < max);
          });

          if (matchingRule) {
            deliveryZoneAction = normaliseAction((matchingRule.rule_action as string) || 'allow');
            // Only charge a fee for 'allow' action (not 'contact' or 'block')
            if (deliveryZoneAction === 'allow') {
              deliveryFeeGrosz = Math.round(Number(matchingRule.fee_amount) * 100);
            }
            isDeliveryFeeCalculated = true;
          } else {
            deliveryZoneAction = 'block';
            isDeliveryFeeCalculated = true;
          }
        }
      }
    } catch (err: any) {
      // Non-fatal: log and fall back to uncalculated
      console.warn('[Pricing] Delivery fee calculation failed, falling back to 0:', err?.message);
    }
  }

  // 6. Compute final total
  const totalGrosz = subtotalGrosz + packagingGrosz + deliveryFeeGrosz;

  return {
    pricedRoute,
    itemsSubtotal: subtotalGrosz / 100,
    packagingTotal: packagingGrosz / 100,
    deliveryFee: deliveryFeeGrosz / 100,
    isDeliveryFeeCalculated,
    deliveryDistanceKm,
    deliveryDurationMinutes,
    deliveryZoneAction,
    totalAmount: totalGrosz / 100,
    dbItemsSnapshots,
    packagingGrosz
  };
}
