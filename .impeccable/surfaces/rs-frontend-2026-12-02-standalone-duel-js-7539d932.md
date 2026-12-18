---
version: 1
slug: "rs-frontend-2026-12-02-standalone-duel-js-7539d932"
primary_target: "ro-survivors-frontend-2026-12-02/standalone-duel.js"
related_targets: ["ro-survivors-frontend-2026-12-02/standalone-party-ui.js","ro-survivors-frontend-2026-12-02/standalone-town-pvp-ui.js"]
---

# 1v1 direct duel

Operate. Current follow-up: the user requested temporarily hiding the direct-duel frontend entry. Default `DUEL_UI_ENABLED=false` removes creation and player-invitation actions and stops advertising duel availability in town; existing sessions, direct room links and backend functionality remain. No deployment or Oracle restart. The original retained mode is: each player chooses twenty native skill cards and twenty native run-chest cards, then explicitly readies before the shared countdown. Preserve existing monster-transfer 1v1/2v2, characters and permanent saves. No production deployment or Oracle restart.

THESIS: Public party and player menus expose ordinary co-op and monster-transfer PvP while direct-duel entry stays hidden behind its default-off visibility switch.

OWN-WORLD: Inherit the native RO blue beveled windows, card picker, character sprites, Orc Village and battle controls. No new raster assets, identity or visual-system change.

STORY: Open the party menu or a selected player menu. Direct-duel creation and invitation are absent, with no disabled placeholder or empty action slot. Existing co-op, 1v1 and 2v2 monster-transfer actions remain. The original duel core and its native 20 + 20 draft are retained for existing sessions and future re-enablement.

FIRST VIEWPORT: Verify both public entry surfaces at 1280×900, 390×844 and 844×390. Creation and player menus show no direct-duel button; the remaining RO controls keep their incumbent order, styling and spacing. No new copy, imagery or motion.

FORM: seed: none (pinned). This precisely specified extension uses the incumbent composition. Code-led, no comp round or image generation required.

TYPE: Reuse existing native text sizes and RO font stack, tabular counts and the current primary/disabled button treatment; long player names wrap.

MATERIAL: Reuse the opaque native RO windows, existing card faces and pixel characters. GROUND: Preserve Orc Village's natural ground and incumbent high-contrast light panels.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance. This is an ordinary extension; preserve the existing visual system and do not create or rewrite DESIGN.md.


## Previous duel build verification — 2026-12-14

- Full unit suite: 662/662 passed. Deployment checks: 111 cached files, 95 JavaScript files.
- Real two-client manual draft: each player made twenty native skill choices and twenty native chest choices; one ready player did not start combat, both ready started the shared countdown. Native attacks and opponent visual replay, partial-draft and active-combat reload, shared result, return to town and unchanged character/pet/account saves passed.
- Real town inbox direct invitation/acceptance and decline passed. Existing monster-transfer character 1v1 regression passed.
- Reactive native fixture: Bastion absorbed without HP loss, High Orc reflection returned once against its original receipt, and Heal received exactly one half-strength acknowledgement. Server tests cover shield refill prevention, reflection chains, evasion, timed defensive buffs, limits, invalid packets, admission capabilities, disconnects, leaving and timeout.
- Inspected 25 captures across 1280×900, 390×844 and 844×390. Native card/status overlap in short landscape was corrected in a scoped rule and recaptured; irrelevant treasure/money/kill chips are hidden only in direct duels. The existing RO assets, fonts, control grammar and card animation remain.
- Fresh finish review returned **fix** for F1 only (long English name wrapping). Added `overflow-wrap: anywhere` to the duel status paragraph; recaptured the same three battle views using the legal sixteen-character name WWWWWWWWWWWWWWWW. Runtime width assertions passed. Reviewer verdict pass: **ship**, F1 **resolved**; no new defect hunt.
- One detector run returned zero findings on changed UI JS. Final narrow CSS rules were reviewed visually. Unrelated pre-existing contrast findings remain standing; no ignores were added. No new rasters, DESIGN.md rewrite, production deployment or Oracle restart.


## Entry visibility follow-up verification — 2026-12-14

- `DUEL_UI_ENABLED=false` hides the public create-duel and selected-player invitation actions and omits town duel-availability advertising. Core/backend behavior and existing room/link handling are preserved.
- The production-default browser run confirmed absence of both actions at desktop 1280×900, portrait 390×844 and landscape 844×390, with ordinary co-op and 1v1/2v2 monster-transfer actions retained. All six captures were opened and checked; no empty action slots or new clipping.
- A separate local-only enabled-flag response restored the invitation/decline flow. Functional duel browser cases enable the flag only in their test responses, so retained gameplay coverage remains available while public UI is hidden.
- Full unit suite: 667/667 passed. Lightweight deployment check: 111 cached files / 95 JavaScript files. One changed-UI detector scan: zero findings; no ignores added. Unrelated pre-existing cross-page findings remain standing.
- Fresh finish reviewer disposition: **ship**, no material fixes. Established visual system preserved. No deployment or Oracle restart.
