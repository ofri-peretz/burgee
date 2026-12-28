/**
 * A plugin's hook threw. Everywhere but `onError` that is the run's own failure. `onError` is told
 * about a failure the caller is still waiting to hear: its own must not replace that one, nor stop
 * the next plugin from closing what it opened, so it is a process warning instead.
 */
export function hookFailed(stage: string, plugin: string, error: unknown): void {
  if (stage !== 'onError') throw error;
  process.emitWarning(`plugin "${plugin}" failed in onError: ${error instanceof Error ? error.message : String(error)}`);
}
