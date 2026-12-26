-- Performance indexes and pg_trgm search acceleration for orders & admin queries

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE INDEX IF NOT EXISTS idx_orders_created_at_desc
  ON public.orders (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_orders_completed_at_desc
  ON public.orders (completed_at DESC)
  WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS idx_orders_customer_email
  ON public.orders (customer_email, status, created_at DESC)
  WHERE customer_email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_customer_name_trgm
  ON public.orders USING gin (customer_name extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_orders_reference_code_trgm
  ON public.orders USING gin (reference_code extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_orders_customer_phone_trgm
  ON public.orders USING gin (customer_phone extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_orders_customer_email_trgm
  ON public.orders USING gin (customer_email extensions.gin_trgm_ops)
  WHERE customer_email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_contact_inquiries_status_created
  ON public.contact_inquiries (status, created_at DESC);

ANALYZE public.orders;
ANALYZE public.contact_inquiries;
