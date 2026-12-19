// SPDX-License-Identifier: MIT
// Copyright 2026 Pier Carlo Cadoppi
//
// The pure half of the settings row: no react, no SDK, so the suite can hold the
// one thing this file exists to get right — a tenant can always tell "quiet" from
// "broken".
export const NTFY_PUSH_COPY = {
  title: "Alerts on your phone",
  description: "The alerts your piercloud raises about your names, pushed to the devices that asked for them. Push is turned on in the Push plugin's own settings; this row only says whether it is working.",
  loading: "Checking\u2026",
  off: "Phone alerts are off. The alerts still appear in bb.",
  noPush: "The Push plugin is not installed, so nothing can wake your phone. Install it to get alerts on a lock screen.",
  readerDown: "The alerts reader on your piercloud is not running, so there is nothing to push.",
  ready: (sent: number, when: string | null) =>
    sent === 0
      ? "Ready. No alert has needed a push yet."
      : "Working. " + sent + (sent === 1 ? " push sent" : " pushes sent") + (when === null ? "." : ", the last one " + when + "."),
  lastError: "The last push failed: ",
  unchanged: "Error: ",
};

/** What the row says, from the plugin's own status. One function, so the whole
 * honesty of the card is in one place a reviewer can read. */
export function statusLine(status: any): string {
  if (status === null || status === undefined) return NTFY_PUSH_COPY.loading;
  if (status.ok === false && typeof status.lastError === "string" && status.lastError !== "") {
    return NTFY_PUSH_COPY.lastError + status.lastError;
  }
  if (status.enabled === false) return NTFY_PUSH_COPY.off;
  const reader = status.reader ?? {};
  const sent = typeof status.sent === "number" ? status.sent : 0;
  const when = typeof status.lastSentAt === "string" ? status.lastSentAt.slice(0, 16).replace("T", " ") + " UTC" : null;
  const line = NTFY_PUSH_COPY.ready(sent, when);
  if (typeof status.lastError === "string" && status.lastError !== "") return line + " " + NTFY_PUSH_COPY.lastError + status.lastError;
  if (reader.running === false) return NTFY_PUSH_COPY.readerDown;
  return line;
}

