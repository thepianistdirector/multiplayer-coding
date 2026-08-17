export async function GET() {
  return Response.json({
    ok: true,
    name: process.env.NEXT_PUBLIC_APP_NAME ?? 'MULTIPLAYER',
    autoMerge: false,
    autoDeploy: false,
  });
}
