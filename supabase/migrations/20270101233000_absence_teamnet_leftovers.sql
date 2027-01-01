-- Absences: remove the leftover copies of TeamNet rows.
--
-- The previous migration (20270101220000) meant to do this and removed
-- nothing: its match on the text used a regular expression to strip the
-- [teamnet] marker, and that did not survive being applied. This one
-- strips the marker with a plain replace instead.
--
-- A leftover copy has no source, and the same person, dates, session and
-- text as a row the TeamNet sync owns today. The TeamNet row is kept.

delete from absences a
using absences t
where a.source is null
  and t.source = 'teamnet'
  and a.clinician_id = t.clinician_id
  and a.start_date = t.start_date
  and a.end_date = t.end_date
  and coalesce(a.session, '') = coalesce(t.session, '')
  and lower(btrim(coalesce(a.notes, ''))) = lower(btrim(replace(coalesce(t.notes, ''), '[teamnet]', '')));
