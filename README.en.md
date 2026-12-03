# STRATA DLIS

STRATA is Tecgraf’s RP66 V1 well log catalog and viewer. Explore a public catalog, inspect measured samples in local DLIS files and save private, versioned interpretations.

## Run in three steps

1. Open this repository in a Codespace or clone it locally. Check out `feat/redesign-dlis`. Install Node.js 22.18+ and npm if needed.
2. Run `npm run dev` from the repository root. The first run installs locked dependencies, creates local settings and applies D1 migrations.
3. Open the URL printed by Vite. In Codespaces, use **Ports → Open in Browser** and keep the same address throughout sign-in and upload.

![STRATA home in English](strata-dlis/docs/qa/en-light.jpg)

To add synthetic public examples, run `npm run seed` without a samples directory. For local authentication, create an account and run `npm run local -- mail EMAIL` to read the verification code. Production authentication uses your Supabase project. Upload through **Publish DLIS**, review metadata and submit. An administrator approves the publication before it appears in the public library.

Under **Viewer → Local folder gallery**, choose a directory or drop DLIS files. File inspection runs in the browser. Open a file, expand **My drafts** and create a draft to begin autosave. Use the account tab to export versions or change publication status. To restore a viewer snapshot, reopen the matching original DLIS. Offline edits made in an open viewer sync after reconnection. Selecting a language in the header translates the current page immediately. Choose light, dark, or system appearance under **My account → Account settings → Appearance**.

For a busy port, open the existing instance or stop that server with Ctrl+C before restarting. Run `npm run doctor` for installation and port diagnostics. If the site loads but sign-in fails, use the same local instance where you registered and confirm the account. Check whether your instance uses local authentication or Supabase before resetting a password.

[Português](README.md) · [QA and screenshots](QA.md) · [Change history](CHANGELOG.md)
