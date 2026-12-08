# SPN / Managed Identity setup

How the app authenticates to Azure OpenAI. **No secrets are stored in this
repo, in `.env.local`, or in GitHub.**

## How auth works

`DefaultAzureCredential` resolves a different identity depending on where the
process runs, so the same code works in both places:

| Running | Identity used | Needs |
|---|---|---|
| In Azure | User-assigned managed identity `f743a8a7-7aef-4d67-89c9-42d6ca2a4e9d` | MI attached to the host resource |
| Local dev | Your own AAD account via `az login` | Your account granted the same roles |

Azure OpenAI accepts AAD tokens directly, so **Key Vault is not in the request
path** for model calls. The vault is there for credentials that AAD cannot
issue — notably the Qi Studio GCP token.

## Working without any Azure credential (mock mode)

UI work does not need a real model. Set this in `.env.local`:

```
MOCK_MODEL=1
```

`npm run dev:api` then returns canned completions in the exact Azure OpenAI
response shape, with a 400ms delay so loading states stay visible. No Azure
call is made and no credential is required. Request validation still runs, so
bad input fails the same way it will in production.

Mock mode is ignored when `NODE_ENV=production`, so it cannot ship by accident.
Set `MOCK_MODEL=0` and authenticate for real completions.

## Local setup

1. Install the Azure CLI (not currently on this machine):

   ```bash
   winget install Microsoft.AzureCLI
   ```

2. Sign in (restart your terminal first so `az` is on PATH):

   ```bash
   az login
   ```

3. Start both processes, in two terminals:

   ```bash
   npm run dev:api
   ```

   ```bash
   npm run dev
   ```

4. Confirm authentication works:

   ```bash
   curl http://localhost:5174/api/health
   ```

   `canAuthenticate: true` means you are good. If it is `false`, `authError`
   says which part of the chain failed.

## Required role assignments

Both the managed identity **and** your own account need these. If only the MI
is granted, the app works deployed and fails locally.

| Resource | Role | Why |
|---|---|---|
| `gepops-openai` (Azure OpenAI) | **Cognitive Services OpenAI User** | Call the model |
| `nontechtools-kv` (Key Vault) | **Key Vault Secrets User** | Read secrets |

Key Vault access is requested via an ND Jira ticket plus an email to
DevOps@gep.com.

## Deployments

Callers pick a tier, not a URL:

| Tier | Deployment |
|---|---|
| `full` | `gpt-4o-rfp-response-accelerator` |
| `mini` | `gpt-4o-mini-rfp-response-accelerator` |

```js
import { runPrompt, MODELS } from '../services/spnAPI.js';

const reply = await runPrompt('Summarise this RFP section...', {
  model: MODELS.MINI,
  system: 'You are a bid strategist.',
});
```

## Deploying

`server/index.js` must run as a real server — a managed identity cannot exist
in a browser. `handleChat` is written to lift into an Azure Function with
minimal change. Whatever host is chosen (App Service, Container App, Function),
the user-assigned MI has to be **attached to that resource**; an MI that exists
but is not attached authenticates as nothing.

## Troubleshooting

| Symptom | Cause |
|---|---|
| `Azure CLI could not be found` | Install the CLI, then `az login` |
| `IMDS endpoint is not available` | Normal locally — it means no MI, falling through to the CLI |
| `401` from the model | Identity authenticated but lacks **Cognitive Services OpenAI User** |
| `403` from Key Vault | Identity lacks **Key Vault Secrets User** |
| `404` on a deployment | Deployment name wrong, or not deployed to `gepops-openai` |
