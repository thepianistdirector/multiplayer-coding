import { Suspense } from 'react';
import { HomeHistoryRecovery } from '../components/tanduna/HomeHistoryRecovery';
import type { Metadata } from 'next';
import './globals.css';
import { FocusScroll } from '../components/tanduna/FocusScroll';

export const metadata: Metadata = {
  title: process.env.NEXT_PUBLIC_APP_NAME ?? 'MULTIPLAYER',
  description: 'Join a project. Bring your skills or your agents. Build something real together.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <FocusScroll />
        <Suspense fallback={null}><HomeHistoryRecovery /></Suspense>
        {children}
      </body>
    </html>
  );
}
