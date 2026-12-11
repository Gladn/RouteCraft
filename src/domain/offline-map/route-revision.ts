export function routeRevisionFromGeometry(coordinates: readonly [number, number][]): string {
  let hash = 0x811c9dc5;
  for (const [lon, lat] of coordinates) {
    const value = `${lon.toFixed(6)},${lat.toFixed(6)};`;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  }
  return `route-${coordinates.length}-${hash.toString(16).padStart(8, "0")}`;
}
