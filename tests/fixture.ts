import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface FixtureThread {
  id: string
  state?: string
  provider?: string
  model?: string
  invalidMeta?: boolean
  runtimePid?: number
}

export interface Fixture {
  root: string
  codexHome: string
  configPath: string
  stateDb: string
  orcaDb: string
  env: NodeJS.ProcessEnv
  addThread(options: FixtureThread): void
  cleanup(): void
}

export function createFixture(): Fixture {
  const root = mkdtempSync(join(tmpdir(), 'codex-switchboard-test-'))
  const codexHome = join(root, '.codex')
  mkdirSync(codexHome, { recursive: true })
  const configPath = join(codexHome, 'config.toml')
  const stateDb = join(codexHome, 'state_5.sqlite')
  const orcaDb = join(root, 'orca.db')
  writeFileSync(configPath,
    'model = "gpt-6.3-astra"\n' +
    'model_reasoning_effort = "high"\n' +
    'model_provider = "openai"\n\n' +
    '[model_providers.custom]\n' +
    'name = "custom"\n' +
    'wire_api = "responses"\n' +
    'requires_openai_auth = false\n' +
    'base_url = "https://qcode.invalid/openai"\n' +
    'experimental_bearer_token = "test-token-not-real"\n', 'utf8')
  const state = new DatabaseSync(stateDb)
  state.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, model_provider TEXT, model TEXT, cwd TEXT, rollout_path TEXT, updated_at INTEGER)')
  state.close()
  const orca = new DatabaseSync(orcaDb)
  orca.exec('CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, adopted_native_id TEXT, record_json TEXT)')
  orca.close()
  let sequence = 0
  const fixture: Fixture = {
    root,
    codexHome,
    configPath,
    stateDb,
    orcaDb,
    env: { SWITCHBOARD_CODEX_HOME: codexHome, SWITCHBOARD_ORCA_DB: orcaDb },
    addThread({ id, state: turnState = 'settled', provider = 'openai', model = 'gpt-6.3-astra', invalidMeta = false, runtimePid }) {
      sequence += 1
      const rollout = join(root, `${id}.jsonl`)
      const metaId = invalidMeta ? 'different-thread' : id
      writeFileSync(rollout,
        JSON.stringify({ type: 'session_meta', payload: { id: metaId, model_provider: provider } }) +
        '\n' + JSON.stringify({ type: 'response_item', payload: {} }) + '\n', 'utf8')
      const state = new DatabaseSync(stateDb)
      state.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?, ?)').run(id, provider, model, root, rollout, sequence)
      state.close()
      const orca = new DatabaseSync(orcaDb)
      orca.prepare('INSERT INTO agent_session_records VALUES (?, ?, ?)').run(
        `${id}-session`, id,
        JSON.stringify({ provider: 'codex', conversationName: id, lastTurn: { state: turnState }, lease: runtimePid ? { ownerProcess: { pid: runtimePid } } : undefined }),
      )
      orca.close()
    },
    cleanup() { rmSync(root, { recursive: true, force: true }) },
  }
  return fixture
}
