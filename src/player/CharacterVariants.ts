/**
 * Original explorer designs. Variant 00 is the hero from the Phase 1 brief;
 * 01–24 follow the user's "Voxel Adventurer" concept sheet.
 */
export type HairStyle = 'short' | 'spiky' | 'ponytail' | 'buns' | 'curly' | 'afro' | 'braids' | 'long' | 'swept' | 'flame' | 'none';
export type HatStyle = 'none' | 'explorer' | 'cowboy' | 'straw' | 'tricorn' | 'chef' | 'cap' | 'helmet' | 'hood' | 'catHood' | 'furHood';
export type Eyewear = 'none' | 'gogglesUp' | 'gogglesDown' | 'glasses' | 'eyepatch' | 'diveMask';
export type Emblem = 'none' | 'bolt' | 'snowflake' | 'paw' | 'star' | 'heart' | 'leaf' | 'utensils' | 'pixel' | 'flame' | 'badge';

export interface CharacterVariant {
  id: number;
  name: string;
  skin: number;
  hair: number;
  hair2?: number;
  hairStyle: HairStyle;
  eyes: number;
  jacket: number;
  jacketTrim: number;
  shirt: number;
  pants: number;
  shorts?: boolean;
  boots: number;
  soles: number;
  gloves: number;
  backpack: number;
  bedroll?: number;
  hat: HatStyle;
  hatColor?: number;
  hatColor2?: number;
  eyewear: Eyewear;
  eyewearColor?: number;
  headband?: number;
  scarf?: number;
  mask?: number;
  cape?: number;
  headphones?: number;
  mustache?: number;
  freckles?: boolean;
  facePaint?: number;
  emblem: Emblem;
  emblemColor?: number;
  furCollar?: number;
  overalls?: boolean;
  coat?: boolean; // long coat (lab coat / pirate coat)
  armor?: boolean;
  feather?: number;
  flower?: number;
  swords?: boolean;
  tank?: boolean;
  flippers?: boolean;
  rope?: boolean;
  belt: number;
}

const SKIN = { light: 0xf2c6a0, tan: 0xe0a87c, mid: 0xc98a5e, deep: 0x8d5a3b, pale: 0xf6d4b8 };

const base = {
  eyes: 0x2b2b3a, gloves: 0x3a3a46, belt: 0x5a3b22, soles: 0x2a2320, eyewear: 'none' as Eyewear, hat: 'none' as HatStyle, emblem: 'none' as Emblem,
};

export const CHARACTER_VARIANTS: CharacterVariant[] = [
  { ...base, id: 0, name: 'Rex Ranger (Hero)', skin: SKIN.light, hair: 0x4a2c1a, hairStyle: 'swept', jacket: 0x7b3fc4, jacketTrim: 0x5a2b96, shirt: 0xe6d3a8, pants: 0x3b3a36, boots: 0x7a4a26, backpack: 0x8a5a2e, bedroll: 0x4f7a3a, gloves: 0x5a3b22 },
  { ...base, id: 1, name: 'Blaze Runner', skin: SKIN.light, hair: 0x8a4a1c, hairStyle: 'spiky', jacket: 0xd23232, jacketTrim: 0xf2f2f2, shirt: 0xf4f4f4, pants: 0x26262c, boots: 0xd83a3a, soles: 0xf2f2f2, backpack: 0x7a4a26, bedroll: 0x8a6a40, scarf: 0xf2f2f2 },
  { ...base, id: 2, name: 'Violet Spark', skin: SKIN.light, hair: 0x8a3ad8, hairStyle: 'ponytail', jacket: 0xf2b630, jacketTrim: 0xc98a16, shirt: 0x6a3aa8, pants: 0x4a4a58, shorts: true, boots: 0x9a4ae0, backpack: 0x6a4a8a, eyewear: 'gogglesUp', eyewearColor: 0x3a3a46, facePaint: 0xb04ae0 },
  { ...base, id: 3, name: 'Sky Scout', skin: SKIN.light, hair: 0xf2c230, hairStyle: 'spiky', jacket: 0x2a62c8, jacketTrim: 0x1a3a8a, shirt: 0xf0f0f0, pants: 0x3a5a8a, shorts: true, boots: 0x3a3a46, backpack: 0x7a4a26, bedroll: 0x9a6a3a, headband: 0x2a62c8, scarf: 0x2a6ad8 },
  { ...base, id: 4, name: 'Dusty Trails', skin: SKIN.tan, hair: 0x3a2416, hairStyle: 'short', jacket: 0xc8a070, jacketTrim: 0x9a7a4e, shirt: 0xd8b888, pants: 0x7a5a3a, boots: 0x6a3e1e, backpack: 0x7a4a26, bedroll: 0x6a4a2a, hat: 'explorer', hatColor: 0x8a5a2e, hatColor2: 0x5a3a1e, scarf: 0xc83a2a },
  { ...base, id: 5, name: 'Rosie Rocket', skin: SKIN.light, hair: 0xf06aa8, hairStyle: 'buns', jacket: 0x2a2a32, jacketTrim: 0xf06aa8, shirt: 0xf8a8cc, pants: 0x2a2a32, shorts: true, boots: 0xe04a90, backpack: 0xe86aa0, bedroll: 0xf8a8cc, eyewear: 'gogglesUp', eyewearColor: 0x4a4a58, emblem: 'heart', emblemColor: 0xf04a8a },
  { ...base, id: 6, name: 'Pixel Pulse', skin: SKIN.light, hair: 0x4ad83a, hairStyle: 'spiky', jacket: 0x5ad84a, jacketTrim: 0x2a8a2a, shirt: 0x5ad84a, pants: 0x26262c, boots: 0x4ad83a, backpack: 0x2a6a2a, headphones: 0x3a3a46, emblem: 'pixel', emblemColor: 0x1e5a1e },
  { ...base, id: 7, name: 'Shadow Drift', skin: SKIN.pale, hair: 0xd8d0f0, hairStyle: 'spiky', jacket: 0x3a3048, jacketTrim: 0x8a4ad8, shirt: 0x2a2432, pants: 0x2a2432, boots: 0x6a3aa8, backpack: 0x3a3048, bedroll: 0x6a3aa8, mask: 0x1e1a24, cape: 0x6a2ac8, emblem: 'badge', emblemColor: 0x8a4ad8 },
  { ...base, id: 8, name: 'Canyon Kid', skin: SKIN.mid, hair: 0x3a2214, hairStyle: 'curly', jacket: 0xf07a1e, jacketTrim: 0xc85a10, shirt: 0xf0f0f0, pants: 0x26262c, boots: 0xf07a1e, soles: 0xf0f0f0, backpack: 0x7a4a26, bedroll: 0x8a5a2e, eyewear: 'gogglesDown', eyewearColor: 0xf09a1e },
  { ...base, id: 9, name: 'Meadow Mae', skin: SKIN.light, hair: 0xe0401e, hairStyle: 'braids', jacket: 0x4a9a3a, jacketTrim: 0x2a6a2a, shirt: 0xf4ecd8, pants: 0x4a9a3a, overalls: true, boots: 0x3a6a2a, backpack: 0x9a6a3a, hat: 'straw', hatColor: 0xf0c850, hatColor2: 0xc89a30, flower: 0xf06aa8, freckles: true, emblem: 'leaf', emblemColor: 0xf2a030 },
  { ...base, id: 10, name: 'Frost Byte', skin: SKIN.light, hair: 0x2a6ae8, hairStyle: 'spiky', jacket: 0xf0f4f8, jacketTrim: 0x3ac8e8, shirt: 0x1e2a3a, pants: 0x1e2a3a, coat: true, boots: 0x2a2a32, soles: 0x3ac8e8, backpack: 0x3a8ab8, eyewear: 'gogglesUp', eyewearColor: 0x3a3a46, emblem: 'badge', emblemColor: 0x3ae8f0 },
  { ...base, id: 11, name: 'Polar Pip', skin: SKIN.light, hair: 0x4a2c1a, hairStyle: 'none', jacket: 0x2a6ad8, jacketTrim: 0xf4ecdc, shirt: 0x2a6ad8, pants: 0x2a3a5a, boots: 0x6a4a2a, backpack: 0x8a5a2e, hat: 'furHood', hatColor: 0x2a6ad8, hatColor2: 0xf4ecdc, eyewear: 'gogglesDown', eyewearColor: 0x3ab8f0, emblem: 'snowflake', emblemColor: 0xffffff, furCollar: 0xf4ecdc },
  { ...base, id: 12, name: 'Captain Cove', skin: SKIN.tan, hair: 0x3a2214, hairStyle: 'short', jacket: 0xb02a2a, jacketTrim: 0xe8b830, shirt: 0xf0e8d8, pants: 0x2a2a32, coat: true, boots: 0x5a3418, backpack: 0x5a3418, hat: 'tricorn', hatColor: 0x2a2228, hatColor2: 0xe8b830, feather: 0xe03030, eyewear: 'eyepatch', eyewearColor: 0x1a1a1a, emblem: 'badge', emblemColor: 0xe8b830 },
  { ...base, id: 13, name: 'Kit Whiskers', skin: SKIN.light, hair: 0x2a1a2a, hairStyle: 'short', jacket: 0x9a4ae0, jacketTrim: 0x7a2ac0, shirt: 0x9a4ae0, pants: 0x26262c, shorts: true, boots: 0xa85af0, soles: 0xf0f0f0, backpack: 0x6a3aa8, hat: 'catHood', hatColor: 0x9a4ae0, hatColor2: 0xf0a8d8, emblem: 'paw', emblemColor: 0xffffff, facePaint: 0xe070c0 },
  { ...base, id: 14, name: 'Summit Sam', skin: SKIN.light, hair: 0x1ab0b0, hairStyle: 'short', jacket: 0x5a8a3a, jacketTrim: 0xf07a1e, shirt: 0xf07a1e, pants: 0x7a7a4a, shorts: true, boots: 0x8a5a2e, backpack: 0x2a7a6a, bedroll: 0xf07a1e, hat: 'cap', hatColor: 0x1aa8a8, hatColor2: 0xf0f0f0 },
  { ...base, id: 15, name: 'Volt Vance', skin: SKIN.light, hair: 0xf2c230, hairStyle: 'spiky', jacket: 0xd02a2a, jacketTrim: 0x26262c, shirt: 0x26262c, pants: 0x26262c, boots: 0xd83a3a, soles: 0xf0f0f0, backpack: 0x26262c, eyewear: 'gogglesUp', eyewearColor: 0xd83a3a, emblem: 'bolt', emblemColor: 0xf2d230 },
  { ...base, id: 16, name: 'Sunny Sol', skin: SKIN.deep, hair: 0x2a1a10, hairStyle: 'afro', jacket: 0xd8b070, jacketTrim: 0xb08a4a, shirt: 0xd8b070, pants: 0x5a3a22, boots: 0x5a3418, backpack: 0x7a4a26, headband: 0xf2c230, emblem: 'badge', emblemColor: 0x3aa86a },
  { ...base, id: 17, name: 'Prism Pop', skin: SKIN.pale, hair: 0x5ac8f0, hair2: 0xf06aa8, hairStyle: 'long', jacket: 0xf4f4f8, jacketTrim: 0xa86af0, shirt: 0xf4f4f8, pants: 0x4a8ae0, shorts: true, boots: 0xf06aa8, soles: 0xf0f0f0, backpack: 0x8a6ae0, emblem: 'star', emblemColor: 0xf2d230, flower: 0xf2d230 },
  { ...base, id: 18, name: 'Deep Delver', skin: SKIN.tan, hair: 0x3a2416, hairStyle: 'none', jacket: 0x5a5a62, jacketTrim: 0xe8b020, shirt: 0x3a3a42, pants: 0x3a3a42, armor: true, boots: 0xe8b020, backpack: 0xd89a20, hat: 'helmet', hatColor: 0x6a6a72, hatColor2: 0xf2e060 },
  { ...base, id: 19, name: 'Lasso Lou', skin: SKIN.light, hair: 0xf0c040, hairStyle: 'long', jacket: 0x9a6a3a, jacketTrim: 0x6a4422, shirt: 0x5a8ac8, pants: 0x4a6a9a, shorts: true, boots: 0x7a4a26, backpack: 0x7a4a26, hat: 'cowboy', hatColor: 0x8a5a2e, hatColor2: 0x5a3a1e, scarf: 0xc83a2a, rope: true, facePaint: 0xc83a2a },
  { ...base, id: 20, name: 'Leaf Shade', skin: SKIN.light, hair: 0x1a1a1a, hairStyle: 'none', jacket: 0x26302a, jacketTrim: 0x5ae03a, shirt: 0x1e221e, pants: 0x1e221e, boots: 0x4ad83a, backpack: 0x26302a, hat: 'hood', hatColor: 0x26302a, hatColor2: 0x5ae03a, mask: 0x161816, swords: true, emblem: 'leaf', emblemColor: 0x5ae03a },
  { ...base, id: 21, name: 'Chef Basil', skin: SKIN.light, hair: 0x5a3418, hairStyle: 'short', jacket: 0xf4f4f0, jacketTrim: 0xd8d8d0, shirt: 0xf4f4f0, pants: 0x3a3a42, boots: 0x5a3418, backpack: 0x7a4a26, hat: 'chef', hatColor: 0xf8f8f4, mustache: 0x4a2c16, scarf: 0xd83030, emblem: 'utensils', emblemColor: 0x8a6a4a, gloves: 0xf0e0c8 },
  { ...base, id: 22, name: 'Reef Diver', skin: SKIN.light, hair: 0x3a2416, hairStyle: 'short', jacket: 0x26303a, jacketTrim: 0x2a8ae0, shirt: 0x26303a, pants: 0x26303a, shorts: true, boots: 0xf2c230, backpack: 0x2a8ae0, eyewear: 'diveMask', eyewearColor: 0x3a3a46, tank: true, flippers: true, emblem: 'badge', emblemColor: 0x3ac8e8, gloves: 0x26303a },
  { ...base, id: 23, name: 'Professor Plum', skin: SKIN.light, hair: 0x2a1a3a, hairStyle: 'buns', jacket: 0xf4f4f8, jacketTrim: 0x9a4ae0, shirt: 0x9a4ae0, pants: 0x3a2a4a, coat: true, boots: 0x6a3aa8, backpack: 0x8a4ac8, eyewear: 'glasses', eyewearColor: 0x2a2a32, emblem: 'badge', emblemColor: 0xe070c0 },
  { ...base, id: 24, name: 'Ember Fang', skin: SKIN.tan, hair: 0xf0501e, hair2: 0xf2c230, hairStyle: 'flame', jacket: 0x26262c, jacketTrim: 0xf06a1e, shirt: 0x3a2a26, pants: 0x26262c, boots: 0x3a2a26, soles: 0xf06a1e, backpack: 0x5a3418, furCollar: 0x8a5a3a, emblem: 'flame', emblemColor: 0xf06a1e, facePaint: 0xd83a1e },
];

export function getVariant(id: number): CharacterVariant {
  return CHARACTER_VARIANTS.find((v) => v.id === id) ?? CHARACTER_VARIANTS[0];
}
