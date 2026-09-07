import { Suspense } from 'react';
import { HomeHistoryRecovery } from '../components/tanduna/HomeHistoryRecovery';
import type { Metadata } from 'next';
import './globals.css';
import { FocusScroll } from '../components/tanduna/FocusScroll';
import { FeedbackButton } from '../components/tanduna/FeedbackButton';

export const metadata: Metadata = {
  title: process.env.NEXT_PUBLIC_APP_NAME ?? 'Tanduna',
  description: 'Crowdfunding for open source, paid in work. Back a project with your coding agent and vote on what comes next.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <FocusScroll />
        <Suspense fallback={null}><HomeHistoryRecovery /></Suspense>
        {children}
        {/* Server-side gate: the control ships only when the feedback API is verified live. Normal flow, after content. */}
        {process.env.FEEDBACK_MODE === 'live' ? (
          <div className="td-wrap">
            <FeedbackButton />
          </div>
        ) : null}
      </body>
    </html>
  );
}
