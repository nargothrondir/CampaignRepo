# Foundation acceptance register

**Private group release blocked pending verification.** A code change alone does not clear a gate. Retain test results, exact versions, resource measurements and reviewer notes with each candidate. See [security findings](../security.md) and [data risks](../migration.md).

| Package | Owner | Dependencies | Required evidence |
| --- | --- | --- | --- |
| F01 · decision | Lead | Discovery | Accepted ADR and unchanged upstream history |
| F02 · fixtures | QA | F01 | On-disk and HTTP tests, two campaigns, roles, failure cases |
| F03 · runtime | Platform | F01 | Clean CI, dependency review, fixed SQLite D5 |
| F04 · deployment | Platform | F03 | Non-root, recreate with both stores intact S12–13 |
| F05 · migrations | Data | F02–03 | Old, clean, interrupted, second startup D4–5 |
| F06 · account admission | Identity | F05 | Bootstrap, revocation, CSRF S1, S9–10 |
| F07 · isolation | Data | F04–05 | Independent roots and denied path escapes S2 |
| F08 · authority | Identity | F06 | Role matrix and revocation S1–4 |
| F09 · persistence | Data | F07–08 | Conflict, retry, interruption, removal D2, D4, S12 |
| F10 · projections | Access | F08 | Hidden fields and endpoints absent S3–5, S14 |
| F11 · recovery | Lead | F09–10 | ZIP interoperability, encrypted restore, corrupt copy D1, S6, S12 |
| F12 · input | Access | F07–10 | Safe media and resource limits S5, S7, S10–11 |
| F13 · content | Lead | F09–10 | Unicode, typed graph, reindex parity |
| F14 · operations | Platform | F04–06, F09 | Readiness, privacy, browser, logs |
| F15 · group | QA | F01–14 | Independent review, recovery, 24-hour exercise |
| F16 · imports | Integration | F09–13 | Repeat, rename, conflicts, interrupted imports |
| F17 · GitHub | Data | F09, F11 | Verify destination, no partial cutover D2–3 |
| F18 · integrations | Access | F08–12 | Separate opt-ins and scope tests S5–10 |
| F19 · performance | QA | F13–16 | Compare same fixtures, measure actual disk and memory |
| F20 · release | Lead | F15–19 | Reviewed CI, scan, provenance and rollback S13 |
