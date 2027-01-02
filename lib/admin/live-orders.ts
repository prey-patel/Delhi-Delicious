import {getWarsawDateStr,getWarsawDayUtcBounds} from '../time/warsaw'
import type { SupabaseClient } from '@supabase/supabase-js'

// Use the caller's authenticated client for both server rendering and live updates.
const deliveryFields = `
      id, assigned_driver_id, reference_code, status, customer_name, customer_phone, customer_notes,
      delivery_address, delivery_postal_code, delivery_city,
      total_amount, payment_method, payment_status,
      delivery_distance_car_meters, delivery_duration_car_seconds,
      delivery_latitude, delivery_longitude,
      created_at, ready_at, dispatched_at, completed_at,
      items:order_items(id, item_name_pl, item_name_en, quantity)
` as const

export async function loadDeliveryOrders(db: SupabaseClient, driverId?: string) {
  const todayStart=getWarsawDayUtcBounds(getWarsawDateStr()).startUtcIso
  const deliveries = () => {
    const query = db.from('orders').select(deliveryFields).eq('order_type','delivery')
    return driverId ? query.eq('assigned_driver_id',driverId) : query
  }
  const [active, completed] = await Promise.all([
    deliveries().in('status', ['ready_for_pickup', 'out_for_delivery'])
      .order('ready_at', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true }),
    driverId ? Promise.resolve({data:[],error:null}) : deliveries().eq('status', 'completed').gte('completed_at', todayStart)
      .order('completed_at', { ascending: false }).limit(50),
  ])
  if (active.error || completed.error) throw active.error || completed.error
  return [...active.data, ...completed.data]
}

const kitchenFields = `
      id, reference_code, status, order_type, customer_name, customer_notes, estimated_time, payment_method,
      created_at, approved_at, preparing_at, ready_at, dispatched_at, updated_at, table_id, table_session_id,
      dining_tables(table_number),
      items:order_items(
        id, order_id, item_name_pl, item_name_en, quantity, customer_notes, kitchen_notes,
        allergens_snapshot, spice_level_snapshot
      )
` as const

function mapKitchenRows(data: any[]) {
  return data.map(({ dining_tables, ...order }) => {
    const table = Array.isArray(dining_tables) ? dining_tables[0] : dining_tables
    const {customer_name, ...ticket} = order;
    return {
      ...ticket,
      customer_first_name: customer_name?.split(' ')[0] || '',
      table_number: table?.table_number ?? null,
      table_session_id: order.table_session_id ?? null,
    }
  })
}

export async function loadKitchenOrders(db: SupabaseClient) {
  const { data, error } = await db.from('orders')
    .select(kitchenFields)
    .in('status', ['approved', 'preparing'])
    .order('approved_at', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true })
  if (error) throw error
  return mapKitchenRows(data)
}

/**
 * Loads live kitchen tickets plus earlier already-served rounds belonging to the
 * same active dine-in table sessions so KDS renders crossed-out prior rounds
 * alongside new add-ons on one table card.
 */
export async function loadKitchenBoardOrders(db: SupabaseClient) {
  const activeOrders = await loadKitchenOrders(db)
  const activeSessionIds = Array.from(
    new Set(
      activeOrders
        .filter((o) => o.order_type === 'dine_in' && typeof o.table_session_id === 'string' && o.table_session_id)
        .map((o) => o.table_session_id as string)
    )
  )

  if (activeSessionIds.length === 0) {
    return activeOrders
  }

  const { data: servedData, error: servedError } = await db.from('orders')
    .select(kitchenFields)
    .eq('order_type', 'dine_in')
    .in('table_session_id', activeSessionIds)
    .in('status', ['ready_for_pickup', 'completed'])
    .order('created_at', { ascending: true })

  if (servedError || !servedData || servedData.length === 0) {
    return activeOrders
  }

  const seenIds = new Set(activeOrders.map((o) => o.id))
  const extraServed = mapKitchenRows(servedData).filter((o) => !seenIds.has(o.id))
  return [...extraServed, ...activeOrders]
}
