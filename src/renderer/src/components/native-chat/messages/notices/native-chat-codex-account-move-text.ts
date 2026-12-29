import type { Translate } from '@/i18n/use-translate'
import type { AgentSessionFailureFact } from '#shared/agent-session/failures/agent-session-failure'

/** The host gives this refusal no code, only the words its detail starts with. */
const HOST_REFUSAL_START = 'Codex could not continue this chat on the selected account'

/** Why a Codex chat could not move to the selected account; null for any other failure. */
export function nativeChatCodexAccountMoveText(
  failure: AgentSessionFailureFact | undefined,
  t: Translate
): string | null {
  return failure?.detail?.text.startsWith(HOST_REFUSAL_START)
    ? t(
        'components.native-chat.codexAccountMove.refused',
        "Codex couldn't continue this chat on the selected account, so nothing was sent. Select the account it ran on before to continue it."
      )
    : null
}
