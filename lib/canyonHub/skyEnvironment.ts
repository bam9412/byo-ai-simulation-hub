import * as THREE from "three";

export type CanyonSky = {
  group: THREE.Group;
  update(dt: number): void;
  fogColor: THREE.Color;
  dispose(): void;
};

export function createCanyonSky(scene: THREE.Scene, sunDirection: THREE.Vector3): CanyonSky {
  const group = new THREE.Group();
  const fogColor = new THREE.Color("#d9c2a3");

  const disposables: {
    dispose(): void;
  }[] = [];

  // 1. Sky Dome (Radius 250, BackSide, Gradient Vertex Colors)
  const domeRadius = 250;
  const skyGeo = new THREE.SphereGeometry(domeRadius, 32, 24);
  
  const posAttr = skyGeo.attributes.position;
  const colorArray = new Float32Array(posAttr.count * 3);
  const color = new THREE.Color();

  const cHorizon = new THREE.Color("#d9c8b0");
  const cMid = new THREE.Color("#7ab6e8");
  const cZenith = new THREE.Color("#2b6cb0");

  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    // Normalize y roughly from -domeRadius to domeRadius into [0, 1]
    const t = THREE.MathUtils.clamp((y + domeRadius * 0.1) / (domeRadius * 1.1), 0, 1);

    if (t < 0.4) {
      // Horizon to mid
      const subT = t / 0.4;
      color.copy(cHorizon).lerp(cMid, subT);
    } else {
      // Mid to zenith
      const subT = (t - 0.4) / 0.6;
      color.copy(cMid).lerp(cZenith, subT);
    }

    colorArray[i * 3] = color.r;
    colorArray[i * 3 + 1] = color.g;
    colorArray[i * 3 + 2] = color.b;
  }

  skyGeo.setAttribute("color", new THREE.BufferAttribute(colorArray, 3));

  const skyMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    fog: false,
  });

  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // 2. Visible Sun & Corona Sprite
  const normSunDir = sunDirection.clone().normalize();
  const sunDistance = 210;
  const sunPos = normSunDir.clone().multiplyScalar(sunDistance);

  // Sun core mesh
  const sunGeo = new THREE.SphereGeometry(12, 24, 24);
  const sunMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#fff8e2"),
    fog: false,
  });
  const sunMesh = new THREE.Mesh(sunGeo, sunMat);
  sunMesh.position.copy(sunPos);
  group.add(sunMesh);
  disposables.push(sunGeo, sunMat);

  // Sun corona / glow texture generator
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "rgba(255, 248, 226, 1)");
    gradient.addColorStop(0.3, "rgba(255, 220, 150, 0.6)");
    gradient.addColorStop(0.7, "rgba(230, 160, 90, 0.15)");
    gradient.addColorStop(1, "rgba(200, 120, 60, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  }

  const coronaTexture = new THREE.CanvasTexture(canvas);
  const coronaMat = new THREE.SpriteMaterial({
    map: coronaTexture,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    transparent: true,
  });
  const coronaSprite = new THREE.Sprite(coronaMat);
  coronaSprite.scale.set(75, 75, 1);
  coronaSprite.position.copy(sunPos);
  group.add(coronaSprite);
  disposables.push(coronaTexture, coronaMat);

  // 3. Drifting Clouds (16 natural-looking 3D puff-cluster clouds)
  const cloudGroup = new THREE.Group();
  group.add(cloudGroup);

  const cloudMaterial = new THREE.MeshLambertMaterial({
    color: new THREE.Color("#f8fafc"),
    emissive: new THREE.Color("#332b22"),
    emissiveIntensity: 0.1,
    transparent: true,
    opacity: 0.9,
    fog: false,
  });
  disposables.push(cloudMaterial);

  // Shared low-poly sphere geometry for puffs to save memory
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);
  disposables.push(puffGeo);

  type CloudData = {
    mesh: THREE.Group;
    baseX: number;
    baseZ: number;
    speed: number;
    bobSpeed: number;
    bobOffset: number;
  };

  const clouds: CloudData[] = [];

  // Deterministic pseudo-random generator
  let seed = 1337;
  const pseudoRandom = (): number => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };

  const cloudCount = 16;
  for (let i = 0; i < cloudCount; i++) {
    const cCluster = new THREE.Group();

    // 4 to 7 puffs per cluster
    const puffCount = 4 + Math.floor(pseudoRandom() * 4);
    for (let p = 0; p < puffCount; p++) {
      const puffMesh = new THREE.Mesh(puffGeo, cloudMaterial);
      
      const scaleX = 8 + pseudoRandom() * 7;
      const scaleY = 3 + pseudoRandom() * 3;
      const scaleZ = 6 + pseudoRandom() * 6;
      puffMesh.scale.set(scaleX, scaleY, scaleZ);

      // Offset from cluster center
      const offsetX = (p === 0) ? 0 : (pseudoRandom() - 0.5) * 16;
      const offsetY = (pseudoRandom() - 0.5) * 3;
      const offsetZ = (pseudoRandom() - 0.5) * 12;
      puffMesh.position.set(offsetX, offsetY, offsetZ);

      cCluster.add(puffMesh);
    }

    const baseX = (pseudoRandom() - 0.5) * 370; // -185 to 185
    const baseZ = (pseudoRandom() - 0.5) * 370;
    const baseY = 44 + pseudoRandom() * 24;     // 44 to 68

    cCluster.position.set(baseX, baseY, baseZ);
    cloudGroup.add(cCluster);

    clouds.push({
      mesh: cCluster,
      baseX,
      baseZ,
      speed: 1.5 + pseudoRandom() * 2.0,       // drift speed along +X
      bobSpeed: 0.8 + pseudoRandom() * 1.2,    // bob frequency
      bobOffset: pseudoRandom() * Math.PI * 2,
    });
  }

  // Add to scene
  scene.add(group);

  let elapsedTime = 0;

  const canyonSky: CanyonSky = {
    group,
    fogColor,
    update(dt: number) {
      elapsedTime += dt;

      // Drift clouds along +X, wrapping between -195 and +195
      const minX = -195;
      const maxX = 195;
      const range = maxX - minX;

      for (let i = 0; i < clouds.length; i++) {
        const cloud = clouds[i];
        cloud.baseX += cloud.speed * dt;

        // Wrap around logic
        if (cloud.baseX > maxX) {
          cloud.baseX = minX;
        }

        // Subtle vertical bobbing
        const baseY = cloud.mesh.position.y;
        const bob = Math.sin(elapsedTime * cloud.bobSpeed + cloud.bobOffset) * 0.08;
        
        cloud.mesh.position.x = cloud.baseX;
        cloud.mesh.position.y = baseY + bob;
        cloud.mesh.position.z = cloud.baseZ;
      }
    },
    dispose() {
      scene.remove(group);
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
    },
  };

  return canyonSky;
}

function makeRadialSpriteTexture(
  size: number,
  stops: readonly [number, string][],
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    for (const [offset, color] of stops) grad.addColorStop(offset, color);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePlanetTexture(): THREE.CanvasTexture {
  const width = 512;
  const height = 256;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    // Rich luminous blue/teal ocean base
    const ocean = ctx.createLinearGradient(0, 0, 0, height);
    ocean.addColorStop(0.0, "#dff4ff");
    ocean.addColorStop(0.11, "#8bd6f5");
    ocean.addColorStop(0.28, "#1d7cc2");
    ocean.addColorStop(0.5, "#0e9aa7");
    ocean.addColorStop(0.72, "#1972b8");
    ocean.addColorStop(0.89, "#7ad0f0");
    ocean.addColorStop(1.0, "#e6f6ff");
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, width, height);

    // Subtle sunlit teal shelves & pale continental arcs
    let s = 88421;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 48; i++) {
      const cx = rand() * width;
      const cy = height * (0.18 + rand() * 0.64);
      const rx = 18 + rand() * 58;
      const ry = 8 + rand() * 24;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
      const tint = i % 3 === 0 ? "rgba(103, 232, 249, 0.28)" : i % 3 === 1 ? "rgba(134, 239, 172, 0.16)" : "rgba(224, 242, 254, 0.20)";
      g.addColorStop(0, tint);
      g.addColorStop(1, "rgba(14, 154, 167, 0)");
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Crisp atmospheric cloud bands & swirling wisps
    for (let b = 0; b < 34; b++) {
      const y = height * (0.08 + rand() * 0.84);
      const bandH = 4 + rand() * 14;
      const xStart = rand() * width * 0.6;
      const span = 80 + rand() * 220;
      const alpha = 0.16 + rand() * 0.32;
      ctx.fillStyle = `rgba(240, 250, 255, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(xStart + span * 0.5, y, span * 0.5, bandH * 0.5, (rand() - 0.5) * 0.08, 0, Math.PI * 2);
      ctx.fill();
      // Wrap across seam so rotating planet looks continuous
      if (xStart + span > width) {
        ctx.beginPath();
        ctx.ellipse(xStart + span * 0.5 - width, y, span * 0.5, bandH * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function makePlanetaryRingTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    for (let x = 0; x < size; x++) {
      const t = x / (size - 1);
      const edgeFade = Math.sin(t * Math.PI);
      const bands =
        0.55 +
        0.25 * Math.sin(t * 58) +
        0.16 * Math.sin(t * 140 + 1.3) +
        0.1 * Math.cos(t * 24);
      // Subtle Cassini-like division gap
      const gap = Math.abs(t - 0.62) < 0.035 ? 0.12 : 1.0;
      const alpha = Math.max(0, Math.min(0.62, edgeFade * bands * gap * 0.58));
      const r = Math.round(186 + 52 * Math.sin(t * 32));
      const g = Math.round(224 + 26 * Math.cos(t * 19));
      const b = 255;
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
      ctx.fillRect(x, 0, 1, 32);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStarLayer(
  count: number,
  radiusMin: number,
  radiusMax: number,
  size: number,
  opacity: number,
  texture: THREE.Texture,
  seedStart: number,
  palette: readonly string[],
) {
  let seed = seedStart;
  const rand = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const u = rand() * 2 - 1;
    const theta = rand() * Math.PI * 2;
    const r = radiusMin + rand() * (radiusMax - radiusMin);
    const sinPhi = Math.sqrt(Math.max(0, 1 - u * u));
    // Bias slightly above lower hemisphere while still covering full panoramic windows
    const yFactor = u < -0.25 ? -0.25 + (u + 0.25) * 0.5 : u;
    positions[i * 3] = Math.cos(theta) * sinPhi * r;
    positions[i * 3 + 1] = yFactor * r;
    positions[i * 3 + 2] = Math.sin(theta) * sinPhi * r;
    col.set(palette[Math.floor(rand() * palette.length)]);
    const lum = 0.72 + rand() * 0.28;
    colors[i * 3] = col.r * lum;
    colors[i * 3 + 1] = col.g * lum;
    colors[i * 3 + 2] = col.b * lum;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size,
    sizeAttenuation: true,
    map: texture,
    vertexColors: true,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const points = new THREE.Points(geo, mat);
  return { points, geo, mat };
}

export function createOrbitalSky(scene: THREE.Scene, sunDirection: THREE.Vector3): CanyonSky {
  const group = new THREE.Group();
  group.name = "orbital-sky";
  // Light subtle distant fog keeps the orbital station promenade crisp and bright.
  const fogColor = new THREE.Color("#1c314d");

  const disposables: { dispose(): void }[] = [];

  // 1. Deep space sky dome (#071022 zenith -> #162b4a horizon)
  const domeRadius = 250;
  const skyGeo = new THREE.SphereGeometry(domeRadius, 36, 24);
  const posAttr = skyGeo.attributes.position;
  const colorArray = new Float32Array(posAttr.count * 3);
  const cHorizon = new THREE.Color("#162b4a");
  const cMid = new THREE.Color("#0d1e3b");
  const cZenith = new THREE.Color("#071022");
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    const t = THREE.MathUtils.clamp((y + domeRadius * 0.12) / (domeRadius * 1.12), 0, 1);
    if (t < 0.38) {
      tmpColor.copy(cHorizon).lerp(cMid, t / 0.38);
    } else {
      tmpColor.copy(cMid).lerp(cZenith, (t - 0.38) / 0.62);
    }
    colorArray[i * 3] = tmpColor.r;
    colorArray[i * 3 + 1] = tmpColor.g;
    colorArray[i * 3 + 2] = tmpColor.b;
  }
  skyGeo.setAttribute("color", new THREE.BufferAttribute(colorArray, 3));
  const skyMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // 2. Subtle luminous cyan/indigo nebula wash
  const nebulaCyanTex = makeRadialSpriteTexture(128, [
    [0, "rgba(56, 189, 248, 0.42)"],
    [0.45, "rgba(99, 102, 241, 0.18)"],
    [1, "rgba(15, 23, 42, 0)"],
  ]);
  const nebulaTealTex = makeRadialSpriteTexture(128, [
    [0, "rgba(94, 234, 212, 0.34)"],
    [0.45, "rgba(56, 189, 248, 0.14)"],
    [1, "rgba(15, 23, 42, 0)"],
  ]);
  disposables.push(nebulaCyanTex, nebulaTealTex);

  const nebulaSpecs: readonly [number, number, number, number, number, boolean][] = [
    [-85, 62, -190, 210, 115, true],
    [45, 76, -185, 190, 110, false],
    [140, 48, -110, 170, 95, true],
    [-150, 52, -70, 165, 92, false],
    [10, 88, 175, 220, 105, true],
    [-125, 66, 130, 180, 96, false],
  ];
  for (const [nx, ny, nz, sx, sy, useCyan] of nebulaSpecs) {
    const mat = new THREE.SpriteMaterial({
      map: useCyan ? nebulaCyanTex : nebulaTealTex,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.58,
      fog: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(nx, ny, nz);
    sprite.scale.set(sx, sy, 1);
    group.add(sprite);
    disposables.push(mat);
  }

  // 3. Crisp multi-size starfield
  const starTex = makeRadialSpriteTexture(32, [
    [0, "rgba(255, 255, 255, 1)"],
    [0.32, "rgba(226, 242, 255, 0.9)"],
    [0.65, "rgba(186, 230, 253, 0.25)"],
    [1, "rgba(186, 230, 253, 0)"],
  ]);
  disposables.push(starTex);

  const fineStars = createStarLayer(920, 210, 238, 1.8, 0.92, starTex, 1901, ["#f8fafc", "#dbeafe", "#e0f2fe", "#fef9c3"]);
  const midStars = createStarLayer(280, 200, 230, 3.2, 0.95, starTex, 4309, ["#ffffff", "#bae6fd", "#a5f3fc", "#fde68a"]);
  const heroStars = createStarLayer(52, 195, 222, 5.4, 0.95, starTex, 8713, ["#ffffff", "#7dd3fc", "#e0f2fe", "#fef08a"]);
  group.add(fineStars.points, midStars.points, heroStars.points);
  disposables.push(
    fineStars.geo, fineStars.mat,
    midStars.geo, midStars.mat,
    heroStars.geo, heroStars.mat,
  );

  // 4. Bright orbital sun & corona sprite
  const normSunDir = sunDirection.clone().normalize();
  const sunDistance = 210;
  const sunPos = normSunDir.clone().multiplyScalar(sunDistance);

  const sunGeo = new THREE.SphereGeometry(10.5, 24, 24);
  const sunMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#f4f8ff"),
    fog: false,
  });
  const sunMesh = new THREE.Mesh(sunGeo, sunMat);
  sunMesh.position.copy(sunPos);
  group.add(sunMesh);
  disposables.push(sunGeo, sunMat);

  const coronaTex = makeRadialSpriteTexture(128, [
    [0, "rgba(255, 255, 255, 1)"],
    [0.24, "rgba(219, 238, 255, 0.78)"],
    [0.58, "rgba(125, 211, 252, 0.24)"],
    [1, "rgba(56, 189, 248, 0)"],
  ]);
  const coronaMat = new THREE.SpriteMaterial({
    map: coronaTex,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    transparent: true,
  });
  const coronaSprite = new THREE.Sprite(coronaMat);
  coronaSprite.scale.set(78, 78, 1);
  coronaSprite.position.copy(sunPos);
  group.add(coronaSprite);
  disposables.push(coronaTex, coronaMat);

  // 5. Large luminous sunlit blue/teal planet with atmospheric rim glow & subtle ring
  const planetGroup = new THREE.Group();
  planetGroup.name = "orbital-vista-planet";
  planetGroup.position.set(-34, 48, -162);
  planetGroup.rotation.z = 0.28;
  planetGroup.rotation.x = 0.16;
  group.add(planetGroup);

  const planetRadius = 38;
  const planetTex = makePlanetTexture();
  const planetGeo = new THREE.SphereGeometry(planetRadius, 48, 36);
  const planetMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: planetTex },
      uSunDir: { value: normSunDir.clone() },
      uRimColor: { value: new THREE.Color("#67e8f9") },
      uNightColor: { value: new THREE.Color("#132b4d") },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uSunDir;
      uniform vec3 uRimColor;
      uniform vec3 uNightColor;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vec3 n = normalize(vWorldNormal);
        vec3 v = normalize(vViewDir);
        float ndl = dot(n, normalize(uSunDir));
        // Keep the planet luminous and clearly readable with a crisp sunlit side
        float sunLit = smoothstep(-0.42, 0.72, ndl);
        vec3 albedo = texture2D(uMap, vUv).rgb;
        vec3 lit = mix(albedo * uNightColor * 1.45, albedo * vec3(1.12, 1.15, 1.18), sunLit);
        float fresnel = pow(1.0 - max(0.0, dot(n, v)), 2.6);
        float rimMask = 0.35 + 0.65 * smoothstep(-0.3, 0.8, ndl);
        lit += uRimColor * fresnel * (0.95 * rimMask);
        gl_FragColor = vec4(lit, 1.0);
      }
    `,
    fog: false,
  });
  const planetMesh = new THREE.Mesh(planetGeo, planetMat);
  planetGroup.add(planetMesh);
  disposables.push(planetTex, planetGeo, planetMat);

  // Outer atmospheric rim glow shell
  const atmoGeo = new THREE.SphereGeometry(planetRadius * 1.08, 40, 28);
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: {
      uGlow: { value: new THREE.Color("#7dd3fc") },
      uSunDir: { value: normSunDir.clone() },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uGlow;
      uniform vec3 uSunDir;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float rim = pow(1.0 - max(0.0, dot(normalize(vNormal), normalize(vViewDir))), 3.1);
        float sunSide = 0.45 + 0.55 * smoothstep(-0.4, 0.9, dot(normalize(vNormal), normalize(uSunDir)));
        gl_FragColor = vec4(uGlow, rim * 0.72 * sunSide);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  planetGroup.add(atmoMesh);
  disposables.push(atmoGeo, atmoMat);

  // Subtle luminous planetary ring
  const ringInner = planetRadius * 1.32;
  const ringOuter = planetRadius * 1.98;
  const ringGeo = new THREE.RingGeometry(ringInner, ringOuter, 96, 1);
  // Remap RingGeometry UVs radially so the 1D ring band texture runs cleanly inner -> outer
  const ringPos = ringGeo.attributes.position;
  const ringUv = ringGeo.attributes.uv;
  for (let i = 0; i < ringPos.count; i++) {
    const rx = ringPos.getX(i);
    const ry = ringPos.getY(i);
    const rad = Math.hypot(rx, ry);
    ringUv.setXY(i, (rad - ringInner) / (ringOuter - ringInner), 0.5);
  }
  const ringTex = makePlanetaryRingTexture();
  const ringMat = new THREE.MeshBasicMaterial({
    map: ringTex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    fog: false,
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = Math.PI * 0.44;
  planetGroup.add(ringMesh);
  disposables.push(ringGeo, ringTex, ringMat);

  scene.add(group);
  let elapsedTime = 0;

  return {
    group,
    fogColor,
    update(dt: number) {
      elapsedTime += dt;
      planetMesh.rotation.y += dt * 0.008;
      ringMesh.rotation.z += dt * 0.003;
      heroStars.mat.opacity = 0.82 + Math.sin(elapsedTime * 1.8) * 0.14;
    },
    dispose() {
      scene.remove(group);
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
    },
  };
}
