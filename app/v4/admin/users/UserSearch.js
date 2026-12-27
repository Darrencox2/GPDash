'use client';

// UserSearch — search input on the admin users page. Updates the URL
// with ?q= on submit so the server can re-fetch with the filter.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { inputStyle, labelStyle } from '@/app/_lib/public-ui';

export default function UserSearch({ initialSearch }) {
  const router = useRouter();
  const [value, setValue] = useState(initialSearch || '');

  const submit = (e) => {
    e.preventDefault();
    const q = value.trim();
    router.push(q ? `/v4/admin/users?q=${encodeURIComponent(q)}` : '/v4/admin/users');
  };

  return (
    <form onSubmit={submit} role="search" className="sl-panel" style={{ padding: 14, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
      <div style={{ flex: '1 1 240px', minWidth: 0 }}>
        <label htmlFor="user-search" style={labelStyle}>Search users</label>
        <input
          id="user-search"
          type="search"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Email or name"
          autoComplete="off"
          style={inputStyle}
        />
      </div>
      <button type="submit" className="sl-btn sl-btn-primary">Search</button>
      {initialSearch && (
        <button type="button" onClick={() => { setValue(''); router.push('/v4/admin/users'); }} className="sl-btn">Clear search</button>
      )}
    </form>
  );
}
