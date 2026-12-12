CREATE OR REPLACE FUNCTION public.admin_update_ticket(
  p_ticket_id uuid,
  p_full_name text,
  p_phone text,
  p_table_id uuid,
  p_quantity integer,
  p_admin_notes text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_table_price numeric;
BEGIN
  IF NOT public.is_authenticated_user() THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NULLIF(trim(p_full_name), '') IS NULL
     OR NULLIF(trim(p_phone), '') IS NULL
     OR p_quantity IS NULL
     OR p_quantity NOT BETWEEN 1 AND 10 THEN
    RAISE EXCEPTION 'Ticket details are invalid';
  END IF;

  SELECT price
  INTO selected_table_price
  FROM public.tables
  WHERE id = p_table_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket type not found';
  END IF;

  UPDATE public.tickets
  SET full_name = trim(p_full_name),
      phone = trim(p_phone),
      table_id = p_table_id,
      quantity = p_quantity,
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
      target_amount = round(selected_table_price * p_quantity, 2),
      payment_status = CASE
        WHEN approved_amount >= round(selected_table_price * p_quantity, 2) THEN 'paid'
        ELSE 'partial'
      END,
      updated_at = now()
  WHERE ticket_id = p_ticket_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_ticket(uuid, text, text, uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_ticket(uuid, text, text, uuid, integer, text) TO authenticated;
