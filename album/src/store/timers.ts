export type SyncBackendId = "disk" | "localHelper" | "github";

/**
 * Encapsulates all background timers and throttle timestamps used by the album
 * store so tests and multi-tab sync handlers can cancel or reset them cleanly.
 */
export class StoreTimerController {
  private autoSyncTimers: Record<
    SyncBackendId,
    ReturnType<typeof setTimeout> | null
  > = {
    disk: null,
    localHelper: null,
    github: null,
  };

  private autoSkipTimer: ReturnType<typeof setTimeout> | null = null;
  private lastGitHubCheckMs = 0;
  private lastHistoryWriteMs = 0;

  scheduleAutoSync(
    backend: SyncBackendId,
    delayMs: number,
    task: () => void,
  ): void {
    this.clearAutoSync(backend);
    this.autoSyncTimers[backend] = setTimeout(() => {
      this.autoSyncTimers[backend] = null;
      task();
    }, delayMs);
  }

  clearAutoSync(backend?: SyncBackendId): void {
    if (backend) {
      const timer = this.autoSyncTimers[backend];
      if (timer) {
        clearTimeout(timer);
        this.autoSyncTimers[backend] = null;
      }
      return;
    }
    for (const key of ["disk", "localHelper", "github"] as const) {
      const timer = this.autoSyncTimers[key];
      if (timer) {
        clearTimeout(timer);
        this.autoSyncTimers[key] = null;
      }
    }
  }

  scheduleAutoSkip(delayMs: number, task: () => void): void {
    this.clearAutoSkip();
    this.autoSkipTimer = setTimeout(() => {
      this.autoSkipTimer = null;
      task();
    }, delayMs);
  }

  clearAutoSkip(): void {
    if (this.autoSkipTimer) {
      clearTimeout(this.autoSkipTimer);
      this.autoSkipTimer = null;
    }
  }

  shouldWriteHistory(minIntervalMs: number, nowMs = Date.now()): boolean {
    if (nowMs - this.lastHistoryWriteMs < minIntervalMs) {
      return false;
    }
    this.lastHistoryWriteMs = nowMs;
    return true;
  }

  shouldCheckGitHub(minIntervalMs: number, nowMs = Date.now()): boolean {
    if (nowMs - this.lastGitHubCheckMs < minIntervalMs) {
      return false;
    }
    this.lastGitHubCheckMs = nowMs;
    return true;
  }

  resetAll(): void {
    this.clearAutoSync();
    this.clearAutoSkip();
    this.lastGitHubCheckMs = 0;
    this.lastHistoryWriteMs = 0;
  }
}

export const storeTimers = new StoreTimerController();
