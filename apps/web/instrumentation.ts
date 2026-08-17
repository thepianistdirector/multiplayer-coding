export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'edge') {
    return;
  }

  const { assertProductionConfig, loadConfig } = await import('@multiplayer/config');
  assertProductionConfig(loadConfig(), process.env);
}
