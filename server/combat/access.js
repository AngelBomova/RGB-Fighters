import { roster } from './moves.js'

const exclusive = new Map([['Rainbow','rainbow'],['Transparent','transparent'],['Monochrome','monochrome']])
const unrestricted = new Set(['Angel','Server Owner','Sebas','Austin7','Jinxy'])
const regular = roster.filter(color => !Array.from(exclusive.values()).includes(color))

export const forcedColor = username => exclusive.get(username)
export const allColors = username => unrestricted.has(username)
export function selectionColors(username, ownSlot=true) {
  const forced = ownSlot && forcedColor(username)
  return forced ? [forced] : allColors(username) ? roster : regular
}
