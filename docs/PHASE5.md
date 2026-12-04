# Dino Baby Rescue: Phase 5 status

Branch `phase5-dino-baby-rescue`. Rollback tags: `phase3-stable`, `phase4-stable` (last Rob a Dinosaur build).

## Implemented (vertical slice, M1)
- Pure fixed-step simulation (`src/dbr/DbrSim.ts`, 30 Hz, seeded RNG): family arrivals with capacity per home tier, growth stages with adult graduation, partner state machine, raid scheduler with grace and concurrency cap, atomic target reservation, boundary-crossing rescue clock, delayed partner discovery (8 s / 2 s with alarm), security delay (capped 15 s), hold-to-rescue by danger band, reward idempotency by claim id, instant defeat (child returns to nest, deadline unchanged), permanent transformation, drop-by-hold, transactional purchases, treadmill XP, stamina milestones, save validation.
- Tick order is documented in code: ageing/arrivals, raid phases, deadlines, hold completion, income. A deadline expiring on the same tick as a completing hold wins.
- Scene (`src/dbr/DbrGame.ts`, `World.ts`, `voxel.ts`): one island (Meadow Haven), cottage home, fenced garden with breach gap, stall, treadmill, security station, nest 60 m away with two side trails, one species (Mossback, Gentle band), partner NPC, children, guardian chase with telegraphed attack (0.6 s windup, hit window, recovery), footprint route clue, delivery ring, day/night, HUD, family/home/training/map panels, title screen, pause menu, sound and reduced-motion settings, adaptive render scale.
- Save: `rad:dbr_save_v1` with `_bak` copy, atomic-style replace, corrupted-save fallback, reload restores remaining deadline and never keeps a carried child (it returns to the nest).
- Legacy migration (`src/dbr/migrate.ts`): cash 1:1, speed XP kept but capped at level 30, old dinosaurs/eggs archived (never converted), compensation $10 per old dinosaur capped at $500. The legacy key `rad:save_v3` is never modified (it is the rollback backup).

## Not implemented yet (do not treat as done)
- 59 further species (registry has 1), islands 2 to 5, bosses, companions, riding, quests, teleport and island switching, home tier switching between islands.
- Crouch requirement for rescue, raptor/flyer/swimmer/burrower strategies, navmesh pathfinding (dino routes are fixed lines), night species schedules, multiple concurrent raids.
- Original audio assets (only synthesized beeps), texture atlas (procedural 16x16 pixel textures), LOD/instancing, per-species animation sets.
- Platform review (CrazyGames / YouTube Playables), real-device testing, 30-minute soak, FPS/memory measurements.

## Balance configuration
All values are in `src/dbr/config.ts` (bands, homes, security, raid, training, species).

## Asset provenance
No third-party art, audio or fonts. Geometry is built from boxes in code; textures are generated on a canvas; sounds are Web Audio oscillators. Species names are working labels and need a trademark check before release.

## Rollback
Promote Vercel deployment `dpl_95vG48Z8a68h8xdEST9evHCyw2Dp` (Phase 4) or `dpl_2KNQCYZ9JcsB9mCi2HXKEv2uuszX` (Phase 3), or redeploy the git tags above.
