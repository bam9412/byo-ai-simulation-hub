import { BASES, ROOF_Y, getWalkableHeight } from "./terrain";
import { DEFAULT_BOUNDS } from "./movement";
import { BOT_RADIUS, pushOutOfBases } from "./botObstacles";

export type WanderPoint = { x: number; z: number };
export type WanderStation = WanderPoint & { level: "ground" | "roof"; base: string; slug: string };
export function safeWanderPoint(home: WanderStation, point: WanderPoint, others: WanderPoint[] = [], radius = 3): WanderPoint {
  let x = point.x, z = point.z;
  const dx = x-home.x, dz=z-home.z, d=Math.hypot(dx,dz); if(d>radius){x=home.x+dx/d*radius;z=home.z+dz/d*radius;}
  x=Math.max(DEFAULT_BOUNDS.minX+1,Math.min(DEFAULT_BOUNDS.maxX-1,x));z=Math.max(DEFAULT_BOUNDS.minZ+1,Math.min(DEFAULT_BOUNDS.maxZ-1,z));
  for(const b of BASES){
    if(home.level==="roof"&&home.base===b.team){x=Math.max(b.x-b.halfX+.6,Math.min(b.x+b.halfX-.6,x));z=Math.max(b.z-b.halfZ+.6,Math.min(b.z+1.8,z));continue;}
    if(home.level==="roof")continue;
    const inRing=Math.hypot(x-b.x,z-b.z)<7;
    const inBody=Math.abs(x-b.x)<b.bodyHalfX+1&&Math.abs(z-b.z)<b.bodyHalfZ+1;
    if(inRing||inBody){const a=Math.atan2(home.z-b.z,home.x-b.x);x=b.x+Math.cos(a)*7.2;z=b.z+Math.sin(a)*7.2;}
  }
  for(const o of others){const ox=x-o.x,oz=z-o.z,dist=Math.hypot(ox,oz);if(dist<1.5){const a=dist<1e-5?Math.atan2(home.z-o.z,home.x-o.x):Math.atan2(oz,ox);x=o.x+Math.cos(a)*1.55;z=o.z+Math.sin(a)*1.55;}}
  // Never pick a wander target inside a base footprint / roof ramp (bots stay outside bases).
  for(let i=0;i<3;i++){const out=pushOutOfBases({x,z},BOT_RADIUS+0.3);if(!out.hit)break;x=out.p.x;z=out.p.z;}
  return {x,z};
}
export function nextWanderTarget(home: WanderStation, point: WanderPoint, others: WanderPoint[] = [], radius=3): WanderPoint {
  const angle=Math.random()*Math.PI*2, distance=.8+Math.random()*Math.max(.1,radius-.8);
  return safeWanderPoint(home,{x:point.x+Math.cos(angle)*distance,z:point.z+Math.sin(angle)*distance},others,radius);
}
export function wanderHeight(home: WanderStation, point: WanderPoint): number { return home.level === "roof" ? ROOF_Y : getWalkableHeight(point.x,point.z,home.level === "ground" ? 0 : ROOF_Y); }
