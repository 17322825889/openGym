import { campusTemplates } from '../lib/campus-equipment.js'

export default function CampusEquipmentTemplates({ selected, onSelect }) {
  return <div role="group" aria-label="器械模板" className="chips" style={{ marginBlock: 12 }}>
    {campusTemplates.map(template => <button key={template.id} type="button"
      className={'chip' + (selected === template.id ? ' on' : '')} aria-pressed={selected === template.id}
      onClick={() => onSelect(template)}>{template.name}</button>)}
  </div>
}
