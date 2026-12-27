'use client';

// SlugEditor — lets practice owners/admins change the practice's web address.
// Slug is the user-facing identifier in /p/[slug] URLs and also the
// path parameter on /v4/practice/[id] (which accepts both UUID and slug).
//
// Validation matches the DB constraint: lowercase a-z 0-9 and dashes,
// 1-50 chars, no leading/trailing dash. Live preview of the URL,
// live availability check (debounced) so the user sees "already taken"
// before they click Save instead of after.
//
// On successful save we navigate to /v4/practice/<new-slug> with the
// existing query string preserved. Without that, the browser stays on
// the OLD slug URL which now 404s because the slug it points to no
// longer matches anything in the DB.

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { markSaved } from './settingsStore';
import { FIELD_MONO, FieldError } from './parts';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,48}[a-z0-9]$|^[a-z0-9]$/;

export default function SlugEditor({ practiceId, currentSlug, canEdit }) {
  const router = useRouter();
  const [value, setValue] = useState(currentSlug || '');
  const [status, setStatus] = useState({ kind: 'idle', message: '' });
  // Live availability check state. 'idle' means we haven't asked yet,
  // 'checking' is in-flight, 'available' / 'taken' are settled answers.
  const [avail, setAvail] = useState({ state: 'idle' });
  const [isPending, startTransition] = useTransition();
  const supabase = createClient();
  const checkTimer = useRef(null);

  const normalise = (raw) => raw.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
  const isValid = SLUG_RE.test(value);
  const isDirty = value !== currentSlug;

  // ─── Live availability check ────────────────────────────────────────
  // Fires 300ms after the user stops typing, only when the slug looks
  // valid and is different from the current one. We exclude the current
  // practice's ID so "save unchanged" doesn't flag itself as taken.
  useEffect(() => {
    if (checkTimer.current) clearTimeout(checkTimer.current);
    if (!isDirty || !isValid) {
      setAvail({ state: 'idle' });
      return;
    }
    setAvail({ state: 'checking' });
    checkTimer.current = setTimeout(async () => {
      const { data, error } = await supabase.rpc('check_slug_available', {
        candidate_slug: value,
        exclude_practice_id: practiceId,
      });
      if (error) {
        // Don't block save on a check error — surface the failure but
        // let the DB unique index catch the conflict if there is one.
        setAvail({ state: 'error', message: error.message });
        return;
      }
      setAvail({ state: data?.available ? 'available' : 'taken' });
    }, 300);
    return () => clearTimeout(checkTimer.current);
  }, [value, isDirty, isValid, practiceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!isValid) {
      setStatus({ kind: 'error', message: 'Use 1 to 50 lowercase letters, digits and dashes, starting and ending with a letter or digit.' });
      return;
    }
    if (avail.state === 'taken') {
      setStatus({ kind: 'error', message: 'That address is already used by another practice.' });
      return;
    }
    setStatus({ kind: 'saving', message: 'Saving…' });
    const { data, error } = await supabase
      .from('practices')
      .update({ slug: value })
      .eq('id', practiceId)
      .select('id, slug');

    if (error) {
      if (error.code === '23505') {
        setStatus({ kind: 'error', message: 'That address is already used by another practice. Try another.' });
        setAvail({ state: 'taken' });
      } else if (error.code === '23514') {
        setStatus({ kind: 'error', message: 'Use lowercase letters, digits and dashes only.' });
      } else {
        setStatus({ kind: 'error', message: `The address was not saved. ${error.message || ''}`.trim() });
      }
      return;
    }
    if (!data || data.length === 0) {
      setStatus({ kind: 'error', message: 'The address was not saved. Only an owner, partner, practice manager or admin of this practice can change it.' });
      return;
    }
    markSaved();
    setStatus({ kind: 'saved', message: 'Saved. Taking you to the new address…' });
    // Navigate to the new URL preserving query string. The previous
    // implementation called router.refresh() which leaves the URL
    // pointing at the OLD slug — the page then re-fetches and 404s
    // because nothing in the DB matches that slug any more.
    if (typeof window !== 'undefined') {
      const search = window.location.search || '';
      startTransition(() => router.replace(`/v4/practice/${value}${search}`));
    }
  };

  if (!canEdit) {
    return (
      <div>
        <code className="sl-m" style={{ color: 'var(--g-text-hi)' }}>/p/{currentSlug}</code>
        <div className="sl-d" style={{ fontSize: 13, marginTop: 4 }}>Only owners and admins can change this.</div>
      </div>
    );
  }

  // Saving is blocked while the format is wrong, nothing has changed, a
  // save is under way, or the live check says the address is taken.
  const saveBlocked = !isDirty || !isValid || status.kind === 'saving' || isPending || avail.state === 'taken';
  const formatWrong = isDirty && value !== '' && !isValid;

  return (
    <div>
      <div className="sl-r" style={{ flexWrap: 'wrap' }}>
        <span className="sl-in sl-r" style={{ flex: '1 1 220px', gap: 0, minWidth: 0, background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)', borderRadius: 10 }}>
          <span className="sl-m sl-d" aria-hidden="true" style={{ padding: '0 0 0 12px', fontSize: 14 }}>/p/</span>
          <input
            id="practice-slug"
            type="text"
            value={value}
            onChange={(e) => { setValue(normalise(e.target.value)); setStatus({ kind: 'idle', message: '' }); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !saveBlocked) save(); }}
            placeholder="winscombe"
            maxLength={50}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={formatWrong || avail.state === 'taken'}
            aria-describedby="practice-slug-help"
            style={{ ...FIELD_MONO, flex: 1, minWidth: 0, width: 'auto', border: 0, background: 'transparent', padding: '0 12px 0 2px' }}
          />
        </span>
        <button type="button" className="sl-btn sl-btn-primary" onClick={save} disabled={saveBlocked}>
          {status.kind === 'saving' ? 'Saving…' : 'Save address'}
        </button>
      </div>

      <div id="practice-slug-help" className="sl-d" style={{ fontSize: 13, lineHeight: 1.5, marginTop: 6, maxWidth: '70ch' }}>
        Lowercase letters, digits and dashes. Changing it changes the link everyone uses to open this practice, so old bookmarks stop working.
      </div>

      {/* Whether the address is free: asked only once it has changed and is well formed. */}
      {isDirty && isValid && avail.state !== 'idle' && (
        <div role="status" style={{ fontSize: 13, marginTop: 6, color: avail.state === 'available' ? 'var(--sl-ok-fg)' : avail.state === 'taken' ? 'var(--sl-short-fg)' : 'var(--g-text-mid)' }}>
          {avail.state === 'checking' && 'Checking whether it is free…'}
          {avail.state === 'available' && 'Available'}
          {avail.state === 'taken' && 'Already used by another practice. Try another.'}
          {avail.state === 'error' && 'Could not check whether it is free. Saving will still check.'}
        </div>
      )}
      {formatWrong && <FieldError>It must start and end with a letter or digit.</FieldError>}
      {status.message && status.kind === 'error' && <FieldError>{status.message}</FieldError>}
      {status.message && status.kind === 'saved' && <div role="status" style={{ fontSize: 13, marginTop: 6, color: 'var(--sl-ok-fg)' }}>{status.message}</div>}
    </div>
  );
}
