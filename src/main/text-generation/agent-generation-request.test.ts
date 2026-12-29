import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeClaudeApiProviderHome } from '../providers/accounts/api-provider/claude-api-provider-home'
import { writeCodexApiProviderHome } from '../providers/accounts/api-provider/codex-api-provider-home'
import { spawnSourceControlAgent } from './execution/source-control-agent-launch'
import { runGenerationRequest } from './agent-generation-request'
import type { CommitMessageGenerationTarget } from './source-control-text-generation-types'

describe('runGenerationRequest on a pre-dontAsk Claude CLI under an enterprise MCP config', () => {
  function enterpriseOldClaude() {
    const calls: string[][] = []
    const target: CommitMessageGenerationTarget = {
      kind: 'remote',
      cwd: '/repo',
      missingBinaryLocation: 'remote host',
      execute: async (plan) => {
        calls.push(plan.args)
        const refusal = plan.args.includes('--strict-mcp-config')
          ? 'You cannot use --strict-mcp-config when an enterprise MCP config is present'
          : plan.args.includes('dontAsk')
            ? "error: option '--permission-mode <mode>' argument 'dontAsk' is invalid."
            : null
        return refusal
          ? { stdout: '', stderr: refusal, exitCode: 1, timedOut: false }
          : { stdout: 'Cleaned.', stderr: '', exitCode: 0, timedOut: false }
      }
    }
    return { calls, target }
  }

  it('stops tool-free dictation cleanup with a coded failure instead of loading MCP tools', async () => {
    const cli = enterpriseOldClaude()
    const result = await runGenerationRequest({
      params: { agentId: 'claude', model: 'haiku' },
      prompt: 'Clean this up.',
      target: cli.target,
      operation: 'dictation-cleanup',
      spawnAgent: () => {
        throw new Error('remote targets never spawn locally')
      }
    })
    expect(result).toMatchObject({ success: false, errorCode: 'claudeCliCannotRunToolFree' })
    expect(cli.calls).toHaveLength(2)
  })
})

describe.skipIf(process.platform === 'win32')('runGenerationRequest on an API account', () => {
  const account = {
    id: 'a',
    email: 'Relay',
    apiProvider: { baseUrl: 'https://relay.example/v1', model: 'relay-model', keyRevision: 'r' }
  }

  async function argumentsOf(
    agentId: 'claude' | 'codex',
    params: { model: string; usesOrcaDefaultModel?: true }
  ): Promise<string[]> {
    const root = mkdtempSync(join(tmpdir(), 'orca-api-text-'))
    try {
      const home = join(root, 'home')
      mkdirSync(home)
      const binary = join(root, agentId)
      const log = join(root, 'log')
      writeFileSync(
        binary,
        `#!/bin/sh\ncase "$*" in *'mcp list'*) echo '[]'; exit ;; esac\nfor arg in "$@"; do\n  case "$arg" in */system-prompt.txt) cat "$arg" ;; *) printf '%s' "$arg" ;; esac\n  echo\ndone > '${log}'\necho done\n`
      )
      chmodSync(binary, 0o755)
      const write = agentId === 'claude' ? writeClaudeApiProviderHome : writeCodexApiProviderHome
      await write(home, account)
      await runGenerationRequest({
        params: { agentId, ...params },
        prompt: 'Predict.',
        ...(agentId === 'claude' ? { systemPrompt: 'Be brief.' } : {}),
        target: {
          kind: 'local',
          cwd: root,
          env: {
            PATH: `${root}:/usr/bin:/bin`,
            HOME: root,
            [agentId === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME']: home
          }
        },
        operation: 'prompt-suggestion',
        spawnAgent: spawnSourceControlAgent
      })
      return readFileSync(log, 'utf8').split('\n')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }
  const after = (args: string[], flag: string): string | undefined => args[args.indexOf(flag) + 1]

  // With the routing in the wrong argument, the conversation moved on to another account.
  it('keeps the system prompt file beside its flag when routing is added', async () => {
    const args = await argumentsOf('claude', { model: 'haiku' })
    expect(after(args, '--settings')).toContain('https://relay.example/v1')
    expect(after(args, '--system-prompt-file')).toBe('Be brief.')
  })

  it("replaces only Orca's default Codex model with the account's", async () => {
    const byDefault = { model: 'gpt-5.6-terra', usesOrcaDefaultModel: true } as const
    expect(after(await argumentsOf('codex', byDefault), '--model')).toBe('relay-model')
    expect(after(await argumentsOf('codex', { model: 'picked' }), '--model')).toBe('picked')
  })
})
