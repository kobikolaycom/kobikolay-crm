import topology from "@/data/discovery-tr-districts.topo.json";
import { foldDiscovery, turkeyProvinces, type DiscoverySearch } from "@/lib/discovery-data";
import { turkeyBoundaryIds } from "./tr-boundaries";

type Position = [number, number];
type Ring = Position[];
type Polygon = Ring[];
export type Bounds = [west: number, south: number, east: number, north: number];
type District = { bbox: Bounds; polygons: Polygon[] };
type Geometry = { type: "Polygon"; arcs: number[][]; properties: { osm_id: number } } | { type: "MultiPolygon"; arcs: number[][][]; properties: { osm_id: number } };
const { transform, arcs } = topology;
const geometries = new Map((topology.objects.ilce.geometries as unknown as Geometry[]).map(g => [g.properties.osm_id, g]));
const cache = new Map<number, District>();

function ring(indices: number[]): Ring {
  const points: Ring = [];
  for (const index of indices) {
    let x = 0, y = 0;
    const decoded = arcs[index < 0 ? ~index : index].map(([dx, dy]): Position => {
      x += dx; y += dy;
      return [x * transform.scale[0] + transform.translate[0], y * transform.scale[1] + transform.translate[1]];
    });
    if (index < 0) decoded.reverse();
    points.push(...(points.length ? decoded.slice(1) : decoded));
  }
  return points;
}

// The pinned administrative snapshot is simplified. Its polygon, not merely
// the bounding rectangle, is the geographic inclusion test for Overture.
export function overtureDistrict(search: DiscoverySearch): District | null {
  if (search.country !== "TR") return null;
  const province = turkeyProvinces.find(p => foldDiscovery(p.name) === foldDiscovery(search.province));
  const id = province && turkeyBoundaryIds(province.id, search.district)?.district;
  if (!id) return null;
  const previous = cache.get(id);
  if (previous) return previous;
  const geometry = geometries.get(id);
  if (!geometry) return null;
  const polygons = (geometry.type === "Polygon" ? [geometry.arcs] : geometry.arcs).map(polygon => polygon.map(ring));
  const bbox: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const polygon of polygons) for (const line of polygon) for (const [x,y] of line) {
    bbox[0] = Math.min(bbox[0],x); bbox[1] = Math.min(bbox[1],y);
    bbox[2] = Math.max(bbox[2],x); bbox[3] = Math.max(bbox[3],y);
  }
  if (!bbox.every(Number.isFinite)) return null;
  const result = { bbox, polygons };
  if (cache.size >= 32) cache.delete(cache.keys().next().value!);
  cache.set(id, result);
  return result;
}

function insideRing(x: number, y: number, points: Ring) {
  let inside = false;
  for (let i=0,j=points.length-1;i<points.length;j=i++) {
    const [xi,yi]=points[i], [xj,yj]=points[j];
    if ((yi>y)!==(yj>y) && x < (xj-xi)*(y-yi)/(yj-yi)+xi) inside=!inside;
  }
  return inside;
}
export function insideOvertureDistrict(x: number, y: number, district: District) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x<district.bbox[0] || x>district.bbox[2] || y<district.bbox[1] || y>district.bbox[3]) return false;
  return district.polygons.some(p => p.length>0 && insideRing(x,y,p[0]) && !p.slice(1).some(hole=>insideRing(x,y,hole)));
}

export function intersectsBounds(a: readonly number[], b: Bounds) {
  return a.length===4 && a.every(Number.isFinite) && a[0]<=b[2] && a[2]>=b[0] && a[1]<=b[3] && a[3]>=b[1];
}
