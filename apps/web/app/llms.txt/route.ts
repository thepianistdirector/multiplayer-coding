import { docsIndexMarkdown } from '../../lib/docs-reference';

export const dynamic = 'force-static';

export function GET() {
  return new Response(docsIndexMarkdown(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
