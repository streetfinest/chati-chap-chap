# Chati Chap Chap 5.0 — Aqua Crystal

The approved responsive unified workspace uses real-time damped water waves, optical glass refraction, rolling navigation, local Space Grotesk and Manrope fonts, and a liquid progress indicator tied to actual uploaded bytes.

## Update your existing Vercel website

1. Open your current website and write down the number of files and text items. Download a copy of your most important files. For a complete backup, retain a copy of all R2 bucket objects, including the JSON metadata. Do not empty, rename or replace the bucket.
2. Open the **existing GitHub repository connected to the existing Vercel project** (the repository used for 4.1). Back up the current repository or create a branch/tag such as `before-aqua-crystal`. Keep its deployment settings.
3. Extract this ZIP. Upload the **contents** of the `chati-chap-chap-v5-aqua-crystal` folder into the root of the same repository. The repository root must contain `app.py`, `requirements.txt`, `storage.py` and `web/`. Do not put the project inside a second nested folder. GitHub will update same-named files. Do not delete unrelated deployment configuration or commit your actual `.env` file.
4. Commit to the branch connected to your existing Vercel production project. Vercel should start a new deployment automatically. If it does not, open that existing project → Deployments and deploy the latest commit. Keep the FastAPI/Python configuration and root directory the same as before.
5. Keep every existing environment variable unchanged:

   | Variable | Action |
   |---|---|
   | APP_SECRET | Keep existing value |
   | APP_ORIGIN | Keep existing website URL |
   | R2_ACCOUNT_ID | Keep existing value |
   | R2_BUCKET | Keep the same bucket |
   | R2_ACCESS_KEY_ID | Keep existing value |
   | R2_SECRET_ACCESS_KEY | Keep existing value |
   | MAX_FILE_BYTES | Keep existing value, if configured |

   No login/password is added. Do not create a new bucket or generate new credentials. The R2 bucket itself stays private. Older password/private-link environment variables may remain; public mode ignores them.

6. When Vercel says Ready, open the original website URL. Click Open workspace. Compare your existing file and text counts and download one old file. Check Library and Archives on both PC and phone. Upload one small test file, save a test note, and confirm both devices see them. Refresh or use Ctrl+F5 if the previous design is cached.
7. If the list is unexpectedly empty, **do not delete anything or change the bucket**. Verify the R2 environment variables and deployment logs. Roll back in Vercel to the last known-good production deployment if necessary. A source rollback does not restore deleted R2 objects.

## What is preserved

- Existing R2 object identifiers and prefixes `files/keep/`, `inbox/keep/`, legacy temporary entries and resumable `pending/` metadata.
- Existing R2 credentials, storage implementation, upload part protocol, browser session mechanism and original item creation timestamps.
- Direct-to-R2 multipart upload data path, including resumable uploads and large supported files.

There is no migration or deletion on first launch. Existing items without an archive flag are active by default. Archive/restore changes only metadata, never file bytes. Rename changes the displayed filename; the original stored filename and download name remain unchanged. Text edits update the existing note identifier. Delete is a separate deliberate permanent action requiring confirmation.

## Daily use

Open the ordinary website link on a PC or mobile browser. Select a collection in Library, open a file for actions, or use the three-mode command dock. Select files in Transfer and press Start upload. Progress, speed, elapsed time and remaining time are derived from the real multipart upload. Pause/resume uses the existing resumable upload protocol. Cancelling a queue preserves files that have already completed. Saved text is synchronized automatically; notes and files may be archived and restored.

The responsive application automatically uses desktop navigation or a mobile dock. No preview-device switch or example-data controls remain. Both optics and water animation have a non-WebGL fallback and honor reduced-motion preferences.

## Public workspace

As requested, anyone who knows the website address can open, read, add, edit and delete shared items. Do not store confidential content. Keep independent backups and consider provider usage limits. Public access does not make the R2 bucket itself public.

## Development and checks

With Python and Node installed, from the repository root:

```powershell
python -m pip install -r requirements.txt
python -m unittest discover -s tests -v
node tests/transfer.test.mjs
node tests/model.test.mjs
node tests/uploader.test.mjs
node tests/live-model.test.mjs
node tests/crystal-runtime.test.mjs
```

For a fresh development installation only, configure `.env.example` values as environment variables before running `python app.py`. Do not point development or test storage at production. Tests use isolated fake/byte stores. See VERIFICATION.md for test scope.
