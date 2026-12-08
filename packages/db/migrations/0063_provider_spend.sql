-- Spend of paid model calls the hosted product makes (today: publication review on the Claude API).
-- Each call first reserves its worst case here under an advisory lock, then the reservation is
-- settled to the estimated actual cost. An unsettled reservation keeps counting at its worst case.
-- The provider's own spend limit remains the hard cap. Only the service path reads or writes it.
CREATE TABLE public.provider_spend (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 200),
  source text NOT NULL CHECK (source = 'anthropic_publication_review'),
  occurred_at bigint NOT NULL CHECK (occurred_at >= 0),
  micro_usd bigint NOT NULL CHECK (micro_usd >= 0),
  reference text CHECK (reference IS NULL OR char_length(reference) <= 200)
);
CREATE INDEX provider_spend_month_idx ON public.provider_spend(source, occurred_at);

ALTER TABLE public.provider_spend ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_spend FORCE ROW LEVEL SECURITY;
CREATE POLICY provider_spend_service_read ON public.provider_spend FOR SELECT TO app_service USING (true);
CREATE POLICY provider_spend_service_insert ON public.provider_spend FOR INSERT TO app_service WITH CHECK (true);
CREATE POLICY provider_spend_service_settle ON public.provider_spend FOR UPDATE TO app_service USING (true) WITH CHECK (true);
REVOKE ALL ON public.provider_spend FROM PUBLIC, app_user;
GRANT SELECT, INSERT ON public.provider_spend TO app_service;
GRANT UPDATE (micro_usd, reference) ON public.provider_spend TO app_service;
