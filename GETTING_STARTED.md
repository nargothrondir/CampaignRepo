# Getting started with CampaignRepo

## 1. Sign in

Ask the instance operator for a login. Change your temporary password on first sign-in. An invite grants campaign membership to an existing account. Operators can follow the [installation guide](docs/operations.md).

## 2. Create your own campaign

Any active user can create a campaign from the dashboard. Choose **Custom** or a game-specific template pack. The server allocates a private local folder. A player may run an independent campaign without GitHub, Foundry or privileges in another campaign.

## 3. Admit your group

The owner can appoint GMs and transfer ownership. Owners and GMs can add players by email or invite. Use the player portal to check what appears. Keep the underlying files and exports private.

## 4. Know the repo layout
- `/wiki/pages` — one Markdown file per page
- `/wiki/media` — images, maps, PDFs, audio
- `/wiki/templates/<system>` — your template pack
- `/wiki/search/index.json` — portable search snapshot
- `/wiki/campaign.yaml` — campaign settings

Stop writes and back up both stores before manual edits. Keep frontmatter intact and refresh after restart.

## 5. Write pages, link them, hide secrets
- Link pages with `[[Page Name]]` or `[[Page Name|label]]`. Missing links offer a one-click create.
- Wrap GM-only text in a `:::gm` … `:::` block — players never see it.
- Set **visibility** (GM / Players) and **tags** in the sidebar; toggle GM / Player / Handout preview.

## 6. Control what players see
Players only see pages marked **Players** and **Approved**, with `:::gm` content
stripped. Reviewed imports land as **unapproved** and wait in the GM
review queue (campaign admin page and the dashboard's cross-repo review).

## 7. Share media deliberately

Use **Publish to players** in the media library to authorize a specific version. Replacing the file requires a new grant. Inspect the portal as a player before relying on visibility. Publishing prose can still reveal facts mentioned in plain text.

## 8. Preserve the chronicle

Owners can download ZIP or JSON for portability. Ask the operator to verify an encrypted [offline backup](docs/operations.md) for full recovery. Optional integrations stay off during private testing.
