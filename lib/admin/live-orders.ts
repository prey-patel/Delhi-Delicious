import type { SupabaseClient } from '@supabase/supabase-js'

// Use the caller's authenticated client for both server rendering and live updates.
const deliveryFields = `
      id, status, order_type,
      customer_name, customer_email, customer_phone, customer_notes,
      delivery_address, delivery_postal_code, delivery_city,
      delivery_fee, items_subtotal, packaging_total, total_amount,
      payment_method, payment_status, token,
      estimated_time,
      delivery_distance_car_meters, delivery_duration_car_seconds,
      delivery_latitude, delivery_longitude,
      created_at, updated_at, approved_at, preparing_at, ready_at, dispatched_at, completed_at,
      items:order_items(
        id, order_id,
        item_name_pl, item_name_en,
        quantity, unit_price,
        customer_notes, kitchen_notes,
        allergens_snapshot, spice_level_snapshot
      )
` as const

export async function loadDeliveryOrders(db: SupabaseClient) {
  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const deliveries = () => db.from('orders').select(deliveryFields).eq('order_type', 'delivery')
  const [active, completed] = await Promise.all([
    deliveries().in('status', ['ready_for_pickup', 'out_for_delivery'])
      .order('ready_at', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true }),
    deliveries().eq('status', 'completed').gte('completed_at', todayStart.toISOString())
      .order('completed_at', { ascending: false }).limit(50),
  ])
  if (active.error || completed.error) throw active.error || completed.error
  return [...active.data, ...completed.data]
}

export async function loadKitchenOrders(db: SupabaseClient) {
  const { data, error } = await db.from('orders')
    .select(`
      id, status, order_type, customer_name, customer_notes, estimated_time, payment_method,
      created_at, approved_at, preparing_at, ready_at, dispatched_at, updated_at, table_id,
      dining_tables(table_number),
      items:order_items(
        id, order_id, item_name_pl, item_name_en, quantity, customer_notes, kitchen_notes,
        allergens_snapshot, spice_level_snapshot
      )
    `)
    .in('status', ['approved', 'preparing'])
    .order('approved_at', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true })
  if (error) throw error
  return data.map(({ dining_tables, ...order }) => {
    const table = Array.isArray(dining_tables) ? dining_tables[0] : dining_tables
    return {
      ...order,
      customer_first_name: order.customer_name?.split(' ')[0] || '',
      table_number: table?.table_number ?? null,
    }
  })
}
