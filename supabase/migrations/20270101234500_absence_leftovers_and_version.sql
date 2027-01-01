-- Absences: remove the leftover copies of TeamNet rows, and make it stick.
--
-- The two migrations before this one did delete them. They came back a
-- minute later each time: a dashboard left open still held the old list,
-- and its next save re-inserted every row the database no longer had. A
-- migration does not move practices.data_version, so that save was not
-- recognised as stale.
--
-- So this one deletes them again AND moves the version on, in the same
-- transaction. An open dashboard is then refused on its next save and has
-- to reload before it can write.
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

update practices set data_version = data_version + 1;
