---
version: 1
slug: "ro-survivors-frontend-2026-12-02-standalone-pvp-js"
primary_target: "ro-survivors-frontend-2026-12-02/standalone-pvp.js"
related_targets: ["ro-survivors-frontend-2026-12-02/standalone-party-ui.js","ro-survivors-frontend-2026-12-02/standalone-pvp-protocol.js","ro-survivors-frontend-2026-12-02/standalone-pvp-balance.js"]
---

# PvP Orc Village and gradual growth

Operate: current user request is 「血量 +10%、攻擊 +5%，可來回疊」 plus one extra native run chest per team every ten seconds; user confirmed the normal gold opening fee. The prior Orc Village map and natural-growth change remain. Preserve the established RO interface, named-party invitations, quick matches, native run chests and permanent-save isolation. No production deployment or Oracle restart.

## Direction contract

THESIS: All PvP entry paths start the same Orc Village battle with explicit per-transfer stacking and timed chest rules.

OWN-WORLD: Reuse the native gef_fild10 map, Orc Village residents and music, blue beveled RO windows and existing battle HUD. No new assets, identity, composition or motion.

STORY: Create, quick-match or accept a named challenge; read Orc Village and the current rules; load the same map on both sides at its native walkable entrance, keeping the initial players clear of the central tree/roof cluster; fight native orcs, collect EXP and run chests. Natural spawn strength grows to at most 2x HP and 1.5x attack over ten minutes. Forwarded monsters multiply current HP by 1.10 and attack by 1.05 on every trip; speed and defenses do not compound. Preserve precise current strength and lineage through retransmission, replica sync and captain handoff. Every ten seconds after combat starts, each team receives one extra native run chest, with normal gold fees and team sharing. Deliveries are receipted and deduplicated across resends and handoffs; original kill drops remain. Mismatched frontend/backend PvP versions refuse safely, while ordinary co-op stays compatible.

FIRST VIEWPORT: The existing PvP room summary and battle panel identify Orc Village. Room and HUD copy describe 10%/5% stacking, ten-second team chests, normal gold fees and the retained natural-growth curve. The native map/minimap and orc sprites prove the chosen location. Existing portrait card-picker adaptations remain. Verify 1v1 and 2v2 desktop/portrait plus room copy at landscape.

TYPE: Inherit native RO typography, hierarchy and buttons; update rule copy only.

MATERIAL: Reuse native wood-chest pickups and existing card faces. GROUND: Retain Orc Village and opaque incumbent RO panels.

FORM: seed: none (pinned). User specified the existing map and behavior change. Code-led extension, no comp or image-generation round.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance. This ordinary extension preserves the incumbent visual system and does not create or rewrite DESIGN.md.

## Previous map-change verification — 2026-12-14

- Full unit suite: 644/644 passed after integrating upstream #195/#196. Lightweight deployment checks: 109 cached files, 93 JavaScript files.
- Four-client fair PvP: 23 checks passed, including delivery deduplication, replica synchronization, captain handoff of the original strength basis, re-forwarding, elimination and return. One hundred forwarding round trips do not compound strength.
- Native character 1v1/2v2: equipped abilities and immutable snapshots, refresh recovery, walkable Orc Village entrance and completion passed. Named premade 2v2: original-party refusal/failed admission/refresh recovery, real EXP choices, team chests and permanent-save isolation passed.
- Real Orc Village spawn samples at 0/300/599 seconds: HP approximately 92/138/183.85, attack 7/8.75/10.49; speed 86 and both defenses unchanged. Native opening calibration is preserved.
- Rendered ten current room/battle captures across desktop, portrait and room landscape for both formats. Fresh finish reviewer verdict: **ship**, no material fixes. Detector returned zero findings on the changed UI source; unrelated pre-existing cross-page findings remain standing and no ignores were added.
- No new raster assets or visual-world changes. No production deployment or Oracle restart. Frontend and backend must adopt rules version 2 together.

Current change is code-led, seed: none (pinned), reusing native chest pickups and card faces. Direct-duel entry stays hidden. No new assets, layout or design-system changes; no production deployment or Oracle restart.


## Current stacking and timed-chest verification — 2026-12-14

- Full units: 682/682 passed. Deployment check: 112 cached files / 96 JavaScript files.
- Four-client fair PvP: all 23 checks passed, including exact three-second forwarding, repeated 10%/5% amplification, fractional max HP and attack on replicas, host handoff, permanent death, reconnect, elimination and unchanged permanent characters.
- Native 1v1 and 2v2 chest fixtures passed the ten-second boundary, one pickup per team, insufficient-gold rejection, original gold fee, actual native cards for each teammate only and permanent-save isolation. Real captain handoffs with duplicate deliveries did not spawn another box. Opening all prior boxes before a second handoff preserved the allocation cursor for the next delivery.
- Timed boxes use native collision placement below/left of a living team player so the right HUD does not hide them. Opened pickup IDs are synchronized; former-host dead copies are swept before resync so unopened boxes remain visible. The original 1e12 numeric limit stays, without a new gameplay multiplier cap.
- Opened and inspected all 18 room/drop/card captures for 1v1 and 2v2 at desktop 1280×900, portrait 390×844 and landscape 844×390. Only the screenshot fixture extends card decision time; production timing and fees are unchanged. Added a rendered map-name assertion after correcting a label issue found during inspection.
- Fresh finish reviewer disposition: **ship**, no material fixes. One changed-UI detector scan returned zero findings; no ignores added. Established RO identity, native art and card flow retained; no new raster assets or DESIGN.md changes. Unrelated pre-existing contrast findings remain standing.
- Rules version 3 / pvp-orc-v3 requires coordinated frontend/backend update; v2 peers refuse safely and ordinary co-op remains compatible. Direct-duel entry stays hidden. No production deployment or Oracle restart.
