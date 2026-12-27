'use client';

// Shared plumbing for the editors on this page that write to
// practice_settings.huddle_settings.
//
// That column is one JSON object holding several unrelated settings (slot
// filters, capacity targets, staffing minimums...). Two editors here change
// different keys of it, and the dashboard changes others. Writing back a
// copy read when the page loaded would undo whatever was saved since, so
// every save reads the column fresh, changes only its own keys, and writes
// it back. Saves run one at a time so a dragged slider cannot land out of
// order.
//
// The database only lets an admin member of the practice change this row,
// and it answers a refused change with "nothing updated" instead of an
// error. So a save asks for the changed row back and treats an empty
// answer as a failure, with a message that says why.
//
// It also remembers when the last save on this page landed, for the
// "Saved 09:12" note in the page's top row. Every editor on the page that
// saves by itself calls markSaved() when its own write lands.

import { useSyncExternalStore } from 'react';
import { createClient } from '@/utils/supabase/client';

const supabase = createClient();

export const NOT_ALLOWED = 'The database did not accept it. Only an owner, partner, practice manager or admin who is a member of this practice can read or change its settings.';

let queue = Promise.resolve();
let savedAt = null;
const listeners = new Set();

export function markSaved() {
  savedAt = new Date();
  listeners.forEach((fn) => fn());
}

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function useSavedAt() {
  return useSyncExternalStore(subscribe, () => savedAt, () => null);
}

// Read the column as it is now. Returns { hs, error }.
export async function loadHuddleSettings(practiceId) {
  if (!supabase) return { hs: null, error: 'Not connected to the database.' };
  const { data, error } = await supabase
    .from('practice_settings')
    .select('huddle_settings')
    .eq('practice_id', practiceId)
    .maybeSingle();
  if (error) return { hs: null, error: error.message };
  if (!data) return { hs: null, error: NOT_ALLOWED };
  return { hs: data.huddle_settings || {}, error: null };
}

// Apply `change(current)` to the stored settings and save the result.
// Returns { hs, error }; hs is what is now stored.
export function saveHuddleSettings(practiceId, change) {
  const run = async () => {
    const fresh = await loadHuddleSettings(practiceId);
    if (fresh.error) return fresh;
    const next = change(fresh.hs);
    const { data, error } = await supabase
      .from('practice_settings')
      .update({ huddle_settings: next })
      .eq('practice_id', practiceId)
      .select('practice_id');
    if (error) return { hs: null, error: error.message };
    if (!data || data.length === 0) return { hs: null, error: NOT_ALLOWED };
    markSaved();
    return { hs: next, error: null };
  };
  const result = queue.then(run, run);
  queue = result.then(() => {}, () => {});
  return result.catch((e) => ({ hs: null, error: e?.message || String(e) }));
}
