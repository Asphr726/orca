/** Marks an API provider account's home, for readers that know only the folder. Holds no key. */
export const API_PROVIDER_ACCOUNT_FILE = 'orca-api-provider.json'
/**
 * Only the account's routing keys. A project's settings outrank the home's settings.json, and
 * Claude runs `apiKeyHelper` before it applies them, so each launch passes this through `--settings`.
 */
export const CLAUDE_API_PROVIDER_SETTINGS_FILE = 'orca-api-provider-settings.json'
/** User settings merged with the routing keys, by content; kept off the command line. */
export const CLAUDE_API_PROVIDER_MERGED_DIR = 'orca-api-provider-launch'
