import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { BUILDINGS } from "../game/state.js";

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function standard(color, roughness = 0.86, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, ...extra });
}

function createLabel(text, color = "#f4e3b2") {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "rgba(12,20,16,.68)";
  ctx.roundRect(8, 8, 496, 112, 16);
  ctx.fill();
  ctx.strokeStyle = "rgba(223,196,126,.75)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = "700 42px Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(15, 3.75, 1);
  return sprite;
}

function spherePoint(lat, lon, radius) {
  const phi = (90 - lat) * Math.PI / 180;
  const theta = (lon + 180) * Math.PI / 180;
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

function addContinent(globe, coordinates, material, radius = 24.18) {
  const center = coordinates.reduce((sum, p) => ({ lat: sum.lat + p[0], lon: sum.lon + p[1] }), { lat: 0, lon: 0 });
  center.lat /= coordinates.length;
  center.lon /= coordinates.length;
  const c = spherePoint(center.lat, center.lon, radius);
  const positions = [];
  const indices = [];
  for (let i = 0; i < coordinates.length; i++) {
    const a = spherePoint(coordinates[i][0], coordinates[i][1], radius);
    const b = spherePoint(coordinates[(i + 1) % coordinates.length][0], coordinates[(i + 1) % coordinates.length][1], radius);
    const base = positions.length / 3;
    positions.push(c.x, c.y, c.z, a.x, a.y, a.z, b.x, b.y, b.z);
    indices.push(base, base + 1, base + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.material.side = THREE.DoubleSide;
  globe.add(mesh);
}

function heightAt(x, z) {
  const broad = Math.sin(x * 0.055) * Math.cos(z * 0.052) * 1.3;
  const ridge = Math.max(0, Math.sin((x + z) * 0.075)) * 1.8;
  const mountain = Math.max(0, (Math.hypot(x + 54, z - 42) - 25) / 25) * 2.0;
  return broad + ridge + mountain;
}

function createTerrain(materials) {
  const size = 160;
  const segments = 112;
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.attributes.position;
  const colors = [];
  const color = new THREE.Color();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    const h = heightAt(x, z);
    positions.setY(i, h);
    const variation = Math.sin(x * .11) * Math.cos(z * .13) * .045;
    color.copy(materials.grass).offsetHSL(0, variation, variation);
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, metalness: 0
  }));
  ground.receiveShadow = true;
  ground.name = "regional-ground";
  return ground;
}

function createRiver() {
  // Игровая Волга: русло задано кривой и остаётся геометрией мира при любом масштабе камеры.
  const control = [
    [-82, -25], [-68, -21], [-55, -29], [-42, -20], [-29, -23],
    [-17, -12], [-4, -16], [11, -7], [25, -12], [39, -2],
    [54, -7], [68, 3], [82, 0]
  ].map(([x, z]) => new THREE.Vector3(x, heightAt(x, z) + .18, z));
  const curve = new THREE.CatmullRomCurve3(control);
  const count = 220;
  const vertices = [];
  const indices = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const p = curve.getPoint(t);
    const tangent = curve.getTangent(t).normalize();
    const side = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
    const width = 2.25 + Math.sin(t * Math.PI) * .55;
    const l = p.clone().addScaledVector(side, width);
    const r = p.clone().addScaledVector(side, -width);
    l.y = heightAt(l.x, l.z) + .2;
    r.y = heightAt(r.x, r.z) + .2;
    vertices.push(l.x, l.y, l.z, r.x, r.y, r.z);
    if (i < count) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0x438ca5, roughness: .28, metalness: .12, side: THREE.DoubleSide
  }));
}

function createForest(group) {
  const trunkMaterial = standard(0x60432d);
  const leavesMaterial = standard(0x31583a);
  const trunkGeometry = new THREE.CylinderGeometry(.16, .22, 1.55, 7);
  const leavesGeometry = new THREE.ConeGeometry(1.35, 3.5, 7);
  const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, 190);
  const leaves = new THREE.InstancedMesh(leavesGeometry, leavesMaterial, 190);
  trunks.castShadow = true;
  leaves.castShadow = true;
  const dummy = new THREE.Object3D();
  let placed = 0;
  let seed = 87231;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  while (placed < 190) {
    const x = (random() - .5) * 145;
    const z = (random() - .5) * 145;
    if (Math.hypot(x, z) < 17 || Math.abs(z + 18 + Math.sin(x * .09) * 4) < 7) continue;
    const scale = .65 + random() * .75;
    const y = heightAt(x, z);
    dummy.position.set(x, y + .75 * scale, z);
    dummy.scale.setScalar(scale);
    dummy.rotation.y = random() * Math.PI * 2;
    dummy.updateMatrix();
    trunks.setMatrixAt(placed, dummy.matrix);
    dummy.position.y = y + 2.15 * scale;
    dummy.updateMatrix();
    leaves.setMatrixAt(placed, dummy.matrix);
    placed++;
  }
  trunks.instanceMatrix.needsUpdate = true;
  leaves.instanceMatrix.needsUpdate = true;
  group.add(trunks, leaves);
}

function createRockField(group) {
  const geometry = new THREE.DodecahedronGeometry(1, 0);
  const mesh = new THREE.InstancedMesh(geometry, standard(0x85877d), 58);
  const dummy = new THREE.Object3D();
  let seed = 1147;
  const random = () => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return seed / 4294967296;
  };
  let count = 0;
  while (count < 58) {
    const x = (random() - .5) * 145;
    const z = (random() - .5) * 145;
    if (Math.hypot(x, z) < 23 || Math.abs(z + 18 + Math.sin(x * .09) * 4) < 6) continue;
    const s = .35 + random() * .85;
    dummy.position.set(x, heightAt(x, z) + s * .45, z);
    dummy.scale.set(s, s * .7, s);
    dummy.rotation.set(random(), random(), random());
    dummy.updateMatrix();
    mesh.setMatrixAt(count++, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
}

function makeBox(parent, width, height, depth, material, x, y, z, options = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = options.castShadow !== false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function makeRoof(parent, width, height, depth, x, y, z, material) {
  const roof = new THREE.Group();
  const slopeLength = Math.sqrt((width * .53) ** 2 + height ** 2);
  const angle = Math.atan2(height, width * .53);
  const left = makeBox(roof, slopeLength, .22, depth * 1.18, material, -width * .265, height * .48, 0);
  left.rotation.z = -angle;
  const right = makeBox(roof, slopeLength, .22, depth * 1.18, material, width * .265, height * .48, 0);
  right.rotation.z = angle;
  roof.position.set(x, y, z);
  parent.add(roof);
  return roof;
}

function buildingModel(type) {
  const root = new THREE.Group();
  const stone = standard(0x9b947f);
  const plaster = standard(0xc8b891);
  const darkWood = standard(0x493326);
  const roof = standard(0x813f30);
  const metal = standard(0x59666a, .45, { metalness: .35 });

  if (type === "house") {
    makeBox(root, 4.2, .5, 4, stone, 0, .25, 0);
    makeBox(root, 3.6, 2.45, 3.35, plaster, 0, 1.7, 0);
    makeRoof(root, 4.1, 1.8, 3.8, 0, 2.85, 0, roof);
    makeBox(root, .75, 1.45, .12, darkWood, 0, 1.0, 1.72);
    for (const side of [-1, 1]) {
      makeBox(root, .48, .55, .1, standard(0x62818b, .3), side * 1.08, 1.9, 1.72);
      makeBox(root, .57, .08, .16, darkWood, side * 1.08, 2.2, 1.72);
    }
    makeBox(root, .5, 1.7, .55, stone, 1.12, 4.1, -.65);
  } else if (type === "farm") {
    makeBox(root, 7.3, .16, 6.4, standard(0x6f603c), 0, .08, 0);
    for (let row = 0; row < 6; row++) {
      makeBox(root, 5.2, .07, .13, standard(0xb3944e), -.65, .2, -2.35 + row * .88, { castShadow: false });
    }
    makeBox(root, 2.4, 1.8, 2.4, plaster, 4.2, .95, -1.5);
    makeRoof(root, 2.8, 1.1, 2.8, 4.2, 1.85, -1.5, standard(0x76513a));
    makeBox(root, .65, 1.1, .1, darkWood, 4.2, .65, -.26);
  } else if (type === "barracks") {
    makeBox(root, 5.8, .45, 4.5, stone, 0, .22, 0);
    makeBox(root, 5.1, 2.55, 3.8, plaster, 0, 1.65, 0);
    makeRoof(root, 5.6, 1.8, 4.2, 0, 2.85, 0, standard(0x5d4c43));
    makeBox(root, .75, 1.35, .15, darkWood, 0, .95, 1.98);
    for (let i = -1; i <= 1; i++) {
      makeBox(root, .18, 1.1, .18, metal, i * 1.5, .65, -3.2);
      makeBox(root, 1.0, .15, .55, standard(0x987b4e), i * 1.5, .12, -4.5);
    }
  } else if (type === "factory") {
    makeBox(root, 6.4, .45, 5.4, stone, 0, .22, 0);
    makeBox(root, 5.8, 3.3, 4.8, standard(0x8e8d80), 0, 1.9, 0);
    makeRoof(root, 6.2, 1.1, 5.2, 0, 3.55, 0, standard(0x4c5658));
    for (const [x, z, h] of [[-1.9, -1.4, 3.3], [1.75, -.9, 4.1]]) {
      const chimney = new THREE.Mesh(new THREE.CylinderGeometry(.36, .48, h, 10), metal);
      chimney.position.set(x, 3.3 + h * .35, z);
      chimney.castShadow = true;
      root.add(chimney);
      makeBox(root, .95, .18, .95, standard(0x6c5550), x, 3.3 + h * .72, z);
    }
    makeBox(root, 1.0, 1.55, .16, darkWood, 0, .95, 2.48);
  } else if (type === "fort") {
    const wallMaterial = standard(0x8c8d85);
    makeBox(root, 8.0, .55, 8.0, stone, 0, .27, 0);
    for (let i = -1; i <= 1; i++) {
      makeBox(root, 8, 2.4, .75, wallMaterial, 0, 1.5, i * 3.3);
      makeBox(root, .75, 2.4, 8, wallMaterial, i * 3.3, 1.5, 0);
    }
    for (const x of [-3.35, 3.35]) for (const z of [-3.35, 3.35]) {
      makeBox(root, 1.3, 3.5, 1.3, stone, x, 2.0, z);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(.95, 1.25, 4), roof);
      cap.position.set(x, 4.35, z);
      cap.rotation.y = Math.PI / 4;
      cap.castShadow = true;
      root.add(cap);
    }
    makeBox(root, 1.1, 1.7, .15, darkWood, 0, 1.0, 4.05);
  }
  return root;
}

function makeWorkerModel() {
  const group = new THREE.Group();
  const shirt = standard(0x526c78, .9);
  const trousers = standard(0x303a36, .9);
  const skin = standard(0xc99a72, .9);
  const limbGeo = new THREE.CylinderGeometry(.075, .09, .48, 7);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.18, .38, 3, 7), shirt);
  torso.position.y = .79;
  torso.castShadow = true;
  group.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.145, 9, 7), skin);
  head.position.y = 1.18;
  head.castShadow = true;
  group.add(head);
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  for (const [pivot, x, y, material, length] of [
    [leftLeg, -.105, .52, trousers, .48], [rightLeg, .105, .52, trousers, .48],
    [leftArm, -.23, .91, shirt, .4], [rightArm, .23, .91, shirt, .4]
  ]) {
    pivot.position.set(x, y, 0);
    const limb = new THREE.Mesh(limbGeo, material);
    limb.scale.y = length / .48;
    limb.position.y = -.22;
    limb.castShadow = true;
    pivot.add(limb);
    group.add(pivot);
  }
  group.userData = { leftLeg, rightLeg, leftArm, rightArm };
  return group;
}

export class World3D {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x92aeb7);
    this.scene.fog = new THREE.Fog(0x92aeb7, 60, 170);
    this.camera = new THREE.PerspectiveCamera(42, 1, .1, 320);
    this.camera.position.set(0, 72, 112);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = .075;
    this.controls.minDistance = 9;
    this.controls.maxDistance = 150;
    this.controls.maxPolarAngle = Math.PI * .48;

    this.scene.add(new THREE.HemisphereLight(0xdce9f3, 0x394b34, 1.9));
    const sun = new THREE.DirectionalLight(0xffe1ae, 2.8);
    sun.position.set(-35, 55, 28);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    sun.shadow.camera.left = -80;
    sun.shadow.camera.right = 80;
    sun.shadow.camera.top = 80;
    sun.shadow.camera.bottom = -80;
    this.scene.add(sun);

    this.globeGroup = new THREE.Group();
    this.cityGroup = new THREE.Group();
    this.scene.add(this.globeGroup, this.cityGroup);
    this.globeMaterials = [];
    this.cityMaterials = [];
    this.buildings = new Map();
    this.workers = new Map();
    this.troops = new Map();
    this.selectedRing = null;
    this.buildMode = null;
    this.clock = new THREE.Clock();

    this.createGlobe();
    this.createCityTerrain();
    this.bindInput();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
    this.animate();
  }

  rememberMaterial(group, list) {
    group.traverse(object => {
      if (!object.material) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        material.transparent = true;
        material.userData.baseOpacity = material.opacity;
        list.push(material);
      }
    });
  }

  createGlobe() {
    const ocean = new THREE.Mesh(
      new THREE.SphereGeometry(24, 72, 56),
      standard(0x236b91, .48, { metalness: .08 })
    );
    ocean.name = "planet-ocean";
    this.globeGroup.add(ocean);
    const land = standard(0x68834f, 1, { side: THREE.DoubleSide });
    const land2 = standard(0x748b58, 1, { side: THREE.DoubleSide });
    const continents = [
      [[72,-165],[68,-135],[57,-122],[52,-106],[46,-95],[29,-82],[12,-80],[8,-98],[24,-111],[34,-124],[49,-129],[59,-150]],
      [[10,-80],[2,-75],[-9,-78],[-22,-70],[-39,-67],[-54,-72],[-50,-52],[-31,-44],[-11,-52],[2,-64]],
      [[72,-50],[80,-35],[75,-20],[61,-42]],
      [[70,-10],[66,28],[60,54],[55,88],[48,120],[38,142],[22,125],[8,105],[5,78],[20,55],[28,38],[42,22],[52,5]],
      [[35,-17],[20,-17],[5,-5],[-10,10],[-25,15],[-34,28],[-20,42],[-3,50],[15,43],[30,30]],
      [[30,35],[28,55],[10,75],[4,91],[20,98],[28,85],[36,68]],
      [[-12,112],[-18,130],[-30,145],[-42,146],[-39,119],[-25,112]],
      [[-8,130],[-10,151],[-18,160],[-20,143]]
    ];
    continents.forEach((shape, i) => addContinent(this.globeGroup, shape, i % 2 ? land : land2));

    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(24.55, 48, 36),
      new THREE.MeshBasicMaterial({ color: 0x91c6dc, transparent: true, opacity: .13, side: THREE.BackSide })
    );
    this.globeGroup.add(atmosphere);
    const marker = new THREE.Mesh(new THREE.SphereGeometry(.52, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffd36f }));
    marker.position.copy(spherePoint(53, 48, 24.55));
    this.globeGroup.add(marker);
    const label = createLabel("ПОВОЛЖЬЕ · ВОЛГА");
    label.position.copy(spherePoint(53, 48, 26.4));
    this.globeGroup.add(label);
    this.rememberMaterial(this.globeGroup, this.globeMaterials);
    this.globeGroup.userData.ocean = ocean;
  }

  createCityTerrain() {
    const grass = new THREE.Color(0x607a4b);
    const terrain = createTerrain({ grass });
    this.cityGroup.add(terrain);
    this.ground = terrain;
    this.cityGroup.add(createRiver());
    const riverLabel = createLabel("ВОЛГА", "#e7f2ef");
    riverLabel.position.set(25, heightAt(25, -10) + 1.1, -10);
    riverLabel.scale.set(6.5, 1.65, 1);
    this.cityGroup.add(riverLabel);
    createForest(this.cityGroup);
    createRockField(this.cityGroup);

    // Low hill silhouettes make the regional map read as a real landscape at close zoom.
    const hillMaterial = standard(0x526e49);
    for (let i = 0; i < 13; i++) {
      const x = -73 + i * 12;
      const z = (i % 2 ? 1 : -1) * (57 + (i % 3) * 4);
      const hill = new THREE.Mesh(new THREE.SphereGeometry(11 + (i % 4) * 2, 14, 10), hillMaterial);
      hill.scale.set(1.5, .48, .8);
      hill.position.set(x, heightAt(x, z) + 1.5, z);
      hill.receiveShadow = true;
      this.cityGroup.add(hill);
    }
    this.rememberMaterial(this.cityGroup, this.cityMaterials);
    this.cityGroup.visible = false;
  }

  bindInput() {
    this.pointerDown = null;
    this.renderer.domElement.addEventListener("pointerdown", event => {
      this.pointerDown = { x: event.clientX, y: event.clientY };
    });
    this.renderer.domElement.addEventListener("pointerup", event => {
      if (!this.pointerDown) return;
      const moved = Math.hypot(event.clientX - this.pointerDown.x, event.clientY - this.pointerDown.y);
      this.pointerDown = null;
      if (moved > 5 || event.button !== 0) return;

      const rect = this.renderer.domElement.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(pointer, this.camera);

      if (this.cityGroup.visible && this.cityOpacity > .85) {
        const buildingHits = raycaster.intersectObjects([...this.buildings.values()], true);
        if (buildingHits.length) {
          let current = buildingHits[0].object;
          while (current && !current.userData.buildingId) current = current.parent;
          if (current?.userData.buildingId) {
            this.callbacks.onBuildingClick?.(current.userData.buildingId);
            return;
          }
        }
        const groundHits = raycaster.intersectObject(this.ground, false);
        if (groundHits.length && this.buildMode) {
          const point = groundHits[0].point;
          this.callbacks.onGroundClick?.({
            x: Math.round(point.x / 4) * 4,
            z: Math.round(point.z / 4) * 4
          });
        } else if (groundHits.length) {
          this.callbacks.onGroundClick?.({ x: groundHits[0].point.x, z: groundHits[0].point.z });
        }
      } else {
        const globeHit = raycaster.intersectObjects(this.globeGroup.children, true);
        if (globeHit.length) this.callbacks.onGlobeClick?.();
      }
    });
    this.renderer.domElement.addEventListener("contextmenu", event => event.preventDefault());
  }

  setBuildMode(type) {
    this.buildMode = type;
  }

  showGlobalView() {
    this.camera.position.set(0, 72, 112);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  showCityView() {
    this.camera.position.set(0, 34, 40);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  addBuilding(building) {
    this.removeBuilding(building.id);
    const model = buildingModel(building.type);
    model.position.set(building.x, heightAt(building.x, building.z), building.z);
    model.userData.buildingId = building.id;
    model.traverse(child => {
      child.userData.buildingId = building.id;
      if (child.isMesh) child.castShadow = true;
    });
    this.cityGroup.add(model);
    this.buildings.set(building.id, model);
    this.addWorkerVisuals(building);
  }

  removeBuilding(id) {
    const existing = this.buildings.get(id);
    if (existing) {
      this.cityGroup.remove(existing);
      this.buildings.delete(id);
    }
    const workers = this.workers.get(id) || [];
    workers.forEach(worker => this.cityGroup.remove(worker.group));
    this.workers.delete(id);
  }

  addWorkerVisuals(building) {
    const list = [];
    const amount = Math.max(0, Math.min(3, Number(building.workers) || 0));
    for (let i = 0; i < amount; i++) {
      const group = makeWorkerModel();
      group.userData.phase = i * 2.05 + (building.id.length % 7);
      group.userData.workerIndex = i;
      group.userData.buildingType = building.type;
      this.cityGroup.add(group);
      list.push(group);
    }
    this.workers.set(building.id, list);
  }

  syncBuildings(buildings) {
    const wanted = new Set(buildings.map(b => b.id));
    for (const id of [...this.buildings.keys()]) if (!wanted.has(id)) this.removeBuilding(id);
    for (const building of buildings) {
      const current = this.buildings.get(building.id);
      if (!current || current.userData.workerCount !== building.workers || current.userData.type !== building.type) {
        this.addBuilding(building);
        const model = this.buildings.get(building.id);
        model.userData.workerCount = building.workers;
        model.userData.type = building.type;
      }
    }
  }

  syncTroops(troops) {
    for (const group of this.troops.values()) this.cityGroup.remove(group);
    this.troops.clear();
    for (const troop of troops) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(.32, .62, 3, 7), standard(0x445f86));
      body.position.y = .78;
      group.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(.25, 9, 7), standard(0xb98d68));
      head.position.y = 1.35;
      group.add(head);
      const helmet = new THREE.Mesh(new THREE.SphereGeometry(.27, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), standard(0x9c9b82, .5, { metalness: .25 }));
      helmet.position.y = 1.48;
      group.add(helmet);
      group.position.set(troop.x, heightAt(troop.x, troop.z), troop.z);
      this.cityGroup.add(group);
      this.troops.set(troop.id, group);
    }
  }

  syncState(state) {
    this.syncBuildings(state.buildings);
    this.syncTroops(state.troops);
  }

  selectBuilding(id) {
    if (this.selectedRing) {
      this.cityGroup.remove(this.selectedRing);
      this.selectedRing.geometry.dispose();
    }
    const model = this.buildings.get(id);
    if (!model) return;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(3.3, 3.55, 48),
      new THREE.MeshBasicMaterial({ color: 0xf0cd73, side: THREE.DoubleSide, transparent: true, opacity: .9 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(model.position.x, model.position.y + .25, model.position.z);
    this.cityGroup.add(ring);
    this.selectedRing = ring;
  }

  animate() {
    this.animationId = requestAnimationFrame(() => this.animate());
    const elapsed = this.clock.getElapsedTime();
    this.controls.update();
    const distance = this.camera.position.distanceTo(this.controls.target);
    const globalMix = smoothstep(54, 82, distance);
    const cityMix = 1 - globalMix;
    this.globeGroup.visible = globalMix > .015;
    this.cityGroup.visible = cityMix > .015;
    this.globeMaterials.forEach(material => material.opacity = (material.userData.baseOpacity ?? 1) * globalMix);
    this.cityMaterials.forEach(material => material.opacity = (material.userData.baseOpacity ?? 1) * cityMix);
    this.globeGroup.rotation.y = elapsed * .018;
    this.scene.fog.near = THREE.MathUtils.lerp(52, 95, globalMix);
    this.scene.fog.far = THREE.MathUtils.lerp(165, 235, globalMix);
    this.cityOpacity = cityMix;

    for (const [buildingId, characters] of this.workers) {
      const building = this.buildings.get(buildingId);
      if (!building) continue;
      const type = building.userData.type;
      characters.forEach((worker, index) => {
        const phase = elapsed * 1.1 + worker.userData.phase;
        const u = (phase / (Math.PI * 2)) % 1;
        let x = 0, z = 0;
        if (type === "farm") {
          const row = index % 3;
          x = -2.5 + u * 5;
          z = -1.9 + row * 1.2 + Math.sin(phase * 2) * .12;
        } else if (type === "barracks") {
          const side = index % 2 ? 1 : -1;
          x = Math.sin(phase) * 2.3;
          z = side * (2.9 + Math.cos(phase * .7) * .35);
        } else if (type === "factory") {
          const angle = phase;
          x = Math.cos(angle) * 3.6;
          z = Math.sin(angle) * 2.5;
        } else {
          const perimeter = ((u * 4) % 4);
          const along = (u * 4) % 1;
          if (perimeter < 1) { x = -3.2 + along * 6.4; z = -3.3; }
          else if (perimeter < 2) { x = 3.3; z = -3.3 + along * 6.6; }
          else if (perimeter < 3) { x = 3.3 - along * 6.6; z = 3.3; }
          else { x = -3.3; z = 3.3 - along * 6.6; }
        }
        worker.position.set(building.position.x + x, heightAt(building.position.x + x, building.position.z + z), building.position.z + z);
        worker.rotation.y = -phase;
        const rig = worker.userData;
        const swing = Math.sin(phase * 3.2) * .48;
        rig.leftLeg.rotation.x = swing;
        rig.rightLeg.rotation.x = -swing;
        rig.leftArm.rotation.x = -swing * .65;
        rig.rightArm.rotation.x = swing * .65;
      });
    }

    this.renderer.render(this.scene, this.camera);
  }

  destroy() {
    cancelAnimationFrame(this.animationId);
    this.resizeObserver?.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.container.innerHTML = "";
  }
}
