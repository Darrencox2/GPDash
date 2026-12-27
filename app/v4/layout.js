// Layout for all /v4/* pages: sign in, the practice list, platform admin,
// practice settings. The ground and ink are the theme tokens, so these
// pages follow the reader's saved theme exactly as the dashboard does (the
// root layout sets data-theme before first paint).

// `absolute` so the root layout's "%s · GPDash" template is not applied to
// the bare name; pages that set their own title still get the template.
export const metadata = {
  title: { absolute: 'GPDash' },
};

export default function V4Layout({ children }) {
  return (
    <div className="min-h-screen" style={{ color: 'var(--g-text-hi)', background: 'var(--app-bg)' }}>
      {children}
    </div>
  );
}
