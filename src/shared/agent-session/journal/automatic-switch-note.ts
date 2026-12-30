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

// Hosts write a stable sentence. Each client localizes the divider.
const ONWARD_MOVED = /^(.+) isn't signed in\. Switched to (.+)\.$/

function readMove(text: string): AutomaticSwitchMove | null {
  const billed = text.endsWith(BILLED_SUFFIX) ? { billedByProvider: true as const } : {}
  const move = billed.billedByProvider ? text.slice(0, -BILLED_SUFFIX.length) : text
  if (move.startsWith(MOVED_TO_PREFIX) && move.endsWith('.')) {
    return { to: move.slice(MOVED_TO_PREFIX.length, -1), ...billed }
  }
  const onward = ONWARD_MOVED.exec(move)
  return onward ? { from: onward[1], to: onward[2], ...billed } : null
}

/** An automatic-switch note can explain a move or why this chat stayed put. */
export function readAutomaticSwitchNote(itemId: string | undefined, text: string) {
  if (!itemId?.startsWith('orca:')) {
    return null
  }
  const identity = parseAgentJournalItemKey(itemId)
  if (
    identity?.provider !== 'orca' ||
    !identity.clientMessageId.startsWith(AUTOMATIC_SWITCH_NOTE_PREFIX)
  ) {
    return null
  }
  // An onward hop follows a whole turn key. A Codex ordinal is part of the key itself.
  const named = identity.clientMessageId.slice(AUTOMATIC_SWITCH_NOTE_PREFIX.length)
  const base = named.replace(/:[1-9]\d*$/, '')
  const onward = named !== base && parseAgentJournalItemKey(base) !== null
  return { turnItemId: onward ? base : named, onward, move: readMove(text) }
}

export function readAutomaticSwitchMove(
  itemId: string | undefined,
  text: string
): AutomaticSwitchMove | null {
  return readAutomaticSwitchNote(itemId, text)?.move ?? null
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
    const note = readAutomaticSwitchNote(item.itemId, item.body.text)
    if (note) {
      return note.move?.to === label
    }
  }
  return false
}
