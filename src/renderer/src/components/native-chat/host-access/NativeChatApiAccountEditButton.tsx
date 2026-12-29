import { NativeChatActionButton } from '../composer/controls/NativeChatActionButton'
import { openApiAccountSettings } from './native-chat-sign-in-notice'
import { useTranslate } from '../../../i18n/use-translate'
import { readApiProviderRefusalCode } from '#shared/agent-accounts/api-provider-account'
import type { AgentSessionFailureFact } from '#shared/agent-session/failures/agent-session-failure'

/** On a row saying the chat's API account lost its key or configuration, the way to fix it. */
export function NativeChatApiAccountEditButton({
  failure,
  agentName
}: {
  failure: AgentSessionFailureFact | undefined
  agentName: string | undefined
}): React.JSX.Element | null {
  const t = useTranslate()
  // The host's launch failure carries no code, only the refusal's words as its detail.
  if (readApiProviderRefusalCode(failure?.detail?.text ?? '') !== 'account-broken') {
    return null
  }
  return (
    <NativeChatActionButton primary onClick={() => openApiAccountSettings(agentName)}>
      {t('accounts.apiProvider.editAction', 'Edit API account…')}
    </NativeChatActionButton>
  )
}
