// SPDX-License-Identifier: MIT
// Copyright 2026 Pier Carlo Cadoppi
//
// Which alerts are NEW, and what happens to each one. Three rules, each of them
// a way this could go wrong on a real slice:
//
//  1. INSTALLING IS NOT A REASON TO BUZZ. The first run records the alerts that
//     already exist and sends nothing: a phone that lights up with a week of old
//     findings the moment the plugin loads teaches the tenant to ignore it.
//  2. ONE ALERT IS ONE PUSH, and an alert already pushed is not pushed again —
//     the file is appended to, polled and watched, so the same line is seen many
//     times.
//  3. A FAILED PUSH IS NOT SWALLOWED. The row stays unseen, the error is kept,
//     and the next refresh tries again: no silent fallback (2026-11-22).
import { MAX_SEEN, SEEN_KEY } from "./shared.ts";
import { pushForAlert, readAlerts, type AlertRow } from "./alerts.ts";

export interface SeenState {
  ids: string[];
}

export interface NotifierDeps {
  read: () => { ok: true; text: string } | { ok: false; reason: string };
  /** bb.sdk.plugins.callRpc({ pluginId: "web-push", method: "push.send", ... }) */
  call: (input: unknown) => Promise<any>;
  kv: {
    get<T>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
  };
  panel: () => string;
  clock: () => Date;
}

export interface NotifierStatus {
  ok: boolean;
  alerts: number;
  seen: number;
  sent: number;
  lastSentAt: string | null;
  lastError: string | null;
  reading: string | null;
}

export function createNotifier(deps: NotifierDeps) {
  let sent = 0;
  let lastSentAt: string | null = null;
  let lastError: string | null = null;
  let reading: string | null = null;
  let alerts = 0;
  let busy = false;

  async function seen(): Promise<SeenState | undefined> {
    const row = await deps.kv.get<SeenState>(SEEN_KEY);
    if (row === null || typeof row !== "object" || !Array.isArray(row.ids)) return undefined;
    return { ids: row.ids.filter((id) => typeof id === "string") };
  }

  /** Send the rows that are not in `known`, oldest first, and answer the ids
   * that made it. */
  async function deliver(rows: AlertRow[], known: Set<string>): Promise<string[]> {
    const pushed: string[] = [];
    for (const row of rows) {
      if (known.has(row.id)) continue;
      const answer = await deps.call(pushForAlert(row, deps.panel()));
      if (answer?.ok !== true) {
        lastError = "the Push plugin answered without an ok: " + JSON.stringify(answer ?? null).slice(0, 200);
        break;
      }
      const failed = Array.isArray(answer.failed) ? answer.failed.length : 0;
      if (failed > 0) {
        lastError = failed === 1 ? "one device could not be reached" : failed + " devices could not be reached";
      } else {
        lastError = null;
      }
      sent += typeof answer.sent === "number" ? answer.sent : 0;
      lastSentAt = deps.clock().toISOString();
      pushed.push(row.id);
      known.add(row.id);
    }
    return pushed;
  }

  return {
    /** One pass over the file. `enabled` is the tenant's switch: when it is off
     * the alerts are still recorded as seen, so turning it back on does not
     * replay a week of findings. */
    async refresh(options: { enabled: boolean }): Promise<{ pushed: number; first: boolean }> {
      if (busy) return { pushed: 0, first: false };
      busy = true;
      try {
        const file = deps.read();
        if (!file.ok) {
          reading = file.reason;
          alerts = 0;
          if (file.reason !== "absent") lastError = "the alerts file cannot be read (" + file.reason + ")";
          return { pushed: 0, first: false };
        }
        reading = null;
        const rows = readAlerts(file.text);
        alerts = rows.length;
        const state = await seen();
        if (state === undefined) {
          // Install is not news: remember what is already there.
          const ids = rows.map((row) => row.id).slice(-MAX_SEEN);
          await deps.kv.set(SEEN_KEY, { ids });
          return { pushed: 0, first: true };
        }
        const known = new Set(state.ids);
        if (!options.enabled) {
          const ids = [...state.ids, ...rows.map((row) => row.id)].slice(-MAX_SEEN);
          await deps.kv.set(SEEN_KEY, { ids });
          return { pushed: 0, first: false };
        }
        const pushed = await deliver(rows, known);
        if (pushed.length > 0) {
          const ids = [...state.ids, ...pushed].slice(-MAX_SEEN);
          await deps.kv.set(SEEN_KEY, { ids });
        }
        return { pushed: pushed.length, first: false };
      } catch (error) {
        lastError = error instanceof Error ? error.message : "the notifier failed";
        return { pushed: 0, first: false };
      } finally {
        busy = false;
      }
    },
    status(): NotifierStatus {
      return { ok: lastError === null, alerts, seen: 0, sent, lastSentAt, lastError, reading };
    },
  };
}
