export type RaySprite = { x: number; z: number; color: string; label: string; kind: "bot" | "player" | "rover"; flash?: boolean; hp?: number; hurt?: boolean };
export type RayMap = { w: number; h: number; cells: Uint8Array }; // 0 = empty, 1 = canyon rock wall, 2 = red base wall, 3 = blue base wall

export function buildClassicMap(): { map: RayMap; bots: RaySprite[]; spawn: { x: number; z: number; yaw: number } } {
    const w = 48;
    const h = 32;
    const cells = new Uint8Array(w * h);

    // Outer border (canyon rock)
    for (let x = 0; x < w; x++) {
        cells[x] = 1;
        cells[x + (h - 1) * w] = 1;
    }
    for (let z = 0; z < h; z++) {
        cells[z * w] = 1;
        cells[(w - 1) + z * w] = 1;
    }

    // Red base
    for (let x = 6; x <= 16; x++) {
        for (let z = 5; z <= 12; z++) {
            if (x === 16 || x === 6 || z === 5 || z === 12) {
                cells[x + z * w] = 2;
            }
        }
    }

    // Blue base
    for (let x = 32; x <= 42; x++) {
        for (let z = 19; z <= 26; z++) {
            if (x === 32 || x === 42 || z === 19 || z === 26) {
                cells[x + z * w] = 3;
            }
        }
    }

    // Doorways: red base east wall, blue base west wall
    cells[16 + 8 * w] = 0;
    cells[16 + 9 * w] = 0;
    cells[32 + 22 * w] = 0;
    cells[32 + 23 * w] = 0;

    // Scenery pillars
    cells[23 + 8 * w] = 1;
    cells[23 + 9 * w] = 1;
    cells[24 + 8 * w] = 1;
    cells[24 + 9 * w] = 1;
    cells[20 + 15 * w] = 1;
    cells[20 + 16 * w] = 1;
    cells[20 + 17 * w] = 1;

    const bots: RaySprite[] = [
        { x: 18, z: 7, color: "#c4453c", label: "Vance", kind: "bot" },
        { x: 19, z: 10, color: "#c4453c", label: "Jax", kind: "bot" },
        { x: 18, z: 4, color: "#c4453c", label: "Mira", kind: "bot" },
        { x: 10, z: 15, color: "#c4453c", label: "Orin", kind: "bot" },
        { x: 5, z: 15, color: "#c4453c", label: "Nova", kind: "bot" },
        { x: 4, z: 9, color: "#b5651d", label: "Echo", kind: "bot" },
        { x: 30, z: 21, color: "#3c78d8", label: "Rhee", kind: "bot" },
        { x: 31, z: 25, color: "#3c78d8", label: "Kael", kind: "bot" },
        { x: 30, z: 17, color: "#3c78d8", label: "Sol", kind: "bot" }
    ];

    const spawn = { x: 24.5, z: 16.5, yaw: -Math.PI / 2 };

    return { map: { w, h, cells }, bots, spawn };
}

function shade(hex: string, f: number): string {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const newR = Math.min(255, Math.max(0, Math.round(r * f)));
    const newG = Math.min(255, Math.max(0, Math.round(g * f)));
    const newB = Math.min(255, Math.max(0, Math.round(b * f)));
    return `#${newR.toString(16).padStart(2, '0')}${newG.toString(16).padStart(2, '0')}${newB.toString(16).padStart(2, '0')}`;
}

export function castRays(ctx: CanvasRenderingContext2D, map: RayMap, sprites: RaySprite[], px: number, pz: number, yaw: number, w: number, h: number): void {
    const skyColor = "#d9b48a";
    const floorColor = "#c99a63";
    const wallColors = ["#8a4a36", "#a8372e", "#2a5fbf"];
    const fov = Math.PI / 3; // 66 degrees
    const halfFov = fov / 2;
    const zbuffer = new Array(w).fill(Number.MAX_VALUE);

    ctx.fillStyle = skyColor;
    ctx.fillRect(0, 0, w, h / 2);
    ctx.fillStyle = floorColor;
    ctx.fillRect(0, h / 2, w, h / 2);

    for (let x = 0; x < w; x++) {
        const cameraX = 2 * x / w - 1;
        const rayDirX = Math.cos(yaw + halfFov * cameraX) || 1e-6;
        const rayDirZ = Math.sin(yaw + halfFov * cameraX) || 1e-6;

        let mapX = Math.floor(px);
        let mapZ = Math.floor(pz);
        let sideDistX, sideDistZ;
        let deltaDistX, deltaDistZ;
        let perpWallDist;
        let stepX, stepZ;
        let hit = false;
        let side = 0;
        let stepCount = 0;

        deltaDistX = Math.sqrt(1 + (rayDirZ * rayDirZ) / (rayDirX * rayDirX));
        deltaDistZ = Math.sqrt(1 + (rayDirX * rayDirX) / (rayDirZ * rayDirZ));

        if (rayDirX < 0) {
            stepX = -1;
            sideDistX = (px - mapX) * deltaDistX;
        } else {
            stepX = 1;
            sideDistX = (mapX + 1.0 - px) * deltaDistX;
        }

        if (rayDirZ < 0) {
            stepZ = -1;
            sideDistZ = (pz - mapZ) * deltaDistZ;
        } else {
            stepZ = 1;
            sideDistZ = (mapZ + 1.0 - pz) * deltaDistZ;
        }

        while (!hit && stepCount < 128) {
            if (sideDistX < sideDistZ) {
                sideDistX += deltaDistX;
                mapX += stepX;
                side = 0;
            } else {
                sideDistZ += deltaDistZ;
                mapZ += stepZ;
                side = 1;
            }

            if (mapX < 0 || mapX >= map.w || mapZ < 0 || mapZ >= map.h || map.cells[mapX + mapZ * map.w] > 0) {
                hit = true;
            }
            stepCount++;
        }

        if (side === 0) {
            perpWallDist = (mapX - px + (1 - stepX) / 2) / rayDirX;
        } else {
            perpWallDist = (mapZ - pz + (1 - stepZ) / 2) / rayDirZ;
        }

        const lineHeight = Math.abs(Math.floor(h / perpWallDist));
        const drawStart = -lineHeight / 2 + h / 2;
        const drawEnd = lineHeight / 2 + h / 2;

        const inMap = mapX >= 0 && mapX < map.w && mapZ >= 0 && mapZ < map.h;
        const wallColor = (inMap && wallColors[map.cells[mapX + mapZ * map.w] - 1]) || wallColors[0];
        const shadedColor = shade(wallColor, side === 1 ? 0.72 : 1);
        const fogFactor = Math.max(0.45, 1 - perpWallDist / 40);
        ctx.fillStyle = shade(shadedColor, fogFactor);
        ctx.fillRect(x, drawStart, 1, lineHeight);

        zbuffer[x] = perpWallDist;
    }

    sprites.sort((a, b) => {
        const distA = Math.sqrt((a.x - px) * (a.x - px) + (a.z - pz) * (a.z - pz));
        const distB = Math.sqrt((b.x - px) * (b.x - px) + (b.z - pz) * (b.z - pz));
        return distB - distA;
    });

    for (const sprite of sprites) {
        const spriteX = sprite.x - px;
        const spriteZ = sprite.z - pz;
        const dirX = Math.cos(yaw);
        const dirZ = Math.sin(yaw);
        const planeX = -dirZ * Math.tan(fov / 2);
        const planeZ = dirX * Math.tan(fov / 2);
        const invDet = 1.0 / (planeX * dirZ - dirX * planeZ);
        const transformX = invDet * (dirZ * spriteX - dirX * spriteZ);
        const transformY = invDet * (-planeZ * spriteX + planeX * spriteZ);

        if (transformY <= 0.15) continue;

        const spriteScreenX = Math.floor((w / 2) * (1 + transformX / transformY));

        const spriteHeight = Math.abs(Math.floor(h / transformY)) * 0.8;
        const spriteWidth = spriteHeight * 0.55;
        const drawStartY = Math.floor(h / 2 - spriteHeight / 2);
        const drawEndY = Math.floor(h / 2 + spriteHeight / 2);

        if (transformY > 0 && spriteScreenX > 0 && spriteScreenX < w && sprite.kind === "rover") {
            // Blocky olive-drab Rover jeep billboard (wide + low), column by column for wall occlusion.
            const jw = spriteHeight * 1.35;
            const jLeft = Math.floor(spriteScreenX - jw / 2);
            const jRight = Math.ceil(spriteScreenX + jw / 2);
            const jFeet = h / 2 + spriteHeight / 2;
            const jTop = jFeet - spriteHeight * 0.62;
            const jh = jFeet - jTop;
            for (let col = jLeft; col < jRight; col++) {
                if (col < 0 || col >= w) continue;
                if (zbuffer[col] < transformY) continue;
                const rel = (col - jLeft) / Math.max(1, jRight - jLeft);
                const tyre = (rel >= 0.04 && rel <= 0.22) || (rel >= 0.78 && rel <= 0.96);
                ctx.fillStyle = "#14110d";
                ctx.fillRect(col, jTop + jh * 0.30 - 1, 1, jh * 0.52 + 2);
                ctx.fillStyle = rel > 0.5 ? "#4b5d2a" : "#566a30";
                ctx.fillRect(col, jTop + jh * 0.30, 1, jh * 0.52);
                ctx.fillStyle = "#6a8040";
                ctx.fillRect(col, jTop + jh * 0.30, 1, Math.max(1, jh * 0.06));
                if (rel > 0.2 && rel < 0.8) {
                    ctx.fillStyle = "#3f4f24";
                    ctx.fillRect(col, jTop + jh * 0.50, 1, Math.max(1, jh * 0.05));
                }
                if (rel > 0.40 && rel < 0.60) {
                    ctx.fillStyle = "#22251c";
                    ctx.fillRect(col, jTop + jh * 0.56, 1, jh * 0.18);
                }
                if ((rel > 0.25 && rel < 0.36) || (rel > 0.64 && rel < 0.75)) {
                    ctx.fillStyle = "#fff2a8";
                    ctx.fillRect(col, jTop + jh * 0.56, 1, Math.max(1, jh * 0.12));
                }
                if (rel > 0.08 && rel < 0.92) {
                    ctx.fillStyle = "#2b2d27";
                    ctx.fillRect(col, jTop + jh * 0.78, 1, Math.max(1, jh * 0.06));
                }
                if (rel > 0.24 && rel < 0.76) {
                    ctx.fillStyle = "#1d2730";
                    ctx.fillRect(col, jTop + jh * 0.12, 1, jh * 0.19);
                    ctx.fillStyle = "#3b4a55";
                    ctx.fillRect(col, jTop + jh * 0.14, 1, Math.max(1, jh * 0.04));
                }
                if ((rel > 0.20 && rel < 0.25) || (rel > 0.75 && rel < 0.80)) {
                    ctx.fillStyle = "#2a2c2a";
                    ctx.fillRect(col, jTop, 1, jh * 0.32);
                }
                if (rel > 0.20 && rel < 0.80) {
                    ctx.fillStyle = "#2a2c2a";
                    ctx.fillRect(col, jTop, 1, Math.max(1, jh * 0.05));
                }
                if (rel > 0.46 && rel < 0.54) {
                    ctx.fillStyle = "#3a3d42";
                    ctx.fillRect(col, jTop - jh * 0.10, 1, jh * 0.12);
                }
                if (tyre) {
                    ctx.fillStyle = "#0d0d0f";
                    ctx.fillRect(col, jFeet - jh * 0.34, 1, jh * 0.34);
                    ctx.fillStyle = "#3a3a3d";
                    ctx.fillRect(col, jFeet - jh * 0.22, 1, Math.max(1, jh * 0.10));
                }
            }
            if (transformY < 14 && spriteHeight > 18 && sprite.label) {
                const fontSize = Math.max(9, spriteHeight * 0.18);
                ctx.font = "bold " + Math.round(fontSize) + "px Arial, sans-serif";
                ctx.textAlign = "center";
                ctx.lineWidth = 2;
                ctx.strokeStyle = "black";
                ctx.fillStyle = "white";
                ctx.strokeText(sprite.label, spriteScreenX, jTop - jh * 0.14 - 3);
                ctx.fillText(sprite.label, spriteScreenX, jTop - jh * 0.14 - 3);
            }
            continue;
        }
        if (transformY > 0 && spriteScreenX > 0 && spriteScreenX < w) {
            // Draw BLOCKY BOT column by column so walls in front hide it
            const left = Math.floor(spriteScreenX - spriteWidth / 2);
            const right = Math.ceil(spriteScreenX + spriteWidth / 2);
            const feet = h / 2 + spriteHeight / 2;
            const legsTop = feet - spriteHeight * 0.25;
            const bodyTop = feet - spriteHeight * 0.75;
            const headTop = feet - spriteHeight;
            for (let col = left; col < right; col++) {
                if (col < 0 || col >= w) continue;
                if (zbuffer[col] < transformY) continue;
                const rel = (col - left) / Math.max(1, right - left);
                if ((rel > 0.08 && rel < 0.42) || (rel > 0.58 && rel < 0.92)) {
                    ctx.fillStyle = "#2c2624";
                    ctx.fillRect(col, legsTop, 1, feet - legsTop);
                }
                ctx.fillStyle = sprite.color;
                ctx.fillRect(col, bodyTop, 1, legsTop - bodyTop);
                if (rel > 0.12 && rel < 0.88) {
                    ctx.fillStyle = sprite.color;
                    ctx.fillRect(col, headTop, 1, bodyTop - headTop);
                    ctx.fillStyle = "#14171c";
                    ctx.fillRect(col, headTop + (bodyTop - headTop) * 0.35, 1, Math.max(1, (bodyTop - headTop) * 0.28));
                }
            }

            // Label
            if (transformY < 14 && spriteHeight > 18) {
                const fontSize = Math.max(9, spriteHeight * 0.18);
                ctx.font = "bold " + Math.round(fontSize) + "px Arial, sans-serif";
                ctx.fillStyle = "white";
                ctx.strokeStyle = "black";
                ctx.lineWidth = 2;
                ctx.textAlign = "center";
                ctx.fillText(sprite.label, spriteScreenX, h / 2 - spriteHeight / 2 - 4);
                ctx.strokeText(sprite.label, spriteScreenX, h / 2 - spriteHeight / 2 - 4);
            }
            // Health bar above remote players
            if (typeof sprite.hp === "number" && transformY < 22) {
                const bw = Math.max(8, spriteWidth * 0.9), bh = Math.max(2, spriteHeight * 0.06);
                const bx = spriteScreenX - bw / 2, byy = h / 2 - spriteHeight / 2 - Math.max(12, spriteHeight * 0.24);
                ctx.fillStyle = "rgba(0,0,0,0.7)";
                ctx.fillRect(bx - 1, byy - 1, bw + 2, bh + 2);
                ctx.fillStyle = sprite.hp > 50 ? "#4ade80" : sprite.hp > 25 ? "#facc15" : "#ef4444";
                ctx.fillRect(bx, byy, bw * Math.max(0, Math.min(1, sprite.hp / 100)), bh);
                if (sprite.hurt) { ctx.strokeStyle = "#ff3b3b"; ctx.lineWidth = 2; ctx.strokeRect(spriteScreenX - spriteWidth / 2, headTop, spriteWidth, spriteHeight); }
            }
            // Brief muzzle flash beside a remote player that just fired
            if (sprite.flash) {
                const u = Math.max(2, Math.round(spriteHeight * 0.12));
                const fx = Math.round(spriteScreenX + spriteWidth * 0.55), fy = Math.round(h / 2 + spriteHeight * 0.05);
                ctx.fillStyle = "#ff8a1a";
                ctx.fillRect(fx - u * 2, fy - u, u * 4, u * 2);
                ctx.fillRect(fx - u, fy - u * 2, u * 2, u * 4);
                ctx.fillStyle = "#fff27a";
                ctx.fillRect(fx - u, fy - u, u * 2, u * 2);
            }
        }
    }
}

export function isBlocked(map: RayMap, x: number, z: number, r: number): boolean {
    const x0 = Math.floor(x - r);
    const x1 = Math.floor(x + r);
    const z0 = Math.floor(z - r);
    const z1 = Math.floor(z + r);

    if (x0 < 0 || x1 >= map.w || z0 < 0 || z1 >= map.h) {
        return true;
    }

    for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
            if (map.cells[cx + cz * map.w] > 0) {
                return true;
            }
        }
    }

    return false;
}
