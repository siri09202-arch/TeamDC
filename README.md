# TeamDC Sonolus Server

This repository contains the Sonolus data exported in `TeamDC.scp` and a dynamic API for chart submissions.

## Static GitHub Pages server

1. Push this repository to GitHub.
2. Open **Settings → Pages** and set the build/deployment source to **GitHub Actions**.
3. The included workflow deploys the repository contents to GitHub Pages after a push to `main`.
4. After deployment, use this server URL in Sonolus:

   `https://siri09202-arch.github.io/TeamDC/`

   Sonolus adds `/sonolus/info` automatically, so do not enter `/sonolus` manually.

GitHub Pages is read-only. Use the Render deployment below to submit charts from Sonolus.

## Deploy the chart submission server

The Render service serves shared assets, accepts chart submissions, and stores submitted files and metadata in Cloudflare R2. Render's free instance disk is not used for persistent data.

1. Create a Cloudflare R2 bucket and an API token with read/write access to that bucket.
2. In Render, create a **Blueprint** from this repository and set the following environment variables for the web service:
   - `R2_ENDPOINT`: `https://<account-id>.r2.cloudflarestorage.com`
   - `R2_BUCKET_NAME`: the bucket name
   - `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`: the R2 token credentials
   - `SESSION_SECRET`: a private random value of at least 32 bytes
   - `SONOLUS_ALLOWED_USER_IDS`: comma-separated Sonolus user IDs allowed to post
3. Keep the R2 credentials and session secret in Render's environment settings; do not commit them to this repository.
4. Add the Render service's public URL as a server in Sonolus, without a trailing slash or `/sonolus`. Render's `RENDER_EXTERNAL_URL` is used automatically; if using a custom domain, set `SONOLUS_ADDRESS` to that exact HTTPS URL.

Only IDs in `SONOLUS_ALLOWED_USER_IDS` can authenticate and post. The server accepts chart title, artist, cover, music, optional preview, and chart data. Each uploaded file is checked against its SHA-1 name before it is stored. The maximum upload size is 32 MiB per file.

The first request after a free Render instance sleeps may take longer while it starts. Chart submissions remain available after restarts because their metadata and binary files are stored in R2.

## Export notes

- The archive contains Sonolus server data under `sonolus/`.
- The eight original chart entries and their chart-only files have been removed. The level list starts empty and can be populated by authenticated Sonolus submissions on Render.
- Shared skin, background, effect, particle, and engine assets remain available for new charts.
- The `engines` collection is empty. New charts use the embedded `NextRUSH_P` engine (version 13); gameplay requires a compatible engine to be available in Sonolus.
- Shared exported server files remain available. Only the eight original charts and their chart-only files were removed.
