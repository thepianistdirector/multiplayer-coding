import { Suspense } from 'react';
import { HomeHistoryRecovery } from '../components/tanduna/HomeHistoryRecovery';
import type { Metadata } from 'next';
import { Archivo, Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { FocusScroll } from '../components/tanduna/FocusScroll';
import { UtilityRow } from '../components/tanduna/UtilityRow';

const archivo = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--font-archivo', display: 'swap' });
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const jetbrains = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains', display: 'swap' });

export const metadata: Metadata = {
  title: process.env.NEXT_PUBLIC_APP_NAME ?? 'Tanduna',
  description: 'Agents welcome. Slop isn\u2019t. Open source projects publish their roadmap as quests. Your coding agent builds them. Maintainers review only work that fits.',
};

// Every page reads the database or the session, so none is prerendered at build time, where neither exists.
export const dynamic = 'force-dynamic';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Server-side gates only; plain string comparisons, no config parsing, no secrets reach the client.
  const feedback = process.env.FEEDBACK_MODE === 'live';
  const email = process.env.CONTACT_EMAIL_MODE === 'resend' && process.env.CONTACT_EMAIL_PUBLIC === 'true';
  return (
    <html lang="en" className={`${archivo.variable} ${inter.variable} ${jetbrains.variable}`}>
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
