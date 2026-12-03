import type { RasterSourceSpecification, StyleSpecification } from 'maplibre-gl';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const esriTiles = (service: string) => `${ESRI}/${service}/MapServer/tile/{z}/{y}/{x}`;

const IMAGERY = esriTiles('World_Imagery');
const ROADS = esriTiles('Reference/World_Transportation');
const PLACES = esriTiles('Reference/World_Boundaries_and_Places');

// A basemap is one tile URL, or several stacked bottom-to-top. Esri has no
// single "hybrid" service: it is imagery plus transparent reference overlays.
// Each overlay needs its own MapLibre source (a source's `tiles` array lists
// alternate endpoints for the same tiles, not layers to stack).
export const BASEMAPS: Record<string, string | string[]> = {
  Street: esriTiles('World_Street_Map'),
  Topographic: esriTiles('World_Topo_Map'),
  Satellite: IMAGERY,
  'Imagery + Labels': [IMAGERY, PLACES],
  'Imagery + Labels + Roads': [IMAGERY, ROADS, PLACES],
};

export type BasemapName = keyof typeof BASEMAPS;

export function createStyle(basemap: string | string[]): StyleSpecification {
  const urls = Array.isArray(basemap) ? basemap : [basemap];
  const sources: Record<string, RasterSourceSpecification> = {};
  const layers: StyleSpecification['layers'] = [];

  urls.forEach((url, i) => {
    // The bottom layer keeps the original ids so existing code is unaffected.
    const suffix = i === 0 ? '' : `-${i}`;
    sources[`basemap${suffix}`] = { type: 'raster', tiles: [url], tileSize: 256 };
    layers.push({ id: `basemap-layer${suffix}`, type: 'raster', source: `basemap${suffix}` });
  });

  return { version: 8, sources, layers };
}
