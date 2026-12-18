import { allRegularColors, forcedColor } from './access.js'

export const items = {
  Hats: {headband:['Headband',1], santa:['Santa Hat',2], crown:['Rainbow Crown']},
  Shirts: {hoodie:['Hoodie',1]},
  Pants: {shorts:['Shorts',1]},
  Shoes: {sneakers:['Sneakers',3]},
}

export function owns(username,keys,id) {
  if (!id) return true
  if (!username) return false
  if (allRegularColors(username) || forcedColor(username)) return true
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
