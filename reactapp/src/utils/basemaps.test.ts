import { describe, expect, it } from 'vitest';
import { BASEMAPS, createStyle } from './basemaps';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';

describe('createStyle', () => {
  it('builds one raster source and layer for a single-URL basemap', () => {
    const style = createStyle(BASEMAPS.Topographic);
    expect(Object.keys(style.sources)).toEqual(['basemap']);
    expect(style.layers).toEqual([{ id: 'basemap-layer', type: 'raster', source: 'basemap' }]);
  });

  it('stacks hybrid layers imagery first so labels draw on top', () => {
    const style = createStyle(BASEMAPS['Imagery + Labels + Roads']);
    expect(style.layers.map((l) => l.id)).toEqual([
      'basemap-layer',
      'basemap-layer-1',
      'basemap-layer-2',
    ]);
    const tiles = style.layers.map((l) => {
      const src = style.sources[(l as { source: string }).source] as { tiles: string[] };
      return src.tiles[0];
    });
    expect(tiles).toEqual([
      `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`,
      `${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`,
      `${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`,
    ]);
  });

  it('labels-only hybrid has imagery plus places, no roads', () => {
    const style = createStyle(BASEMAPS['Imagery + Labels']);
    expect(style.layers).toHaveLength(2);
    expect(JSON.stringify(style.sources)).not.toContain('World_Transportation');
  });
});
