// SPDX-License-Identifier: MIT
// Copyright 2026 Pier Carlo Cadoppi
//
// The plugin: one watcher over the alerts file, one call per new alert into the
// Push plugin, one status row for the tenant, and nothing else. It does not read
// the ntfy topic, does not open a socket to ntfy, and never composes a push
// itself — the base plugin owns the crypto, the bound and the padding.
import { watch } from "node:fs";
import { dirname } from "node:path";
import { ALERTS_PATH, CHANGED, DEBOUNCE_MS, MAX_FILE_BYTES, POLL_MS, READER_STATE, WEB_PUSH_PLUGIN } from "./shared.ts";
import { readBoundedFile } from "./alerts.ts";
import { createNotifier } from "./notifier.ts";

/** The reader unit's own answer: written into a RuntimeDirectory that exists
 * only while the unit runs, so its absence is the unit being down rather than a
 * guess about an ntfy connection. Silence is never green. */
export function readReaderState(path: string = READER_STATE): { running: boolean; startedAt: string | null } {
  const file = readBoundedFile(path, 4096);
  if (!file.ok) return { running: false, startedAt: null };
  try {
    const doc = JSON.parse(file.text);
    const startedAt = typeof doc?.started_at === "string" && !Number.isNaN(Date.parse(doc.started_at)) ? new Date(doc.started_at).toISOString() : null;
    return { running: true, startedAt };
  } catch {
    return { running: false, startedAt: null };
  }
}

export interface NtfyPushService {
  ready: Promise<void>;
  refresh(options: { enabled: boolean }): Promise<{ pushed: number; first: boolean }>;
}

export function createNtfyPush(
  bb: any,
  options: { now?: () => Date; intervalMs?: number; watch?: boolean } = {},
): NtfyPushService {
  const clock = options.now ?? (() => new Date());
  let alertsPath = ALERTS_PATH;
  let panel = "/plugins/pc-notify/alerts";
  let started = false;

  const settings = bb.settings.define({
    enabled: {
      type: "boolean",
      label: "Push my piercloud's alerts to my phone",
      description: "Off, the alerts still appear in bb; nothing leaves the slice.",
      default: true,
    },
    panel: {
      type: "string",
      label: "The screen a tap opens",
      description: "A route inside bb. The alert list is /plugins/pc-notify/alerts.",
      default: panel,
    },
    alerts: {
      type: "string",
      label: "The alerts file",
      description: "Where this piercloud's reader writes them. Leave it alone unless you run your own.",
      default: alertsPath,
    },
  });

  const notifier = createNotifier({
    read: () => readBoundedFile(alertsPath, MAX_FILE_BYTES),
    kv: bb.storage.kv,
    panel: () => panel,
    clock,
    call: async (input: unknown) => {
      // The dependency is a CALL, not a copy: the base plugin owns the service
      // worker, the VAPID pair, the bound and the padding.
      if (bb?.sdk?.plugins?.callRpc === undefined) {
        throw new Error("this bb does not let a plugin call another plugin, so alerts cannot be pushed");
      }
      return bb.sdk.plugins.callRpc({ pluginId: WEB_PUSH_PLUGIN, method: "push.send", input: input ?? {} });
    },
  });

  async function enabled(): Promise<boolean> {
    const values = (await settings.get()) as { enabled?: boolean; panel?: string; alerts?: string };
    if (typeof values.panel === "string" && values.panel.startsWith("/")) panel = values.panel;
    if (typeof values.alerts === "string" && values.alerts !== "") alertsPath = values.alerts;
    return values.enabled !== false;
  }

  async function pass(): Promise<{ pushed: number; first: boolean }> {
    const on = await enabled();
    const answer = await notifier.refresh({ enabled: on });
    if (answer.pushed > 0 || answer.first) {
      try {
        if (typeof bb?.realtime?.publish === "function") bb.realtime.publish(CHANGED, { pushed: answer.pushed });
      } catch {
        // a realtime publish that throws changes nothing about the push
      }
    }
    return answer;
  }

  let timer: any = null;
  let watcher: any = null;
  let debounce: any = null;

  const ready = (async () => {
    await enabled();
    await pass();
    if (options.watch === false) return;
    started = true;
    try {
      // The writer rotates the file, so the DIRECTORY is what is watched: a
      // rename inside it is a change a watch on the old inode misses.
      watcher = watch(dirname(alertsPath), { persistent: true }, () => {
        if (debounce !== null) return;
        debounce = setTimeout(() => {
          debounce = null;
          void pass();
        }, DEBOUNCE_MS);
      });
      watcher.on("error", () => {
        try {
          watcher?.close();
        } catch {
          // already closed
        }
        watcher = null;
      });
    } catch {
      watcher = null;
    }
    timer = setInterval(() => void pass(), options.intervalMs ?? POLL_MS);
    if (typeof timer.unref === "function") timer.unref();
  })();

  if (typeof bb?.onDispose === "function") {
    bb.onDispose(() => {
      started = false;
      if (watcher !== null) {
        try {
          watcher.close();
        } catch {
          // already closed
        }
        watcher = null;
      }
      if (timer !== null) clearInterval(timer);
      if (debounce !== null) clearTimeout(debounce);
    });
  }
  void started;

  bb.rpc.register(
    {
      "ntfypush.status": { input: record, output: answer },
      "ntfypush.refresh": { input: record, output: answer },
    },
    {
      "ntfypush.status": async () => {
        await ready;
        const current = notifier.status();
        return { ...current, ok: current.ok !== false, enabled: await enabled(), reader: readReaderState() };
      },
      "ntfypush.refresh": async () => {
        const passed = await pass();
        const current = notifier.status();
        return { ...current, ok: true, pushed: passed.pushed };
      },
    },
  );

  return { ready, refresh: pass };
}

export default function plugin(bb: any): void {
  createNtfyPush(bb);
}

// --- the rpc contract (Standard Schema v1, hand-rolled: no runtime deps) ----

function objectSchema(check: (value: unknown) => string | null) {
  return {
    "~standard": {
      version: 1 as const,
      vendor: "pc-tenant",
      validate(value: unknown) {
        const problem = check(value);
        if (problem !== null) return { issues: [{ message: problem }] };
        return { value };
      },
    },
  };
}

const record = objectSchema((value) =>
  value === undefined || value === null || (typeof value === "object" && value !== null) ? null : "this call takes an object",
);

const answer = objectSchema((value) => {
  if (typeof value !== "object" || value === null) return "expected an object";
  if (typeof (value as { ok?: unknown }).ok !== "boolean") return "ok must be a boolean";
  return null;
});
