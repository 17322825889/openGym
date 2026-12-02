import { newProfile } from './equipment.js'

export const campusTemplates = [
  { id: 'dorm', name: '宿舍徒手', equipment: ['body weight'] },
  { id: 'campus', name: '校园健身房', equipment: ['body weight', 'dumbbell', 'barbell', 'bench', 'adjustable bench', 'pull-up bar', 'cable'] }
]

export function addCampusGym(S, template, equipment, name = template.name) {
  const profile = { ...newProfile(name), campusTemplate: template.id, equipment: [...equipment] }
  S.equipProfiles = [...(S.equipProfiles || []), profile]
  return profile
}
