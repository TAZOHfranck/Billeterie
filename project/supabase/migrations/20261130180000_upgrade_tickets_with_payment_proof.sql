CREATE TABLE IF NOT EXISTS public.ticket_upgrades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.tickets(id) ON DELETE RESTRICT,
  from_table_id uuid NOT NULL REFERENCES public.tables(id) ON DELETE RESTRICT,
  to_table_id uuid NOT NULL REFERENCES public.tables(id) ON DELETE RESTRICT,
  payment_method_id uuid NOT NULL REFERENCES public.payment_methods(id) ON DELETE RESTRICT,
  payment_proof_path text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ticket_upgrades_ticket_id
  ON public.ticket_upgrades(ticket_id);

ALTER TABLE public.ticket_upgrades ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admins_read_ticket_upgrades" ON public.ticket_upgrades;
CREATE POLICY "admins_read_ticket_upgrades"
ON public.ticket_upgrades FOR SELECT
TO authenticated
USING (public.is_authenticated_user());

REVOKE ALL ON public.ticket_upgrades FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ticket_upgrades TO authenticated;

CREATE OR REPLACE FUNCTION public.upgrade_ticket(
  p_ticket_id uuid,
  p_new_table_id uuid,
  p_payment_method_id uuid,
  p_payment_proof_path text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  ticket_row public.tickets%ROWTYPE;
  current_price numeric;
  new_price numeric;
  upgrade_amount numeric;
  upgrade_id uuid;
  expected_proof_prefix text;
BEGIN
  IF NOT public.is_authenticated_user() THEN
    RAISE EXCEPTION 'Administrator access is required';
  END IF;

  IF COALESCE(trim(p_payment_proof_path), '') = '' THEN
    RAISE EXCEPTION 'A payment proof is required';
  END IF;

  expected_proof_prefix := 'ticket-upgrades/' || p_ticket_id::text || '/';
  IF left(p_payment_proof_path, length(expected_proof_prefix)) <> expected_proof_prefix THEN
    RAISE EXCEPTION 'The payment proof path is invalid';
  END IF;

  SELECT * INTO ticket_row
  FROM public.tickets
  WHERE id = p_ticket_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket not found';
  END IF;

  IF ticket_row.status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved, unused tickets can be upgraded';
  END IF;

  IF ticket_row.table_id IS NULL THEN
    RAISE EXCEPTION 'The ticket has no current type';
  END IF;

  SELECT price INTO current_price
  FROM public.tables
  WHERE id = ticket_row.table_id;

  SELECT price INTO new_price
  FROM public.tables
  WHERE id = p_new_table_id AND is_active
  FOR SHARE;

  IF new_price IS NULL THEN
    RAISE EXCEPTION 'The selected ticket type is not available';
  END IF;

  IF new_price <= current_price THEN
    RAISE EXCEPTION 'The new ticket type must be more expensive';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.payment_methods
    WHERE id = p_payment_method_id AND is_active
  ) THEN
    RAISE EXCEPTION 'The selected payment method is not available';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id = 'payment-proofs'
      AND name = p_payment_proof_path
  ) THEN
    RAISE EXCEPTION 'The uploaded payment proof was not found';
  END IF;

  upgrade_amount := round((new_price - current_price) * ticket_row.quantity, 2);
  IF upgrade_amount <= 0 THEN
    RAISE EXCEPTION 'The upgrade amount must be greater than zero';
  END IF;

  INSERT INTO public.ticket_upgrades (
    ticket_id, from_table_id, to_table_id, payment_method_id,
    payment_proof_path, amount, created_by
  ) VALUES (
    ticket_row.id, ticket_row.table_id, p_new_table_id, p_payment_method_id,
    p_payment_proof_path, upgrade_amount, auth.uid()
  ) RETURNING id INTO upgrade_id;

  UPDATE public.tickets
  SET table_id = p_new_table_id,
      updated_at = now()
  WHERE id = ticket_row.id;

  RETURN jsonb_build_object(
    'upgrade_id', upgrade_id,
    'ticket_id', ticket_row.id,
    'from_table_id', ticket_row.table_id,
    'to_table_id', p_new_table_id,
    'amount', upgrade_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.upgrade_ticket(uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upgrade_ticket(uuid, uuid, uuid, text) TO authenticated;
