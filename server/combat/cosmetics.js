import { allRegularColors, forcedColor } from './access.js'

export const items = {
  Hats: {headband:['Headband',1], santa:['Santa Hat',2], tophat:['Top Hat',2], kabuto:['Samurai Helmet',4], crown:['Rainbow Crown']},
  Shirts: {hoodie:['Hoodie',1], varsity:['Varsity Jacket',2], reactor:['Reactor Armor',4]},
  Pants: {champion:['Champion Boxing Shorts'], shorts:['Shorts',1], cargo:['Cargo Pants',1], pulse:['Neon Joggers',3]},
  Shoes: {sneakers:['Sneakers',3], boots:['Combat Boots',2], wings:['Winged Shoes',4]},
}

export function owns(username,keys,id) {
  if (!id) return true
  if (!username) return false
  if (allRegularColors(username) || forcedColor(username)) return true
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
