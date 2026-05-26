# Manual Testing Checklist

Features that require manual verification in the Desktop App.

---

## Cmd+click URL to open in browser

**What:** URLs in log output are underlined. `Cmd+click` opens them in the system browser.

**Steps:**
1. Start a service whose output contains `http://` or `https://` URLs (e.g. a dev server printing its local address).
2. Verify the URL appears with a dotted underline in the log.
3. Hover over it — underline should become solid.
4. `Cmd+click` the URL — system browser should open to that URL.
5. Plain click (no Cmd) — nothing should happen.
