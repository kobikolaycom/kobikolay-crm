import { foldDiscovery,type LocationChoice } from "@/lib/discovery-data";
import boundaryData from "@/data/discovery-tr-boundaries.json";
import boundData from "@/data/discovery-tr-boxes.json";

// Pinned, attributed administrative lookup. The dataset contains names and
// identifiers only, not prospects or contact details. See docs/discovery-boundary-sources.md.
const provinces=new Map(boundaryData.provinces.map(province=>[province.provinceId,{
  relationId:province.relationId,
  districts:province.districts.map(([id,name,relationId])=>({id:Number(id),name:String(name),relationId:Number(relationId)})),
}]));

export function turkeyDistrictChoices(provinceId:number):LocationChoice[]{
  return (provinces.get(provinceId)?.districts||[]).map(({id,name})=>({id,name}));
}

export function turkeyBoundaryIds(provinceId:number,districtName:string){
  const province=provinces.get(provinceId);
  if(!province)return null;
  const normalized=foldDiscovery(districtName).replace(/ ilcesi$/,"");
  const matches=province.districts.filter(district=>foldDiscovery(district.name)===normalized);
  return {province:province.relationId,district:matches.length===1?matches[0].relationId:null};
}

// The simplified geometry's bounding rectangle is only a coarse index hint.
// Include a conservative margin for simplification and recent map changes;
// the live Overpass area remains the exact inclusion filter.
const boxes:Record<string,number[]>=boundData.boxes;
export function turkeyDistrictBounds(relationId:number):[number,number,number,number]|null{
  const box=boxes[String(relationId)];
  if(!box||box.length!==4||!box.every(Number.isFinite)||box[0]>=box[2]||box[1]>=box[3])return null;
  const padding=0.1;
  return [Math.floor((box[0]-padding)*1e5)/1e5,Math.floor((box[1]-padding)*1e5)/1e5,
    Math.ceil((box[2]+padding)*1e5)/1e5,Math.ceil((box[3]+padding)*1e5)/1e5];
}
