import { DomainError, type DomainErrorCode } from '@multiplayer/domain';

/**
 * A planning error that names the argument at fault and, when another call supplies a valid value, that tool.
 * MCP adds both to the error it returns (apps/web/lib/mcp-tools.ts); the web shows only the message.
 */
export function planningError(
  code: DomainErrorCode,
  message: string,
  argument: string,
  nextTool?: string,
  details: Record<string, unknown> = {},
): DomainError {
  return new DomainError(code, message, { ...details, argument, ...(nextTool ? { nextTool } : {}) });
}
