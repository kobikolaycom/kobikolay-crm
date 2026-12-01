import { foldDiscovery,type LocationChoice } from "@/lib/discovery-data";
import boundaryData from "@/data/discovery-tr-boundaries.json";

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
