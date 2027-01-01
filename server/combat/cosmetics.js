import { allRegularColors, forcedColor } from './access.js'

export const items = {
  Hats: {headband:['Headband',1], santa:['Santa Hat',2], tophat:['Top Hat',2], kabuto:['Samurai Helmet',4], crown:['Rainbow Crown'],
    beanie:['Pom Beanie',1], cowboy:['Outlaw Hat',3], halo:['Solar Halo',2], dragon:['Dragon Horns',4], first:['1v1 Champion Hat']},
  Shirts: {hoodie:['Hoodie',1], varsity:['Varsity Jacket',2], reactor:['Reactor Armor',4],
    sailor:['Sailor Tee',2], bolt:['Lightning Jersey',3], tank:['Training Tank',1], knight:['Royal Mail',4], heart:['2v2 Heart Shirt']},
  Pants: {champion:['Champion Boxing Shorts'], shorts:['Shorts',1], cargo:['Cargo Pants',1], pulse:['Neon Joggers',3],
    denim:['Cuffed Jeans',2], track:['Track Pants',1], guard:['Samurai Greaves',4], ember:['Flame Shorts',3]},
  Shoes: {sneakers:['Sneakers',3], boots:['Combat Boots',2], wings:['Winged Shoes',4],
    slides:['Pool Slides',1], skate:['Roller Skates',3], jet:['Jet Boots',4], spike:['Spiked Cleats',2]},
}

export function owns(username,keys,id) {
  if (!id) return true
  if (!username) return false
  if (allRegularColors(username) || forcedColor(username)) return true
  if(id==='first') return keys.includes('tournament:champion')
  if(id==='heart') return keys.includes('tournament:team-champion')
  if(id==='champion') return keys.includes('ladder:ultimate:hard') || keys.includes('ladder:ultimate:win')
  return keys.includes(id==='crown' ? 'online:rainbow' : 'cosmetic:'+id)
}

export function allowedOutfit(username,keys,requested) {
  const outfit={}
  for (const [slot,options] of Object.entries(items)) {
    const id=requested?.[slot]
    if (typeof id==='string' && Object.hasOwn(options,id) && owns(username,keys,id)) outfit[slot]=id
  }
  return outfit
}
