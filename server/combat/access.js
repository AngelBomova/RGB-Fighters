import { roster } from './moves.js'

const exclusive = new Map([['Rainbow','rainbow'],['Transparent','transparent'],['Monochrome','monochrome']])
const unrestricted = new Set(['Angel','Server Owner','Sebas','Austin7','Jinxy'])
const bosses = new Set(exclusive.values())
export const isBoss = color => bosses.has(color)
const regular = roster.filter(color => !isBoss(color))

export const forcedColor = username => exclusive.get(username)
export const allRegularColors = username => unrestricted.has(username)
export function selectionColors(username, ownSlot=true) {
  const forced = ownSlot && forcedColor(username)
  return forced ? [forced] : [...regular]
}
