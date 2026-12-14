# Chati Chap Chap 3.0

One private transfer space: choose any non-empty file (including APK, ZIP, MP4 and documents), send text, then open the same link on another device to download, copy or delete. Everything is saved to a private Cloudflare R2 bucket until manually deleted. No device pairing, no WebRTC, no temporary cloud inbox and no format conversion.

## Update your existing Vercel website

If Cloudflare R2 and the environment variables from version 2 are already configured, skip to step 3. Preserve the same bucket and environment variables to retain existing saved items and your password.

### 1. Storage (one time)

1. At https://dash.cloudflare.com/ open R2 Object Storage and create a private Standard bucket named `chati-chap-chap`.
2. Create an R2 API token with Object Read & Write access to this bucket. Retain its account ID, access key ID and secret access key.
3. In the bucket Settings > CORS Policy, paste the contents of `r2-cors.json`. It already allows the existing Vercel domain and local development.
4. Keep `files/keep/` and `inbox/keep/` indefinitely. Configure the lifecycle for incomplete multipart uploads and `pending/` metadata to expire after seven days. If you used version 2, the old temporary prefixes can retain their old seven-day lifecycle rules.

R2 storage and operation quotas depend on the selected plan. Storage is not unlimited or guaranteed free. Check your R2 dashboard and usage before uploading large volumes.

### 2. Private password (one time)

In the extracted project folder, run:

```powershell
python setup_keys.py
```

Choose a strong, unique space password. Do not share your password with someone just to send a file.

Open the existing Vercel project > Settings > Environment Variables. Add these production values (do not commit actual credentials to Git):

| Variable | Value |
|---|---|
| APP_ORIGIN | https://chati-chap-chap.vercel.app |
| APP_SECRET | Value printed by setup_keys.py |
| SPACE_PASSWORD_HASH | Value printed by setup_keys.py |
| R2_ACCOUNT_ID | Your R2 account ID |
| R2_BUCKET | chati-chap-chap |
| R2_ACCESS_KEY_ID | Your R2 access key ID |
| R2_SECRET_ACCESS_KEY | Your R2 secret access key |
| MAX_FILE_BYTES | 5368709120 (optional; default 5 GiB) |

The session cookie is HTTP-only, SameSite Strict, and remembered for up to 30 days per browser. All storage operations require sign-in and mutations require origin/CSRF verification. The bucket is private. Apply Vercel login rate limiting/WAF if available; this is a single-owner space rather than a public file-hosting service.

### 3. Deploy

Back up the original GitHub repository and disconnect/remove incompatible legacy Flask-specific routing rules if present. Copy the contents of the extracted `chati-chap-chap-v3` folder into the root of the existing repository. Commit and push to the branch connected to the existing Vercel project. Ensure the framework preset is FastAPI or automatic detection, and redeploy with the environment variables above. Vercel detects the `app` object in `app.py`.

Keep the existing https://chati-chap-chap.vercel.app/ domain. No new project or domain is required. The supplied package does not by itself change the live deployment.

### Daily use

1. Open the same link on your PC, phone or another browser. Sign in once on a new browser.
2. Choose or drop one or more files, paste text if desired, and press **Send**.
3. On the other device, open the same link. Saved items sync every 12 seconds while the page is visible, when you return to the page, or when you tap refresh. Use the download icon for files and copy icon for text. Delete permanently removes the selected item from the space.
4. If an upload is interrupted, tap Send to resume. After closing the page, reselect the exact same file on the same browser and tap Send. The transfer verifies previously uploaded part hashes before reusing them. Resume state is browser-local, while completed files and text are stored in R2.
5. The storage label reports the sum of saved file bytes and stored text bytes, not physical R2 usage including internal metadata and incomplete uploads.

### Performance

The browser sends file chunks directly to private R2 using narrowly scoped signed URLs; Vercel processes only metadata. Uploads use 8 MiB chunks (larger for very large files), up to four concurrent chunks, progress, and up to three attempts per chunk. Files become visible only after the storage backend confirms the complete object size. Downloads stream directly from R2 using short-lived signed URLs. Original video, APK and other file bytes are preserved. Actual transfer rate depends on network bandwidth, latency and storage-provider conditions; already compressed formats won't become meaningfully smaller through additional compression.

The default per-file limit is 5 GiB; configuration can raise it up to 100 GiB subject to provider/browser limits. Empty files are not accepted. Messages allow 12,000 characters. Multiple selected files are uploaded one at a time, with parallel chunks within each file. Saved entries from version 2's permanent inbox remain compatible if you retain its R2 bucket. The original Flask app's temporary files or memory cannot be recovered by this package.

## Development

```powershell
python -m pip install -r requirements.txt
python app.py
```

Set the environment variables above in your shell and use APP_ORIGIN=http://127.0.0.1:5000 for local development.

```powershell
python -m unittest discover -s tests -v
node tests/transfer.test.mjs
node --check web/app.js
```

See VERIFICATION.md for the completed checks and remaining live deployment validation.
