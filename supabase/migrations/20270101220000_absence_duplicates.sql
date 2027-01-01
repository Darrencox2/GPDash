-- Absences: one row for one absence.
--
-- Two kinds of duplicate had built up, both from a fault fixed long ago
-- (a stale client rewrote TeamNet rows and stripped their marker, after
-- which the sync could not find its own rows and inserted them again):
--
--   1. exact copies - the same person, dates, session, text and source,
--      stored more than once. The oldest is kept.
--   2. leftover copies of a TeamNet row - no source, but the same person,
--      dates and text as a row the TeamNet sync owns today. The TeamNet
--      row is kept; it is the one the sync maintains.
--
-- Nothing with a distinct date range or reason is touched, and rows the
-- sync or a wind-down own are only ever removed as exact copies.

delete from absences a
using absences b
where a.clinician_id = b.clinician_id
  and a.start_date = b.start_date
  and a.end_date = b.end_date
  and coalesce(a.session, '') = coalesce(b.session, '')
  and coalesce(a.notes, '') = coalesce(b.notes, '')
  and coalesce(a.source, '') = coalesce(b.source, '')
  and (a.created_at, a.id) > (b.created_at, b.id);

delete from absences a
using absences t
where a.source is null
  and t.source = 'teamnet'
  and a.clinician_id = t.clinician_id
  and a.start_date = t.start_date
  and a.end_date = t.end_date
  and coalesce(a.session, '') = coalesce(t.session, '')
  and lower(trim(coalesce(a.notes, ''))) = lower(trim(regexp_replace(coalesce(t.notes, ''), '^\[teamnet\]\s*', '')));
