import {Vector3} from 'three'

// Post rounds. Points are hung in open air, mostly down the middle of streets.
// test/routes.mjs checks that every hoop is clear of walls and reachable.
const V = Vector3
export const HOOP = 7
export const ROUTES = [
  {id: 'milk', name: 'Milk round', flag: 'M', note: 'One avenue, one corner. Learn the rhythm.', hour: 'morning', from: [91, 22, 392], yaw: 0,
    hoops: [[91, 26, 322], [91, 31, 252], [91, 25, 182], [91, 33, 112], [91, 27, 42], [91, 34, -30], [91, 36, -98], [163, 32, -98], [163, 26, -170], [163, 28, -240]]},
  {id: 'canal', name: 'Canal express', flag: 'C', note: 'Low over the water, eleven bridges.', hour: 'golden', from: [0, 26, 408], yaw: 0,
    hoops: [[0, 19, 350], [0, 27, 298], [0, 17, 226], [0, 28, 154], [0, 17, 82], [0, 30, 10], [0, 18, -62], [0, 32, -134], [0, 17, -206], [0, 30, -278], [0, 18, -350], [0, 34, -422]]},
  {id: 'lantern', name: 'Lantern Row', flag: 'L', note: 'Tight turns through the old quarter.', hour: 'night', from: [-91, 24, 392], yaw: 0,
    hoops: [[-91, 27, 334], [-91, 24, 272], [-163, 29, 262], [-163, 25, 192], [-235, 30, 190], [-235, 24, 262], [-235, 31, 334], [-307, 27, 334], [-307, 24, 250], [-307, 30, 150]]},
  {id: 'crane', name: 'Crane line', flag: 'D', note: 'Booms, masts and a long drop to the ferry lanes.', hour: 'golden', from: [440, 56, 440], yaw: 1.57,
    hoops: [[373, 38, 432], [283, 46, 432], [193, 34, 432], [103, 44, 432], [20, 36, 448], [-60, 34, 470], [-108, 38, 516], [-150, 46, 518], [-196, 36, 516], [-246, 12, 512]]},
  {id: 'exchange', name: 'Exchange mail', flag: 'X', note: 'Up the towers, over the top, and all the way down.', hour: 'morning', from: [91, 30, 100], yaw: 0,
    hoops: [[91, 40, 42], [91, 58, -20], [91, 78, -80], [91, 96, -140], [120, 116, -170], [163, 132, -150], [163, 112, -98], [163, 84, -40], [163, 52, 20], [163, 26, 82], [163, 24, 150]]},
  {id: 'night', name: 'Night mail', flag: 'N', note: 'The long way round. Everything you know.', hour: 'night', from: [23, 26, 406], yaw: -1.57,
    hoops: [[91, 28, 406], [160, 30, 406], [235, 32, 390], [235, 27, 318], [235, 33, 246], [235, 27, 174], [235, 36, 102], [235, 44, 30], [235, 48, -26], [163, 50, -26], [163, 44, -98], [163, 38, -170], [163, 36, -242], [91, 38, -242], [91, 30, -314], [91, 32, -386], [0, 26, -386], [-91, 30, -386], [-91, 34, -340], [-91, 28, -275], [-91, 34, -210], [-91, 28, -140], [-91, 32, -70]]}
]

export function layout(route) {
  const from = new V(...route.from), p = route.hoops.map(h => new V(...h)), hoops = []
  let length = 0
  p.forEach((at, i) => {
    const before = i ? p[i - 1] : from, after = p[i + 1] || at, d = new V().subVectors(at, before).normalize()
    if (after !== at) d.add(new V().subVectors(after, at).normalize())
    d.y *= .5; hoops.push({at, dir: d.normalize()}); length += at.distanceTo(before)
  })
  const par = k => Math.round((length / k + 2.5) * 2) / 2
  return {from, hoops, length, gold: par(27), silver: par(20.5), bronze: par(12)}
}
export const medal = (l, t) => t <= l.gold ? 3 : t <= l.silver ? 2 : t <= l.bronze ? 1 : 0

// Twenty-four signal lanterns, spread over the town's odd corners.
export function lanternSpots(plan) {
  const spots = [], far = p => spots.every(s => s.distanceTo(p) > 78)
  const kinds = ['boom', 'tower', 'mast', 'lantern', 'bridge', 'pylon', 'ship', 'crane', 'ridge', 'yard']
  for (const kind of kinds) { let n = 0; const most = {pylon: 5, tower: 2, boom: 2, bridge: 1, ridge: 3, crane: 1, yard: 0}[kind] ?? 1; for (const p of plan.perches) { if (n >= most) break; const v = new V(p.x, p.y, p.z); if (p.kind === kind && far(v)) { spots.push(v); n++ } } }
  const roofs = plan.perches.filter(p => p.kind === 'roof').sort((a, b) => (a.x * 7.3 + a.z * 3.1 + a.y * 11.7) % 97 - (b.x * 7.3 + b.z * 3.1 + b.y * 11.7) % 97)
  for (const p of roofs) { if (spots.length >= 24) break; const v = new V(p.x, p.y, p.z); if (far(v)) spots.push(v) }
  return spots.slice(0, 24)
}
