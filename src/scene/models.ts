import * as THREE from 'three';
import type {
  CastleSegment,
  KingdomId,
  NpcAgent,
  ProjectileType,
  ResourceNode,
  RoomObject,
} from '../types/game';
import type { ProceduralTextureSet } from './textures';

export interface CastleVisualRef {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  banner: THREE.Mesh;
  scaffoldGroup: THREE.Group;
  stoneMat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
}

export function createCastleSegmentMesh(
  seg: CastleSegment,
  textures: ProceduralTextureSet,
): CastleVisualRef {
  const group = new THREE.Group();
  group.position.set(seg.position.x, seg.position.y, seg.position.z);
  group.name = `castle-${seg.id}`;

  const isAur = seg.kingdom === 'aurelia';
  const baseColor = new THREE.Color(isAur ? '#ded4bc' : '#6b707a');
  const accentColor = isAur ? '#2463eb' : '#dc2626';
  const roofColor = isAur ? '#1e40af' : '#7f1d1d';
  const goldTrim = isAur ? '#f59e0b' : '#9ca3af';

  const stoneMat = new THREE.MeshStandardMaterial({
    color: baseColor.clone(),
    map: isAur ? textures.stoneAurelia : textures.stoneCinder,
    roughness: 0.85,
    metalness: 0.06,
  });

  const woodMat = new THREE.MeshStandardMaterial({
    color: '#7c5534',
    map: textures.oakWood,
    roughness: 0.78,
    metalness: 0.04,
  });

  const roofMat = new THREE.MeshStandardMaterial({
    color: roofColor,
    roughness: 0.45,
    metalness: 0.18,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: goldTrim,
    roughness: 0.25,
    metalness: 0.82,
  });

  const bannerMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.65,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });

  // Contact shadow disc
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(seg.size.x * 1.45, seg.size.z * 1.45),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    }),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.015;
  group.add(shadowPlane);

  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const { x: w, y: h, z: d } = seg.size;

  // Plinth / foundation
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(w * 1.08, 0.14, d * 1.08), stoneMat);
  plinth.position.y = 0.07;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  bodyGroup.add(plinth);

  if (seg.kind === 'tower_north' || seg.kind === 'tower_south') {
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.46, w * 0.52, h * 0.78, 12), stoneMat);
    cyl.position.y = 0.14 + h * 0.39;
    cyl.castShadow = true;
    cyl.receiveShadow = true;
    bodyGroup.add(cyl);

    // Parapet ring
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.54, w * 0.48, 0.16, 12), stoneMat);
    ring.position.y = 0.14 + h * 0.78;
    ring.castShadow = true;
    bodyGroup.add(ring);

    // Conical roof
    const cone = new THREE.Mesh(new THREE.ConeGeometry(w * 0.56, h * 0.42, 12), roofMat);
    cone.position.y = 0.14 + h * 0.78 + h * 0.21;
    cone.castShadow = true;
    bodyGroup.add(cone);

    // Finial spire
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), trimMat);
    finial.position.y = 0.14 + h * 1.2 + 0.04;
    bodyGroup.add(finial);
  } else if (seg.kind === 'workshop') {
    const shed = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.65, d), woodMat);
    shed.position.y = 0.14 + h * 0.325;
    shed.castShadow = true;
    shed.receiveShadow = true;
    bodyGroup.add(shed);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.75, h * 0.42, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 0.14 + h * 0.65 + h * 0.21;
    roof.castShadow = true;
    bodyGroup.add(roof);

    // Timber stack prop
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, w * 0.7, 8), woodMat);
      log.rotation.z = Math.PI / 2;
      log.position.set(0, 0.08 + (i === 2 ? 0.09 : 0), d * 0.62 + (i % 2) * 0.12);
      bodyGroup.add(log);
    }
  } else {
    // Keep or Gatehouse
    const mainWall = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.78, d), stoneMat);
    mainWall.position.y = 0.14 + h * 0.39;
    mainWall.castShadow = true;
    mainWall.receiveShadow = true;
    bodyGroup.add(mainWall);

    // Corner buttresses
    const offsets = [
      [-w * 0.48, -d * 0.48],
      [w * 0.48, -d * 0.48],
      [-w * 0.48, d * 0.48],
      [w * 0.48, d * 0.48],
    ];
    for (const [ox, oz] of offsets) {
      const buttress = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, h * 0.82, 0.18),
        stoneMat,
      );
      buttress.position.set(ox, 0.14 + h * 0.41, oz);
      buttress.castShadow = true;
      bodyGroup.add(buttress);
    }

    // Crenellations
    for (let i = -1; i <= 1; i++) {
      const merlonL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.22), stoneMat);
      merlonL.position.set(-w * 0.44, 0.14 + h * 0.84, i * d * 0.34);
      bodyGroup.add(merlonL);
      const merlonR = merlonL.clone();
      merlonR.position.x = w * 0.44;
      bodyGroup.add(merlonR);
    }

    if (seg.kind === 'keep') {
      const upperTurret = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.58, h * 0.35, d * 0.58),
        stoneMat,
      );
      upperTurret.position.y = 0.14 + h * 0.78 + h * 0.175;
      upperTurret.castShadow = true;
      bodyGroup.add(upperTurret);

      const keepRoof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.46, h * 0.42, 4), roofMat);
      keepRoof.rotation.y = Math.PI / 4;
      keepRoof.position.y = 0.14 + h * 1.13 + h * 0.21;
      keepRoof.castShadow = true;
      bodyGroup.add(keepRoof);
    } else {
      // Gatehouse arch recess
      const archDoor = new THREE.Mesh(
        new THREE.BoxGeometry(w * 1.04, h * 0.42, d * 0.38),
        woodMat,
      );
      archDoor.position.y = 0.14 + h * 0.21;
      bodyGroup.add(archDoor);
    }
  }

  // Flagpole + fluttering banner
  const poleH = seg.kind === 'keep' ? h * 1.6 : h * 1.25;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.55, 6), trimMat);
  pole.position.y = poleH;
  bodyGroup.add(pole);

  const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.24, 4, 1), bannerMat);
  banner.position.set(isAur ? 0.22 : -0.22, poleH + 0.12, 0);
  bodyGroup.add(banner);

  // Repair Scaffolding (shown when masons are actively repairing)
  const scaffoldGroup = new THREE.Group();
  scaffoldGroup.visible = false;
  for (const sx of [-w * 0.62, w * 0.62]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, h * 0.85, 6), woodMat);
    post.position.set(sx, h * 0.42, d * 0.56);
    scaffoldGroup.add(post);
  }
  const plank = new THREE.Mesh(new THREE.BoxGeometry(w * 1.35, 0.04, 0.22), woodMat);
  plank.position.set(0, h * 0.55, d * 0.56);
  scaffoldGroup.add(plank);
  group.add(scaffoldGroup);

  return {
    group,
    bodyGroup,
    banner,
    scaffoldGroup,
    stoneMat,
    baseColor,
  };
}

export interface TrebuchetRig {
  group: THREE.Group;
  yawPivot: THREE.Group;
  armPivot: THREE.Group;
  counterweightPivot: THREE.Group;
  pulleyWheels: THREE.Mesh[];
  slingTip: THREE.Object3D;
}

export function createTrebuchetRig(
  kingdom: KingdomId,
  textures: ProceduralTextureSet,
): TrebuchetRig {
  const group = new THREE.Group();
  const yawPivot = new THREE.Group();
  group.add(yawPivot);

  const woodMat = new THREE.MeshStandardMaterial({
    color: kingdom === 'aurelia' ? '#8b5e34' : '#533b28',
    map: textures.oakWood,
    roughness: 0.78,
    metalness: 0.05,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: '#2c3038',
    roughness: 0.35,
    metalness: 0.85,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: kingdom === 'aurelia' ? '#eab308' : '#dc2626',
    roughness: 0.32,
    metalness: 0.75,
  });

  // Base sled beams
  for (const zOff of [-0.28, 0.28]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.09, 0.1), woodMat);
    rail.position.set(0, 0.12, zOff);
    rail.castShadow = true;
    yawPivot.add(rail);
  }

  // 4 Carriage wheels
  const wheelGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.06, 12);
  wheelGeo.rotateX(Math.PI / 2);
  for (const wx of [-0.42, 0.42]) {
    for (const wz of [-0.35, 0.35]) {
      const wheel = new THREE.Mesh(wheelGeo, woodMat);
      wheel.position.set(wx, 0.14, wz);
      wheel.castShadow = true;
      yawPivot.add(wheel);
    }
  }

  // A-Frame uprights
  for (const zOff of [-0.24, 0.24]) {
    const strutFront = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.85, 0.08), woodMat);
    strutFront.position.set(0.16, 0.5, zOff);
    strutFront.rotation.z = 0.24;
    strutFront.castShadow = true;
    yawPivot.add(strutFront);

    const strutBack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.85, 0.08), woodMat);
    strutBack.position.set(-0.16, 0.5, zOff);
    strutBack.rotation.z = -0.24;
    strutBack.castShadow = true;
    yawPivot.add(strutBack);
  }

  // Axle & pulley wheels
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.62, 10), ironMat);
  axle.rotation.x = Math.PI / 2;
  axle.position.set(0, 0.88, 0);
  yawPivot.add(axle);

  const pulleyWheels: THREE.Mesh[] = [];
  for (const pz of [-0.31, 0.31]) {
    const pulley = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 14), accentMat);
    pulley.rotation.x = Math.PI / 2;
    pulley.position.set(-0.36, 0.22, pz);
    yawPivot.add(pulley);
    pulleyWheels.push(pulley);
  }

  // Throwing Arm Pivot
  const armPivot = new THREE.Group();
  armPivot.position.set(0, 0.88, 0);
  armPivot.rotation.z = 0.55; // Cocked back
  yawPivot.add(armPivot);

  const armBeam = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.075, 0.075), woodMat);
  armBeam.position.set(-0.22, 0, 0);
  armBeam.castShadow = true;
  armPivot.add(armBeam);

  // Sling tip at long end
  const slingTip = new THREE.Object3D();
  slingTip.position.set(-0.92, 0, 0);
  armPivot.add(slingTip);

  const slingCord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 6), ironMat);
  slingCord.position.set(-0.92, -0.18, 0);
  armPivot.add(slingCord);

  // Hanging counterweight bucket at short end
  const counterweightPivot = new THREE.Group();
  counterweightPivot.position.set(0.45, 0, 0);
  armPivot.add(counterweightPivot);

  const cwBox = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), ironMat);
  cwBox.position.y = -0.22;
  cwBox.castShadow = true;
  counterweightPivot.add(cwBox);

  const cwBand = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.3), accentMat);
  cwBand.position.y = -0.22;
  counterweightPivot.add(cwBand);

  return { group, yawPivot, armPivot, counterweightPivot, pulleyWheels, slingTip };
}

export interface DeathRayRig {
  group: THREE.Group;
  yawPivot: THREE.Group;
  dishPivot: THREE.Group;
  pulleyWheels: THREE.Mesh[];
  crystalCore: THREE.Mesh;
  lensTip: THREE.Object3D;
}

export function createArchimedesDeathRayRig(
  kingdom: KingdomId,
  textures: ProceduralTextureSet,
): DeathRayRig {
  const group = new THREE.Group();
  const yawPivot = new THREE.Group();
  group.add(yawPivot);

  const woodMat = new THREE.MeshStandardMaterial({
    color: '#634328',
    map: textures.oakWood,
    roughness: 0.78,
    metalness: 0.05,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#e5b84b',
    map: textures.brassMetal,
    roughness: 0.22,
    metalness: 0.92,
    side: THREE.DoubleSide,
  });
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: kingdom === 'aurelia' ? '#38bdf8' : '#f97316',
    emissive: kingdom === 'aurelia' ? '#0284c7' : '#ea580c',
    emissiveIntensity: 1.4,
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 1.0,
  });

  // Heavy turntable pedestal
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.16, 16), woodMat);
  base.position.y = 0.08;
  base.castShadow = true;
  yawPivot.add(base);

  // Twin pulley gantry posts
  for (const pz of [-0.34, 0.34]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.92, 0.1), woodMat);
    post.position.set(0, 0.54, pz);
    post.castShadow = true;
    yawPivot.add(post);
  }

  // Pulley sheaves & tension cables
  const pulleyWheels: THREE.Mesh[] = [];
  for (const [px, py, pz] of [
    [-0.25, 0.85, -0.36],
    [-0.25, 0.85, 0.36],
    [-0.42, 0.24, 0.36],
  ]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 14), brassMat);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(px, py, pz);
    yawPivot.add(wheel);
    pulleyWheels.push(wheel);
  }

  // Parabolic Dish Pivot
  const dishPivot = new THREE.Group();
  dishPivot.position.set(0, 0.78, 0);
  yawPivot.add(dishPivot);

  // Parabolic mirror via LatheGeometry
  const points: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const r = (i / 10) * 0.56;
    const y = (r * r) * 0.95;
    points.push(new THREE.Vector2(r, y));
  }
  const dishGeo = new THREE.LatheGeometry(points, 24);
  dishGeo.rotateZ(-Math.PI / 2); // Aim along +X
  const dish = new THREE.Mesh(dishGeo, brassMat);
  dish.castShadow = true;
  dishPivot.add(dish);

  // Tripod struts holding focal crystal
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.52, 6), brassMat);
    strut.position.set(0.32, Math.cos(angle) * 0.22, Math.sin(angle) * 0.22);
    strut.rotation.z = Math.PI / 3;
    strut.rotation.x = angle;
    dishPivot.add(strut);
  }

  const crystalCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), crystalMat);
  crystalCore.position.set(0.45, 0, 0);
  dishPivot.add(crystalCore);

  const lensTip = new THREE.Object3D();
  lensTip.position.set(0.55, 0, 0);
  dishPivot.add(lensTip);

  return { group, yawPivot, dishPivot, pulleyWheels, crystalCore, lensTip };
}

export interface BallistaRig {
  group: THREE.Group;
  yawPivot: THREE.Group;
  pitchPivot: THREE.Group;
  pulleyWheels: THREE.Mesh[];
  muzzleTip: THREE.Object3D;
}

export function createPulleyBallistaRig(
  kingdom: KingdomId,
  textures: ProceduralTextureSet,
): BallistaRig {
  const group = new THREE.Group();
  const yawPivot = new THREE.Group();
  group.add(yawPivot);

  const woodMat = new THREE.MeshStandardMaterial({
    color: kingdom === 'aurelia' ? '#7f542e' : '#4a3629',
    map: textures.oakWood,
    roughness: 0.78,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: '#475569',
    roughness: 0.3,
    metalness: 0.85,
  });

  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 0.55, 10), woodMat);
  stand.position.y = 0.275;
  stand.castShadow = true;
  yawPivot.add(stand);

  const pitchPivot = new THREE.Group();
  pitchPivot.position.set(0, 0.58, 0);
  yawPivot.add(pitchPivot);

  const rail = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.1, 0.18), woodMat);
  rail.position.set(0.1, 0, 0);
  rail.castShadow = true;
  pitchPivot.add(rail);

  const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 1.05), ironMat);
  crossBeam.position.set(0.45, 0.04, 0);
  crossBeam.castShadow = true;
  pitchPivot.add(crossBeam);

  const pulleyWheels: THREE.Mesh[] = [];
  for (const pz of [-0.52, 0.52]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 12), ironMat);
    wheel.position.set(0.45, 0.1, pz);
    pitchPivot.add(wheel);
    pulleyWheels.push(wheel);
  }

  const muzzleTip = new THREE.Object3D();
  muzzleTip.position.set(0.65, 0.08, 0);
  pitchPivot.add(muzzleTip);

  return { group, yawPivot, pitchPivot, pulleyWheels, muzzleTip };
}

export function createProjectileMesh(type: ProjectileType): THREE.Group {
  const g = new THREE.Group();

  if (type === 'flying_cow') {
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#f5f5f4', roughness: 0.75 });
    const spotMat = new THREE.MeshStandardMaterial({ color: '#1c1917', roughness: 0.8 });
    const pinkMat = new THREE.MeshStandardMaterial({ color: '#f9a8d4', roughness: 0.65 });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.26, 0.24), whiteMat);
    torso.castShadow = true;
    g.add(torso);

    const spot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.25), spotMat);
    spot.position.set(-0.04, 0.03, 0);
    g.add(spot);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), whiteMat);
    head.position.set(0.28, 0.08, 0);
    g.add(head);

    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.16), pinkMat);
    snout.position.set(0.38, 0.04, 0);
    g.add(snout);

    for (const hz of [-0.08, 0.08]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.09, 6), spotMat);
      horn.position.set(0.28, 0.2, hz);
      g.add(horn);
    }

    for (const lx of [-0.14, 0.14]) {
      for (const lz of [-0.08, 0.08]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.025, 0.18, 6), whiteMat);
        leg.position.set(lx, -0.18, lz);
        g.add(leg);
      }
    }
    return g;
  }

  if (type === 'cheese_wheel') {
    const cheeseMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      roughness: 0.5,
      emissive: '#78350f',
      emissiveIntensity: 0.18,
    });
    const waxMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.4 });
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.14, 16), cheeseMat);
    wheel.rotation.x = Math.PI / 2;
    wheel.castShadow = true;
    g.add(wheel);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.025, 8, 18), waxMat);
    g.add(rim);
    return g;
  }

  if (type === 'royal_piano') {
    const lacquerMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      roughness: 0.15,
      metalness: 0.35,
    });
    const ivoryMat = new THREE.MeshStandardMaterial({ color: '#fefce8', roughness: 0.3 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.22, 0.42), lacquerMat);
    body.castShadow = true;
    g.add(body);

    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.4), lacquerMat);
    lid.position.set(-0.02, 0.19, 0);
    lid.rotation.z = 0.35;
    g.add(lid);

    const keys = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.38), ivoryMat);
    keys.position.set(0.24, -0.02, 0);
    g.add(keys);
    return g;
  }

  if (type === 'slime_barrel') {
    const woodMat = new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.8 });
    const slimeMat = new THREE.MeshStandardMaterial({
      color: '#84cc16',
      emissive: '#4d7c0f',
      emissiveIntensity: 0.65,
      roughness: 0.2,
    });
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.36, 12), woodMat);
    barrel.castShadow = true;
    g.add(barrel);
    const goo = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), slimeMat);
    goo.position.y = 0.16;
    g.add(goo);
    return g;
  }

  if (type === 'bouncing_anvil') {
    const ironMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.28,
      metalness: 0.9,
    });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.2), ironMat);
    base.position.y = -0.1;
    g.add(base);
    const waist = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.14), ironMat);
    g.add(waist);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.18), ironMat);
    top.position.y = 0.1;
    top.castShadow = true;
    g.add(top);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 8), ironMat);
    horn.rotation.z = -Math.PI / 2;
    horn.position.set(0.26, 0.1, 0);
    g.add(horn);
    return g;
  }

  // Flaming boulder
  const rockMat = new THREE.MeshStandardMaterial({
    color: '#3f3f46',
    roughness: 0.9,
    emissive: '#ea580c',
    emissiveIntensity: 0.85,
  });
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), rockMat);
  rock.castShadow = true;
  g.add(rock);
  return g;
}

export interface NpcVisualRef {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  resourceMesh: THREE.Mesh;
  selectionRing: THREE.Mesh;
}

export function createNpcMesh(
  npc: NpcAgent,
  textures: ProceduralTextureSet,
): NpcVisualRef {
  const group = new THREE.Group();
  group.position.set(npc.position.x, npc.position.y, npc.position.z);
  group.name = `npc-${npc.id}`;

  const isAur = npc.kingdom === 'aurelia';
  const primaryHex = isAur ? '#2563eb' : '#dc2626';
  const secondaryHex = isAur ? '#fbbf24' : '#334155';

  const clothMat = new THREE.MeshStandardMaterial({ color: primaryHex, roughness: 0.72 });
  const trimMat = new THREE.MeshStandardMaterial({
    color: secondaryHex,
    roughness: 0.35,
    metalness: 0.55,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#f3cfb6', roughness: 0.65 });
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.25,
    metalness: 0.88,
  });

  // Contact shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.36),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.5,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  group.add(shadow);

  // Selection ring (hidden unless hovered/selected)
  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(0.18, 0.23, 20),
    new THREE.MeshBasicMaterial({
      color: '#facc15',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    }),
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.02;
  selectionRing.visible = false;
  group.add(selectionRing);

  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

  // Torso / Gown
  if (npc.role === 'princess' || npc.role === 'maiden') {
    const skirt = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.26, 10),
      npc.role === 'princess' ? trimMat : clothMat,
    );
    skirt.position.y = 0.13;
    skirt.castShadow = true;
    bodyPivot.add(skirt);

    const bodice = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.14, 8), clothMat);
    bodice.position.y = 0.29;
    bodice.castShadow = true;
    bodyPivot.add(bodice);
  } else {
    const legs = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.08, 0.16, 8),
      new THREE.MeshStandardMaterial({ color: '#3b2f2f', roughness: 0.85 }),
    );
    legs.position.y = 0.08;
    bodyPivot.add(legs);

    const torso = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.08, 0.2, 8),
      npc.role === 'soldier' ? steelMat : clothMat,
    );
    torso.position.y = 0.24;
    torso.castShadow = true;
    bodyPivot.add(torso);
  }

  // Head
  const headPivot = new THREE.Group();
  headPivot.position.y = 0.41;
  bodyPivot.add(headPivot);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), skinMat);
  head.castShadow = true;
  headPivot.add(head);

  // Role headgear
  if (npc.role === 'princess') {
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.055, 0.055, 6),
      new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.2, metalness: 0.9 }),
    );
    crown.position.y = 0.085;
    headPivot.add(crown);
  } else if (npc.role === 'soldier') {
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.088, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65), steelMat);
    helm.position.y = 0.015;
    headPivot.add(helm);

    const plume = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, 0.12), clothMat);
    plume.position.set(0, 0.1, -0.02);
    headPivot.add(plume);
  } else if (npc.role === 'maiden') {
    const garland = new THREE.Mesh(
      new THREE.TorusGeometry(0.075, 0.02, 6, 12),
      new THREE.MeshStandardMaterial({ color: '#f472b6', roughness: 0.6 }),
    );
    garland.rotation.x = Math.PI / 2;
    garland.position.y = 0.055;
    headPivot.add(garland);
  } else {
    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(0.085, 0.09, 8),
      new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.85 }),
    );
    cap.position.y = 0.08;
    headPivot.add(cap);
  }

  // Arms
  const leftArm = new THREE.Group();
  leftArm.position.set(0, 0.31, -0.11);
  bodyPivot.add(leftArm);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.15, 0.045), skinMat);
  armL.position.y = -0.06;
  leftArm.add(armL);

  const rightArm = new THREE.Group();
  rightArm.position.set(0, 0.31, 0.11);
  bodyPivot.add(rightArm);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.15, 0.045), skinMat);
  armR.position.y = -0.06;
  rightArm.add(armR);

  // Role tool / prop in right hand
  if (npc.role === 'villager') {
    const malletHandle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.18, 6),
      new THREE.MeshStandardMaterial({ color: '#78350f' }),
    );
    malletHandle.position.set(0.06, -0.1, 0);
    malletHandle.rotation.z = Math.PI / 3;
    rightArm.add(malletHandle);

    const malletHead = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.045, 0.045), steelMat);
    malletHead.position.set(0.13, -0.05, 0);
    rightArm.add(malletHead);
  } else if (npc.role === 'soldier') {
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.14), trimMat);
    shield.position.set(0.05, -0.06, -0.03);
    leftArm.add(shield);

    const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 6), steelMat);
    spear.position.set(0.05, 0.02, 0.02);
    rightArm.add(spear);
  } else if (npc.role === 'princess') {
    const scepter = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.25, 6), trimMat);
    scepter.position.set(0.04, -0.04, 0.02);
    rightArm.add(scepter);
  }

  // Resource crate carried by villagers
  const resourceMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.1, 0.12),
    new THREE.MeshStandardMaterial({ color: '#d6b88d', roughness: 0.85 }),
  );
  resourceMesh.position.set(0.1, 0.28, 0);
  resourceMesh.visible = npc.carryingResource;
  bodyPivot.add(resourceMesh);

  return {
    group,
    bodyPivot,
    headPivot,
    leftArm,
    rightArm,
    resourceMesh,
    selectionRing,
  };
}

export function createRoomObjectMesh(
  obj: RoomObject,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.name = `roomobj-${obj.id}`;
  group.userData.roomObjectId = obj.id;
  group.userData.editable = obj.editable;

  group.position.set(obj.position.x, obj.position.y, obj.position.z);
  group.rotation.set(obj.rotation.x, obj.rotation.y, obj.rotation.z);
  group.scale.set(obj.scale.x, obj.scale.y, obj.scale.z);

  if (obj.kind === 'table_arena') {
    const frameMat = new THREE.MeshStandardMaterial({
      color: obj.color,
      map: textures.oakWood,
      roughness: 0.62,
      metalness: 0.05,
    });
    const topMat = new THREE.MeshStandardMaterial({
      map: textures.tableFelt,
      roughness: 0.88,
      metalness: 0.02,
    });

    // Oak rim slab
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), frameMat);
    slab.receiveShadow = true;
    slab.castShadow = true;
    group.add(slab);

    // Meadow/Cobble playfield top surface slightly raised above slab
    const playfield = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.92), topMat);
    playfield.rotation.x = -Math.PI / 2;
    playfield.position.y = 0.505;
    playfield.receiveShadow = true;
    group.add(playfield);

    // Table legs
    const legGeo = new THREE.CylinderGeometry(0.03, 0.022, 4.2, 8);
    for (const [lx, lz] of [
      [-0.45, -0.42],
      [0.45, -0.42],
      [-0.45, 0.42],
      [0.45, 0.42],
    ]) {
      const leg = new THREE.Mesh(legGeo, frameMat);
      leg.position.set(lx, -2.5, lz);
      group.add(leg);
    }
    return group;
  }

  if (obj.kind === 'mirror_pillar') {
    // High-gloss reflective prism that bounces the Archimedes Death Ray!
    const frameMat = new THREE.MeshStandardMaterial({
      color: '#b48a3e',
      map: textures.brassMetal,
      roughness: 0.25,
      metalness: 0.85,
    });
    const mirrorMat = new THREE.MeshPhysicalMaterial({
      color: '#d8f6ff',
      roughness: 0.04,
      metalness: 0.95,
      clearcoat: 1.0,
      reflectivity: 1.0,
      emissive: '#083344',
      emissiveIntensity: 0.35,
      transmission: isSoftwareGl ? 0 : 0.15,
    });

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.12, 1.4), frameMat);
    base.position.y = 0.06;
    base.castShadow = true;
    group.add(base);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.88, 0.72), mirrorMat);
    glass.position.y = 0.56;
    glass.castShadow = true;
    group.add(glass);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.08, 1.15), frameMat);
    cap.position.y = 1.02;
    group.add(cap);
    return group;
  }

  if (obj.kind === 'ramp') {
    const rampMat = new THREE.MeshStandardMaterial({
      color: obj.color,
      roughness: 0.7,
      metalness: 0.08,
    });
    const plank = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), rampMat);
    plank.position.y = 0.5;
    plank.castShadow = true;
    plank.receiveShadow = true;
    group.add(plank);

    // Grip cleats
    const cleatMat = new THREE.MeshStandardMaterial({ color: '#d6b88d', roughness: 0.85 });
    for (let i = -2; i <= 2; i++) {
      const cleat = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.96), cleatMat);
      cleat.position.set(i * 0.18, 1.02, 0);
      group.add(cleat);
    }
    return group;
  }

  // Barricade / Bridge / Ottoman block
  const mat = new THREE.MeshStandardMaterial({
    color: obj.color,
    map: obj.kind === 'bridge' ? textures.oakWood : undefined,
    roughness: obj.kind === 'bridge' ? 0.76 : 0.82,
    metalness: 0.05,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  mesh.position.y = 0.5;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  // Subtle spatial mesh wireframe outline so users recognize room-scale editable geometry
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.005, 1.005, 1.005)),
    new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.35 }),
  );
  edges.position.y = 0.5;
  group.add(edges);

  return group;
}

export interface ResourceNodeVisualRef {
  group: THREE.Group;
  harvestGroup: THREE.Group;
}

export function createResourceNodeMesh(
  node: ResourceNode,
  textures: ProceduralTextureSet,
): ResourceNodeVisualRef {
  const group = new THREE.Group();
  group.position.set(node.position.x, node.position.y, node.position.z);
  group.name = `resnode-${node.id}`;

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.05, 1.05),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.45,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  group.add(shadow);

  const harvestGroup = new THREE.Group();
  group.add(harvestGroup);

  if (node.kind === 'stone_quarry') {
    const stoneMat = new THREE.MeshStandardMaterial({
      color: node.kingdom === 'aurelia' ? '#cfc4a6' : '#585d66',
      map: node.kingdom === 'aurelia' ? textures.stoneAurelia : textures.stoneCinder,
      roughness: 0.88,
      metalness: 0.08,
    });
    const offsets = [
      [0, 0.24, 0, 0.3],
      [-0.22, 0.16, 0.16, 0.2],
      [0.24, 0.14, -0.14, 0.18],
      [0.12, 0.12, 0.22, 0.16],
    ];
    for (const [rx, ry, rz, rad] of offsets) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 0), stoneMat);
      rock.position.set(rx, ry, rz);
      rock.rotation.set(rx * 2, rz * 3, ry * 2);
      rock.castShadow = true;
      rock.receiveShadow = true;
      harvestGroup.add(rock);
    }
  } else {
    // Timber grove: 3 multi-part pine trees
    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#5c3d24',
      map: textures.oakWood,
      roughness: 0.85,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      color: node.kingdom === 'aurelia' ? '#2e6f40' : '#3a5241',
      roughness: 0.78,
    });
    const treeOffsets = [
      [0, 0, 1.0],
      [-0.24, 0.22, 0.78],
      [0.25, -0.18, 0.84],
    ];
    for (const [tx, tz, sc] of treeOffsets) {
      const tree = new THREE.Group();
      tree.position.set(tx, 0, tz);
      tree.scale.setScalar(sc);

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.26, 7), trunkMat);
      trunk.position.y = 0.13;
      trunk.castShadow = true;
      tree.add(trunk);

      const tier1 = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.34, 8), leafMat);
      tier1.position.y = 0.34;
      tier1.castShadow = true;
      tree.add(tier1);

      const tier2 = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.28, 8), leafMat);
      tier2.position.y = 0.52;
      tier2.castShadow = true;
      tree.add(tier2);

      harvestGroup.add(tree);
    }
  }

  return { group, harvestGroup };
}
