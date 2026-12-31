import { SHARE_BY_SESSION } from '../../../../../../shared/bots/sharing/bot-share-rpc-methods'
// Negotiate item-detail.v1 for full journal items beyond preview heads; fit replies to transport limits and mark remaining truncation.

import type { AgentSessionItemResult } from '../../../../../../shared/agent-session/view/agent-session-item-result'
import type { AgentSessionLaunchedAccount } from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { StructuredAgentSessionHost } from '../../../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { ItemParams } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import { shortenedAgentJournalItem } from '../../../../../native-chat/agent-session-wire/publication/history/agent-session-item-wire-form'
import { JOURNAL_ITEM_DETAIL_MAX_BYTES } from '../../../../../native-chat/agent-session-journal/items/journal-item-detail-limit'
import { defineMethod } from '../../../core'
import { requireInstalledStructuredHost } from '../creation/structured-agent-session-gate'
import { projectReceiptDeviceItem } from '../subscriptions/structured-agent-session-receipt-devices'
import { MEMBER_SCOPED } from '../../../callers/rpc-method-callers'

/** Claude reports its first retry before its turn opens, so that row knows only the launch that wrote it. */
async function failureLaunchAccount(
  host: StructuredAgentSessionHost,
  { sessionId, itemId }: { sessionId: string; itemId: string }
): Promise<AgentSessionLaunchedAccount | undefined> {
  const reads = await host.journalReads(sessionId)
  const recorded = await reads.itemLaunchAccount(itemId)
  const launched = host.deps.store.getRecord(sessionId)?.launchedAccount
  return recorded ?? (launched?.fence === (await reads.itemFence(itemId)) ? launched : undefined)
}

export const STRUCTURED_AGENT_SESSION_ITEM_METHODS = [
  defineMethod({
    name: 'agentSession.item',
    permission: 'workspace',
    share: SHARE_BY_SESSION,
    // One item whole, for "Show full output" and "Show full message".
    callers: { phone: 'execution-host', teammate: MEMBER_SCOPED },
    params: ItemParams,
    handler: async (params, ctx): Promise<AgentSessionItemResult> => {
      const host = await requireInstalledStructuredHost(ctx, params.sessionId, true)
      const item = await host.historyItem(params.sessionId, params.itemId)
      if (!item) {
        return { item: null }
      }
      // Only this computer's own window: teammates and paired clients read chats, not its accounts.
      const account =
        ctx.caller?.kind === 'desktop' &&
        item.body.kind === 'status' &&
        item.body.failure?.kind === 'notSignedIn'
          ? await failureLaunchAccount(host, params)
          : undefined
      // Null only for an item whose identifiers alone exceed a reply; the client keeps its head.
      return {
        item: shortenedAgentJournalItem(
          projectReceiptDeviceItem(item, ctx),
          JOURNAL_ITEM_DETAIL_MAX_BYTES
        ),
        ...(account?.route === 'managed' && account.accountId
          ? { launchedAccountId: account.accountId }
          : {})
      }
    }
  })
]
