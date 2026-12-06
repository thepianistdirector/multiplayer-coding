export default function NotFound() {
  return (
    <main className="mx-auto max-w-lg px-6 py-24">
      <h1 className="text-2xl font-semibold">Not found</h1>
      <p className="mt-2 text-[var(--text-secondary)]">This page does not exist.</p>
      <p className="mt-6 flex flex-wrap gap-3">
        <a href="/" className="td-btn td-btn-sm">Home</a>
        <a href="/explore" className="td-btn td-btn-ghost td-btn-sm">Explore</a>
      </p>
    </main>
  );
}
