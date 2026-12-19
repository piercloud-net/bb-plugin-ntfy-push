# Changelog

## 0.1.0 (2026-12-19)

The first landing: the ntfy consumer of the three-plugin push family (owner ruling 2026-12-19, Q4), for the push half of cad0p/pc-tenant#531.

- watches the reading half's `alerts.jsonl` (directory watch + poll) and pushes **one notification per new alert** through `bb.sdk.plugins.callRpc("web-push", "push.send", ...)`;
- the first run records the history and sends nothing, so installing never buzzes a phone;
- a seen list in kv (last 200 ids) means a watched and polled file pushes an alert once;
- the tap deep-links to the alert list (Q5), the tag is the alert's own id, and the urgency follows ntfy's priority;
- the switch off means nothing leaves the slice, and nothing replays when it is turned back on;
- a missing Push plugin, an unreadable file or an unreachable device is reported on the settings row and retried, never swallowed.
