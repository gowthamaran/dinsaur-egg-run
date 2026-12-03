import { PHASE3_PRICES } from '../config/Phase3Config';
import { reducePrice } from '../config/Phase4Config';
import { CHARACTER_VARIANTS, type CharacterVariant } from './CharacterVariants';

/**
 * Twelve unlockable skins built on the original explorer rig (same proportions,
 * same bones → every animation, crouch, carry, training and riding pose works).
 * Purely cosmetic: no gameplay stats.
 */
export interface SkinDef { id: number; name: string; cost: number; speedLevel?: number; variant: CharacterVariant }

const V = (id: number) => CHARACTER_VARIANTS.find((v) => v.id === id) ?? CHARACTER_VARIANTS[0];
const mk = (id: number, name: string, cost: number, base: number, o: Partial<CharacterVariant>, speedLevel?: number): SkinDef => ({
  id, name, cost, speedLevel, variant: { ...V(base), ...o, id: 100 + id, name },
});

export const SKINS: SkinDef[] = [
  mk(0, 'Original Explorer', 0, 0, {}),
  mk(1, 'Red Adventurer', 500, 0, { jacket: 0xd23232, jacketTrim: 0x8a1a1a, backpack: 0x5a3418, bedroll: 0xe8dcc0, scarf: 0xf2f2f2 }),
  mk(2, 'Blue Runner', 1000, 3, { jacket: 0x2a62c8, jacketTrim: 0xf2f2f2, shirt: 0xf0f0f0, boots: 0x2a6ad8, soles: 0xf2f2f2, headband: 0xf2f2f2 }),
  mk(3, 'Jungle Ranger', 2500, 4, { jacket: 0x4a7a32, jacketTrim: 0x2a4a1a, shirt: 0xc8b888, pants: 0x5a5a32, hat: 'explorer', hatColor: 0x6a7a3a, hatColor2: 0x3a4a22, scarf: 0x2a5a2a, emblem: 'leaf', emblemColor: 0x9ae06a }),
  mk(4, 'Desert Explorer', 5000, 4, { jacket: 0xe0c48a, jacketTrim: 0xb08a4a, shirt: 0xf4ecd8, pants: 0xc8a070, hat: 'explorer', hatColor: 0xf2e0b0, hatColor2: 0xb08a4a, scarf: 0xe8dcc0, eyewear: 'gogglesUp', eyewearColor: 0x6a4a2a }),
  mk(5, 'Arctic Explorer', 10000, 11, { jacket: 0xf0f4f8, jacketTrim: 0x8ad8f8, hatColor: 0xf0f4f8, hatColor2: 0xc8e8f8, furCollar: 0xffffff, emblem: 'snowflake', emblemColor: 0x3ab8f0 }),
  mk(6, 'Golden Adventurer', 25000, 0, { jacket: 0xe8b828, jacketTrim: 0xb07a10, shirt: 0xfff0b0, pants: 0x5a4a22, boots: 0xc8961e, backpack: 0xb07a10, bedroll: 0xfff0b0, gloves: 0xe8b828, emblem: 'star', emblemColor: 0xffffff }),
  mk(7, 'Pirate Explorer', 50000, 12, {}),
  mk(8, 'Crystal Guardian', 100000, 17, { jacket: 0x8ae0f8, jacketTrim: 0xb070f0, shirt: 0xe8fcff, pants: 0x5a3aa8, shorts: false, boots: 0x8a5af0, backpack: 0x6a4ad8, cape: 0x8ae0f8, emblem: 'star', emblemColor: 0xb070f0 }),
  mk(9, 'Lava Warrior', 250000, 24, { jacket: 0x2a1a16, jacketTrim: 0xff6a1e, pants: 0x2a1a16, cape: 0xd83a1e }),
  mk(10, 'Galaxy Explorer', 500000, 7, { jacket: 0x1e1a4a, jacketTrim: 0x8a6af0, shirt: 0x2a2060, pants: 0x1a1640, boots: 0x6a4ae0, cape: 0x3a2a8a, hair: 0xe8e0ff, mask: undefined, emblem: 'star', emblemColor: 0xffffff }),
  mk(11, 'Supreme Runner', 0, 15, { jacket: 0xf2f2f8, jacketTrim: 0xf2c230, shirt: 0x26262c, boots: 0xf2c230, soles: 0x26262c, emblem: 'bolt', emblemColor: 0xf2c230, cape: 0xf2c230 }, 50),
];

// Phase 4: one-time 90% reduction on the static skin price registry.
PHASE3_PRICES.skins = SKINS.map((k) => k.cost);
SKINS.forEach((k) => { k.cost = reducePrice(k.cost); });

export function skinVariant(skinId: number, classicVariant = -1): CharacterVariant {
  if (classicVariant >= 0) return V(classicVariant);
  return (SKINS.find((s) => s.id === skinId) ?? SKINS[0]).variant;
}
