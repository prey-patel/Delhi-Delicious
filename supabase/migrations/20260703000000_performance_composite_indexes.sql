-- Migration: Composite Performance Indexes for High-Traffic Queries
-- Created: 2026-07-03

-- 1. Composite index for Delivery & KDS Dashboard order filtering
CREATE INDEX IF NOT EXISTS idx_orders_status_type ON orders(status, order_type);

-- 2. Index for Customer lookup by phone & status
CREATE INDEX IF NOT EXISTS idx_orders_customer_phone_status ON orders(customer_phone, status);

-- 3. Contact inquiries recency lookup is already covered by idx_contact_inquiries_lookup(status, created_at DESC)
-- 4. Reservation status & start time lookup is already covered by idx_reservations_status_start(status, reservation_start_at)
