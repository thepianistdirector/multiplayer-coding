import type { ReactNode } from 'react';

/** Only channel navigation opens a thread over a retained conversation. */
export default function ChannelLayout({
  children,
  thread,
}: {
  children: ReactNode;
  thread: ReactNode;
}) {
  return (
    <>
      {children}
      {thread}
    </>
  );
}
