CREATE TABLE public.finance_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flow text NOT NULL CHECK (flow IN ('income', 'expense')),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  origin text NOT NULL CHECK (length(btrim(origin)) BETWEEN 1 AND 120),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  occurred_on date NOT NULL DEFAULT current_date,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_finance_transactions_occurred_on
  ON public.finance_transactions (occurred_on DESC);

ALTER TABLE public.finance_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admins_read_finance_transactions"
ON public.finance_transactions FOR SELECT
TO authenticated
USING (public.is_authenticated_user());

CREATE POLICY "admins_insert_finance_transactions"
ON public.finance_transactions FOR INSERT
TO authenticated
WITH CHECK (
  public.is_authenticated_user()
  AND created_by = auth.uid()
);

REVOKE ALL ON public.finance_transactions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.finance_transactions TO authenticated;
