/** Subcommands that start no session of this terminal's own: `claude --help` of 2.1.358. */
export const NON_SESSION_SUBCOMMANDS: ReadonlySet<string> = new Set([
  'accept-program',
  'auth',
  'auto-mode',
  'daemon',
  'doctor',
  'gateway',
  'install',
  'kill',
  'logs',
  'mcp',
  'plugin',
  'plugins',
  'purge',
  'rc',
  'remote-control',
  'respawn',
  'rm',
  'setup-token',
  'stop',
  'ultrareview',
  'update',
  'upgrade'
])

/** The rest open a session view, but take no `--settings`. */
export const CLAUDE_UNROUTED_SUBCOMMANDS: readonly string[] = [
  'attach',
  'import',
  ...NON_SESSION_SUBCOMMANDS
]

/**
 * Where launch settings may go. Claude knows some subcommands only as its first argument, and
 * takes any other word there for a prompt, so nothing is ever put before a bare first word.
 */
export function claudeSettingsPosition(first: unknown): 0 | 1 | null {
  if (typeof first !== 'string' || first === '' || first.startsWith('-')) {
    return 0
  }
  return CLAUDE_UNROUTED_SUBCOMMANDS.includes(first) ? null : 1
}
