export default function SignInPage() {
  return (
    <main className="mx-auto max-w-md px-6 py-16">
      <h1 className="text-2xl font-semibold">Sign in</h1>
      <p className="mt-2 text-[var(--text-secondary)]">
        Local demo accounts. Password for all: <code>password123</code>
      </p>
      <form action="/api/v1/auth/sign-in" method="post" className="mt-6 grid gap-3">
        <label className="grid gap-1">
          Email
          <input
            name="email"
            defaultValue="alice@local.test"
            className="rounded-control border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"
          />
        </label>
        <label className="grid gap-1">
          Password
          <input
            name="password"
            type="password"
            defaultValue="password123"
            className="rounded-control border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"
          />
        </label>
        <button className="rounded-control bg-[var(--accent-primary)] px-4 py-2 text-white">Continue</button>
      </form>
      <ul className="mt-6 space-y-1 text-sm text-[var(--text-muted)]">
        <li>alice@local.test — builder</li>
        <li>bob@local.test — Neon Colony maintainer</li>
        <li>founder@local.test — Project Aster owner</li>
        <li>sponsor@local.test — jam sponsor</li>
        <li>moderator@local.test — platform admin</li>
      </ul>
    </main>
  );
}
