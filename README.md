# TeamDC Sonolus Server

This repository contains the static Sonolus server data exported in `TeamDC.scp`.

## Deploy with GitHub Pages

1. Push this repository to GitHub.
2. Open **Settings → Pages** and set the build/deployment source to **GitHub Actions**.
3. The included workflow deploys the repository contents to GitHub Pages after a push to `main`.
4. After deployment, use this server URL in Sonolus:

   `https://siri09202-arch.github.io/TeamDC/`

   Sonolus adds `/sonolus/info` automatically, so do not enter `/sonolus` manually.

## Important notes about this export

- The archive contains Sonolus server data under `sonolus/`.
- The level list contains 8 chart entries.
- The export includes all 85 binary repository assets referenced by its metadata.
- The `engines` collection is empty. The charts reference the external engine `NextRUSH_P` (version 13), which is not included in this export; gameplay requires that engine to be available and compatible in Sonolus.
- This is a static host. It does not provide dynamic user accounts, uploads, comments, likes, server-side search, or pagination.

The exported server files are kept as provided.
