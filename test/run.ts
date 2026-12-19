// SPDX-License-Identifier: MIT
// Copyright 2026 Pier Carlo Cadoppi
//
// Red-first, and the assertions are the ways this goes wrong on a slice: buzzing
// a phone with a week of history the moment it is installed, pushing one alert
// twice because a file is watched and polled at the same time, swallowing the
// error when the Push plugin is not installed, and replaying everything the day
// the tenant turns the switch back on.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createNtfyPush, readReaderState } from "../src/server.ts";
import { createNotifier } from "../src/notifier.ts";
import { ALERTS_PANEL, SEEN_KEY } from "../src/shared.ts";
import { pushForAlert, readAlerts, urgencyOf } from "../src/alerts.ts";
import { fakeBb } from "./fakes.ts";
import { statusLine } from "../src/browser.ts";

const row = (id: string, over: Record<string, unknown> = {}) => JSON.stringify({
  id,
  title: "piercloud: a certificate you did not ask for",
  body: "Open your piercloud home, Certificates for your names, to see the evidence.",
  priority: "urgent",
  tags: ["warning"],
  time: "2026-12-19T17:00:00Z",
  ...over,
});

const file = (rows: string[]) => ({ ok: true as const, text: rows.join("\n") + "\n" });

/** A notifier over a mutable "file" and a kv, with the push plugin a stub that
 * records what it was asked to send. */
function harness(initial: { rows?: string[]; absent?: boolean } = {}, answers: any[] = []) {
  const fake = fakeBb();
  const state = { rows: initial.rows ?? [], absent: initial.absent ?? false, sends: [] as any[] };
  const notifier = createNotifier({
    read: () => (state.absent ? { ok: false as const, reason: "absent" } : file(state.rows)),
    kv: fake.bb.storage.kv,
    panel: () => ALERTS_PANEL,
    clock: () => new Date("2026-12-19T18:00:00Z"),
    call: async (input: unknown) => {
      state.sends.push(input);
      const next = answers.shift();
      return next === undefined ? { ok: true, sent: 1, gone: 0, failed: [], devices: 1 } : next;
    },
  });
  return { fake, state, notifier };
}

test("installing is not a reason to buzz: the history is recorded, not pushed", async () => {
  const { state, notifier } = harness({ rows: [row("a"), row("b"), row("c")] });
  const first = await notifier.refresh({ enabled: true });
  assert.deepEqual(first, { pushed: 0, first: true });
  assert.equal(state.sends.length, 0, "a week of findings must not light up a phone on install");
  const again = await notifier.refresh({ enabled: true });
  assert.deepEqual(again, { pushed: 0, first: false }, "and the second pass agrees");
});

test("one new alert is one push, with the slice's own words and the panel to open", async () => {
  const { state, notifier } = harness({ rows: [row("a")] });
  await notifier.refresh({ enabled: true });
  state.rows.push(row("b"));
  const answer = await notifier.refresh({ enabled: true });
  assert.equal(answer.pushed, 1);
  assert.equal(state.sends.length, 1);
  const sent = state.sends[0];
  assert.equal(sent.title, "piercloud: a certificate you did not ask for");
  assert.equal(sent.body, "Open your piercloud home, Certificates for your names, to see the evidence.");
  assert.equal(sent.url, ALERTS_PANEL);
  assert.equal(sent.tag, "alert-b");
  assert.equal(sent.urgency, "high");
});

test("a watched and polled file does not push the same alert twice", async () => {
  const { state, notifier } = harness({ rows: [row("a")] });
  await notifier.refresh({ enabled: true });
  state.rows.push(row("b"));
  await notifier.refresh({ enabled: true });
  await notifier.refresh({ enabled: true });
  await notifier.refresh({ enabled: true });
  assert.equal(state.sends.length, 1);
});

test("two new alerts are two pushes, in the file's own order", async () => {
  const { state, notifier } = harness({ rows: [row("a")] });
  await notifier.refresh({ enabled: true });
  state.rows.push(row("b", { title: "piercloud: the repair door opened" }), row("c", { title: "piercloud: an account may still get a name" }));
  const answer = await notifier.refresh({ enabled: true });
  assert.equal(answer.pushed, 2);
  assert.deepEqual(state.sends.map((sent) => sent.tag), ["alert-b", "alert-c"]);
});

test("ntfy's priority word becomes the urgency the phone understands", () => {
  assert.equal(urgencyOf("urgent"), "high");
  assert.equal(urgencyOf("high"), "high");
  assert.equal(urgencyOf("normal"), "normal");
  assert.equal(urgencyOf("low"), "low");
  assert.equal(urgencyOf("quiet"), "low");
  assert.equal(urgencyOf("nonsense"), "normal");
});

test("a row that is not an alert is skipped, not pushed as junk", () => {
  const rows = readAlerts([row("a"), "", "{not json", JSON.stringify({ title: "no id" }), row("b")].join("\n"));
  assert.deepEqual(rows.map((r) => r.id), ["a", "b"]);
  const mapped = pushForAlert(rows[0]);
  assert.equal(mapped.title, "piercloud: a certificate you did not ask for");
});

test("an alert with no title or body still says something a person can act on", () => {
  const mapped = pushForAlert({ id: "x", title: "", body: "", band: "normal", tags: [], at: null });
  assert.equal(mapped.title, "Your piercloud has an alert");
  assert.equal(mapped.body, "Open your piercloud to see it.");
});

test("a push that fails is kept, reported, and retried — never swallowed", async () => {
  const { state, notifier } = harness({ rows: [row("a")] }, [{ ok: true, sent: 0, gone: 0, failed: [{ endpoint: "https://x", status: 503, error: "busy" }], devices: 1 }]);
  await notifier.refresh({ enabled: true });
  state.rows.push(row("b"));
  const first = await notifier.refresh({ enabled: true });
  assert.equal(first.pushed, 1, "the row was handed to the Push plugin");
  assert.match(String(notifier.status().lastError), /could not be reached/);
  const retried = await notifier.refresh({ enabled: true });
  assert.equal(retried.pushed, 0, "a delivered row is not pushed again");
});

test("the Push plugin missing is a loud failure, and the alert is not lost", async () => {
  const { fake, state, notifier } = harness({ rows: [row("a")] });
  await notifier.refresh({ enabled: true });
  state.rows.push(row("b"));
  const broken = createNotifier({
    read: () => file(state.rows),
    kv: fake.bb.storage.kv,
    panel: () => ALERTS_PANEL,
    clock: () => new Date("2026-12-19T18:00:00Z"),
    call: async () => {
      throw new Error("no such plugin: web-push");
    },
  });
  const answer = await broken.refresh({ enabled: true });
  assert.equal(answer.pushed, 0);
  assert.match(String(broken.status().lastError), /no such plugin: web-push/);
  const held = await fake.bb.storage.kv.get(SEEN_KEY);
  assert.deepEqual((held as any).ids, ["a"], "the failed row is NOT marked seen, so it is retried");
});

test("the switch off means nothing leaves the slice, and nothing replays later", async () => {
  const { state, notifier } = harness({ rows: [row("a")] });
  await notifier.refresh({ enabled: true });
  state.rows.push(row("b"));
  const off = await notifier.refresh({ enabled: false });
  assert.equal(off.pushed, 0);
  assert.equal(state.sends.length, 0);
  const onAgain = await notifier.refresh({ enabled: true });
  assert.equal(onAgain.pushed, 0, "an alert raised while the switch was off is not news later");
});

test("no alerts file is a state, not a crash: the row says the reader is not there", async () => {
  const { notifier } = harness({ absent: true });
  const answer = await notifier.refresh({ enabled: true });
  assert.equal(answer.pushed, 0);
  assert.equal(notifier.status().reading, "absent");
});

test("the reader unit's own state is read, never guessed", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntfy-push-"));
  const statePath = join(dir, "state.json");
  assert.deepEqual(readReaderState(statePath), { running: false, startedAt: null });
  writeFileSync(statePath, JSON.stringify({ started_at: "2026-12-19T17:00:00Z" }));
  assert.deepEqual(readReaderState(statePath), { running: true, startedAt: "2026-12-19T17:00:00.000Z" });
  writeFileSync(statePath, "not json");
  assert.deepEqual(readReaderState(statePath), { running: false, startedAt: null });
});

test("the plugin wires the watcher and answers a status that names the reader", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ntfy-push-"));
  const alertsPath = join(dir, "alerts.jsonl");
  writeFileSync(alertsPath, row("a") + "\n");
  const fake = fakeBb({ alerts: alertsPath });
  fake.rpc.set("push.send", async () => ({ ok: true, sent: 1, gone: 0, failed: [], devices: 1 }));
  const service = createNtfyPush(fake.bb, { watch: false });
  await service.ready;
  assert.equal(fake.rpcCalls.length, 0, "the first pass only records history");
  writeFileSync(alertsPath, row("a") + "\n" + row("b") + "\n");
  const pass = await service.refresh({ enabled: true });
  assert.equal(pass.pushed, 1);
  assert.equal(fake.rpcCalls.length, 1);
  assert.deepEqual(fake.rpcCalls[0], {
    pluginId: "web-push",
    method: "push.send",
    input: { title: "piercloud: a certificate you did not ask for", body: "Open your piercloud home, Certificates for your names, to see the evidence.", url: ALERTS_PANEL, tag: "alert-b", urgency: "high" },
  });
  const status = await fake.rpc.get("ntfypush.status")();
  assert.equal(status.ok, true);
  assert.equal(status.sent, 1);
  assert.equal(typeof status.reader.running, "boolean");
});


test("the status row cannot mistake quiet for broken", () => {
  assert.match(statusLine(null), /Checking/);
  assert.match(statusLine({ ok: true, enabled: true, sent: 0, reader: { running: true }, lastError: null }), /No alert has needed a push yet/);
  assert.match(statusLine({ ok: true, enabled: true, sent: 3, lastSentAt: "2026-12-19T18:00:00.000Z", reader: { running: true }, lastError: null }), /3 pushes sent/);
  assert.match(statusLine({ ok: true, enabled: false, sent: 0 }), /Phone alerts are off/);
  assert.match(statusLine({ ok: true, enabled: true, sent: 0, reader: { running: false } }), /reader on your piercloud is not running/);
  assert.match(statusLine({ ok: false, lastError: "no such plugin: web-push" }), /no such plugin: web-push/);
  assert.match(statusLine({ ok: true, enabled: true, sent: 1, reader: { running: true }, lastError: "one device could not be reached" }), /one device could not be reached/);
});

test("this plugin names no topic, no credential and no ntfy socket", async () => {
  const sources = ["../src/server.ts", "../src/notifier.ts", "../src/alerts.ts", "../src/shared.ts"];
  const { readFileSync } = await import("node:fs");
  for (const source of sources) {
    const text = readFileSync(new URL(source, import.meta.url), "utf8");
    assert.ok(!text.includes("/etc/pc-tenant/ntfy-topic"), source + " must not name the topic file");
    assert.ok(!text.includes("ntfy-subscribe.json"), source + " must not name the subscribe document");
    assert.ok(!/2586/.test(text), source + " must not name the ntfy port");
  }
});
