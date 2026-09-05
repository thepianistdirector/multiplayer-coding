import Link from 'next/link';
import { AuthShell } from '../../../components/tanduna/AuthShell';

export default function GitHubConnectionError() {
  return <AuthShell title="Repository connection was not completed" lede="Return to your project and choose Find my repositories to try again. If your Tanduna session ended, sign in first.">
    <div className="td-form-actions mt-7 justify-center">
      <Link href="/app" className="td-btn td-btn-primary">Open workspace</Link>
      <Link href="/auth/sign-in" className="td-btn">Sign in</Link>
      <Link href="/guide/start-a-project" className="td-btn td-btn-ghost">Connection guide</Link>
    </div>
  </AuthShell>;
}
