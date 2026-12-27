'use client';

// UserListTable — client-side table with stats row, filter chips,
// sortable columns, and orphan highlighting.
//
// Server still fetches via admin_list_users(search_query) and passes
// the full array down. Search query stays a server-driven URL param
// (preserves bookmarkability and SSR), but filtering and sorting are
// client-side because they're cheap operations on an array of, what,
// hundreds of rows at most.
//
// Filter "orphan" = a user with zero practice memberships AND not a
// platform admin. They signed up but never finished onboarding (or
// were removed from every practice), and are good candidates for
// follow-up or deletion.

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { StatTile, Stats, TableScroll } from '../_ui';
import { Card, NotSet, fmtDate, plural } from '@/app/_lib/public-ui';

const DAY_MS = 86400000;

function isOrphan(u) {
  // Platform admins legitimately have no memberships sometimes
  return Number(u.membership_count) === 0 && !u.is_platform_admin;
}

function isActive30d(u) {
  if (!u.last_sign_in_at) return false;
  return Date.now() - new Date(u.last_sign_in_at).getTime() < 30 * DAY_MS;
}

const FILTERS = [
  { id: 'all',     label: 'All',                test: () => true },
  { id: 'active',  label: 'Active in 30 days',  test: isActive30d },
  { id: 'dormant', label: 'Dormant',            test: u => u.last_sign_in_at && !isActive30d(u) },
  { id: 'never',   label: 'Never signed in',    test: u => !u.last_sign_in_at },
  { id: 'unconfirmed', label: 'Email unconfirmed', test: u => !u.email_confirmed_at },
  { id: 'admins',  label: 'Platform admins',    test: u => u.is_platform_admin },
  { id: 'suspended', label: 'Suspended',        test: u => u.is_suspended },
  { id: 'orphans', label: 'No practice',        test: isOrphan },
];

// Sortable columns. Each maps a row → comparable key. Nulls sort last
// regardless of direction (so "never signed in" doesn't dominate
// the top of the table when sorting by last sign-in).
const COLS = {
  email:      { label: 'Email',         get: u => (u.email || '').toLowerCase(),   align: 'left' },
  name:       { label: 'Name',          get: u => (u.name || '').toLowerCase(),    align: 'left' },
  role:       { label: 'Role',          get: u => u.is_platform_admin ? 1 : 0,     align: 'left' },
  practices:  { label: 'Practices',     get: u => Number(u.membership_count || 0), align: 'right' },
  created:    { label: 'Created',       get: u => new Date(u.created_at).getTime(), align: 'left' },
  last:       { label: 'Last sign-in',  get: u => u.last_sign_in_at ? new Date(u.last_sign_in_at).getTime() : null, align: 'left' },
};

export default function UserListTable({ users, search = '' }) {
  const [filter, setFilter] = useState('all');
  const [sortKey, setSortKey] = useState('created');
  const [sortDir, setSortDir] = useState('desc');

  // ─── Stats — computed once from the full unfiltered list ─────────────
  const stats = useMemo(() => {
    const total = users.length;
    let active = 0, never = 0, admins = 0, orphans = 0, unconfirmed = 0, suspended = 0;
    for (const u of users) {
      if (isActive30d(u)) active++;
      if (!u.last_sign_in_at) never++;
      if (u.is_platform_admin) admins++;
      if (isOrphan(u)) orphans++;
      if (!u.email_confirmed_at) unconfirmed++;
      if (u.is_suspended) suspended++;
    }
    return { total, active, never, admins, orphans, unconfirmed, suspended };
  }, [users]);

  // ─── Apply filter then sort ──────────────────────────────────────────
  const visible = useMemo(() => {
    const filt = FILTERS.find(f => f.id === filter)?.test || (() => true);
    const filtered = users.filter(filt);
    const col = COLS[sortKey];
    if (!col) return filtered;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const va = col.get(a);
      const vb = col.get(b);
      // Nulls always last regardless of direction
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return 0;
    });
  }, [users, filter, sortKey, sortDir]);

  const toggleSort = (key) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('desc'); }
  };

  const filterLabel = FILTERS.find(f => f.id === filter)?.label || 'All';

  return (
    <>
      <Stats min={140}>
        <StatTile label="Users" value={stats.total} sub={search ? 'Matching the search' : null} />
        <StatTile label="Active in 30 days" value={stats.active} tone="ok" />
        <StatTile label="Never signed in" value={stats.never} />
        <StatTile label="Email unconfirmed" value={stats.unconfirmed} tone={stats.unconfirmed ? 'tight' : null} />
        <StatTile label="Platform admins" value={stats.admins} tone="over" />
        <StatTile label="Suspended" value={stats.suspended} tone={stats.suspended ? 'tight' : null} />
        <StatTile label="No practice" value={stats.orphans} tone={stats.orphans ? 'tight' : null} />
      </Stats>

      <Card
        title={search ? `Users matching “${search}”` : 'All users'}
        sub={visible.length === users.length ? plural(users.length, 'user') : `${visible.length} of ${plural(users.length, 'user')}`}
        pad={false}
      >
        <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--sl-line)' }}>
          <div role="group" aria-label="Show" className="sl-seg">
            {FILTERS.map(f => (
              <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} style={{ padding: '0 12px', fontSize: 13 }}>
                {f.label}
              </button>
            ))}
          </div>
          {filter === 'orphans' && (
            <p className="sl-d" style={{ fontSize: 13, margin: '8px 0 0', lineHeight: 1.45 }}>
              People who belong to no practice and are not platform admins: they signed up but never joined or set up a practice, or were removed from every one.
            </p>
          )}
        </div>

        {visible.length === 0 ? (
          <p className="sl-d" role="status" style={{ padding: '28px 20px', margin: 0, textAlign: 'center' }}>
            {users.length === 0
              ? (search ? `No user matches “${search}”. Check the spelling, or clear the search.` : 'There are no users yet.')
              : `No users under “${filterLabel}”.`}
          </p>
        ) : (
          <TableScroll label="Users">
            <table className="sl-table" style={{ minWidth: 820 }}>
              <thead>
                <tr>
                  <SortableTh col="email"     label="Email"        sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
                  <SortableTh col="name"      label="Name"         sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
                  <SortableTh col="role"      label="Status"       sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
                  <SortableTh col="practices" label="Practices"    sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} align="right" />
                  <SortableTh col="created"   label="Created"      sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
                  <SortableTh col="last"      label="Last sign-in" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map(u => (
                  <UserRow key={u.id} user={u} />
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Card>
    </>
  );
}

function UserRow({ user: u }) {
  const orphan = isOrphan(u);
  const suspended = !!u.is_suspended;
  return (
    <tr>
      <th scope="row" style={{ color: 'var(--g-text-max)', fontWeight: 500 }}>
        <span style={{ overflowWrap: 'anywhere' }}>{u.email}</span>
        {!u.email_confirmed_at && <span className="sl-chip sl-chip-tight" style={{ marginLeft: 8 }}>Unconfirmed</span>}
      </th>
      <td className="sl-d">{u.name || <NotSet>None</NotSet>}</td>
      <td>
        {/* Suspended takes precedence: it is the stronger signal. */}
        {suspended ? (
          <span className="sl-chip sl-chip-short">Suspended</span>
        ) : u.is_platform_admin ? (
          <span className="sl-chip sl-chip-over">Platform admin</span>
        ) : orphan ? (
          <span className="sl-chip sl-chip-tight" title="Belongs to no practice">No practice</span>
        ) : (
          <span className="sl-d">Member</span>
        )}
      </td>
      <td style={{ textAlign: 'right' }}>{u.membership_count}</td>
      <td className="sl-d" style={{ whiteSpace: 'nowrap' }}>{fmtDate(u.created_at)}</td>
      <td className="sl-d" style={{ whiteSpace: 'nowrap' }}>{u.last_sign_in_at ? fmtDate(u.last_sign_in_at) : 'Never'}</td>
      <td style={{ textAlign: 'right', paddingRight: 0 }}>
        <Link href={`/v4/admin/users/${u.id}`} className="sl-btn sl-btn-sm" aria-label={`Open ${u.email}`}>Open</Link>
      </td>
    </tr>
  );
}

// A column heading that sorts. The control is a real button, so it works
// from the keyboard, and the heading says which way it is sorted.
function SortableTh({ col, label, sortKey, sortDir, onClick, align }) {
  const active = sortKey === col;
  return (
    <th scope="col" aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined} style={{ textAlign: align || 'left' }}>
      <button
        type="button"
        onClick={() => onClick(col)}
        title={active ? `Sorted ${sortDir === 'asc' ? 'ascending' : 'descending'}. Press to reverse.` : `Sort by ${label.toLowerCase()}`}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44, padding: 0, whiteSpace: 'nowrap', background: 'none', border: 0, cursor: 'pointer',
          font: 'inherit', letterSpacing: 'inherit', textTransform: 'inherit',
          color: active ? 'var(--g-text-max)' : 'var(--g-text-mid)', fontWeight: active ? 700 : 500,
        }}
      >
        {label}
        <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" style={{ opacity: active ? 1 : 0.35, transform: active && sortDir === 'asc' ? 'rotate(180deg)' : undefined }}>
          <path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </th>
  );
}
