// SPDX-License-Identifier: MIT
// Copyright 2026 Pier Carlo Cadoppi
//
// One settings row, and it is a status row: whether phone alerts are on, whether
// the Push plugin is actually there, whether the reader on this piercloud is
// running, and when the last push went out. A tenant who cannot tell "quiet"
// from "broken" is the failure mode this row exists to prevent.
import { createElement as h, useCallback, useEffect, useState } from "react";
import { definePluginApp, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";

import { NTFY_PUSH_COPY, statusLine } from "./browser.ts";

export { NTFY_PUSH_COPY, statusLine };
export function NtfyPushSettings() {
  const rpc = useRpc();
  const [status, setStatus] = useState(null as any);
  const read = useCallback(() => {
    rpc.call("ntfypush.status").then((answer: any) => setStatus(answer)).catch(() => setStatus({ ok: false, lastError: "the slice did not answer" }));
  }, [rpc]);
  useEffect(() => {
    read();
  }, [read]);
  useRealtime("ntfypush.changed", () => read());
  return h("p", { className: "text-sm", role: status?.ok === false ? "alert" : undefined }, statusLine(status));
}

export default definePluginApp((app: any) => {
  app.settingsSection({
    id: "phone",
    title: NTFY_PUSH_COPY.title,
    description: NTFY_PUSH_COPY.description,
    component: NtfyPushSettings,
  });
});
