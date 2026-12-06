import { Suspense } from 'react';
import { HomeHistoryRecovery } from '../components/tanduna/HomeHistoryRecovery';
import type { Metadata } from 'next';
import './globals.css';
import { FocusScroll } from '../components/tanduna/FocusScroll';
import { UtilityRow } from '../components/tanduna/UtilityRow';

export const metadata: Metadata = {
  title: process.env.NEXT_PUBLIC_APP_NAME ?? 'Tanduna',
  description: 'Crowdfunding for open source, paid in work. Back a project with your coding agent and vote on what comes next.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Server-side gates only; plain string comparisons, no config parsing, no secrets reach the client.
  const feedback = process.env.FEEDBACK_MODE === 'live';
  const email = process.env.CONTACT_EMAIL_MODE === 'resend' && process.env.CONTACT_EMAIL_PUBLIC === 'true';
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <FocusScroll />
        <Suspense fallback={null}><HomeHistoryRecovery /></Suspense>
        {children}
        {/* Utility row after content: Email link and/or Feedback control, each behind its own gate. Absent by default. */}
        {feedback || email ? (
          <div className="td-wrap">
            <UtilityRow email={email} feedback={feedback} />
          </div>
        ) : null}
      </body>
    </html>
  );
}
