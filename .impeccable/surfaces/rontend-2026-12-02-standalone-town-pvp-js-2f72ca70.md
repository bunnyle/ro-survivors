---
version: 1
slug: "rontend-2026-12-02-standalone-town-pvp-js-2f72ca70"
primary_target: "ro-survivors-frontend-2026-12-02/standalone-town-pvp.js"
related_targets: ["ro-survivors-frontend-2026-12-02/standalone-town-party.js","ro-survivors-frontend-2026-12-02/standalone-party.css","ro-survivors-frontend-2026-12-02/standalone-pvp.js","ro-survivors-frontend-2026-12-02/standalone-town-pvp-ui.js"]
---

# South-gate PvP challenges

Operate: extend the existing player menu and native invitation window. User confirmed: 「不，是先組隊，再點另一隊邀請對戰」. Keep Oracle and German services unchanged; preserve quick matchmaking and combat rules. User additionally requested restoring run-only skill chests: 「寶箱要調吧？不然怎麼抽卡」. Permanent loot remains blocked.

## Direction contract

THESIS: A player challenges a chosen opponent in 1v1, or two existing two-person parties challenge each other in 2v2.

OWN-WORLD: Inherit RO blue beveled windows, pale body panels, native buttons and pixel south-gate scenery. No replacement identity, raster assets or new motion.

STORY: Form a two-person co-op party; the captain clicks any member of another eligible pair and sends a challenge to its captain. The recipient captain accepts for the existing pair. Both original pairs remain connected until all four seats are prepared in a private PvP room; the existing server start becomes the handoff point. Refusal, expired requests, changed rosters and failed preparation leave original rooms in place. 1v1 uses the same flow for two ungrouped players. Quick PvP remains separate. Native skill chests and level-up card choices remain available within a match, without saving rewards.

FIRST VIEWPORT: The native player menu adds explicit 1v1 and 2v2 challenge actions. Disabled choices explain missing party size, leadership or client support. A native nonmodal invitation names the format, both rosters and acceptance consequence, with accept/refuse or cancel actions. Desktop, narrow portrait and touch landscape remain usable. Automatic departure after preparation is the signature interaction; the native battle loading/countdown is retained. The existing battle card picker is reused for restored chests, checked on desktop and portrait. During card selection on portrait phones, the PvP panel shows the match summary below the cards and restores opponent details after selection.

FORM: seed: none (pinned). Code-led extension of the existing game. The user fixed both the invitation purpose and the established UI; no concept round or visual-system change.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance. This ordinary extension preserves the incumbent system and does not create or rewrite DESIGN.md.

## Verification

The incumbent RO visual system is preserved; no DESIGN.md or raster art changes. Eighteen captures cover 1v1 and 2v2 menus and invitations at desktop, portrait and landscape sizes, preparation states and native chest choices on desktop/portrait. Initial finish review requested one new-button contrast correction. The verdict scored that correction resolved and returned ship for that scope: white text over the native dark-blue gradient measures 6.296:1 normally and 5.937:1 after hover. The two pre-existing detector findings (old pending-notice side border and loot bounce) remain untouched, with no new ignores.

632 unit tests passed. Actual browser tests passed for solo duels and two existing two-person parties, captain routing, refusal, failed final admission, refresh during preparation, correct sides, session handoff, native level-up and chest choices, teammate-only sharing and permanent-save isolation. Deployment checks passed (108 cached files, 92 JavaScript files). No server source was modified and no service was restarted or deployed.
