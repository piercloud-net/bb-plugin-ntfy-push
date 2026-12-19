# Alerts on your phone (piercloud) — the ntfy consumer of the push family

The **ntfy** consumer of the three-plugin family the owner named on 2026-12-19 (Q4). It watches the alerts your piercloud already publishes, and hands each new one to the **Push** plugin (`bb-plugin-web-push`), which owns the service worker, the per-slice VAPID pair, the subscription store and the encryption.

**It carries no crypto, no subscription, no service worker — and no topic.** The reading half's reader unit is still the only process on the slice that ever sees the ntfy topic; this plugin only sees the alerts file it writes.

## What it does

- watches `/var/lib/pc-ntfy-reader/alerts.jsonl` (a directory watch for the writer's rotation, plus a 30-second poll);
- pushes **one notification per alert**, with the slice's own title and body, tagged `alert-<id>` so a repeat replaces rather than stacks;
- deep-links the tap to `/plugins/pc-notify/alerts`, the alert list (Q5);
- maps ntfy's priority to the push's urgency: urgent/high → `high`, low/quiet → `low`, everything else `normal`.

## Three rules it exists to keep

1. **Installing is not a reason to buzz.** The first run records the alerts that already exist and sends nothing. A phone that lights up with a week of old findings the moment a plugin loads teaches the tenant to ignore it.
2. **One alert is one push.** The file is both watched and polled, so the same line is seen many times; it is pushed once.
3. **A failure is loud and the alert is kept.** If the Push plugin is missing or a device could not be reached, the row stays unseen, the error is reported on the settings row, and the next pass tries again. There is no silent fallback (2026-11-22).

## Settings

| setting | default | what it does |
| --- | --- | --- |
| Push my piercloud's alerts to my phone | on | off, nothing leaves the slice — and nothing replays when it goes back on |
| The screen a tap opens | `/plugins/pc-notify/alerts` | a route inside bb, never a URL |
| The alerts file | `/var/lib/pc-ntfy-reader/alerts.jsonl` | leave it alone unless you run your own reader |

The row also says whether the reader on the slice is running, how many pushes have gone out and when the last one did — a tenant must be able to tell "quiet" from "broken".

## Where it sits

```text
ntfy (slice, 127.0.0.1)  →  pc-ntfy-reader (holds the topic)  →  alerts.jsonl
                                                                    ↓
                                                        bb-plugin-ntfy-push (this one)
                                                                    ↓  bb.sdk.plugins.callRpc
                                                        bb-plugin-web-push   →  the push service  →  the phone
```

## Development

```sh
npm run check   # tsc --noEmit, strict
npm test        # the suite, red-first: history on install, no double push, loud failure, no replay
```

MIT.
