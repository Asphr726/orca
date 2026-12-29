// Shared wording and identity for Orca's automatic-switch journal notes so main and renderer stay in sync.

import { parseAgentJournalItemKey } from './agent-session-journal-item-key'
import type { AgentJournalRenderItem } from './agent-session-journal-types'

const AUTOMATIC_SWITCH_NOTE_PREFIX = 'automatic-switch:'
const MOVED_TO_PREFIX = 'Moved to '
const BILLED_SUFFIX = ' Usage is now billed by the provider.'

export function automaticSwitchNoteClientMessageId(turnItemId: string): string {
  return `${AUTOMATIC_SWITCH_NOTE_PREFIX}${turnItemId}`
}

export function automaticSwitchMovedToSentence(accountLabel: string): string {
  return `${MOVED_TO_PREFIX}${accountLabel}.`
}

/** Adds that the account moved to is paid per use; `readAutomaticSwitchMove` reads it back. */
export const withProviderBillingNote = (text: string, billed: boolean | undefined): string =>
  billed ? `${text}${BILLED_SUFFIX}` : text

export type AutomaticSwitchMove = { from?: string; to: string; billedByProvider?: true }

// English only: hosts translate onward notes before writing them, so translated ones do not match.
const ONWARD_MOVED = /^(.+) isn't signed in\. Switched to (.+)\.$/

/** The move an Orca automatic-switch note reports; its notes on why a chat stayed are not moves. */
export function readAutomaticSwitchMove(
  itemId: string | undefined,
  text: string
): AutomaticSwitchMove | null {
  const identity = itemId === undefined ? null : parseAgentJournalItemKey(itemId)
  if (
    identity?.provider !== 'orca' ||
    !identity.clientMessageId.startsWith(AUTOMATIC_SWITCH_NOTE_PREFIX)
  ) {
    return null
  }
  const billed = text.endsWith(BILLED_SUFFIX) ? { billedByProvider: true as const } : {}
  const move = billed.billedByProvider ? text.slice(0, -BILLED_SUFFIX.length) : text
  if (move.startsWith(MOVED_TO_PREFIX) && move.endsWith('.')) {
    return { to: move.slice(MOVED_TO_PREFIX.length, -1), ...billed }
  }
  const onward = ONWARD_MOVED.exec(move)
  return onward ? { from: onward[1], to: onward[2], ...billed } : null
}

/** Turn item IDs whose usage-limit failure was folded into a "Moved to <account>." note. */
export function automaticSwitchMovedTurnItemIds(
  items: readonly AgentJournalRenderItem[]
): ReadonlySet<string> {
  const moved = new Set<string>()
  for (const item of items) {
    if (item.body.kind !== 'status' || !item.body.text.startsWith(MOVED_TO_PREFIX)) {
      continue
    }
    const identity = parseAgentJournalItemKey(item.itemId)
    if (
      identity?.provider === 'orca' &&
      identity.clientMessageId.startsWith(AUTOMATIC_SWITCH_NOTE_PREFIX)
    ) {
      moved.add(identity.clientMessageId.slice(AUTOMATIC_SWITCH_NOTE_PREFIX.length))
    }
  }
  return moved
}

/** True when this chat's latest Orca automatic-switch note moved it to `accountLabel`. */
export function didLatestAutomaticSwitchMoveTo(
  items: readonly AgentJournalRenderItem[] | undefined,
  accountLabel: string | undefined
): boolean {
  const label = accountLabel?.trim()
  if (!label || !items?.length) {
    return false
  }
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]
    if (item.body.kind !== 'status') {
      continue
    }
    const identity = parseAgentJournalItemKey(item.itemId)
    if (
      identity?.provider === 'orca' &&
      identity.clientMessageId.startsWith(AUTOMATIC_SWITCH_NOTE_PREFIX)
    ) {
      return readAutomaticSwitchMove(item.itemId, item.body.text)?.to === label
    }
  }
  return false
}
