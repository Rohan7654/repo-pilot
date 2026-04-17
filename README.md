# Repo Pilot

![Repo Pilot](https://img.shields.io/badge/Repo-Pilot-blue?style=for-the-badge&logo=github)
![Version](https://img.shields.io/badge/version-1.0.0-brightgreen.svg)
![License](https://img.shields.io/badge/license-MIT-blue.svg)

**Repo Pilot** is a powerful Chrome extension that injects a seamless bulk-action UI directly into GitHub's repository list page. It acts as your ultimate copilot for managing, organizing, and cleaning up GitHub repositories efficiently.

## Features

- **Bulk Selection** — Checkboxes seamlessly integrated next to each repo row.
- **Bulk Archive / Unarchive** — Archive or unarchive multiple repositories in just one click.
- **Bulk Delete** — Permanently delete repositories in bulk with a typed confirmation guard to prevent accidents.
- **Visibility Toggle** — Instantly batch convert repositories between public and private.
- **Smart Clone Commands** — Copy a complete `git clone` bash snippet for all selected repositories at once (supports both SSH and HTTPS).
- **Advanced Smart Filters** — Filter your view by:
  - **Forked** — Show only forked repos.
  - **Archived** — Show only archived repos.
  - **Stale (Nd+)** — Show repos with no pushes in N days (configurable, defaults to 365 days).
  - **Language** — Filter dynamically by programming language.
- **Topic Management** — Add, remove, or replace GitHub topics across multiple repositories simultaneously via a clean side panel.
- **Star / Unstar** — Star or unstar multiple repositories in bulk.

## Installation (Developer Mode)

1. Download or clone this repository.
2. Open Google Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (toggle in the top right corner).
4. Click **Load unpacked** and select the `repo-pilot` folder.
5. The **Repo Pilot** extension icon will appear in your toolbar!

## Setup

1. Click the extension icon in your toolbar to open the popup.
2. Generate a GitHub Personal Access Token (PAT) at: `https://github.com/settings/tokens/new`
   - *Required scopes:* `repo`, `delete_repo` (if you want to use the bulk delete feature).
3. Paste your token into the extension popup and click **Save**.
4. Navigate to your GitHub repositories page: `https://github.com/{your-username}?tab=repositories`

## Usage

1. Go to your GitHub repositories list (`?tab=repositories`).
2. You will see checkboxes injected next to each repository row.
3. Check one or more repos — the **Repo Pilot Action Toolbar** will appear at the top of the list.
4. Click any action button in the toolbar to proceed with your bulk operation.

### Action Overview

| Action | Description |
|---|---|
| **Copy clone commands** | Copies a bash `git clone` snippet. Toggle between SSH/HTTPS in the popup. |
| **Archive / Unarchive** | Toggles the archive state of the repositories. Simple confirmation dialog. |
| **Delete selected** | Permanent deletion. Requires typing `delete N repos` to confirm. |
| **Make private / public** | Batch visibility change with confirmation. |
| **Manage topics** | Opens a side panel to add, remove, or replace topics across selected repos. |
| **Star / Unstar all** | Requires `user` scope on your PAT. |

## PAT Scopes Required

To ensure all features work correctly, please configure your PAT with the following scopes depending on the functionality you need:

| Scope | Required for |
|---|---|
| `repo` | Archive, Unarchive, Visibility toggle, Topic management |
| `delete_repo` | Bulk delete repositories |
| `user` | Star / Unstar |
| `admin:org` | Managing organization repositories |

## Privacy & Security

- **Local Storage Only** — Your PAT is stored securely and locally in `chrome.storage.local`. It is *never* sent anywhere except directly to `api.github.com`.
- **Zero Tracking** — No analytics, no telemetry, no tracking, and no external servers.
- **Direct API Calls** — All API calls are routed directly from your browser to GitHub's servers.

## Rate Limits

GitHub allows 5,000 API requests per hour for authenticated PATs. To ensure stability, Repo Pilot automatically paces bulk requests (300ms apart) and pauses if it detects the rate limit running dangerously low.

## License

Distributed under the MIT License. See `LICENSE` for more information.