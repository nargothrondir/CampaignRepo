# M2 · Writable access contract

Scope covers the [M0 routes](../m0/routes.md) and [feature inventory](../m0/features.md). Resolve the active account first, then the live membership for the requested campaign, then the resource and its audience. Instance administration grants no implicit campaign membership. Each active account can create a local campaign and becomes its owner. Being a player elsewhere has no effect on that grant.

| Operation in campaign A | Owner | GM | Player | Nonmember, including admin |
| --- | --- | --- | --- | --- |
| List A | Full | Full | Repository identifiers redacted | Omitted |
| Pages, quests, graph, media | Manager view | Manager view | Published projection only | 404 |
| Edit source pages, read source history | Yes | Yes | 403 | 404 |
| Manage players | Yes | Yes | 403 | 404 |
| Manage GM roles | Yes | No | 403 | 404 |
| Export, setup, repair, enabled GitHub migration | Yes | 403 | 403 | 404 |
| Enabled staged Foundry import | Yes | Yes | 403 | 404 |
| Shared board nodes and layout | Published | Published | Published | 404 |
| Board entry read | All audiences | All audiences | Author or audience | 404 |
| Board edit or delete | Any visible | Any visible | Own visible only | 404 |
| Opt-in MCP token scope | Read or write | Read or write | Read only | No grant |

- [Middleware](../../middleware.ts) denies inactive or expired sessions with 401 for protected data and redirects protected HTML to login. Required password rotation blocks campaign data with 403 and redirects HTML to change password. Only instance admins can access account administration. Campaign revocation removes access on the next request, independently of session lifetime and other memberships.
- [Permissions](../../lib/permissions.ts) default to denying new player routes. Ordinary membership edits cannot assign or replace an owner. Passing the route gate still requires handler checks, including media visibility. Player graph access does not grant GM relationships. See [projection tests](../../tests/player-projection.test.ts).
- [Board rules](../../lib/investigation.ts) require both endpoints to remain published, even for managers. An author-only board entry hides content from other players. Owners and GMs retain read and edit rights. Selected recipients must be active player members and peers receive no recipient list. History requires both current and historical visibility. Hidden or foreign edits return 404. Stale revisions or a mismatched viewer return 409. Layout is shared and revision checked.
- Registration, public sharing and AI routes remain closed. GitHub, staged imports and MCP/token routes default off (404). Enabling a route preserves its role checks. [Token lookup](../../lib/db.ts) rechecks scope and membership and can update usage metadata. Treat it as a potential writer during maintenance.

## Reproduction and limits

Run `npm test -- tests/m2-permissions.test.ts tests/investigation.test.ts tests/player-projection.test.ts tests/mcp-route.test.ts`. The [matrix test](../../tests/m2-permissions.test.ts) uses synthetic sessions and two campaigns in SQLite memory. A middleware 200 only means dispatch may continue. It also exercises the campaign list, token lookup and board handler with a substituted cookie context and published page set. It checks the event count after denials and verifies that a withdrawn target disappears from entries and history. These checks do not exercise a network server, real media delivery, filesystem publication or the future Rust implementation.
