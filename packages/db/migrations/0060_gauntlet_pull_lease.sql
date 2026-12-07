-- Gauntlet: one evaluation per pull request at a time, across instances.
-- The first live run wrote 14 check runs for one pull request because concurrent
-- webhook deliveries each read, judged and published the same pull request. A
-- worker now takes a short lease on the row before it reads GitHub; a delivery
-- that finds the lease taken only adds one to request_seq, and the holder runs
-- one more pass. evaluated_seq is the request_seq a stored verdict covers. A
-- counter, not timestamps: deliveries in the same millisecond or on instances
-- with skewed clocks are never mistaken for answered. A crashed holder's lease
-- expires, so reconcile can take the row.
--
-- rerun_seq records a maintainer's "Re-run" (as the request_seq it arrived with)
-- until a new check run is written, so a re-run that meets a busy row or a failed
-- write is not lost, and a second re-run during a write is never cleared by it.
-- rerun_attempt_seq is the re-run a write was sent for, recorded before the write,
-- so adopting a run whose answer was lost answers that re-run and no later one.
-- rerun_attempt_base is GitHub's latest run of ours when that write was sent: a
-- run already there then is never taken as the write's answer.

ALTER TABLE public.gauntlet_pulls
  ADD COLUMN lease_holder text CHECK (lease_holder IS NULL OR char_length(lease_holder) BETWEEN 1 AND 200),
  ADD COLUMN lease_until bigint,
  ADD COLUMN rerun_seq bigint CHECK (rerun_seq IS NULL OR rerun_seq > 0),
  ADD COLUMN rerun_attempt_seq bigint CHECK (rerun_attempt_seq IS NULL OR rerun_attempt_seq > 0),
  ADD COLUMN rerun_attempt_base text CHECK (rerun_attempt_base IS NULL OR char_length(rerun_attempt_base) BETWEEN 1 AND 40),
  ADD COLUMN request_seq bigint NOT NULL DEFAULT 0 CHECK (request_seq >= 0),
  ADD COLUMN evaluated_seq bigint NOT NULL DEFAULT 0 CHECK (evaluated_seq >= 0),
  ADD CONSTRAINT gauntlet_pulls_lease_check CHECK ((lease_holder IS NULL) = (lease_until IS NULL));

-- Rows from 0059 still owe a verdict exactly when their timestamps said so.
UPDATE public.gauntlet_pulls SET request_seq = 1
  WHERE evaluated_at IS NULL OR evaluated_at < requested_at;

DROP INDEX public.gauntlet_pulls_unfinished_idx;
CREATE INDEX gauntlet_pulls_unfinished_idx ON public.gauntlet_pulls(updated_at)
  WHERE evaluated_seq < request_seq
     OR (pull_state = 'open' AND (evaluated_at IS NULL OR publish_state IN ('PENDING','FAILED') OR rerun_seq IS NOT NULL));

-- app_user keeps its 0059 column grants: the lease, the counters and the re-run state stay server-side.
-- app_service already holds table-level SELECT, INSERT and UPDATE on gauntlet_pulls.
