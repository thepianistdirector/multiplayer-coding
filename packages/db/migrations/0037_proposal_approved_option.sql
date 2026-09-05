-- Record explicit maintainer choices separately from ballots and advisory input.
-- Existing decisions stay NULL: neither a tally nor an advisory proves the choice.
ALTER TABLE proposals ADD COLUMN approved_option_key text;
