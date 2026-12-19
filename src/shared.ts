// SPDX-License-Identifier: MIT
// Copyright 2026 Pier Carlo Cadoppi
//
// The consumer half of the three-plugin push family (owner ruling 2026-12-19,
// Q4): this plugin watches the alerts the slice already publishes and hands each
// one to bb.sdk.plugins.callRpc("web-push", "push.send", ...). It holds no
// crypto, no subscription, no service worker and NO TOPIC — the reading half's
// reader unit is still the only thing that ever sees the topic.

export const PLUGIN_ID = "ntfy-push";

/** The base plugin this one depends on. Its plugin id is load-bearing. */
export const WEB_PUSH_PLUGIN = "web-push";

/** The reading half's file, 0644, one JSON row per line. */
export const ALERTS_PATH = "/var/lib/pc-ntfy-reader/alerts.jsonl";

/** The reader unit's own runtime state: present only while it runs. */
export const READER_STATE = "/run/pc-ntfy-reader/state.json";

/** Where the alert list lives inside bb — the deep link a tap lands on (Q5). */
export const ALERTS_PANEL = "/plugins/pc-notify/alerts";

/** The realtime event the settings row refreshes on. */
export const CHANGED = "ntfypush.changed";

/** How many alert ids are remembered. 200 is days of alerts for a real slice,
 * and the kv value stays a few kilobytes. */
export const MAX_SEEN = 200;

export const POLL_MS = 30000;
export const DEBOUNCE_MS = 250;
export const MAX_FILE_BYTES = 4 * 1024 * 1024;

/** The ids we have already pushed, and what happened last. */
export const SEEN_KEY = "seen";
