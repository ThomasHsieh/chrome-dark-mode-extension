# NOTICE

This project bundles third-party code. This file records what was bundled and
what was changed, as required for redistribution.

## Dark Reader

- **Source**: https://github.com/darkreader/darkreader
- **Version**: 4.9.128 (standalone UMD build, `darkreader.js`)
- **License**: MIT — full text in [`vendor/LICENSE-darkreader`](vendor/LICENSE-darkreader)
- **Copyright**: Dark Reader Ltd.

### Files

| File | Status |
| --- | --- |
| `vendor/darkreader.js` | **Modified** — see below |
| `vendor/darkreader-proxy.js` | **Derived** — generated from the above by `tools/prepare-vendor.mjs` |

### Modification

One block was removed from `createStaticStyleOverrides()` in
`vendor/darkreader.js`. Upstream, it stringifies the internal `injectProxy`
function into an inline `<script>` and inserts it into the page:

```js
const proxyScript = createOrUpdateScript("darkreader--proxy");
proxyScript.append(`(${injectProxy})(...)`);
document.head.insertBefore(proxyScript, rootVarsStyle.nextSibling);
proxyScript.remove();
```

**Why it was removed.** That inline `<script>` is blocked by the Content
Security Policy of many sites (Google properties, GitHub, Notion). When blocked,
Dark Reader cannot observe stylesheet changes made programmatically through
`adoptedStyleSheets` / `insertRule`, so those pages render dark briefly and then
revert to light — and every page load records a CSP violation.

**What replaces it.** `tools/prepare-vendor.mjs` extracts the same `injectProxy`
function verbatim into `vendor/darkreader-proxy.js`, which this extension injects
via `chrome.scripting.executeScript({ world: 'MAIN' })`. That path is not subject
to the page's CSP. The `document.dispatchEvent(new CustomEvent("__darkreader__cleanUp"))`
call immediately preceding the removed block is deliberately preserved — it is
the signal this extension uses to know when to inject.

The removed block is replaced by a comment marking the edit, so the modification
is visible when reading the vendored file. Re-run `node tools/prepare-vendor.mjs`
after upgrading Dark Reader; it is idempotent and fails loudly if upstream's
structure has changed.

No other part of Dark Reader was altered.
