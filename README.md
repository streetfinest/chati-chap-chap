# Chati Chap Chap 4.1 — Liquid Gold, Public Edition

Open the ordinary website address on any phone or PC. Select Open my space; no password, account, access key, or special link is required.

The six approved black-and-gold screens and liquid animations are unchanged. The app continues to use the existing Cloudflare R2 bucket, file object keys, metadata, and permanent storage prefixes.

## Update the existing Vercel project

1. Verify the current website and download a backup of important files. For a complete backup, copy the existing R2 bucket contents, including the JSON metadata under `inbox/keep/`. Do not delete, empty, rename, or generate a replacement bucket. A Git or Vercel rollback cannot restore deleted R2 objects.
2. Back up the GitHub repository connected to the existing Vercel project.
3. Extract this ZIP and copy the contents of `chati-chap-chap-v4-public` into the root of that repository. Keep your .git directory and other deployment configuration safe; remove obsolete private-access setup scripts from the previous package if present. Do not commit actual credentials.
4. In Vercel, keep the current environment variables unchanged:

   | Variable | Action |
   |---|---|
   | APP_SECRET | Keep existing value |
   | APP_ORIGIN | Keep existing production URL |
   | R2_ACCOUNT_ID | Keep existing value |
   | R2_BUCKET | Keep existing bucket |
   | R2_ACCESS_KEY_ID | Keep existing value |
   | R2_SECRET_ACCESS_KEY | Keep existing value |
   | MAX_FILE_BYTES | Keep existing value, if configured |

   The public edition ignores the older SPACE_PASSWORD_HASH, SPACE_ACCESS_MODE and SPACE_LINK_KEY settings. There is no need to generate a key or change the access settings. The R2 bucket itself must remain private. APP_SECRET is used internally to establish anonymous browser sessions and protect requests from cross-site actions; users never enter it.
5. Commit and push to the branch connected to the existing Vercel production project. Ensure the framework preset is FastAPI or automatic detection. Wait for the deployment to be Ready.
6. Open the original website address. Verify the old file list and download an existing file. Upload a small new file, save a note and confirm they appear on both PC and phone.

No database migration, file conversion, bucket recreation or object deletion occurs during this upgrade. Existing compatible V2/V3/V4 permanent R2 entries remain readable. The application does not restore files that were already deleted, expired or stored in another bucket.

## Public access

Anyone who knows the site address can read, download, add and delete the shared items. This edition is intentionally public. Do not store sensitive or confidential content. Keep an independent backup of important files and consider traffic/abuse controls in your Vercel dashboard. Provider usage quotas and charges apply.

## First-time setup

A private R2 bucket, scoped R2 API token, APP_ORIGIN and APP_SECRET are required if the site was never configured before. See .env.example and r2-cors.json. APP_SECRET must be at least 32 characters. Generate a new one only if it does not already exist:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Preserve the permanent prefixes `files/keep/` and `inbox/keep/`. Configure incomplete multipart uploads and `pending/` metadata to expire after seven days. Keep R2 storage credentials out of Git.

## Daily use

Choose or drop files to upload. Uploading starts automatically. Progress, speed and remaining time are calculated from actual transfer events. Text notes support optional titles. Files and notes are grouped by date and type, and cross-device updates sync every 12 seconds. Open an item to download, copy or delete it. On interrupted uploads, use Retry upload or reselect the original file in the same browser.

The welcome artwork is dynamically rendered with simulated refraction and reflections. The progress circle uses a live mathematical liquid surface. Browsers without WebGL use a glass fallback image. Reduced-motion preferences are respected.

## Development checks

```powershell
python -m pip install -r requirements.txt
python -m unittest discover -s tests -v
node tests/transfer.test.mjs
node tests/model.test.mjs
node tests/uploader.test.mjs
```
