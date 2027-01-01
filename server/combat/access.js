import { roster } from './moves.js'

const exclusive = new Map([['Rainbow','rainbow'],['Transparent','transparent'],['Monochrome','monochrome']])
export const panelUsers = ['Server Owner','Rainbow','Transparent','Monochrome']
const unrestricted = new Set(['Angel','Server Owner','Sebas','Austin7','Jinxy'])
const bosses = new Set(exclusive.values())
export const isBoss = color => bosses.has(color)
const regular = roster.filter(color => !isBoss(color))

export const forcedColor = username => exclusive.get(username)
export const allRegularColors = username => unrestricted.has(username)
export const hardClearCount = keys => roster.filter(color=>keys.includes('ladder:'+color+':hard')).length

export function fighterUnlocked(username,color,keys,wins) {
  if (isBoss(color)) return forcedColor(username) === color
  if (!regular.includes(color)) return false
  if (allRegularColors(username)) return true
  if (color==='brown') return !!username && hardClearCount(keys)>=5
  if (color==='pink') return !!username && Number(wins)>=50
  return true
}

export function hasSecondFatal(username,keys,color) {
  return !!username && (allRegularColors(username) || !!forcedColor(username) || keys.includes('ladder:'+color+':hard'))
}

export function selectionColors(username, ownSlot=true) {
  const forced = ownSlot && forcedColor(username)
  return forced ? [forced] : [...regular]
}

export function selectScreenColors(username, ownSlot=true) {
  const colors = selectionColors(username, ownSlot)
  if (colors.length === 1) return colors
  return ['red', 'green', 'blue', ...colors.slice(3)]
}
