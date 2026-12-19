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
- The `engines` collection is empty in this export.
- Level metadata references the external engine `NextRUSH_P` (version 13) and some external effects/particles hosted at `https://untitledcharts.com`. Those dependencies are not all included in this archive. The server can be published, but successful gameplay of every chart is not guaranteed until those dependencies are available and compatible.
- This is a static host. It does not provide dynamic user accounts, uploads, comments, likes, server-side search, or pagination.

The original exported files are kept unchanged.
