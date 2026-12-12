-- Up Migration

-- Gap-free yearly numbers: DA-2026-0001 (requests), BC-2026-0001 (purchase orders).
--
-- Why not a SEQUENCE: PostgreSQL docs say sequences "cannot be used to obtain gapless
-- sequences", because nextval() is not rolled back when a transaction aborts.
-- https://www.postgresql.org/docs/18/functions-sequence.html
--
-- Instead, one counter row per (kind, year). next_doc_number() increments it with
-- INSERT ... ON CONFLICT DO UPDATE, which row-locks the counter until the calling
-- transaction ends. Concurrent callers wait their turn (no duplicates), and a rollback
-- also rolls back the increment (no gaps). Cost: number issuance is serialized per
-- (kind, year), which is fine at this volume.

CREATE TABLE doc_counters (
  kind        text NOT NULL CHECK (kind IN ('DA', 'BC')),
  year        integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  last_value  integer NOT NULL CHECK (last_value >= 1),
  PRIMARY KEY (kind, year)
);

CREATE FUNCTION next_doc_number(p_kind text, p_year integer) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_next integer;
BEGIN
  INSERT INTO doc_counters AS c (kind, year, last_value)
  VALUES (p_kind, p_year, 1)
  ON CONFLICT (kind, year) DO UPDATE SET last_value = c.last_value + 1
  RETURNING c.last_value INTO v_next;

  RETURN p_kind || '-' || p_year || '-' || lpad(v_next::text, 4, '0');
END;
$$;

-- Down Migration

DROP FUNCTION next_doc_number(text, integer);
DROP TABLE doc_counters;
