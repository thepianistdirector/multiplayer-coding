ALTER TABLE proposal_options
  ADD COLUMN estimated_developer_minutes_min bigint,
  ADD COLUMN estimated_developer_minutes_max bigint,
  ADD COLUMN developer_estimate_basis text,
  ADD COLUMN developer_estimate_provenance text,
  ADD CONSTRAINT proposal_options_developer_estimate_consistency CHECK (
    (
      estimated_developer_minutes_min IS NULL
      AND estimated_developer_minutes_max IS NULL
      AND developer_estimate_basis IS NULL
      AND developer_estimate_provenance IS NULL
    )
    OR (
      estimated_developer_minutes_min IS NOT NULL
      AND estimated_developer_minutes_max IS NOT NULL
      AND developer_estimate_basis IS NOT NULL
      AND developer_estimate_provenance IS NOT NULL
      AND estimated_developer_minutes_min >= 0
      AND estimated_developer_minutes_max >= estimated_developer_minutes_min
      AND estimated_developer_minutes_max <= 9007199254740991
      AND btrim(developer_estimate_basis) <> ''
      AND btrim(developer_estimate_provenance) <> ''
    )
  );
