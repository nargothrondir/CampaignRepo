# CampaignRepo

CampaignRepo is a self-hosted manager for tabletop campaigns. The Foundation branch targets private groups on one Linux host. Start with a fresh local instance. Read the [operations and recovery guide](docs/operations.md) and [release gates](docs/acceptance/private-group.md) before using personal data.

## Start Here

- **Run the app:** [Quick start](#quick-start) or [Docker](#docker).
- **Set up a campaign:** [Campaign setup](#campaign-setup).
- **Edit campaign files directly:** [Repository structure](#repository-structure) and [Refresh and repair](#refresh-and-repair).
- **Connect an AI client:** [AI and MCP](#ai-and-mcp).
- **Follow development:** [Roadmap](ROADMAP.md) and [future ideas](ROADMAP-IDEAS.md).

## Upstream feature inventory

The table describes the original project. This branch closes public access, OAuth, AI, sharing and legacy imports. GitHub, the new Foundry JSON endpoint and scoped MCP are disabled by default.

| Area | Capabilities |
| --- | --- |
| Campaign wiki | Markdown editing and previews, wiki links, aliases, backlinks, categories, cover images, galleries, and transclusion |
| Characters | Game-specific templates, rendered character sheets, source-preserving imports, and supported dice rollers |
| Sessions | Agendas, attendees, dates, notes, pinned clues, handouts, and report pages |
| Quests | Objectives, status, participants, locations, arcs, and faction clocks |
| Maps | Image maps with linked pins, nested map links, discovery state, and GM/player layers |
| Relationships | Typed relationship graphs and a dedicated family-tree view |
| Worldbuilding | Custom calendars, timelines, lexicons, manuscripts, and canvas boards |
| Organization | Media management, bulk page edits, filters, full-text search, and campaign health checks |
| Collaboration | Owner, GM, and player roles; invitations; reviews; assignments; watches; and notifications |
| Publishing | Approved player-visible pages, public campaign sites, individual share links, a world gallery, and campaign cloning |
| Portability | Local-folder or GitHub storage, import tools, and ZIP/JSON backups |
| AI tools | Optional generation, campaign Q&A with citations, and an MCP endpoint for external clients |

Any game can use the wiki. Built-in template packs cover fantasy, modern, science-fiction, and generic systems. Sheet features vary by system; Traveller currently has the most complete editor and dice-roller workflow. See [the game-system catalog](lib/templates.ts) and [the roadmap](ROADMAP.md) for current coverage and remaining work.

### Screenshots

![Campaign dashboard](docs/screenshots/dashboard.png)

![Campaign workspace](docs/screenshots/workspace.png)

More views: [page editor](docs/screenshots/editor.png), [GM review queue](docs/screenshots/review-queue.png), and [player portal](docs/screenshots/player-portal.png).

## Quick Start

For development use Node 24 and an isolated working directory.

```sh
npm ci --ignore-scripts
NEXT_TELEMETRY_DISABLED=1 npm run dev -- --hostname 127.0.0.1
```

Visit [the login page](http://127.0.0.1:3000/login) to initialize the database. In a second terminal run `node scripts/operator.mjs bootstrap operator@example.test` and enter the password privately. The operator provisions other accounts.

### Development Commands

```bash
npm run dev        # Development server
npm run typecheck  # TypeScript checks
npm test           # Vitest test suite
```

GitHub Actions builds the legacy runtime and the isolated migration reader. The legacy application uses Next.js, React, TypeScript, and SQLite. Its database holds accounts, memberships, search data, page caches, and queued work.

## Docker

Load a verified CI image as described in the [operator guide](docs/operations.md), set `CAMPAIGNREPO_IMAGE` and run `docker compose up --no-build --pull never --detach --wait`. Provision the first operator with `docker compose exec campaignrepo node scripts/operator.mjs bootstrap operator@example.test`. The [operator guide](docs/operations.md) covers both required volumes, HTTPS, optional capabilities, recovery and upgrades. Actions retains test images for seven days. Approved [GHCR publication](docs/operations.md#ghcr-publication) covers Linux amd64 and arm64. There is no automatic deployment.

## Campaign Setup

Create a local campaign from the dashboard and choose a game system. The server allocates its own directory. Ask your operator to admit accounts before inviting members. Use [Getting started](GETTING_STARTED.md) for the private group workflow. Never give players repository or volume access.

## Repository Structure

The application repository contains the software. Each campaign has its own content repository or local folder:

```text
README.md
.campaignrepo/
  index.json
wiki/
  campaign.yaml
  pages/
  media/
    media.json
  templates/<game-type>/
  imports/characters/
  sessions/
  quests/
  maps/
  search/
    index.json
```

Additional tools create their own content files as needed. Template folder names are sanitized for filesystem compatibility, so a system such as `Vampire: The Masquerade` uses a Windows-safe directory name.

Markdown pages and their YAML frontmatter are the source of truth. Media files and the JSON/YAML records used by other campaign tools are portable too. The navigation manifest, search snapshot, and SQLite page cache are generated state.

### Writing Pages

Pages belong in `wiki/pages/<Slug>.md` and begin with YAML frontmatter:

```markdown
---
name: The Old Observatory
category: location
type: location
summary: An abandoned observatory above the harbor.
tags:
  - location
visibility: players
approvalStatus: approved
knownToPlayers: true
keyLinks: []
aliases: []
---

# The Old Observatory

The observatory overlooks [[Harbor District]].

:::gm
The keeper still watches the harbor from beneath the dome.
:::
```

Use `[[Page Name]]` or `[[Page Name|label]]` for wiki links. Media links use paths such as `/wiki/media/observatory.png`. Preserve frontmatter when editing files outside the app.

### Article Images

Articles use one title and summary, followed by the page's authored sections. A primary image defaults to a full, uncropped sidebar portrait; an existing matching sidebar image takes precedence over a duplicate cover. On narrow screens, the sidebar moves above the article text. Image links open the full image in a new browser tab, including keyboard and middle-click activation. Supported raster images display inline. SVG and unknown types download as attachments.

The editor's image-placement setting maps to `coverDisplay`: `auto` or `portrait` for the sidebar, `banner` for a full-width uncropped image, and `none` to suppress only the generated primary image. Authored body images and galleries remain intact.

### Visibility and Reviews

A page must be both `visibility: players` and `approvalStatus: approved` to appear in player views. GM-only blocks, protected summary text, source-import metadata, and hidden relationships are stripped from player reads. Keep private motives and scene instructions inside `:::gm` blocks; Health flags explicitly labeled private sections left outside those blocks.

Owners and GMs decide which content becomes player-visible. Use the authenticated player portal. Public sites and individual share links are disabled. Media requires a separate grant for the current file revision.

These controls apply to content served by CampaignRepo. They do not restrict access to raw files on GitHub or in a shared folder; use repository and folder permissions appropriate to the material stored there.

## Refresh and Repair

Stop the server before external edits and resolve pending changes first. After restart click **Refresh repo**. It reloads page source, rebuilds the search and navigation indexes, and tells the open campaign views to reload their data. The shared button is available on campaign routes, including newly created campaigns. Unsaved editor drafts are preserved.

The **Maintenance** menu in campaign settings groups search, synchronization, and repair commands. Health offers index repair alongside its scan results. **Refresh repo** remains directly available:

| Control | Purpose |
| --- | --- |
| Refresh repo | Read current source, rebuild indexes, and update the open view |
| Rebuild search | Rebuild full-text search and the portable search/navigation snapshots |
| Repair indexes | Re-parse source pages, rebuild the cache and indexes, and report verification results |
| Sync now | Flush queued local page edits to Git |
| Repair structure | Create missing required folders and starter files |

GitHub-backed page editing uses a local working copy with queued synchronization. Some operations still write directly to repository storage. Check sync status and campaign health when work has not reached Git or when a view disagrees with the source files.

Generated indexes can be rebuilt. Do not replace real campaign content with an index snapshot.

Background sync and index rebuild jobs stay queued until completion. Failures
retry after five minutes with backoff capped at one hour; Health shows queued
work and the last error. Conflicts require review instead of repeated retries.
Startup and periodic in-process sweeps recover pending jobs. Run exactly one writer.

## Imports and Backups

Owners can export portable ZIP or JSON content. Full recovery requires a [verified encrypted backup](docs/operations.md#backup-verify-and-restore). The [Foundry JSON API](docs/integrations/foundry.md) stages private drafts behind an explicit test flag.

## AI and MCP

External AI endpoints are closed. The optional MCP interface uses expiring, campaign-specific Bearer credentials. A write scope can submit private drafts. See [optional capabilities](docs/operations.md#optional-capabilities).

## Project Status

CampaignRepo has a broad working feature set, with ongoing work on synchronization, recovery, imports, and system-specific sheets. Some map controls and collaboration features remain partial. The [roadmap](ROADMAP.md) distinguishes shipped features from unfinished work.

The software is licensed under the [MIT License](LICENSE). Campaign content and third-party game material retain their own applicable rights and licenses.
