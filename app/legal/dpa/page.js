// /legal/dpa: renders the DPA template from /docs/legal/dpa-template.md.

import DocShell, { loadAndRender } from '../_lib/DocShell';

export const metadata = {
  title: 'Data processing agreement',
  description: 'GPDash UK GDPR Article 28 data processing agreement template.',
  robots: { index: false, follow: false },
};

const doc = loadAndRender('dpa-template.md');

export default function DpaPage() {
  return <DocShell title="Data processing agreement" doc={doc} breadcrumb="Data processing agreement" />;
}
