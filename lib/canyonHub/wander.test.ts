import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { safeWanderPoint, type WanderStation } from "./wander";
import { BASES } from "./terrain";
import { DEFAULT_BOUNDS } from "./movement";

describe("canyon bot wandering",()=>{
  it("keeps a target inside its home radius and widened canyon bounds",()=>{const home:WanderStation={x:22,z:4,level:"ground",base:"blue",slug:"kael"};const p=safeWanderPoint(home,{x:100,z:-100},[],3);assert.ok(Math.hypot(p.x-home.x,p.z-home.z)<=3.001);assert.ok(p.x<DEFAULT_BOUNDS.maxX&&p.x>DEFAULT_BOUNDS.minX&&p.z<DEFAULT_BOUNDS.maxZ&&p.z>DEFAULT_BOUNDS.minZ);});
  it("avoids both bases and their sandbag rings",()=>{const home:WanderStation={x:-18.8,z:16.5,level:"ground",base:"red",slug:"echo"};for(const b of BASES){const p=safeWanderPoint(home,{x:b.x,z:b.z},[],20);assert.ok(Math.hypot(p.x-b.x,p.z-b.z)>=7);}});
});
