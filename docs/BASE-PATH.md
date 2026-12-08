# PUBLIC_BASE_PATH

The app serves from `/` locally but from `sre.gep.com/<app-name>` once
deployed. `PUBLIC_BASE_PATH` is what makes both work from one build config.

## Usage

Local development — nothing to set:

```bash
npm run dev
```

Deployment build — set the path the app will be served under:

```bash
PUBLIC_BASE_PATH=rfp-accelerator npm run build
```

The value is just the path segment; leading and trailing slashes are
normalised, so `rfp-accelerator`, `/rfp-accelerator` and `/rfp-accelerator/`
all behave the same.

## Where it is wired

Three places have to agree, or the app half-works in ways that are annoying to
diagnose:

| File | What it sets | Breaks without it |
|---|---|---|
| `vite.config.js` | Vite `base` | JS and CSS 404 — blank page |
| `src/main.jsx` | Router `basename` | Assets load, every route renders the fallback |
| `src/services/spnAPI.js` | `API_BASE` | UI loads, API calls 404 |

Client code reads `import.meta.env.BASE_URL` rather than `process.env`, because
only the former exists in the browser. Vite guarantees it ends in `/`, so
`` `${import.meta.env.BASE_URL}api` `` is safe to concatenate.

## Verifying a change

```bash
PUBLIC_BASE_PATH=rfp-accelerator npm run build
PUBLIC_BASE_PATH=rfp-accelerator npm run preview
```

Then confirm:

- `/rfp-accelerator/` loads the dashboard
- `/rfp-accelerator/deal/d-1/triage` loads directly (not just via in-app nav)
- Sidebar links keep the prefix
- No 404s for `/assets/...` in the network tab

## Server note

The dev API server is mounted at `/api` and is unaware of the base path — the
deployment's ingress routes `<base>/api` to it. If API calls 404 after a
deploy, check the ingress rule before suspecting the app.
