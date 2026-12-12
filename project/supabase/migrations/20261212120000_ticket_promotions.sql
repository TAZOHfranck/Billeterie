ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS promotion_amount numeric(12,2) NOT NULL DEFAULT 0
    CHECK (promotion_amount >= 0),
  ADD COLUMN IF NOT EXISTS promotion_applied_at timestamptz;

DROP FUNCTION IF EXISTS public.admin_update_ticket(uuid, text, text, uuid, integer, text);

CREATE OR REPLACE FUNCTION public.admin_update_ticket(
  p_ticket_id uuid,
  p_full_name text,
  p_phone text,
  p_table_id uuid,
  p_quantity integer,
  p_promotion_amount numeric,
  p_admin_notes text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_table_price numeric;
  net_amount numeric;
BEGIN
  IF NOT public.is_authenticated_user() THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NULLIF(trim(p_full_name), '') IS NULL
     OR NULLIF(trim(p_phone), '') IS NULL
     OR p_quantity IS NULL
     OR p_quantity NOT BETWEEN 1 AND 10
     OR p_promotion_amount IS NULL
     OR p_promotion_amount < 0 THEN
    RAISE EXCEPTION 'Ticket details are invalid';
  END IF;

  SELECT price
  INTO selected_table_price
  FROM public.tables
  WHERE id = p_table_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket type not found';
  END IF;

  net_amount := round(selected_table_price * p_quantity - p_promotion_amount, 2);
  IF net_amount < 0 THEN
    RAISE EXCEPTION 'Promotion cannot exceed the ticket total';
  END IF;

  UPDATE public.tickets
  SET full_name = trim(p_full_name),
      phone = trim(p_phone),
      table_id = p_table_id,
      quantity = p_quantity,
      promotion_applied_at = CASE
        WHEN promotion_amount IS DISTINCT FROM p_promotion_amount THEN
          CASE WHEN p_promotion_amount > 0 THEN now() ELSE NULL END
        ELSE promotion_applied_at
      END,
      promotion_amount = p_promotion_amount,
      admin_notes = COALESCE(p_admin_notes, ''),
      updated_at = now()
  WHERE id = p_ticket_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket not found';
  END IF;

  UPDATE public.ticket_requests
  SET full_name = trim(p_full_name),
      phone = trim(p_phone),
      table_id = p_table_id,
      quantity = p_quantity,
      target_amount = net_amount,
      payment_status = CASE
        WHEN approved_amount >= net_amount THEN 'paid'
        ELSE 'partial'
      END,
      updated_at = now()
  WHERE ticket_id = p_ticket_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_ticket(uuid, text, text, uuid, integer, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_ticket(uuid, text, text, uuid, integer, numeric, text) TO authenticated;
