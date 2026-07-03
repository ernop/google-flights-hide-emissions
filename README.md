# Google Flights Hide Emissions

Tiny Chrome/Firefox extension that removes CO2 and emissions mentions from Google Flights.

## What it does

- Hides the `Emissions` filter chip.
- Hides result sub-sections that mention `CO2`, `CO₂`, `CO2e`, or `emissions`.
- Re-runs automatically as Google Flights updates the page dynamically.

## Load locally in Chrome

1. Open `chrome://extensions`
2. Enable `Developer mode`
3. Click `Load unpacked`
4. Select `browser/google-flights-hide-emissions`

## Load locally in Firefox

1. Open `about:debugging#/runtime/this-firefox`
2. Click `Load Temporary Add-on...`
3. Select `browser/google-flights-hide-emissions/manifest.json`

## Notes

- This first pass uses text matching plus container heuristics, because Google Flights uses dynamic markup.
- If Google changes the layout, we can tighten the selectors after you test it on your page.

## Firefox Public Submission

This folder now includes:

- `amo-metadata.json` for the first listed AMO submission
- `build-and-submit-listed.ps1` to submit a public Firefox version with `web-ext`

Setup:

1. Install `web-ext`: `npm install -g web-ext`
2. Create `amo-credentials.local` in this folder:

```text
AMO_JWT_ISSUER=YOUR_AMO_JWT_ISSUER
AMO_JWT_SECRET=YOUR_AMO_JWT_SECRET
```

Submit the first public version:

```powershell
.\build-and-submit-listed.ps1
```

Or bump the version and submit:

```powershell
.\build-and-submit-listed.ps1 -BumpVersion patch
```

After submission, finish any remaining listing details in your AMO dashboard.

## Chrome Web Store

### Account setup

Chrome Web Store publishing needs:

1. A Chrome Web Store developer account
2. The one-time registration fee paid in the developer dashboard
3. A verified contact email
4. Two-step verification enabled on the Google account used for publishing

Useful links:

- Developer dashboard: `https://chrome.google.com/webstore/devconsole`
- Account setup docs: `https://developer.chrome.com/docs/webstore/set-up-account`
- Registration docs: `https://developer.chrome.com/docs/webstore/register`
- Publishing/API docs: `https://developer.chrome.com/docs/webstore/using_webstore_api`

### First manual upload

1. Run:

```powershell
.\build-chrome-package.ps1
```

2. Open the Chrome Web Store developer dashboard
3. Create a new item
4. Upload the zip created in `dist/`
5. Fill out the store listing, privacy, and distribution sections
6. Set visibility to public when you are ready

### Notes

- The Chrome zip is built from this same extension folder.
- The first Chrome submission is easiest to do manually in the dashboard.
- API-based Chrome publishing can be added later if you want automated updates.
