// SPDX-License-Identifier: MIT
// Copyright 2026 Pier Carlo Cadoppi
//
// Reading the alerts file and composing ONE push for ONE alert. Two rules: a row
// is data, never markup, and the notification's words are the slice's own words
// — this plugin invents nothing and truncates nothing itself (the base plugin
// bounds the text to 256 bytes on its way out, once, in one place).
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { ALERTS_PANEL } from "./shared.ts";

export interface AlertRow {
  id: string;
  title: string;
  body: string;
  band: string;
  tags: string[];
  at: string | null;
}

export interface PushForAlert {
  title: string;
  body: string;
  url: string;
  tag: string;
  urgency: "high" | "normal" | "low";
}

/** A file read the way the rest of this tree reads one: O_NOFOLLOW, a regular
 * file, bounded before a byte is parsed. Absent is a fact, not an error. */
export function readBoundedFile(path: string, maxBytes: number): { ok: true; text: string } | { ok: false; reason: string } {
  let descriptor: number | undefined;
  try {
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(descriptor);
    if (!stat.isFile()) return { ok: false, reason: "not a regular file" };
    const size = Math.min(stat.size, maxBytes);
    const buffer = Buffer.alloc(size === 0 ? 1 : size);
    const read = readSync(descriptor, buffer, 0, buffer.length, 0);
    return { ok: true, text: buffer.subarray(0, read).toString("utf8") };
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    return { ok: false, reason: code === "ENOENT" ? "absent" : "unreadable" };
  } finally {
    if (descriptor !== undefined) {
      try {
        closeSync(descriptor);
      } catch {
        // the read is done
      }
    }
  }
}

const BANDS = ["urgent", "high", "normal", "low", "quiet"];

/** One line of the alerts file, or null when it is not one. */
export function alertRow(line: string): AlertRow | null {
  let doc: any;
  try {
    doc = JSON.parse(line);
  } catch {
    return null;
  }
  if (doc === null || typeof doc !== "object") return null;
  const id = typeof doc.id === "string" && doc.id !== "" ? doc.id : "";
  if (id === "") return null;
  const at = typeof doc.time === "string" && !Number.isNaN(Date.parse(doc.time)) ? new Date(doc.time).toISOString() : null;
  return {
    id,
    title: typeof doc.title === "string" ? doc.title : "",
    body: typeof doc.body === "string" ? doc.body : "",
    band: BANDS.includes(doc.priority) ? doc.priority : "normal",
    tags: Array.isArray(doc.tags) ? doc.tags.filter((tag: unknown) => typeof tag === "string").slice(0, 8) : [],
    at,
  };
}

/** Every row of the log, oldest first: the file is appended to, so its order is
 * the alerts' own order. */
export function readAlerts(text: string): AlertRow[] {
  const rows: AlertRow[] = [];
  for (const line of text.split("\n")) {
    if (line === "") continue;
    const row = alertRow(line);
    if (row !== null) rows.push(row);
  }
  return rows;
}

/** ntfy's priority word to RFC 8030's urgency. A quiet alert is not a lock-screen
 * event; an urgent one may wake the device. */
export function urgencyOf(band: string): "high" | "normal" | "low" {
  if (band === "urgent" || band === "high") return "high";
  if (band === "low" || band === "quiet") return "low";
  return "normal";
}

/** ONE alert as ONE push: the slice's own words, the panel it opens, and a tag
 * that is the alert's own id so a repeat replaces rather than stacks. */
export function pushForAlert(row: AlertRow, panel: string = ALERTS_PANEL): PushForAlert {
  const title = row.title.trim() === "" ? "Your piercloud has an alert" : row.title.trim();
  const body = row.body.trim() === "" ? "Open your piercloud to see it." : row.body.trim();
  return { title, body, url: panel, tag: "alert-" + row.id, urgency: urgencyOf(row.band) };
}
