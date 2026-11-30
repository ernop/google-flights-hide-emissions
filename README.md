# Google Flights Hide Emissions

Tiny Chrome/Firefox extension that removes CO2 and emissions mentions from Google Flights.

## What it does

- Hides the `Emissions` filter chip (without leaving a gap) and the `Emissions` section in `All filters`.
- Hides the `Emissions` sort option in the sort menu.
- Hides the CO2/emissions column in search results and on the `Selected flights` booking/checkout page so the remaining columns use the full row width.
- Hides `Emissions estimate` and `Contrail warming potential` in expanded flight details.
- Matches `/travel/flights` (with or without a trailing slash or query string) and updates dynamically across SPA navigation.

## Load locally in Chrome

1. Open `chrome://extensions`
2. Enable `Developer mode`
3. Click `Load unpacked`
4. Select this folder

## Load locally in Firefox

1. Open `about:debugging#/runtime/this-firefox`
2. Click `Load Temporary Add-on...`
3. Select `manifest.json` in this folder

## Verify & Release on Linux (Firefox)

```bash
npm install
npm run lint
npm run verify:live
npm run release:firefox
```

`npm run release:firefox` signs the extension unlisted on AMO using `amo-credentials.local` and opens the signed `.xpi` in Firefox so Firefox's install prompt adds it to the running profile with host permissions enabled.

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
