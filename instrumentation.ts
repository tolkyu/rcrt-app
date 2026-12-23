export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { parseRuntimeEnv, rejectedCandidateEmailSettings } =
      await import('./lib/env');
    parseRuntimeEnv(process.env, process.env.PERF_BUILD === '1');
    const rejected = rejectedCandidateEmailSettings(process.env);
    if (rejected.length) {
      const { logger } = await import('./server/observability/logger');
      for (const setting of rejected)
        logger.warn({ setting }, 'candidate email setting rejected');
    }
  }
}
