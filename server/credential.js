// Shared Azure credential + Key Vault access.
//
// Two chained credentials, per GEP's platform guidance:
//
//   stage 1  managed identity (or your `az login` locally) opens Key Vault
//   stage 2  the SPN client id/secret read from that vault authenticates to
//            the model endpoint
//
// The managed identity does NOT call the model directly. No secret is stored
// in this repo or on disk - the SPN secret is fetched at runtime.
//
// Stage 1 resolves differently depending on where the process runs:
//
//   in Azure  -> the user-assigned managed identity named by
//                AZURE_MANAGED_IDENTITY_CLIENT_ID
//   on a dev  -> falls back through the chain to your own `az login` session
//   laptop       (so your AAD account also needs vault access)
//
// See docs/SPN-SETUP.md.

import { ClientSecretCredential, DefaultAzureCredential } from '@azure/identity';
import { SecretClient } from '@azure/keyvault-secrets';

// Secret names as they appear in NonTechTools-KV (per GEP platform docs).
export const SECRET_NAMES = {
  endpoint: process.env.KV_SECRET_OPENAI_ENDPOINT ?? 'llm-openai-endpoint',
  clientId: process.env.KV_SECRET_OPENAI_CLIENT_ID ?? 'llm-openai-spn-clientid',
  clientSecret: process.env.KV_SECRET_OPENAI_CLIENT_SECRET ?? 'llm-openai-spn-clientsecret',
  tenantId: process.env.KV_SECRET_OPENAI_TENANT_ID ?? 'llm-openai-tenantid',
};

export const KEY_VAULT_URI = process.env.AZURE_KEY_VAULT_URI ?? '';
const MANAGED_IDENTITY_CLIENT_ID = process.env.AZURE_MANAGED_IDENTITY_CLIENT_ID ?? '';

let credential = null;

export function getCredential() {
  if (!credential) {
    credential = new DefaultAzureCredential(
      // Omitting the id locally lets the chain fall through to the Azure CLI.
      MANAGED_IDENTITY_CLIENT_ID ? { managedIdentityClientId: MANAGED_IDENTITY_CLIENT_ID } : {}
    );
  }
  return credential;
}

/**
 * Acquire a token using the stage-1 identity (managed identity / az login).
 * Used for Key Vault, and for the model only when AZURE_MODEL_AUTH=managed-identity.
 * @param {string} scope e.g. 'https://cognitiveservices.azure.com/.default'
 */
export async function getToken(scope) {
  let result;
  try {
    result = await getCredential().getToken(scope);
  } catch (err) {
    throw new Error(
      `Could not acquire an Azure AD token for ${scope}. ` +
        `In Azure, check the managed identity is attached to this resource. ` +
        `Locally, run "az login" first. Underlying error: ${err.message}`
    );
  }

  if (!result?.token) {
    throw new Error(`Azure AD returned no token for ${scope}.`);
  }
  return result.token;
}

// --- Key Vault ---------------------------------------------------------------
// Not needed for the Azure OpenAI calls (those use AAD directly), but this is
// where the Qi Studio GCP token belongs once it is added to the vault.

let secretClient = null;
const secretCache = new Map(); // name -> { value, expiresAt }
const SECRET_TTL_MS = 10 * 60 * 1000;

function getSecretClient() {
  if (!KEY_VAULT_URI) {
    throw new Error('AZURE_KEY_VAULT_URI is not set, so secrets cannot be read.');
  }
  if (!secretClient) {
    secretClient = new SecretClient(KEY_VAULT_URI, getCredential());
  }
  return secretClient;
}

/**
 * Read a secret from Key Vault, cached briefly to avoid a round trip per request.
 * @param {string} name the secret name as it appears in the vault
 */
export async function getSecret(name) {
  const cached = secretCache.get(name);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  let secret;
  try {
    secret = await getSecretClient().getSecret(name);
  } catch (err) {
    const hint =
      err.statusCode === 403
        ? ` The identity is authenticated but lacks access. It needs the "Key Vault Secrets User" role on ${KEY_VAULT_URI}.`
        : err.statusCode === 404
          ? ` No secret named "${name}" exists in ${KEY_VAULT_URI}.`
          : '';
    throw new Error(`Could not read secret "${name}".${hint} Underlying error: ${err.message}`);
  }

  secretCache.set(name, { value: secret.value, expiresAt: Date.now() + SECRET_TTL_MS });
  return secret.value;
}

// --- Stage 2: the model SPN ---------------------------------------------------
// The shared SPN whose credentials live in the vault. The @azure/identity
// client handles token caching and refresh, so this is built once.

let modelCredential = null;

export async function getModelCredential() {
  if (modelCredential) return modelCredential;

  const [tenantId, clientId, clientSecret] = await Promise.all([
    getSecret(SECRET_NAMES.tenantId),
    getSecret(SECRET_NAMES.clientId),
    getSecret(SECRET_NAMES.clientSecret),
  ]);

  modelCredential = new ClientSecretCredential(tenantId, clientId, clientSecret);
  return modelCredential;
}

/**
 * Token for the model endpoint, using the SPN read from Key Vault.
 */
export async function getModelToken(scope) {
  const credential = await getModelCredential();

  let result;
  try {
    result = await credential.getToken(scope);
  } catch (err) {
    throw new Error(
      `The SPN from Key Vault could not get a token for ${scope}. ` +
        `Check that "${SECRET_NAMES.clientSecret}" is current - SPN secrets expire. ` +
        `Underlying error: ${err.message}`
    );
  }

  if (!result?.token) {
    throw new Error(`The SPN returned no token for ${scope}.`);
  }
  return result.token;
}

/**
 * Model endpoint from the vault, so the deployed app follows whatever the
 * platform team has configured rather than a value pinned in this repo.
 */
export async function getModelEndpoint() {
  return getSecret(SECRET_NAMES.endpoint);
}
