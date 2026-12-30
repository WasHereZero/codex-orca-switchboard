import type { SwitchboardApi } from '../shared/types'

declare global {
  interface Window { switchboard: SwitchboardApi }
}

export {}
