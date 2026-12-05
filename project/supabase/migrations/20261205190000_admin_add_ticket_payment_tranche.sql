CREATE OR REPLACE FUNCTION public.admin_add_ticket_payment_tranche(
  p_request_id uuid,
  p_amount numeric,
  p_payment_proof_path text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  request_row public.ticket_requests%ROWTYPE;
  tranche_id uuid;
  approved_total numeric;
  remaining numeric;
  created_ticket public.tickets%ROWTYPE;
  expected_proof_prefix text;
BEGIN
  IF NOT public.is_authenticated_user() THEN
    RAISE EXCEPTION 'Administrator access is required';
  END IF;

  SELECT * INTO request_row
  FROM public.ticket_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket request not found';
  END IF;

  IF request_row.status <> 'pending'
    OR request_row.payment_mode <> 'installment'
    OR request_row.payment_status = 'paid' THEN
    RAISE EXCEPTION 'This installment request cannot accept another payment';
  END IF;

  IF round(COALESCE(p_amount, 0), 2) <= 0 THEN
    RAISE EXCEPTION 'The payment amount must be greater than zero';
  END IF;

  expected_proof_prefix := 'ticket-payment-tranches/' || p_request_id::text || '/';
  IF COALESCE(p_payment_proof_path, '') = ''
    OR left(p_payment_proof_path, length(expected_proof_prefix)) <> expected_proof_prefix THEN
    RAISE EXCEPTION 'The payment proof path is invalid';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id = 'payment-proofs'
      AND name = p_payment_proof_path
  ) THEN
    RAISE EXCEPTION 'The uploaded payment proof was not found';
  END IF;

  SELECT round(COALESCE(SUM(amount), 0), 2)
  INTO approved_total
  FROM public.ticket_payment_tranches
  WHERE request_id = p_request_id AND status = 'approved';

  remaining := round(request_row.target_amount - approved_total, 2);
  IF round(p_amount, 2) > remaining THEN
    RAISE EXCEPTION 'The payment amount cannot exceed the remaining balance';
  END IF;

  INSERT INTO public.ticket_payment_tranches (
    request_id, amount, payment_proof_path, status, decided_at
  ) VALUES (
    p_request_id, round(p_amount, 2), p_payment_proof_path, 'approved', now()
  ) RETURNING id INTO tranche_id;

  SELECT round(COALESCE(SUM(amount), 0), 2)
  INTO approved_total
  FROM public.ticket_payment_tranches
  WHERE request_id = p_request_id AND status = 'approved';

  remaining := round(request_row.target_amount - approved_total, 2);

  UPDATE public.ticket_requests
  SET approved_amount = approved_total,
      payment_status = CASE WHEN remaining <= 0 THEN 'paid' ELSE 'partial' END,
      updated_at = now()
  WHERE id = p_request_id;

  IF remaining <= 0 THEN
    INSERT INTO public.tickets (
      user_id, full_name, phone, table_id, payment_method_id,
      payment_proof_path, quantity, status
    ) VALUES (
      request_row.user_id, request_row.full_name, request_row.phone,
      request_row.table_id, request_row.payment_method_id,
      p_payment_proof_path, request_row.quantity, 'approved'
    ) RETURNING * INTO created_ticket;

    UPDATE public.ticket_requests
    SET status = 'approved',
        ticket_id = created_ticket.id,
        decided_at = now(),
        updated_at = now()
    WHERE id = p_request_id;
  END IF;

  RETURN jsonb_build_object(
    'tranche_id', tranche_id,
    'request_id', p_request_id,
    'approved_amount', approved_total,
    'remaining_amount', GREATEST(remaining, 0),
    'ticket_id', created_ticket.id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_add_ticket_payment_tranche(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_add_ticket_payment_tranche(uuid, numeric, text) TO authenticated;
