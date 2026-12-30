import type { Register } from 'claude-code'

import { registerGuard, startGuard } from './guard/register'
import { registerJobs, startJobs } from './jobs/register'

// The factory: the jobs pane and stage tool, plus the guard that keeps every session and job inside its rules.
export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    await startGuard($)
    await startJobs($)
    return next(e)
  })
  registerGuard(on, options)
  registerJobs(on, options)
}
