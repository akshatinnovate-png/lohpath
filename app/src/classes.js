// Train types: how each one looks on the map and in 3D.
// kind: 'vb' Vande Bharat trainset, 'emu' multiple unit, 'loco' locomotive-hauled, 'toy' narrow-gauge
// body: coach family; livery colours: base, band, stripe, roof, window frame; loco: locomotive model
// rake(): typical coach order (real order varies by train; shown as "typical")

const rake = (s) => s.split(' ');
export const CLASSES = {
  vande_bharat:   { label: 'Vande Bharat', color: '#2f6bff', kind: 'vb', cars: 16, livery: { base: '#f4f6fb', band: '#1c4fd8', stripe: '#1c4fd8', roof: '#cfd6e4', skirt: '#1a2440' }, rake: () => ['DTC', ...Array.from({ length: 14 }, (_, i) => i === 6 ? 'E1' : `C${i < 6 ? i + 1 : i}`), 'DTC'] },
  namo_bharat:    { label: 'Namo Bharat', color: '#e85d3f', kind: 'vb', cars: 6, livery: { base: '#f6f6f6', band: '#d9412a', stripe: '#f0a43a', roof: '#d6d6d6', skirt: '#2a2a2a' }, rake: () => ['DTC', 'C1', 'C2', 'C3', 'C4', 'DTC'] },
  amrit_bharat:   { label: 'Amrit Bharat', color: '#f28c28', kind: 'loco', body: 'lhb', loco: 'wap5', push: true, livery: { base: '#d9dce3', band: '#f07c1c', stripe: '#5a5f6b', roof: '#a9aeb8', skirt: '#3b3f48' }, rake: () => rake('SLRD GS GS GS GS GS GS GS GS S1 S2 S3 S4 S5 S6 S7 S8 S9 S10 S11 S12 PC SLRD') },
  rajdhani:       { label: 'Rajdhani', color: '#e11d48', kind: 'loco', body: 'lhb', loco: 'wap7', livery: { base: '#b3122e', band: '#f2c14e', stripe: '#f2c14e', roof: '#8a8f99', skirt: '#2b1a1e' }, rake: () => rake('EOG H1 A1 A2 A3 A4 B1 B2 B3 B4 B5 B6 B7 B8 B9 B10 PC B11 B12 EOG') },
  tejas_rajdhani: { label: 'Tejas Rajdhani', color: '#f5a524', kind: 'loco', body: 'lhb', loco: 'wap7', livery: { base: '#f0a52a', band: '#3a2b20', stripe: '#ffffff', roof: '#8a8f99', skirt: '#3a2b20' }, rake: () => rake('EOG H1 A1 A2 A3 A4 B1 B2 B3 B4 B5 B6 B7 B8 B9 PC B10 EOG') },
  tejas:          { label: 'Tejas', color: '#f5a524', kind: 'loco', body: 'lhb', loco: 'wap7', livery: { base: '#f0a52a', band: '#3a2b20', stripe: '#ffffff', roof: '#8a8f99', skirt: '#3a2b20' }, rake: () => rake('EOG E1 C1 C2 C3 C4 C5 C6 C7 C8 C9 C10 C11 C12 EOG') },
  shatabdi:       { label: 'Shatabdi', color: '#38bdf8', kind: 'loco', body: 'lhb', loco: 'wap7', livery: { base: '#e9eef5', band: '#2b4f8c', stripe: '#d8b04a', roof: '#9aa1ab', skirt: '#1f2a3d' }, rake: () => rake('EOG E1 C1 C2 C3 C4 C5 C6 C7 C8 C9 C10 C11 C12 C13 EOG') },
  gatimaan:       { label: 'Gatimaan', color: '#38bdf8', kind: 'loco', body: 'lhb', loco: 'wap5', livery: { base: '#f2f2f2', band: '#8b1d2c', stripe: '#d9a441', roof: '#9aa1ab', skirt: '#2b1a1e' }, rake: () => rake('EOG E1 C1 C2 C3 C4 C5 C6 C7 C8 C9 C10 EOG') },
  duronto:        { label: 'Duronto', color: '#a3e635', kind: 'loco', body: 'lhb', loco: 'wap7', livery: { base: '#f3e6a8', band: '#2f8f46', stripe: '#d7a12b', roof: '#8a8f99', skirt: '#2b3324' }, rake: () => rake('EOG H1 A1 A2 A3 B1 B2 B3 B4 B5 B6 B7 B8 PC S1 S2 S3 S4 S5 EOG') },
  humsafar:       { label: 'Humsafar', color: '#60a5fa', kind: 'loco', body: 'lhb', loco: 'wap7', livery: { base: '#2c4f9e', band: '#7fc6ff', stripe: '#ffffff', roof: '#8a8f99', skirt: '#17233f' }, rake: () => rake('EOG B1 B2 B3 B4 B5 B6 B7 B8 B9 B10 B11 B12 PC B13 B14 B15 EOG') },
  garib_rath:     { label: 'Garib Rath', color: '#22c55e', kind: 'loco', body: 'icf', loco: 'wap7', livery: { base: '#2f8b3e', band: '#f2d24b', stripe: '#f2d24b', roof: '#8a8f99', skirt: '#1f3323' }, rake: () => rake('SLR G1 G2 G3 G4 G5 G6 G7 G8 G9 G10 G11 G12 PC G13 G14 G15 G16 SLR') },
  antyodaya:      { label: 'Antyodaya', color: '#fb7185', kind: 'loco', body: 'lhb', loco: 'wap7', livery: { base: '#4b6fb8', band: '#f6a55a', stripe: '#ffffff', roof: '#8a8f99', skirt: '#1f2a44' }, rake: () => rake('SLRD GS GS GS GS GS GS GS GS GS GS GS GS GS GS GS GS GS GS SLRD') },
  double_decker:  { label: 'Double Decker', color: '#facc15', kind: 'loco', body: 'dd', loco: 'wap7', livery: { base: '#f2c230', band: '#b3122e', stripe: '#b3122e', roof: '#8a8f99', skirt: '#3a2b20' }, rake: () => rake('EOG D1 D2 D3 D4 D5 D6 D7 D8 D9 D10 EOG') },
  sampark_kranti: { label: 'Sampark Kranti', color: '#c084fc', kind: 'loco', body: 'lhb', loco: 'wap7', livery: { base: '#7a4bb0', band: '#f2c14e', stripe: '#ffffff', roof: '#8a8f99', skirt: '#2c1f3d' }, rake: () => rake('EOG H1 A1 B1 B2 B3 B4 S1 S2 S3 S4 S5 S6 S7 S8 GS GS EOG') },
  jan_shatabdi:   { label: 'Jan Shatabdi', color: '#2dd4bf', kind: 'loco', body: 'icf', loco: 'wap7', livery: { base: '#2a8f8a', band: '#f2f2f2', stripe: '#f2c14e', roof: '#8a8f99', skirt: '#1a3533' }, rake: () => rake('SLR D1 D2 D3 D4 D5 D6 D7 D8 D9 D10 C1 C2 SLR') },
  superfast:      { label: 'Superfast', color: '#f59e0b', kind: 'loco', body: 'lhb', loco: 'wap7', livery: { base: '#6e1f2a', band: '#d8c7a0', stripe: '#d8c7a0', roof: '#8a8f99', skirt: '#2b1a1e' }, rake: () => rake('SLRD GS GS H1 A1 A2 B1 B2 B3 B4 B5 B6 S1 S2 S3 S4 S5 S6 S7 S8 PC GS GS SLRD') },
  express:        { label: 'Express', color: '#f59e0b', kind: 'loco', body: 'icf', loco: 'wap7', livery: { base: '#2a4d8f', band: '#e9e2c8', stripe: '#e9e2c8', roof: '#8a8f99', skirt: '#1b2540' }, rake: () => rake('SLR GS GS A1 B1 B2 B3 S1 S2 S3 S4 S5 S6 S7 S8 S9 PC GS GS SLR') },
  passenger:      { label: 'Passenger', color: '#d6a35c', kind: 'loco', body: 'icf', loco: 'wap4', livery: { base: '#3b4f8c', band: '#d9d2b4', stripe: '#d9d2b4', roof: '#8a8f99', skirt: '#1b2540' }, rake: () => rake('SLR GS GS GS GS GS GS GS GS GS GS SLR') },
  memu:           { label: 'MEMU', color: '#a78bfa', kind: 'emu', cars: 12, livery: { base: '#f2eee2', band: '#8a1f2b', stripe: '#e9a12a', roof: '#b9bcc4', skirt: '#3a1e22' }, rake: () => Array.from({ length: 12 }, (_, i) => i % 4 ? 'TC' : 'DMC') },
  emu:            { label: 'EMU / Local', color: '#c4b5fd', kind: 'emu', cars: 12, livery: { base: '#e7ebf2', band: '#6d3db3', stripe: '#f4c542', roof: '#b9bcc4', skirt: '#2a2140' }, rake: () => Array.from({ length: 12 }, (_, i) => i % 3 ? 'TC' : 'MC') },
  demu:           { label: 'DEMU', color: '#94a3b8', kind: 'emu', cars: 8, diesel: true, livery: { base: '#e4dcc4', band: '#2d6a4f', stripe: '#e9a12a', roof: '#a9aeb8', skirt: '#2b3324' }, rake: () => ['DPC', 'TC', 'TC', 'TC', 'TC', 'TC', 'TC', 'DPC'] },
  toy_train:      { label: 'Toy train', color: '#f472b6', kind: 'toy', body: 'toy', loco: 'zdm', livery: { base: '#2b5fa8', band: '#f2f2f2', stripe: '#f2c14e', roof: '#e8e8e8', skirt: '#1b2540' }, rake: () => rake('C1 C2 C3 C4 C5') },
  parcel:         { label: 'Parcel', color: '#78716c', kind: 'loco', body: 'icf', loco: 'wag9', livery: { base: '#7a4a2a', band: '#c9b07a', stripe: '#c9b07a', roof: '#6b6f78', skirt: '#2a1d14' }, rake: () => rake('VP VP VP VP VP VP VP VP VP VP VP VP VP VP VP VP') },
};
export const cls = c => CLASSES[c] || CLASSES.express;

// Locomotive liveries
export const LOCOS = {
  wap7: { label: 'WAP-7', body: '#c8202f', band: '#f2f2f2', stripe: '#f2c230', cab: 'flat', len: 20.7 },
  wap5: { label: 'WAP-5', body: '#e8e8e8', band: '#c8202f', stripe: '#1a3a8a', cab: 'aero', len: 18.2 },
  wap4: { label: 'WAP-4', body: '#2a5ba8', band: '#f2f2f2', stripe: '#f2c230', cab: 'flat', len: 18.8 },
  wag9: { label: 'WAG-9', body: '#3a3a3a', band: '#f2c230', stripe: '#f2c230', cab: 'flat', len: 20.6 },
  wdp4: { label: 'WDP-4D', body: '#2a5ba8', band: '#f2f2f2', stripe: '#f2c230', cab: 'hood', len: 21.2 },
  zdm: { label: 'ZDM-3', body: '#2b5fa8', band: '#f2c230', stripe: '#f2c230', cab: 'flat', len: 9 },
};
