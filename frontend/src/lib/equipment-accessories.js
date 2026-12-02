// Pieces of kit the catalogue never names as an exercise's equipment — "dumbbell bench press" is
// tagged `dumbbell`, yet it needs a bench; "chin-up" is tagged `body weight`, yet it needs a bar.
// Mostly read off the exercise name instead of stored on 1,300 rows; the ones the name does not
// give away (a dumbbell fly lies on a bench, an inverted row hangs under a bar) carry `nd` from the
// catalogue's "needs". They sit in the profile checklist beside the real equipment values.
// "adjustable bench" (1.4.5): one that tilts, for the incline and decline work a flat bench can't do.
export const ACCESSORIES = ['bench', 'adjustable bench', 'pull-up bar']

// Machines that carry their own seat, bar or bench: "lever incline chest press" needs no bench.
const SELF_CONTAINED = new Set(['leverage machine', 'sled machine', 'assisted'])

// "Incline" and "decline" in a name that is not about lying or sitting on a bench: a push-up with
// the hands up on something (a box, a wall, a Smith bar, a chair), a plank, a pushdown, a push press,
// a jump. A flat bench or any step does those, or nothing at all does.
const NO_TILT_BENCH = /push[- ]?ups?\b|pushups?\b|plank|pushdown|push press|jump|against (the |a )?wall|on (a )?box|chair|smith bar|suspender|stability ball|step[- ]?up|treadmill|walk|run\b|sprint|bike|cycl/

// Which accessories an exercise needs, e.g. ['bench', 'adjustable bench'] for "dumbbell incline
// bench press" and ['bench'] for "dumbbell bench press". Incline and decline work on a bench needs
// one that tilts (#1.4.5 "flat vs adjustable"), so a flat-bench gym is not offered it.
export function accessoriesOf(ex) {
  if (!ex.n || SELF_CONTAINED.has(ex.eq)) return []
  const n = ex.n.toLowerCase()
  const need = []
  const tilt = /\bincline\b|\bdecline\b/.test(n) && !NO_TILT_BENCH.test(n)
  if (/\bbench\b/.test(n) || tilt) need.push('bench')
  if (tilt) need.push('adjustable bench')
  if (/pull-up|pull up|chin-up|\bchin\b|hanging|dead hang|muscle-up|muscle up/.test(n)) need.push('pull-up bar')
  for (const a of Array.isArray(ex.nd) ? ex.nd : []) if (ACCESSORIES.includes(a) && !need.includes(a)) need.push(a)
  return need
}
