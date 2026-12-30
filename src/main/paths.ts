import { homedir } from 'node:os'
import { join } from 'node:path'

export interface AppPaths {
  codexHome: string
  configPath: string
  stateDb: string
  authPath: string
  orcaDb: string
}

export function defaultOrcaDb(platform: NodeJS.Platform, env: NodeJS.ProcessEnv = process.env): string {
  if (platform === 'win32') {
    return join(env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'orca', 'agent-session-domain.db')
  }
  if (platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'orca', 'agent-session-domain.db')
  }
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'orca', 'agent-session-domain.db')
}

export function resolvePaths(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): AppPaths {
  const codexHome = env.SWITCHBOARD_CODEX_HOME || join(homedir(), '.codex')
  return {
    codexHome,
    configPath: join(codexHome, 'config.toml'),
    stateDb: join(codexHome, 'state_5.sqlite'),
    authPath: join(codexHome, 'auth.json'),
    orcaDb: env.SWITCHBOARD_ORCA_DB || defaultOrcaDb(platform, env),
  }
}
