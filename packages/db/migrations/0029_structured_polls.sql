ALTER TABLE proposals
  ADD COLUMN poll_mode text NOT NULL DEFAULT 'LEGACY_EQUAL' CHECK (poll_mode IN ('LEGACY_EQUAL', 'SNAPSHOT_WEIGHTED')),
  ADD COLUMN poll_policy jsonb NOT NULL DEFAULT '{"baseWeight":1,"roleWeights":{},"roleWeightCap":0,"tenureUnitDays":1,"tenureWeightPerUnit":0,"tenureWeightCap":0,"contributionWeightPerUnit":0,"contributionWeightCap":0,"totalWeightCap":1}'::jsonb,
  ADD COLUMN advisory jsonb,
  ADD COLUMN vote_opened_at bigint,
  ADD COLUMN vote_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE proposal_options
  ADD COLUMN option_key text,
  ADD COLUMN explanation text NOT NULL DEFAULT '',
  ADD COLUMN estimated_token_min bigint,
  ADD COLUMN estimated_token_max bigint,
  ADD COLUMN estimate_basis text,
  ADD COLUMN estimate_provenance text,
  ADD COLUMN risks jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE proposal_options SET option_key = id WHERE option_key IS NULL;
ALTER TABLE proposal_options ALTER COLUMN option_key SET NOT NULL;

INSERT INTO proposal_options (
  id, proposal_id, option_key, label, explanation, estimated_token_min,
  estimated_token_max, estimate_basis, estimate_provenance, risks, sort_order
)
SELECT 'opt_legacy_yes_' || p.id, p.id, 'yes', 'Yes', '', NULL, NULL, NULL, NULL, '[]'::jsonb, 0
FROM proposals p
WHERE NOT EXISTS (
  SELECT 1 FROM proposal_options o WHERE o.proposal_id = p.id AND o.option_key = 'yes'
);

INSERT INTO proposal_options (
  id, proposal_id, option_key, label, explanation, estimated_token_min,
  estimated_token_max, estimate_basis, estimate_provenance, risks, sort_order
)
SELECT 'opt_legacy_no_' || p.id, p.id, 'no', 'No', '', NULL, NULL, NULL, NULL, '[]'::jsonb, 1
FROM proposals p
WHERE NOT EXISTS (
  SELECT 1 FROM proposal_options o WHERE o.proposal_id = p.id AND o.option_key = 'no'
);

WITH missing_vote_options AS (
  SELECT
    distinct_votes.proposal_id,
    distinct_votes.option,
    row_number() OVER (
      PARTITION BY distinct_votes.proposal_id
      ORDER BY distinct_votes.option
    ) AS option_ordinal
  FROM (
    SELECT DISTINCT proposal_id, option FROM votes
  ) distinct_votes
  WHERE NOT EXISTS (
    SELECT 1
    FROM proposal_options o
    WHERE o.proposal_id = distinct_votes.proposal_id
      AND o.option_key = distinct_votes.option
  )
)
INSERT INTO proposal_options (
  id, proposal_id, option_key, label, explanation, estimated_token_min,
  estimated_token_max, estimate_basis, estimate_provenance, risks, sort_order
)
SELECT
  'opt_legacy_vote_' || missing.proposal_id || '_' || missing.option_ordinal,
  missing.proposal_id,
  missing.option,
  missing.option,
  '',
  NULL,
  NULL,
  NULL,
  NULL,
  '[]'::jsonb,
  (
    SELECT COALESCE(MAX(o.sort_order) + 1, 2)
    FROM proposal_options o
    WHERE o.proposal_id = missing.proposal_id
  ) + missing.option_ordinal - 1
FROM missing_vote_options missing;

ALTER TABLE proposal_options
  ADD CONSTRAINT proposal_options_proposal_key_unique UNIQUE (proposal_id, option_key),
  ADD CONSTRAINT proposal_options_estimate_range CHECK (
    (estimated_token_min IS NULL AND estimated_token_max IS NULL)
    OR (
      estimated_token_min IS NOT NULL
      AND estimated_token_max IS NOT NULL
      AND estimated_token_min >= 0
      AND estimated_token_max >= estimated_token_min
    )
  );

ALTER TABLE votes
  ADD CONSTRAINT votes_poll_option_fk
  FOREIGN KEY (proposal_id, option)
  REFERENCES proposal_options (proposal_id, option_key);
