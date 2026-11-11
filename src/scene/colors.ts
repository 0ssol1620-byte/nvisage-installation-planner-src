/** Scene palette — mirrors the CSS tokens in styles/tokens.css (blueprint §7.1; neutral greys since DL-50). */
export const SCENE = {
  brand: '#BFFF00', // corporate-site accent (DL-50)
  graphite: '#424944', // [MEASURED] logo pixel
  canvas: '#0A0A0A',
  floor: '#1F3A26', // turf (DL-52)
  planFloor: '#2B2B2B', // 2D drawing keeps a neutral floor so the mat reads,
  wall: '#202020',
  wallEdge: '#555555',
  grid: '#2E5236',
  maxArea: '#BFFF00',
  basicZone: '#2AD2A0',
  teeZone: '#54A8FF',
  readyZoneN1: '#E8C547',
  footprint: '#A8A8A8',
  warning: '#F1B459',
  error: '#E97579',
  info: '#C0C0C0',
  mat: '#2F6B3A',
  matBase: '#1C1C1C',
  screen: '#E9ECE6',
  screenFrame: '#141414',
} as const;
