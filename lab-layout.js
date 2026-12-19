// One layout drives the scenery, patrol routes, rewards and Rapier surfaces.
export const lab = Number(globalThis.document?.body?.dataset.lab) || 0
export const themes = [
  null,
  {
    name: 'Skyborne',
    sky: '#409fea',
    fog: '#baddfa',
    metal: 0x3f5985,
    edge: 0xc1e4fc,
    trim: 0x171f44,
    light: 0x65eaff,
    paint: 0x7861d5,
    enemy: 0xff934d,
  },
  {
    name: 'Abyssal',
    sky: '#0a3a60',
    fog: '#106292',
    metal: 0x226389,
    edge: 0x5897ae,
    trim: 0x08213c,
    light: 0x40ffe4,
    paint: 0xd9a64e,
    enemy: 0xff5a35,
  },
  {
    name: 'Nightfall',
    sky: '#060e2a',
    fog: '#13386b',
    metal: 0x223e6b,
    edge: 0x5278ab,
    trim: 0x080f28,
    light: 0x4dcaff,
    paint: 0x555c99,
    enemy: 0xff365e,
  },
  {
    name: 'Helios',
    sky: '#a6eafa',
    fog: '#ceefff',
    metal: 0x849abb,
    edge: 0xe6f8ff,
    trim: 0x213150,
    light: 0x47faff,
    paint: 0xef5679,
    enemy: 0xff4061,
  },
]
export const theme = themes[lab]
// Open sky above the industrial underpasses. Local metres start at the west edge.
export const halfSpan = 810
export const stageHeight = 96
const point = (x, y) => ({ x: x - halfSpan, y })
export const entry = point(14, 36)
export const exit = point(1600, 22)
export const passages = [
  [240, 254, 24],
  [335, 348, 39],
  [335, 368, 6],
  [578, 601, 6],
  [878, 893, 6],
].map(([a, b, y]) => ({ left: a - halfSpan, right: b - halfSpan, y }))
// The live floor, not walker headroom, makes flight preferable.
export const passageHeight = 9
export function labDecks() {
  return [
    // Upper entry, return loop and the long split island.
    [0, 101, 25, 36],

    [30, 202, 10, 19],
    [115, 202, 30, 39],
    [189, 202, 19, 24],
    // Central neck and the two routes around the switchback.
    [240, 254, 0, 24],
    [240, 254, 24 + passageHeight, 54],
    [264, 287, 43, 54],
    [268, 306, 12, 24],
    [268, 289, 24, 31],
    [315, 324, 15, 39],
    [335, 348, 39 + passageHeight, 54],
    [335, 348, 6 + passageHeight, 39],
    [335, 368, 0, 6],
    [348, 368, 6 + passageHeight, 19],
    [348, 368, 28, 36],
    // Large open chamber with isolated machinery and upper/lower routes.
    [424, 436, 23, 31],
    [482, 510, 15, 31],
    [482, 510, 43, 54],
    [482, 510, 0, 6],
    // Descending final maze and low exit duct.
    [543, 563, 19, 43],
    [543, 563, 49, 54],
    [543, 563, 0, 6],
    [578, 601, 0, 6],
    [578, 601, 6 + passageHeight, 39],
    [578, 592, 46, 54],
    // The two 7 m service shafts admit a walker but exclude the rotor.
    [601, 633, 0, 6],
    [601, 626, 15, 54],
    [633, 659, 0, 19],
    // Upper flak lane and lower press hall.
    [675, 768, 15, 24],
    [704, 724, 46, 54],
    [739, 754, 0, 6],
    // Insulated stepping stones over the live trench.
    [784, 797, 3, 6],
    [808, 820, 9, 12],
    [832, 845, 3, 6],
    [878, 893, 0, 6],
    [878, 893, 6 + passageHeight, 54],
    [893, 934, 0, 6],
    [893, 927, 15, 54],
    [934, 1020, 0, 19],
    [965, 982, 30, 36],
    // Suspended blast shields force a descent over the low service route.
    [280, 365, 74, 96],
    [482, 510, 54, 72],
    [675, 690, 24, 54],
    [893, 927, 54, 72],
    // East ridge, switchback canyon and covered walker bypass.
    [1020, 1090, 0, 36],
    [1042, 1070, 36, 54],
    [1090, 1310, 0, 19],
    [1110, 1290, 78, 96],
    [1130, 1270, 31, 39],
    [1160, 1182, 39, 54],
    [1210, 1234, 59, 78],
    [1310, 1350, 0, 54],
    [1350, 1540, 0, 19],
    [1380, 1510, 31, 54],
    [1410, 1445, 54, 72],
    [1540, 1620, 0, 19],
  ].map(([l, r, bottom, top]) => ({ left: l - halfSpan, right: r - halfSpan, bottom, top }))
}
export function labRoutes(solids, add) {
  const patrol = (kind, x, y, r) => add(kind, x - halfSpan, y, r)
  for (const [i, [x, y, r]] of [
    // The entire upper launch deck (0-101 m) is a practice area.
    [53, 0, 13],
    [136, 0, 22],
    [74, 19, 12],
    [155, 19, 17],
    [155, 39, 14],
    [219, 0, 10],
    [276, 31, 6],
    [290, 0, 16],
    [297, 24, 5],
    [357, 19, 5],
    [399, 0, 15],
    [459, 0, 11],
    [495, 31, 9],
    [496, 6, 9],
    [529, 0, 8],
    [553, 6, 6],
    [589, 39, 6],
    [653, 19, 3],
    [682, 54, 5],
    [724, 0, 5],
    [758, 24, 6],
    [814, 12, 3],
    [866, 0, 6],
    [971, 19, 8],
    [1055, 54, 9],
    [1110, 19, 12],
    [1169, 54, 7],
    [1200, 19, 25],
    [1250, 39, 12],
    [1330, 54, 14],
    [1390, 19, 20],
    [1470, 19, 23],
    [1520, 19, 8],
  ].entries())
    patrol(['tank', 'rover', 'disc'][i % 3], x, y, r)
  for (const [x, y, r] of [
    // Isolated first encounters, then groups beyond the second island.
    [145, 55, 10],
    [126, 5, 9],
    [225, 32, 6],
    [218, 15, 8],
    [278, 37, 5],
    [303, 42, 6],
    [299, 6, 6],
    [355, 24, 4],
    [386, 21, 7],
    [398, 25, 6],
    [417, 39, 7],
    [450, 17, 8],
    [467, 35, 6],
    [501, 37, 5],
    [527, 14, 6],
    [553, 13, 5],
    [571, 28, 3],
    [566, 46, 5],
    [663, 34, 7],
    [704, 35, 8],
    [738, 32, 5],
    [799, 25, 7],
    [828, 21, 6],
    [863, 34, 6],
    [957, 27, 6],
    [987, 30, 4],
    [222, 76, 10],
    [313, 64, 19],
    [411, 71, 22],
    [493, 84, 15],
    [571, 68, 18],
    [652, 77, 16],
    [743, 66, 25],
    [832, 58, 24],
    [916, 85, 13],
    [999, 57, 13],
    [1095, 69, 17],
    [1142, 49, 9],
    [1195, 66, 10],
    [1242, 47, 15],
    [1306, 69, 14],
    [1380, 76, 19],
    [1454, 82, 17],
    [1515, 65, 18],
    [1564, 40, 15],
  ])
    patrol('orb', x, y, r)
  // Dedicated launchers and inverted sentries use fixed mounts.
  for (const [x, y] of [
    [183, 19],
    [433, 31],
    [708, 24],
    [739, 24],
    [972, 36],
    [248, 54],
    [489, 72],
    [505, 72],
    [612, 54],
    [899, 72],
    [920, 72],
    [1045, 54],
    [1180, 54],
    [1333, 54],
    [1416, 72],
    [1438, 72],
    [1490, 54],
  ])
    add('tank', x - halfSpan, y, 0, 'flak')
  for (const [x, y] of [
    [152, 39],
    [342, 54],
    [557, 54],
    [749, 24],
    [1066, 54],
    [1152, 39],
    [1266, 39],
    [1315, 54],
    [1394, 54],
    [1460, 54],
    [1554, 19],
  ])
    add('tank', x - halfSpan, y, 0, 'turret')
  for (const [x, roof] of [
    [121, 10],
    [287, 12],
    [710, 15],
    [760, 15],
    [974, 30],
  ])
    add('disc', x - halfSpan, roof - 1, 0, 'sentry')
}
export function labSupplies(solids, put) {
  const place = (kind, x, y) => put(kind, x - halfSpan, y)
  // Smooth crests give pilots time to reverse lift between heights.
  const course = [
    [21, 42],
    [72, 56],
    [133, 49],
    [185, 70],
    [240, 63],
    [300, 68],
    [349, 61],
    [410, 49],
    [495, 82],
    [558, 66],
    [627, 81],
    [688, 63],
    [756, 54],
    [810, 67],
    [855, 61],
    [913, 84],
    [990, 45],
    [1060, 68],
    [1120, 51],
    [1170, 66],
    [1220, 48],
    [1264, 59],
    [1320, 73],
    [1370, 63],
    [1431, 85],
    [1493, 66],
    [1540, 45],
    [1597, 23],
  ]
  for (let i = 1; i < course.length; i++) {
    const [a, low] = course[i - 1],
      [b, high] = course[i]
    const n = Math.ceil((b - a) / 5)
    for (let j = 0; j < n; j++) {
      const t = j / n
      place('coin', a + (b - a) * t, low + ((high - low) * (1 - Math.cos(Math.PI * t))) / 2)
    }
  }
  for (const [a, b, y] of [
    [30, 190, 3],
    [335, 368, 6 + passageHeight / 2],
    [578, 617, 6 + passageHeight / 2],
    [692, 732, 4],
    [880, 924, 6 + passageHeight / 2],
    [1132, 1270, 22],
    [1380, 1510, 22],
  ])
    for (let x = a; x <= b; x += 6) place('coin', x, y)
  for (const [x, y] of [
    [101, 57],
    [275, 66],
    [395, 49],
    [545, 72],
    [730, 53],
    [861, 71],
    [1012, 55],
    [1120, 64],
    [1230, 48],
    [1360, 62],
    [1500, 72],
    [1560, 39],
  ]) {
    place('health', x, y)
    place('missiles', x + 6, y + 3)
    place('bullets', x + 12, y)
  }
  for (const x of [1115, 1190, 1285, 1370, 1450, 1525]) place('fuel', x, 23)
  const packs = {
    fuel: [
      [615, 9],
      [702, 32],
      [799, 17],
      [870, 8],
      [904, 8],
      [99, 41],
      [230, 26.3],
      [229, 5],
      [326, 41],
      [331, 8],
      [379, 43],
      [460, 31],
      [521, 9],
      [572, 8],
    ],
    health: [
      [645, 23],
      [727, 4],
      [814, 18],
      [943, 22],
      [57, 39],
      [20, 20],
      [182, 42],
      [210, 5],
      [260, 27],
      [311, 8],
      [382, 24],
      [458, 4],
      [516, 36],
      [567, 14],
    ],
    bullets: [
      [621, 9],
      [680, 3],
      [854, 4],
      [949, 22],
      [103, 39],
      [132, 22],
      [196, 4],
      [267, 35],
      [351, 40],
      [417, 4],
      [475, 35],
      [540, 10],
    ],
    missiles: [
      [670, 31],
      [776, 26],
      [859, 12],
      [42, 22],
      [141, 46],
      [228, 19],
      [299, 28],
      [370, 23],
      [430, 34],
      [526, 46],
      [592, 42],
    ],
  }
  for (const [kind, items] of Object.entries(packs)) for (const [x, y] of items) place(kind, x, y)
}
