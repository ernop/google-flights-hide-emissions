# Google Flights Hide Emissions — Agent Guide

Tiny Manifest V3 Chrome/Firefox content-script extension that hides CO2,
emissions, and contrail-warming UI across Google Flights (search results,
expanded details, filter bar, All Filters modal, Sort menu, and the
Selected flights / booking checkout view).

## Architecture

- [`manifest.json`](manifest.json) — MV3 manifest targeting
  `https://www.google.com/travel/flights*` and `https://google.com/travel/flights*`
  at `document_end`. The wildcard without a trailing slash is required because
  Google Flights often loads at `/travel/flights` or `/travel/flights?q=...` and
  then transitions to `/search` and `/booking` via SPA `history.pushState`.
- [`content.js`](content.js) — injects a CSS rule for
  `[data-hide-flight-emissions] { display: none !important; }` and walks from
  matched text/aria candidates upward only while every sibling inside the parent
  also belongs to emissions (stopping before any flight row, list, menu, or
  unrelated column, and never hiding elements containing flight times,
  durations, stops, prices, or flight-action labels). Reconciles recycled nodes
  and observes DOM/attribute/history updates.

## Verification & Release

```bash
npm run lint
npm run verify:live                    # real headless Firefox against live Google Flights
npm run verify:live -- dist/google-flights-hide-emissions.xpi
```

Release to PC's live Firefox profile:
1. Ensure `./amo-credentials.local` exists (containing `AMO_JWT_ISSUER` and
   `AMO_JWT_SECRET`, gitignored; never mint a new key while another machine has
   a working copy).
2. Bump `"version"` in `manifest.json` and `package.json` (AMO rejects version reuse).
3. Run `npm run release:firefox` (`scripts/release-firefox.sh`), which signs
   unlisted on AMO under `google-flights-hide-emissions@local.extension` and
   opens the signed XPI in Firefox so Firefox's `ADDON_INSTALL` flow installs it
   into the running profile with host permissions granted. Do not copy XPIs
   directly into the profile's `extensions/` folder (sideloaded MV3 add-ons
   start without host permissions).
