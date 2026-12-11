import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PROJECTILE_CATALOG } from '../data/npcs';
import { soundEngine } from '../audio/soundEngine';
import {
  createArchimedesDeathRayRig,
  createCastleSegmentMesh,
  createNpcMesh,
  createProjectileMesh,
  createPulleyBallistaRig,
  createResourceNodeMesh,
  createRoomObjectMesh,
  createTrebuchetRig,
  type BallistaRig,
  type CastleVisualRef,
  type DeathRayRig,
  type NpcVisualRef,
  type ResourceNodeVisualRef,
  type TrebuchetRig,
} from './models';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import {
  chooseNextAutonomousGoal,
  resolveGoalCompletion,
} from '../simulation/worldSim';
import type {
  CastleSegment,
  KingdomId,
  KingdomResources,
  NpcAgent,
  NpcGoal,
  ProjectileType,
  ResourceNode,
  RoomObject,
  SiegeAimState,
} from '../types/game';

// Pre-allocated math helpers (Zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _invMat = new THREE.Matrix4();
const _euler = new THREE.Euler();

export type CameraPreset = 'overview' | 'aurelia' | 'cinderhold' | 'siege' | 'center';
export type GizmoMode = 'translate' | 'rotate' | 'scale';

interface ActiveProjectile {
  id: string;
  type: ProjectileType;
  owner: KingdomId;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  age: number;
  bounces: number;
  hasDealtImpact: boolean;
}

interface ParticleBurst {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface BeamEffect {
  segments: THREE.Mesh[];
  age: number;
  duration: number;
  targetCastleId: string | null;
  damagePerSec: number;
  hitPos: THREE.Vector3;
}

export interface ScreenSpeechBubble {
  npcId: string;
  npcName: string;
  kingdom: KingdomId;
  text: string;
  x: number;
  y: number;
  visible: boolean;
}

export interface EngineCallbacks {
  onCastlesUpdated: (segments: CastleSegment[]) => void;
  onNpcsUpdated: (npcs: NpcAgent[]) => void;
  onResourcesUpdated: (
    resources: Record<KingdomId, KingdomResources>,
    resourceNodes: ResourceNode[],
  ) => void;
  onWorldEvent: (summary: string) => void;
  onNpcSelected: (npcId: string | null) => void;
  onRoomObjectSelected: (objId: string | null) => void;
  onRoomObjectUpdated: (obj: RoomObject) => void;
  onRoomObjectsUpdated?: (objs: RoomObject[]) => void;
  onBanterTriggered: (
    npc: NpcAgent,
    tone: 'insult' | 'affection' | 'panic' | 'repair' | 'story',
    context: string,
    otherNpcName?: string,
  ) => void;
  onSpeechBubblesUpdated: (bubbles: ScreenSpeechBubble[]) => void;
  onShotResolved: (shooter: KingdomId, hitSummary: string) => void;
  onXrStateChanged: (active: boolean) => void;
}

export class KingdomEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;

  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private transformControls: TransformControls;
  private textures: ProceduralTextureSet;

  // Root world group (scaled down in AR passthrough mode so it sits on a real coffee table!)
  private worldRoot: THREE.Group;
  private roomEnvironmentGroup: THREE.Group;
  private xrMeshesGroup: THREE.Group;
  private xrMeshVisuals = new Map<unknown, THREE.Mesh>();
  private xrMeshColliders: { box: THREE.Box3; normal: THREE.Vector3 }[] = [];

  private castleVisuals = new Map<string, CastleVisualRef>();
  private npcVisuals = new Map<string, NpcVisualRef>();
  private roomObjectVisuals = new Map<string, THREE.Group>();
  private resourceNodeVisuals = new Map<string, ResourceNodeVisualRef>();

  private siegeRigs: Record<
    KingdomId,
    { trebuchet: TrebuchetRig; deathray: DeathRayRig; ballista: BallistaRig }
  >;

  private trajectoryLine: THREE.Line;
  private trajectoryGeo: THREE.BufferGeometry;

  private activeProjectiles: ActiveProjectile[] = [];
  private particles: ParticleBurst[] = [];
  private activeBeam: BeamEffect | null = null;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerDownPos = { x: 0, y: 0 };

  // Mutable authoritative-local simulation state
  public castles: CastleSegment[] = [];
  public npcs: NpcAgent[] = [];
  public roomObjects: RoomObject[] = [];
  public resources: Record<KingdomId, KingdomResources>;
  public resourceNodes: ResourceNode[] = [];

  private activeKingdom: KingdomId = 'aurelia';
  private currentAim: SiegeAimState = {
    weapon: 'trebuchet',
    projectile: 'flying_cow',
    azimuthDeg: 0,
    elevationDeg: 45,
    pulleyTension: 78,
  };

  private selectedNpcId: string | null = null;
  private selectedRoomObjId: string | null = null;
  private cameraTargetPos: THREE.Vector3 | null = null;
  private cameraTargetLook: THREE.Vector3 | null = null;

  private clock = new THREE.Clock();
  private frameId = 0;
  private destroyed = false;
  private trebuchetFireAnim: Record<KingdomId, number> = { aurelia: 0, cinderhold: 0 };
  private lastBanterCheck = 0;
  private lastUiSync = 0;
  private showSpatialWireframe = true;

  private particleGeo = new THREE.DodecahedronGeometry(0.06, 0);

  constructor(
    container: HTMLElement,
    initialCastles: CastleSegment[],
    initialNpcs: NpcAgent[],
    initialRoomObjects: RoomObject[],
    initialResources: Record<KingdomId, KingdomResources>,
    initialResourceNodes: ResourceNode[],
    callbacks: EngineCallbacks,
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.castles = structuredClone(initialCastles);
    this.npcs = structuredClone(initialNpcs);
    this.roomObjects = structuredClone(initialRoomObjects);
    this.resources = structuredClone(initialResources);
    this.resourceNodes = structuredClone(initialResourceNodes);

    // 1. Detect Software WebGL cleanly
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    // 2. Renderer with alpha:true for Quest 3S AR Passthrough compatibility
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.xr.enabled = true;
    this.renderer.setClearColor(0x0b0e14, 1);

    container.appendChild(this.renderer.domElement);

    // 3. Scene, Camera, Studio Environment Map
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0c1018');
    this.scene.fog = new THREE.FogExp2('#0c1018', 0.022);

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(48, aspect, 0.05, 120);
    this.camera.position.set(0, 6.2, 8.6);

    // 4. Lighting Rig (Warm Sun Key + Cool Hemisphere Fill + Rim)
    const hemi = new THREE.HemisphereLight('#b6d4ff', '#3a2d24', 0.72);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff2dc', 1.85);
    keyLight.position.set(5.5, 9.5, 4.5);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    const d = 7.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#60a5fa', 0.65);
    rimLight.position.set(-6, 4, -6);
    this.scene.add(rimLight);

    // 5. Controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 18;
    this.controls.target.set(0, 0.7, 0);
    this.controls.addEventListener('start', () => {
      this.cameraTargetPos = null;
      this.cameraTargetLook = null;
    });

    this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
    this.transformControls.setSize(0.75);
    this.transformControls.addEventListener('dragging-changed', (event) => {
      this.controls.enabled = !event.value;
      if (!event.value && this.selectedRoomObjId) {
        this.commitTransformToRoomObject(this.selectedRoomObjId);
      }
    });
    this.transformControls.addEventListener('objectChange', () => {
      if (this.selectedRoomObjId) {
        this.syncVisualToRoomObjectState(this.selectedRoomObjId);
      }
    });
    this.scene.add(this.transformControls.getHelper());

    // 6. Textures & World Groups
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);

    this.worldRoot = new THREE.Group();
    this.scene.add(this.worldRoot);

    this.roomEnvironmentGroup = new THREE.Group();
    this.worldRoot.add(this.roomEnvironmentGroup);
    this.buildSimulatedLivingRoomMesh();

    this.xrMeshesGroup = new THREE.Group();
    this.scene.add(this.xrMeshesGroup);

    // 7. Build Room Objects, Castles, Resource Nodes, Siege Rigs, NPCs, Trajectory Arc
    this.rebuildRoomObjects();
    this.rebuildCastles();
    this.rebuildResourceNodes();

    this.siegeRigs = {
      aurelia: {
        trebuchet: createTrebuchetRig('aurelia', this.textures),
        deathray: createArchimedesDeathRayRig('aurelia', this.textures),
        ballista: createPulleyBallistaRig('aurelia', this.textures),
      },
      cinderhold: {
        trebuchet: createTrebuchetRig('cinderhold', this.textures),
        deathray: createArchimedesDeathRayRig('cinderhold', this.textures),
        ballista: createPulleyBallistaRig('cinderhold', this.textures),
      },
    };
    this.setupSiegeRigPlacements();

    this.rebuildNpcs();

    this.trajectoryGeo = new THREE.BufferGeometry();
    this.trajectoryLine = new THREE.Line(
      this.trajectoryGeo,
      new THREE.LineDashedMaterial({
        color: '#facc15',
        dashSize: 0.14,
        gapSize: 0.08,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.worldRoot.add(this.trajectoryLine);
    this.updateTrajectoryPreview();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 8. Listeners & Start Loop
    this.bindEvents();
    this.startLoop();
  }

  private buildSimulatedLivingRoomMesh() {
    // Living-room floor spatial mesh grid (simulates Quest 3S room-scale scan!)
    const floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 20, 24, 20),
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        wireframe: true,
        transparent: true,
        opacity: 0.11,
      }),
    );
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -1.6;
    this.roomEnvironmentGroup.add(floorMesh);

    const floorSolid = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 20),
      new THREE.MeshStandardMaterial({
        color: '#111620',
        roughness: 0.95,
        metalness: 0.05,
      }),
    );
    floorSolid.rotation.x = -Math.PI / 2;
    floorSolid.position.y = -1.62;
    floorSolid.receiveShadow = true;
    this.roomEnvironmentGroup.add(floorSolid);

    // Living-room sofa & bookshelf spatial mesh proxies in background
    const addRoomProxy = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const geo = new THREE.BoxGeometry(w, h, d, 3, 2, 3);
      const wire = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color: '#38bdf8',
          wireframe: true,
          transparent: true,
          opacity: 0.14,
        }),
      );
      wire.position.set(x, y, z);
      this.roomEnvironmentGroup.add(wire);
    };
    // Sofa behind table
    addRoomProxy(7.5, 1.8, 2.2, 0, -0.7, -5.8);
    // Bookshelf left
    addRoomProxy(1.4, 4.2, 3.2, -7.8, 0.5, -1.5);
    // Side armchair right
    addRoomProxy(2.2, 1.9, 2.2, 7.6, -0.65, 1.2);
  }

  private setupSiegeRigPlacements() {
    const placeSide = (kingdom: KingdomId, x: number, baseYaw: number) => {
      const rigs = this.siegeRigs[kingdom];
      Object.values(rigs).forEach((r) => {
        r.group.position.set(x, 0.175, 0);
        r.group.rotation.y = baseYaw;
        this.worldRoot.add(r.group);
      });
      rigs.trebuchet.group.visible = true;
      rigs.deathray.group.visible = false;
      rigs.ballista.group.visible = false;
    };
    placeSide('aurelia', -2.35, 0);
    placeSide('cinderhold', 2.35, Math.PI);
  }

  public setShowSpatialWireframe(show: boolean) {
    this.showSpatialWireframe = show;
    this.roomEnvironmentGroup.visible = show && !this.renderer.xr.isPresenting;
    this.xrMeshesGroup.visible = show;
  }

  public setPassthroughBackdropMode(transparent: boolean) {
    if (this.renderer.xr.isPresenting) return;
    if (transparent) {
      this.scene.background = null;
      this.scene.fog = null;
      this.renderer.setClearColor(0x000000, 0);
      this.roomEnvironmentGroup.visible = false;
    } else {
      this.scene.background = new THREE.Color('#0c1018');
      this.scene.fog = new THREE.FogExp2('#0c1018', 0.022);
      this.renderer.setClearColor(0x0c1018, 1);
      this.roomEnvironmentGroup.visible = this.showSpatialWireframe;
    }
  }

  public async enterWebXR(): Promise<{ ok: boolean; reason?: string }> {
    const nav = navigator as Navigator & { xr?: XRSystem };
    if (!nav.xr) {
      return { ok: false, reason: 'WebXR is unavailable on this browser. Use Quest 3S Browser for headset passthrough, or toggle Webcam Passthrough on desktop.' };
    }
    try {
      const supported = await nav.xr.isSessionSupported('immersive-ar');
      if (!supported) {
        return { ok: false, reason: 'This device does not support immersive-ar passthrough. Try Quest 3S Browser or use desktop Room-Scale Mesh mode.' };
      }

      const session = await nav.xr.requestSession('immersive-ar', {
        optionalFeatures: [
          'local-floor',
          'mesh-detection',
          'plane-detection',
          'hit-test',
          'hand-tracking',
        ],
      });

      this.scene.background = null;
      this.scene.fog = null;
      this.renderer.setClearAlpha(0);
      this.roomEnvironmentGroup.visible = false;

      // Scale miniature kingdom to fit comfortably on a real coffee table in front of Quest 3S user
      this.worldRoot.scale.setScalar(0.16);
      this.worldRoot.position.set(0, 0.78, -1.15);

      await this.renderer.xr.setSession(session);
      this.callbacks.onXrStateChanged(true);

      session.addEventListener('end', () => {
        this.worldRoot.scale.setScalar(1);
        this.worldRoot.position.set(0, 0, 0);
        this.scene.background = new THREE.Color('#0c1018');
        this.scene.fog = new THREE.FogExp2('#0c1018', 0.022);
        this.renderer.setClearColor(0x0c1018, 1);
        this.roomEnvironmentGroup.visible = this.showSpatialWireframe;
        this.callbacks.onXrStateChanged(false);
      });

      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        reason: err instanceof Error ? err.message : 'Failed to start WebXR session',
      };
    }
  }

  public rebuildRoomObjects() {
    // Remove old visuals
    for (const [, grp] of this.roomObjectVisuals) {
      this.worldRoot.remove(grp);
    }
    this.roomObjectVisuals.clear();

    for (const obj of this.roomObjects) {
      const mesh = createRoomObjectMesh(obj, this.textures, this.isSoftwareGl);
      this.worldRoot.add(mesh);
      this.roomObjectVisuals.set(obj.id, mesh);
    }
  }

  public upsertRoomObject(obj: RoomObject) {
    const idx = this.roomObjects.findIndex((o) => o.id === obj.id);
    if (idx >= 0) {
      this.roomObjects[idx] = obj;
      const grp = this.roomObjectVisuals.get(obj.id);
      if (grp) {
        grp.position.set(obj.position.x, obj.position.y, obj.position.z);
        grp.rotation.set(obj.rotation.x, obj.rotation.y, obj.rotation.z);
        grp.scale.set(obj.scale.x, obj.scale.y, obj.scale.z);
      } else {
        const mesh = createRoomObjectMesh(obj, this.textures, this.isSoftwareGl);
        this.worldRoot.add(mesh);
        this.roomObjectVisuals.set(obj.id, mesh);
      }
    } else {
      this.roomObjects.push(obj);
      const mesh = createRoomObjectMesh(obj, this.textures, this.isSoftwareGl);
      this.worldRoot.add(mesh);
      this.roomObjectVisuals.set(obj.id, mesh);
    }
    this.updateTrajectoryPreview();
  }

  public deleteRoomObject(id: string) {
    const obj = this.roomObjects.find((o) => o.id === id);
    if (!obj || obj.locked) return;
    if (this.selectedRoomObjId === id) {
      this.transformControls.detach();
      this.selectedRoomObjId = null;
      this.callbacks.onRoomObjectSelected(null);
    }
    this.roomObjects = this.roomObjects.filter((o) => o.id !== id);
    const grp = this.roomObjectVisuals.get(id);
    if (grp) {
      this.worldRoot.remove(grp);
      this.roomObjectVisuals.delete(id);
    }
    this.updateTrajectoryPreview();
  }

  public setGizmoMode(mode: GizmoMode) {
    this.transformControls.setMode(mode);
  }

  public selectRoomObject(id: string | null) {
    this.selectedRoomObjId = id;
    if (!id) {
      this.transformControls.detach();
      this.callbacks.onRoomObjectSelected(null);
      return;
    }
    const obj = this.roomObjects.find((o) => o.id === id);
    const grp = this.roomObjectVisuals.get(id);
    if (obj && obj.editable && grp) {
      this.transformControls.attach(grp);
      this.callbacks.onRoomObjectSelected(id);
    }
  }

  private syncVisualToRoomObjectState(id: string) {
    const grp = this.roomObjectVisuals.get(id);
    const obj = this.roomObjects.find((o) => o.id === id);
    if (!grp || !obj) return;
    // Keep objects above tabletop floor
    if (grp.position.y < 0.175) grp.position.y = 0.175;
    obj.position = { x: grp.position.x, y: grp.position.y, z: grp.position.z };
    obj.rotation = { x: grp.rotation.x, y: grp.rotation.y, z: grp.rotation.z };
    obj.scale = {
      x: Math.max(0.2, grp.scale.x),
      y: Math.max(0.12, grp.scale.y),
      z: Math.max(0.2, grp.scale.z),
    };
    this.updateTrajectoryPreview();
  }

  private commitTransformToRoomObject(id: string) {
    this.syncVisualToRoomObjectState(id);
    const obj = this.roomObjects.find((o) => o.id === id);
    if (obj) {
      this.callbacks.onRoomObjectUpdated(structuredClone(obj));
    }
  }

  private rebuildCastles() {
    for (const [, ref] of this.castleVisuals) {
      this.worldRoot.remove(ref.group);
    }
    this.castleVisuals.clear();
    for (const seg of this.castles) {
      const ref = createCastleSegmentMesh(seg, this.textures);
      this.worldRoot.add(ref.group);
      this.castleVisuals.set(seg.id, ref);
    }
  }

  public syncCastlesExternal(segments: CastleSegment[]) {
    this.castles = structuredClone(segments);
  }

  private rebuildNpcs() {
    for (const [, ref] of this.npcVisuals) {
      this.worldRoot.remove(ref.group);
    }
    this.npcVisuals.clear();
    for (const npc of this.npcs) {
      const ref = createNpcMesh(npc, this.textures);
      this.worldRoot.add(ref.group);
      this.npcVisuals.set(npc.id, ref);
    }
  }

  public setActiveKingdom(kingdom: KingdomId) {
    this.activeKingdom = kingdom;
    this.updateSiegeVisualVisibility();
    this.updateTrajectoryPreview();
  }

  public consumeTurnEffects(kingdom: KingdomId) {
    const res = this.resources[kingdom];
    if (res && res.sabotagedTurns > 0) {
      res.sabotagedTurns = Math.max(0, res.sabotagedTurns - 1);
      this.callbacks.onResourcesUpdated(
        structuredClone(this.resources),
        structuredClone(this.resourceNodes),
      );
    }
  }

  public setSiegeAim(aim: SiegeAimState) {
    this.currentAim = { ...aim };
    this.updateSiegeVisualVisibility();
    this.updateTrajectoryPreview();
  }

  private updateSiegeVisualVisibility() {
    const rigs = this.siegeRigs[this.activeKingdom];
    rigs.trebuchet.group.visible = this.currentAim.weapon === 'trebuchet';
    rigs.deathray.group.visible = this.currentAim.weapon === 'deathray';
    rigs.ballista.group.visible = this.currentAim.weapon === 'ballista';
  }

  public rebuildResourceNodes() {
    for (const [, ref] of this.resourceNodeVisuals) {
      this.worldRoot.remove(ref.group);
    }
    this.resourceNodeVisuals.clear();
    for (const node of this.resourceNodes) {
      const ref = createResourceNodeMesh(node, this.textures);
      this.worldRoot.add(ref.group);
      this.resourceNodeVisuals.set(node.id, ref);
    }
  }

  public hydratePersistentWorld(
    castles: CastleSegment[],
    npcs: NpcAgent[],
    roomObjects: RoomObject[],
    resources: Record<KingdomId, KingdomResources>,
    resourceNodes: ResourceNode[],
  ) {
    this.castles = structuredClone(castles);
    this.npcs = structuredClone(npcs);
    this.roomObjects = structuredClone(roomObjects);
    this.resources = structuredClone(resources);
    this.resourceNodes = structuredClone(resourceNodes);
    this.rebuildRoomObjects();
    this.rebuildCastles();
    this.rebuildResourceNodes();
    this.rebuildNpcs();
    this.updateTrajectoryPreview();
  }

  public selectNpc(npcId: string | null) {
    this.selectedNpcId = npcId;
    for (const [id, ref] of this.npcVisuals) {
      ref.selectionRing.visible = id === npcId;
    }
    this.callbacks.onNpcSelected(npcId);
  }

  public setNpcGoal(npcId: string, goal: NpcGoal, lockedByPlayer = true) {
    const npc = this.npcs.find((n) => n.id === npcId);
    if (!npc) return;
    npc.currentGoal = goal;
    npc.goalProgress = 0;
    npc.goalLockedByPlayer = lockedByPlayer;
    npc.actionLabel = `Switched to ${goal.replace('_', ' ')}`;
    npc.memoryLog.unshift({
      id: `mem-${Date.now()}`,
      timestamp: Date.now(),
      summary: `Player assigned objective: ${goal.replace('_', ' ')}.`,
    });
    npc.memoryLog = npc.memoryLog.slice(0, 8);
    this.callbacks.onNpcsUpdated(structuredClone(this.npcs));
  }

  public applyNpcDialogueResult(
    npcId: string,
    line: string,
    affectionDelta: number,
    newMood?: NpcAgent['mood'],
    memoryNote?: string,
  ) {
    const npc = this.npcs.find((n) => n.id === npcId);
    if (!npc) return;
    npc.lastLine = line;
    npc.lastSpokenAt = Date.now();
    npc.affectionToPlayer = Math.max(-100, Math.min(100, npc.affectionToPlayer + affectionDelta));
    if (newMood) npc.mood = newMood;
    if (memoryNote) {
      npc.memoryLog.unshift({
        id: `mem-${Date.now()}`,
        timestamp: Date.now(),
        summary: memoryNote,
      });
      npc.memoryLog = npc.memoryLog.slice(0, 8);
    }
    this.callbacks.onNpcsUpdated(structuredClone(this.npcs));
  }

  public setCameraPreset(preset: CameraPreset) {
    if (preset === 'overview') {
      this.cameraTargetPos = new THREE.Vector3(0, 6.2, 8.6);
      this.cameraTargetLook = new THREE.Vector3(0, 0.7, 0);
    } else if (preset === 'aurelia') {
      this.cameraTargetPos = new THREE.Vector3(-6.2, 3.3, 4.2);
      this.cameraTargetLook = new THREE.Vector3(-3.7, 0.85, 0);
    } else if (preset === 'cinderhold') {
      this.cameraTargetPos = new THREE.Vector3(6.2, 3.3, 4.2);
      this.cameraTargetLook = new THREE.Vector3(3.7, 0.85, 0);
    } else if (preset === 'siege') {
      const sign = this.activeKingdom === 'aurelia' ? -1 : 1;
      this.cameraTargetPos = new THREE.Vector3(sign * 4.9, 2.7, 2.9);
      this.cameraTargetLook = new THREE.Vector3(-sign * 2.5, 0.7, 0);
    } else if (preset === 'center') {
      this.cameraTargetPos = new THREE.Vector3(0, 3.8, 5.2);
      this.cameraTargetLook = new THREE.Vector3(0, 0.6, 0);
    }
  }

  private getLaunchOriginAndVelocity(
    kingdom: KingdomId,
    aim: SiegeAimState,
  ): { origin: THREE.Vector3; velocity: THREE.Vector3; rayDir: THREE.Vector3 } {
    const sign = kingdom === 'aurelia' ? 1 : -1;
    const baseX = kingdom === 'aurelia' ? -2.35 : 2.35;
    const azRad = THREE.MathUtils.degToRad(aim.azimuthDeg);
    const elRad = THREE.MathUtils.degToRad(aim.elevationDeg);

    // Horizontal forward direction facing enemy
    const fx = Math.cos(azRad) * sign;
    const fz = Math.sin(azRad) * sign;

    const origin = new THREE.Vector3(baseX + fx * 0.45, aim.weapon === 'deathray' ? 0.96 : 1.35, fz * 0.45);
    const speedFactor = aim.weapon === 'ballista' ? 1.28 : 1.0;
    const res = this.resources[kingdom];
    const pulleyModifier =
      res && res.sabotagedTurns > 0
        ? 0.65
        : res
          ? 0.75 + (res.pulleyGrease / 100) * 0.25
          : 1.0;
    const effectiveTension = Math.max(30, aim.pulleyTension * pulleyModifier);
    const speed = (5.2 + (effectiveTension / 100) * 5.8) * speedFactor;

    const cosEl = Math.cos(elRad);
    const velocity = new THREE.Vector3(
      fx * cosEl * speed,
      Math.sin(elRad) * speed,
      fz * cosEl * speed,
    );

    // For Archimedes Death Ray, allow flat-to-tilted line of sight aiming toward enemy & mirrors
    const rayPitch = THREE.MathUtils.degToRad((aim.elevationDeg - 45) * 0.35);
    const rayDir = new THREE.Vector3(
      fx * Math.cos(rayPitch),
      Math.sin(rayPitch),
      fz * Math.cos(rayPitch),
    ).normalize();

    return { origin, velocity, rayDir };
  }

  private updateTrajectoryPreview() {
    const { origin, velocity, rayDir } = this.getLaunchOriginAndVelocity(
      this.activeKingdom,
      this.currentAim,
    );

    const pts: THREE.Vector3[] = [];
    if (this.currentAim.weapon === 'deathray') {
      // Trace Death Ray bounces off Mirror Pillars!
      const segments = this.traceDeathRay(origin, rayDir);
      for (const s of segments) {
        pts.push(s.start, s.end);
      }
      (this.trajectoryLine.material as THREE.LineDashedMaterial).color.set('#38bdf8');
    } else {
      (this.trajectoryLine.material as THREE.LineDashedMaterial).color.set('#facc15');
      const g = -9.8;
      const p = origin.clone();
      const v = velocity.clone();
      const dt = 0.045;
      for (let i = 0; i < 36; i++) {
        pts.push(p.clone());
        v.y += g * dt;
        p.addScaledVector(v, dt);
        if (p.y < 0.18) break;
      }
    }

    this.trajectoryGeo.setFromPoints(pts);
    this.trajectoryLine.computeLineDistances();
  }

  private traceDeathRay(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
  ): { start: THREE.Vector3; end: THREE.Vector3; hitCastleId: string | null }[] {
    const results: { start: THREE.Vector3; end: THREE.Vector3; hitCastleId: string | null }[] = [];
    let curOrigin = origin.clone();
    let curDir = direction.clone().normalize();

    for (let bounce = 0; bounce < 3; bounce++) {
      let closestT = 13.0;
      let hitMirror: RoomObject | null = null;
      let hitCastle: CastleSegment | null = null;
      let hitNormal = new THREE.Vector3(0, 1, 0);

      // Check editable room objects
      for (const obj of this.roomObjects) {
        if (obj.kind === 'table_arena') continue;
        const hit = this.raycastRoomObjectOBB(curOrigin, curDir, obj);
        if (hit && hit.t > 0.15 && hit.t < closestT) {
          closestT = hit.t;
          hitNormal.copy(hit.normal);
          hitMirror = obj.isReflective ? obj : null;
          hitCastle = null;
        }
      }

      // Check castles
      for (const seg of this.castles) {
        if (seg.hp <= 0) continue;
        const hit = this.raycastBox(
          curOrigin,
          curDir,
          new THREE.Vector3(seg.position.x, seg.position.y + seg.size.y * 0.5, seg.position.z),
          new THREE.Vector3(seg.size.x * 0.5, seg.size.y * 0.5, seg.size.z * 0.5),
        );
        if (hit && hit.t > 0.15 && hit.t < closestT) {
          closestT = hit.t;
          hitNormal.copy(hit.normal);
          hitMirror = null;
          hitCastle = seg;
        }
      }

      const endPoint = curOrigin.clone().addScaledVector(curDir, closestT);
      results.push({
        start: curOrigin.clone(),
        end: endPoint.clone(),
        hitCastleId: hitCastle ? hitCastle.id : null,
      });

      if (hitMirror) {
        curOrigin = endPoint.addScaledVector(hitNormal, 0.04);
        curDir = curDir.reflect(hitNormal).normalize();
      } else {
        break;
      }
    }

    return results;
  }

  public fireSiegeWeapon(kingdom: KingdomId, aim: SiegeAimState) {
    this.activeKingdom = kingdom;
    this.currentAim = { ...aim };
    this.updateSiegeVisualVisibility();

    const { origin, velocity, rayDir } = this.getLaunchOriginAndVelocity(kingdom, aim);

    if (aim.weapon === 'deathray') {
      soundEngine.playDeathRayBeam();
      const segs = this.traceDeathRay(origin, rayDir);
      const beamMeshes: THREE.Mesh[] = [];
      let hitCastleId: string | null = null;
      const lastPoint = segs[segs.length - 1]?.end ?? origin.clone().addScaledVector(rayDir, 8);

      for (const s of segs) {
        const dist = s.start.distanceTo(s.end);
        const geo = new THREE.CylinderGeometry(0.055, 0.055, dist, 8);
        geo.rotateX(Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({
          color: kingdom === 'aurelia' ? '#38bdf8' : '#fb923c',
          transparent: true,
          opacity: 0.92,
        });
        const beam = new THREE.Mesh(geo, mat);
        beam.position.copy(s.start).lerp(s.end, 0.5);
        beam.lookAt(s.end);
        this.worldRoot.add(beam);
        beamMeshes.push(beam);
        if (s.hitCastleId) hitCastleId = s.hitCastleId;
      }

      if (this.activeBeam) {
        this.activeBeam.segments.forEach((m) => this.worldRoot.remove(m));
      }
      this.activeBeam = {
        segments: beamMeshes,
        age: 0,
        duration: 1.25,
        targetCastleId: hitCastleId,
        damagePerSec: 26 + (aim.pulleyTension / 100) * 16,
        hitPos: lastPoint,
      };

      this.spawnExplosionParticles(lastPoint, '#fb923c', 18);
      if (hitCastleId) {
        const target = this.castles.find((c) => c.id === hitCastleId);
        this.callbacks.onShotResolved(
          kingdom,
          `Archimedes Death Ray scorched ${target?.name ?? 'enemy stonework'}!`,
        );
      } else {
        this.callbacks.onShotResolved(kingdom, 'Archimedes Death Ray seared the battlefield!');
      }
      return;
    }

    // Trebuchet or Ballista projectile launch
    soundEngine.playTrebuchetFire();
    if (aim.weapon === 'trebuchet') {
      this.trebuchetFireAnim[kingdom] = 1.0;
    }

    const projMesh = createProjectileMesh(aim.projectile);
    projMesh.position.copy(origin);
    this.worldRoot.add(projMesh);

    this.activeProjectiles.push({
      id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: aim.projectile,
      owner: kingdom,
      mesh: projMesh,
      pos: origin.clone(),
      vel: velocity.clone(),
      angVel: new THREE.Vector3(
        (Math.random() - 0.5) * 8,
        (Math.random() - 0.5) * 6,
        (Math.random() - 0.5) * 8,
      ),
      age: 0,
      bounces: 0,
      hasDealtImpact: false,
    });
  }

  private stepProjectiles(dt: number) {
    const gravity = -9.8;
    for (let i = this.activeProjectiles.length - 1; i >= 0; i--) {
      const p = this.activeProjectiles[i];
      p.age += dt;
      p.vel.y += gravity * dt;
      p.pos.addScaledVector(p.vel, dt);

      p.mesh.position.copy(p.pos);
      p.mesh.rotation.x += p.angVel.x * dt;
      p.mesh.rotation.y += p.angVel.y * dt;
      p.mesh.rotation.z += p.angVel.z * dt;

      const spec = PROJECTILE_CATALOG[p.type];
      let collided = false;

      // 1. Tabletop floor collision
      if (p.pos.y - spec.radius <= 0.175 && Math.abs(p.pos.x) < 5.9 && Math.abs(p.pos.z) < 3.4) {
        p.pos.y = 0.175 + spec.radius;
        if (Math.abs(p.vel.y) > 1.0) {
          p.vel.y = -p.vel.y * spec.restitution;
          p.vel.x *= 0.82;
          p.vel.z *= 0.82;
          collided = true;
        } else {
          p.vel.y = 0;
          p.vel.multiplyScalar(0.92);
        }
      }

      // 2. Room-scale editable object OBB collisions (Ramps, Barricades, Bridges, Mirrors!)
      for (const obj of this.roomObjects) {
        if (obj.kind === 'table_arena') continue;
        const hit = this.collideSphereWithRoomObject(p.pos, spec.radius, obj);
        if (hit) {
          p.pos.addScaledVector(hit.normal, hit.penetration);
          const vn = p.vel.dot(hit.normal);
          if (vn < 0) {
            p.vel.addScaledVector(hit.normal, -(1 + spec.restitution) * vn);
            collided = true;
          }
        }
      }

      // 3. WebXR real-world spatial mesh collisions
      for (const xrCol of this.xrMeshColliders) {
        if (xrCol.box.containsPoint(p.pos)) {
          p.vel.y = Math.abs(p.vel.y) * spec.restitution + 0.5;
          p.vel.x *= -0.6;
          collided = true;
        }
      }

      // 4. Castle Segment impact check
      for (const seg of this.castles) {
        if (seg.hp <= 0) continue;
        const minX = seg.position.x - seg.size.x * 0.55 - spec.radius;
        const maxX = seg.position.x + seg.size.x * 0.55 + spec.radius;
        const minY = seg.position.y - spec.radius;
        const maxY = seg.position.y + seg.size.y + spec.radius;
        const minZ = seg.position.z - seg.size.z * 0.55 - spec.radius;
        const maxZ = seg.position.z + seg.size.z * 0.55 + spec.radius;

        if (
          p.pos.x >= minX &&
          p.pos.x <= maxX &&
          p.pos.y >= minY &&
          p.pos.y <= maxY &&
          p.pos.z >= minZ &&
          p.pos.z <= maxZ
        ) {
          this.handleProjectileImpact(p, seg);
          collided = true;
          // Deflect back slightly
          p.vel.x *= -0.35;
          p.vel.y = Math.abs(p.vel.y) * 0.35 + 1.2;
          break;
        }
      }

      if (collided) {
        p.bounces += 1;
        if (!p.hasDealtImpact) {
          this.handleProjectileImpact(p, null);
        }
      }

      // Remove when settled or out of bounds
      if (
        p.age > 5.5 ||
        p.pos.y < -3.0 ||
        (p.bounces >= 4 && p.vel.lengthSq() < 0.35)
      ) {
        this.worldRoot.remove(p.mesh);
        this.activeProjectiles.splice(i, 1);
      }
    }
  }

  private handleProjectileImpact(p: ActiveProjectile, directHit: CastleSegment | null) {
    p.hasDealtImpact = true;
    const spec = PROJECTILE_CATALOG[p.type];
    soundEngine.playImpact(p.type);

    const burstColor =
      p.type === 'cheese_wheel'
        ? '#facc15'
        : p.type === 'slime_barrel'
          ? '#84cc16'
          : p.type === 'flying_cow'
            ? '#f5f5f4'
            : '#f97316';
    this.spawnExplosionParticles(p.pos, burstColor, 22);

    let damagedNames: string[] = [];
    for (const seg of this.castles) {
      if (seg.hp <= 0) continue;
      _v1.set(seg.position.x, seg.position.y + seg.size.y * 0.5, seg.position.z);
      const dist = _v1.distanceTo(p.pos);
      if (directHit?.id === seg.id || dist <= spec.splashRadius) {
        const falloff = directHit?.id === seg.id ? 1.0 : Math.max(0.35, 1 - dist / spec.splashRadius);
        const dmg = Math.round(spec.damage * falloff);
        seg.hp = Math.max(0, seg.hp - dmg);
        seg.scorchLevel = Math.min(1, seg.scorchLevel + 0.25);
        damagedNames.push(`${seg.name} (-${dmg})`);
      }
    }

    // Also damage editable room-scale structures so villagers repair them too!
    for (const obj of this.roomObjects) {
      if (!obj.editable || !obj.maxHp) continue;
      const curHp = obj.hp ?? obj.maxHp;
      if (curHp <= 0) continue;
      _v1.set(obj.position.x, obj.position.y + obj.scale.y * 0.5, obj.position.z);
      const dist = _v1.distanceTo(p.pos);
      if (dist <= spec.splashRadius * 1.1) {
        const dmg = Math.round(spec.damage * 0.65 * Math.max(0.3, 1 - dist / (spec.splashRadius * 1.1)));
        obj.hp = Math.max(10, curHp - dmg);
        obj.scorchLevel = Math.min(1, (obj.scorchLevel ?? 0) + 0.2);
      }
    }

    // Knock nearby NPCs into comical ragdoll tumbles & trigger panic dialogue!
    let panickedNpc: NpcAgent | null = null;
    for (const npc of this.npcs) {
      _v1.set(npc.position.x, npc.position.y + 0.2, npc.position.z);
      const dist = _v1.distanceTo(p.pos);
      if (dist < spec.splashRadius * 1.35) {
        npc.ragdollTimer = 1.1;
        _v2.subVectors(_v1, p.pos).normalize();
        npc.ragdollVel = {
          x: _v2.x * 2.8,
          y: 2.6 + Math.random() * 1.4,
          z: _v2.z * 2.8,
        };
        npc.mood = 'panicked';
        panickedNpc = npc;
      }
    }

    if (panickedNpc) {
      this.callbacks.onBanterTriggered(
        panickedNpc,
        'panic',
        `A ${spec.label} just exploded right beside you!`,
      );
    } else if (damagedNames.length > 0) {
      const targetKingdom: KingdomId = p.owner === 'aurelia' ? 'cinderhold' : 'aurelia';
      const defender = this.npcs.find((n) => n.kingdom === targetKingdom);
      if (defender) {
        this.callbacks.onBanterTriggered(
          defender,
          'insult',
          `The enemy hit ${damagedNames[0]} with a ${spec.label}!`,
        );
      }
    }

    this.callbacks.onCastlesUpdated(structuredClone(this.castles));
    this.callbacks.onShotResolved(
      p.owner,
      damagedNames.length > 0
        ? `${spec.label} smashed ${damagedNames.join(', ')}!`
        : `${spec.label} bounced wildly across the room!`,
    );
  }

  private stepDeathRayBeam(dt: number) {
    if (!this.activeBeam) return;
    this.activeBeam.age += dt;

    const fade = Math.max(0, 1 - this.activeBeam.age / this.activeBeam.duration);
    for (const m of this.activeBeam.segments) {
      (m.material as THREE.MeshBasicMaterial).opacity = fade * 0.92;
      const pulse = 0.8 + Math.sin(this.activeBeam.age * 36) * 0.35;
      m.scale.set(pulse, pulse, 1);
    }

    if (this.activeBeam.targetCastleId) {
      const seg = this.castles.find((c) => c.id === this.activeBeam!.targetCastleId);
      if (seg && seg.hp > 0) {
        seg.hp = Math.max(0, seg.hp - this.activeBeam.damagePerSec * dt);
        seg.scorchLevel = Math.min(1, seg.scorchLevel + 0.35 * dt);
      }
    }

    if (Math.random() < 0.45) {
      this.spawnExplosionParticles(this.activeBeam.hitPos, '#fde047', 2);
    }

    if (this.activeBeam.age >= this.activeBeam.duration) {
      this.activeBeam.segments.forEach((m) => this.worldRoot.remove(m));
      this.activeBeam = null;
      this.callbacks.onCastlesUpdated(structuredClone(this.castles));
    }
  }

  private spawnExplosionParticles(pos: THREE.Vector3, hexColor: string, count: number) {
    const mat = new THREE.MeshBasicMaterial({ color: hexColor });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.copy(pos);
      this.worldRoot.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 4.5,
          1.2 + Math.random() * 3.8,
          (Math.random() - 0.5) * 4.5,
        ),
        life: 0,
        maxLife: 0.45 + Math.random() * 0.45,
      });
    }
  }

  private stepParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      pt.vel.y -= 8.5 * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      const s = Math.max(0.01, 1 - pt.life / pt.maxLife);
      pt.mesh.scale.setScalar(s);
      if (pt.life >= pt.maxLife) {
        this.worldRoot.remove(pt.mesh);
        this.particles.splice(i, 1);
      }
    }
  }

  private stepAutonomousNpcs(dt: number, elapsed: number) {
    // 1. Replenish 3D Resource Nodes & scale visuals dynamically
    for (const node of this.resourceNodes) {
      if (node.amount < node.maxAmount) {
        node.amount = Math.min(node.maxAmount, node.amount + node.regenPerSec * dt);
      }
      const ref = this.resourceNodeVisuals.get(node.id);
      if (ref) {
        const ratio = Math.max(0.15, node.amount / node.maxAmount);
        const targetScale = 0.38 + ratio * 0.62;
        ref.harvestGroup.scale.setScalar(
          THREE.MathUtils.damp(ref.harvestGroup.scale.x, targetScale, 4, dt),
        );
      }
    }

    // Gentle pulley grease recovery
    for (const k of ['aurelia', 'cinderhold'] as KingdomId[]) {
      this.resources[k].pulleyGrease = Math.min(100, this.resources[k].pulleyGrease + dt * 0.25);
    }

    // Reset scaffolding flags
    for (const seg of this.castles) {
      seg.beingRepairedBy = null;
    }

    for (const npc of this.npcs) {
      const vis = this.npcVisuals.get(npc.id);
      if (!vis) continue;

      // Ragdoll recovery
      if (npc.ragdollTimer > 0) {
        npc.ragdollTimer -= dt;
        npc.ragdollVel.y -= 9.5 * dt;
        npc.position.x += npc.ragdollVel.x * dt;
        npc.position.y += npc.ragdollVel.y * dt;
        npc.position.z += npc.ragdollVel.z * dt;
        if (npc.position.y <= 0.175) {
          npc.position.y = 0.175;
          npc.ragdollVel.y = Math.abs(npc.ragdollVel.y) * 0.35;
          npc.ragdollVel.x *= 0.6;
          npc.ragdollVel.z *= 0.6;
        }
        npc.position.x = THREE.MathUtils.clamp(npc.position.x, -5.2, 5.2);
        npc.position.z = THREE.MathUtils.clamp(npc.position.z, -2.7, 2.7);
        vis.group.position.set(npc.position.x, npc.position.y, npc.position.z);
        vis.bodyPivot.rotation.z = Math.sin(elapsed * 18) * 0.85;
        continue;
      }

      vis.bodyPivot.rotation.z = THREE.MathUtils.damp(vis.bodyPivot.rotation.z, 0, 10, dt);

      const isAur = npc.kingdom === 'aurelia';
      const homeBaseX = isAur ? -3.6 : 3.6;
      const ownRes = this.resources[npc.kingdom];
      const enemyKingdom: KingdomId = isAur ? 'cinderhold' : 'aurelia';
      const enemyRes = this.resources[enemyKingdom];

      const workshop = this.castles.find(
        (c) => c.kingdom === npc.kingdom && c.kind === 'workshop',
      );
      const workshopFactor = workshop && workshop.hp < workshop.maxHp * 0.35 ? 0.55 : 1.0;
      const moraleFactor = 0.75 + (ownRes.morale / 100) * 0.5;
      const effRate = workshopFactor * moraleFactor;

      // Advance objective progress continuously whether watched or not
      npc.goalProgress += dt * 4.2 * effRate;

      // Pick targetPos based on objective
      if (npc.currentGoal === 'haul_supplies') {
        const quarry = this.resourceNodes.find(
          (n) => n.kingdom === npc.kingdom && n.kind === 'stone_quarry',
        );
        const grove = this.resourceNodes.find(
          (n) => n.kingdom === npc.kingdom && n.kind === 'timber_grove',
        );
        const targetNode =
          ownRes.stone <= ownRes.timber && quarry && quarry.amount > 2
            ? quarry
            : grove && grove.amount > 2
              ? grove
              : quarry;

        if (!npc.carryingResource && targetNode) {
          npc.targetPos = { x: targetNode.position.x, y: 0.175, z: targetNode.position.z };
          npc.actionLabel = `Gathering at ${targetNode.name}`;
        } else if (npc.carryingResource && workshop) {
          npc.targetPos = { x: workshop.position.x, y: 0.175, z: workshop.position.z + 0.5 };
          npc.actionLabel = `Delivering ${npc.carriedResourceType ?? 'supplies'} to ${workshop.name}`;
        }
      } else if (npc.currentGoal === 'repair_castle') {
        const damagedCastle = this.castles
          .filter((c) => c.kingdom === npc.kingdom && c.hp < c.maxHp)
          .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        const damagedRoom = !damagedCastle
          ? this.roomObjects.find((r) => r.editable && r.maxHp && (r.hp ?? r.maxHp) < r.maxHp)
          : undefined;

        if (damagedCastle && (ownRes.stone >= 1 || ownRes.timber >= 1)) {
          if (!npc.carryingResource && workshop) {
            npc.targetPos = { x: workshop.position.x, y: 0.175, z: workshop.position.z + 0.55 };
            npc.actionLabel = `Loading mortar for ${damagedCastle.name}`;
          } else {
            npc.targetPos = {
              x: damagedCastle.position.x + (isAur ? 0.65 : -0.65),
              y: 0.175,
              z: damagedCastle.position.z + 0.55,
            };
            npc.actionLabel = `Repairing ${damagedCastle.name}`;
          }
        } else if (damagedRoom && ownRes.timber >= 1) {
          npc.targetPos = {
            x: damagedRoom.position.x,
            y: 0.175,
            z: damagedRoom.position.z + 0.55,
          };
          npc.actionLabel = `Rebuilding ${damagedRoom.label}`;
        } else if (ownRes.stone < 12 || ownRes.timber < 12) {
          const node = this.resourceNodes.find((n) => n.kingdom === npc.kingdom);
          if (node) {
            npc.targetPos = { x: node.position.x, y: 0.175, z: node.position.z };
            npc.actionLabel = `Resupplying ${node.name}`;
          }
        } else {
          npc.actionLabel = 'Inspecting pristine stonework';
        }
      } else if (npc.currentGoal === 'guard_princess') {
        const princess = this.npcs.find(
          (n) => n.kingdom === npc.kingdom && n.role === 'princess',
        );
        if (princess) {
          npc.targetPos = {
            x: princess.position.x + (isAur ? 0.5 : -0.5),
            y: 0.175,
            z: princess.position.z + 0.35,
          };
          npc.actionLabel = `Bodyguarding ${princess.name}`;
        }
      } else if (npc.currentGoal === 'court_romance') {
        const crush = this.npcs.find(
          (n) =>
            n.id !== npc.id &&
            (n.role === 'maiden' || n.role === 'soldier' || n.role === 'princess') &&
            n.kingdom === npc.kingdom,
        );
        if (crush) {
          npc.targetPos = {
            x: crush.position.x + 0.45,
            y: 0.175,
            z: crush.position.z - 0.35,
          };
          npc.actionLabel = `Flirting shamelessly with ${crush.name}`;
        }
      } else if (npc.currentGoal === 'sabotage_pulleys') {
        const enemyMidX = isAur ? 1.8 : -1.8;
        npc.targetPos = { x: enemyMidX, y: 0.175, z: Math.sin(elapsed * 0.4) * 1.1 };
        npc.actionLabel = 'Sneaking toward enemy pulleys';
      }

      // Move toward targetPos
      _v1.set(npc.position.x, 0, npc.position.z);
      _v2.set(npc.targetPos.x, 0, npc.targetPos.z);
      const dist = _v1.distanceTo(_v2);

      if (dist > 0.22) {
        _dir.subVectors(_v2, _v1).normalize();
        const speed = npc.role === 'soldier' ? 0.8 : npc.role === 'villager' ? 0.76 : 0.62;
        npc.position.x += _dir.x * speed * dt;
        npc.position.z += _dir.z * speed * dt;
        npc.facingAngle = Math.atan2(-_dir.z, _dir.x);

        vis.bodyPivot.position.y = Math.abs(Math.sin(elapsed * 9 + npc.position.x)) * 0.04;
        vis.leftArm.rotation.x = Math.sin(elapsed * 9) * 0.5;
        vis.rightArm.rotation.x = -Math.sin(elapsed * 9) * 0.5;
      } else {
        // Arrived at target waypoint
        vis.bodyPivot.position.y = 0;

        if (npc.currentGoal === 'haul_supplies') {
          if (!npc.carryingResource) {
            const nearestNode = this.resourceNodes.find(
              (n) =>
                n.kingdom === npc.kingdom &&
                Math.hypot(n.position.x - npc.position.x, n.position.z - npc.position.z) < 0.75 &&
                n.amount >= 2,
            );
            if (nearestNode) {
              const taken = Math.min(8, nearestNode.amount);
              nearestNode.amount -= taken;
              npc.carryingResource = true;
              npc.carriedResourceType =
                nearestNode.kind === 'stone_quarry' ? 'stone' : 'timber';
              vis.rightArm.rotation.x = -0.7 + Math.sin(elapsed * 14) * 0.6;
              this.spawnExplosionParticles(
                new THREE.Vector3(nearestNode.position.x, 0.35, nearestNode.position.z),
                nearestNode.kind === 'stone_quarry' ? '#d6d3d1' : '#854d0e',
                4,
              );
            }
          } else {
            // Deposit at Workshop
            if (npc.carriedResourceType === 'stone') {
              ownRes.stone = Math.min(ownRes.maxStone, ownRes.stone + 8);
            } else {
              ownRes.timber = Math.min(ownRes.maxTimber, ownRes.timber + 8);
            }
            npc.carryingResource = false;
            npc.carriedResourceType = null;
          }
        } else if (npc.currentGoal === 'repair_castle') {
          const damagedCastle = this.castles
            .filter((c) => c.kingdom === npc.kingdom && c.hp < c.maxHp)
            .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
          const damagedRoom = !damagedCastle
            ? this.roomObjects.find((r) => r.editable && r.maxHp && (r.hp ?? r.maxHp) < r.maxHp)
            : undefined;

          if (damagedCastle && !npc.carryingResource && workshop && (ownRes.stone >= 1 || ownRes.timber >= 1)) {
            npc.carryingResource = true;
            npc.carriedResourceType = ownRes.stone >= 1 ? 'stone' : 'timber';
          } else if (damagedCastle && npc.carryingResource && (ownRes.stone >= 0.4 || ownRes.timber >= 0.4)) {
            vis.rightArm.rotation.x = -0.8 + Math.sin(elapsed * 16) * 0.85;
            const repairAmt = Math.min(damagedCastle.maxHp - damagedCastle.hp, dt * 5.2 * effRate);
            const cost = repairAmt * 0.28;
            if (ownRes.stone >= cost) {
              ownRes.stone -= cost;
              damagedCastle.hp += repairAmt;
            } else if (ownRes.timber >= cost) {
              ownRes.timber -= cost;
              damagedCastle.hp += repairAmt;
            }
            damagedCastle.scorchLevel = Math.max(0, damagedCastle.scorchLevel - dt * 0.12);
            damagedCastle.beingRepairedBy = npc.name;
            if (Math.random() < 0.045) {
              soundEngine.playRepairClink();
              this.spawnExplosionParticles(
                new THREE.Vector3(damagedCastle.position.x, damagedCastle.position.y + 0.5, damagedCastle.position.z),
                '#fde047',
                2,
              );
            }
            if (damagedCastle.hp >= damagedCastle.maxHp) {
              npc.carryingResource = false;
              npc.goalProgress = 100;
            }
          } else if (damagedRoom && damagedRoom.maxHp && ownRes.timber >= 0.5) {
            vis.rightArm.rotation.x = -0.8 + Math.sin(elapsed * 16) * 0.85;
            const cur = damagedRoom.hp ?? damagedRoom.maxHp;
            const repairAmt = Math.min(damagedRoom.maxHp - cur, dt * 4.5 * effRate);
            ownRes.timber = Math.max(0, ownRes.timber - repairAmt * 0.25);
            damagedRoom.hp = cur + repairAmt;
            damagedRoom.scorchLevel = Math.max(0, (damagedRoom.scorchLevel ?? 0) - dt * 0.1);
            if (Math.random() < 0.03) soundEngine.playRepairClink();
          } else {
            npc.targetPos = {
              x: homeBaseX + (Math.random() - 0.5) * 1.8,
              y: 0.175,
              z: (Math.random() - 0.5) * 3.2,
            };
          }
        } else {
          if (Math.random() < dt * 0.45) {
            npc.targetPos = {
              x: homeBaseX + (Math.random() - 0.5) * 2.1,
              y: 0.175,
              z: (Math.random() - 0.5) * 3.6,
            };
          }
          vis.headPivot.rotation.y = Math.sin(elapsed * 2.5 + npc.position.z) * 0.28;
          vis.rightArm.rotation.x = Math.sin(elapsed * 3.5) * 0.25;
        }
      }

      // Check Objective Completion & Real Consequences
      if (npc.goalProgress >= 100) {
        npc.goalProgress = 0;
        const outcome = resolveGoalCompletion(
          npc,
          ownRes,
          enemyRes,
          this.castles,
          this.roomObjects,
          this.npcs,
        );
        if (outcome) {
          this.callbacks.onWorldEvent(outcome);
        }
        if (!npc.goalLockedByPlayer) {
          npc.currentGoal = chooseNextAutonomousGoal(npc, ownRes, this.castles);
        }
      }

      vis.resourceMesh.visible = npc.carryingResource;
      vis.group.position.set(npc.position.x, npc.position.y, npc.position.z);
      vis.group.rotation.y = THREE.MathUtils.damp(vis.group.rotation.y, npc.facingAngle, 8, dt);
    }

    // Update castle visuals (damage darkening, tilt, banner flutter, scaffolding)
    for (const seg of this.castles) {
      const ref = this.castleVisuals.get(seg.id);
      if (!ref) continue;
      const hpRatio = seg.hp / seg.maxHp;
      ref.bodyGroup.scale.y = Math.max(0.28, 0.32 + hpRatio * 0.68);
      ref.bodyGroup.rotation.z = (1 - hpRatio) * 0.14 * (seg.kingdom === 'aurelia' ? -1 : 1);
      ref.stoneMat.color
        .copy(ref.baseColor)
        .lerp(new THREE.Color('#1c1917'), seg.scorchLevel * 0.65);
      ref.banner.rotation.y = Math.sin(elapsed * 4.5 + seg.position.x) * 0.25;
      ref.scaffoldGroup.visible = Boolean(seg.beingRepairedBy);
    }

    // Update editable room object damage/repair visual scale when not actively selected in gizmo
    for (const obj of this.roomObjects) {
      if (!obj.editable || !obj.maxHp || obj.id === this.selectedRoomObjId) continue;
      const grp = this.roomObjectVisuals.get(obj.id);
      if (!grp) continue;
      const ratio = (obj.hp ?? obj.maxHp) / obj.maxHp;
      grp.scale.y = obj.scale.y * (0.45 + ratio * 0.55);
    }

    // Periodic autonomous hilarious social banter between NPCs!
    if (elapsed - this.lastBanterCheck > 7.5) {
      this.lastBanterCheck = elapsed;
      const speaker = this.npcs[Math.floor(Math.random() * this.npcs.length)];
      if (speaker && speaker.ragdollTimer <= 0) {
        const tone =
          speaker.currentGoal === 'court_romance' || speaker.role === 'maiden'
            ? 'affection'
            : speaker.currentGoal === 'repair_castle' || speaker.currentGoal === 'haul_supplies'
              ? 'repair'
              : 'insult';
        const enemy = this.npcs.find((n) => n.kingdom !== speaker.kingdom);
        this.callbacks.onBanterTriggered(
          speaker,
          tone,
          `Autonomous sandbox activity: ${speaker.actionLabel}`,
          enemy?.name,
        );
      }
    }
  }

  private stepRigAnimations(dt: number, elapsed: number) {
    for (const kingdom of ['aurelia', 'cinderhold'] as KingdomId[]) {
      const rigs = this.siegeRigs[kingdom];
      const sign = kingdom === 'aurelia' ? 1 : -1;
      const baseYaw = kingdom === 'aurelia' ? 0 : Math.PI;
      const isActive = kingdom === this.activeKingdom;

      const targetAz = isActive ? THREE.MathUtils.degToRad(-this.currentAim.azimuthDeg * sign) : 0;
      const targetEl = isActive ? THREE.MathUtils.degToRad(this.currentAim.elevationDeg) : Math.PI / 4;
      const tensionNorm = isActive ? this.currentAim.pulleyTension / 100 : 0.7;

      // Trebuchet arm fire animation
      if (this.trebuchetFireAnim[kingdom] > 0) {
        this.trebuchetFireAnim[kingdom] = Math.max(0, this.trebuchetFireAnim[kingdom] - dt * 1.4);
        const swing = Math.sin(this.trebuchetFireAnim[kingdom] * Math.PI);
        rigs.trebuchet.armPivot.rotation.z = 0.55 - swing * 1.85;
      } else {
        rigs.trebuchet.armPivot.rotation.z = THREE.MathUtils.damp(
          rigs.trebuchet.armPivot.rotation.z,
          0.35 + tensionNorm * 0.45,
          6,
          dt,
        );
      }
      rigs.trebuchet.counterweightPivot.rotation.z = -rigs.trebuchet.armPivot.rotation.z;
      rigs.trebuchet.yawPivot.rotation.y = THREE.MathUtils.damp(
        rigs.trebuchet.yawPivot.rotation.y,
        targetAz,
        8,
        dt,
      );

      // Death ray dish & crystal hum
      rigs.deathray.yawPivot.rotation.y = THREE.MathUtils.damp(
        rigs.deathray.yawPivot.rotation.y,
        targetAz,
        8,
        dt,
      );
      rigs.deathray.dishPivot.rotation.z = THREE.MathUtils.damp(
        rigs.deathray.dishPivot.rotation.z,
        (targetEl - Math.PI / 4) * 0.45,
        8,
        dt,
      );
      rigs.deathray.crystalCore.rotation.y = elapsed * 2.4;

      // Ballista
      rigs.ballista.yawPivot.rotation.y = THREE.MathUtils.damp(
        rigs.ballista.yawPivot.rotation.y,
        targetAz,
        8,
        dt,
      );
      rigs.ballista.pitchPivot.rotation.z = THREE.MathUtils.damp(
        rigs.ballista.pitchPivot.rotation.z,
        targetEl * 0.65,
        8,
        dt,
      );

      // Spin pulley wheels gently based on tension
      const spin = tensionNorm * Math.PI * 2 + (baseYaw * 0);
      rigs.trebuchet.pulleyWheels.forEach((w) => {
        w.rotation.y = THREE.MathUtils.damp(w.rotation.y, spin, 6, dt);
      });
      rigs.deathray.pulleyWheels.forEach((w) => {
        w.rotation.y = THREE.MathUtils.damp(w.rotation.y, spin, 6, dt);
      });
    }
  }

  private projectSpeechBubbles() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const now = Date.now();
    const bubbles: ScreenSpeechBubble[] = [];

    for (const npc of this.npcs) {
      // Show speech bubbles for recently spoken NPCs (within 5.2s)
      if (now - npc.lastSpokenAt > 5200 || !npc.lastLine) continue;
      const vis = this.npcVisuals.get(npc.id);
      if (!vis) continue;
      vis.group.getWorldPosition(_v1);
      _v1.y += 0.65 * this.worldRoot.scale.y;
      _v1.project(this.camera);
      if (_v1.z > 1) continue;

      bubbles.push({
        npcId: npc.id,
        npcName: npc.name,
        kingdom: npc.kingdom,
        text: npc.lastLine.replace(/<[^>]+>/g, ''),
        x: ((_v1.x + 1) / 2) * w,
        y: ((-_v1.y + 1) / 2) * h,
        visible: true,
      });
    }

    this.callbacks.onSpeechBubblesUpdated(bubbles.slice(0, 3));
  }

  private updateWebXRMeshes(frame: XRFrame | undefined) {
    if (!frame || !this.renderer.xr.isPresenting) return;
    const refSpace = this.renderer.xr.getReferenceSpace();
    if (!refSpace) return;

    const detectedMeshes = (frame as XRFrame & { detectedMeshes?: Set<XRMesh> }).detectedMeshes;
    if (!detectedMeshes) return;

    this.xrMeshColliders = [];
    for (const xrMesh of detectedMeshes) {
      const pose = frame.getPose(xrMesh.meshSpace, refSpace);
      if (!pose) continue;

      let mesh = this.xrMeshVisuals.get(xrMesh);
      if (!mesh) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(xrMesh.vertices, 3));
        geo.setIndex(new THREE.BufferAttribute(xrMesh.indices, 1));
        geo.computeVertexNormals();
        mesh = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({
            color: '#38bdf8',
            wireframe: true,
            transparent: true,
            opacity: 0.22,
          }),
        );
        this.xrMeshesGroup.add(mesh);
        this.xrMeshVisuals.set(xrMesh, mesh);
      }
      mesh.position.set(pose.transform.position.x, pose.transform.position.y, pose.transform.position.z);
      mesh.quaternion.set(
        pose.transform.orientation.x,
        pose.transform.orientation.y,
        pose.transform.orientation.z,
        pose.transform.orientation.w,
      );

      // Register world-local bounding collider
      const box = new THREE.Box3().setFromObject(mesh);
      // Transform into worldRoot space for physics
      box.min.sub(this.worldRoot.position).divideScalar(this.worldRoot.scale.x);
      box.max.sub(this.worldRoot.position).divideScalar(this.worldRoot.scale.x);
      this.xrMeshColliders.push({ box, normal: new THREE.Vector3(0, 1, 0) });
    }
  }

  private raycastRoomObjectOBB(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    obj: RoomObject,
  ): { t: number; normal: THREE.Vector3 } | null {
    _euler.set(obj.rotation.x, obj.rotation.y, obj.rotation.z);
    _quat.setFromEuler(_euler);
    _v4.set(obj.scale.x, obj.scale.y, obj.scale.z);
    // Box center is at local (0, 0.5, 0) scaled
    _v3.set(0, 0.5 * obj.scale.y, 0).applyQuaternion(_quat).add(
      _v2.set(obj.position.x, obj.position.y, obj.position.z),
    );
    _invMat.compose(_v3, _quat, new THREE.Vector3(1, 1, 1)).invert();

    const localOrigin = origin.clone().applyMatrix4(_invMat);
    const localDir = dir.clone().transformDirection(_invMat);
    const half = new THREE.Vector3(obj.scale.x * 0.5, obj.scale.y * 0.5, obj.scale.z * 0.5);

    const hit = this.raycastBox(localOrigin, localDir, new THREE.Vector3(0, 0, 0), half);
    if (!hit) return null;
    hit.normal.applyQuaternion(_quat).normalize();
    return hit;
  }

  private raycastBox(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    center: THREE.Vector3,
    half: THREE.Vector3,
  ): { t: number; normal: THREE.Vector3 } | null {
    const rel = origin.clone().sub(center);
    let tMin = -Infinity;
    let tMax = Infinity;
    const hitNormal = new THREE.Vector3();

    const axes: ('x' | 'y' | 'z')[] = ['x', 'y', 'z'];
    for (const axis of axes) {
      const d = dir[axis];
      const o = rel[axis];
      const h = half[axis];
      if (Math.abs(d) < 1e-6) {
        if (o < -h || o > h) return null;
      } else {
        let t1 = (-h - o) / d;
        let t2 = (h - o) / d;
        let nSign = -1;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
          nSign = 1;
        }
        if (t1 > tMin) {
          tMin = t1;
          hitNormal.set(0, 0, 0);
          hitNormal[axis] = nSign;
        }
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) return null;
      }
    }

    if (tMin < 0) return null;
    return { t: tMin, normal: hitNormal };
  }

  private collideSphereWithRoomObject(
    spherePos: THREE.Vector3,
    radius: number,
    obj: RoomObject,
  ): { normal: THREE.Vector3; penetration: number } | null {
    _euler.set(obj.rotation.x, obj.rotation.y, obj.rotation.z);
    _quat.setFromEuler(_euler);
    _v3.set(0, 0.5 * obj.scale.y, 0).applyQuaternion(_quat).add(
      _v2.set(obj.position.x, obj.position.y, obj.position.z),
    );
    _invMat.compose(_v3, _quat, new THREE.Vector3(1, 1, 1)).invert();

    const localPos = spherePos.clone().applyMatrix4(_invMat);
    const hx = obj.scale.x * 0.5;
    const hy = obj.scale.y * 0.5;
    const hz = obj.scale.z * 0.5;

    const cx = THREE.MathUtils.clamp(localPos.x, -hx, hx);
    const cy = THREE.MathUtils.clamp(localPos.y, -hy, hy);
    const cz = THREE.MathUtils.clamp(localPos.z, -hz, hz);

    const dx = localPos.x - cx;
    const dy = localPos.y - cy;
    const dz = localPos.z - cz;
    const distSq = dx * dx + dy * dy + dz * dz;

    if (distSq > radius * radius) return null;
    const dist = Math.sqrt(distSq);
    if (dist < 1e-5) {
      _normal.set(0, 1, 0).applyQuaternion(_quat).normalize();
      return { normal: _normal.clone(), penetration: radius };
    }
    _normal.set(dx / dist, dy / dist, dz / dist).applyQuaternion(_quat).normalize();
    return { normal: _normal.clone(), penetration: radius - dist };
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('webglcontextlost', this.onContextLost);
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
  };

  private onResize = () => {
    if (this.destroyed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onPointerDown = (e: PointerEvent) => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private onPointerUp = (e: PointerEvent) => {
    const moveDist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (moveDist > 6 || this.transformControls.dragging) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointer, this.camera);

    // 1. Check NPCs first
    const npcGroups = Array.from(this.npcVisuals.values()).map((v) => v.group);
    const npcHits = this.raycaster.intersectObjects(npcGroups, true);
    if (npcHits.length > 0) {
      let cur: THREE.Object3D | null = npcHits[0].object;
      while (cur && !cur.name.startsWith('npc-')) {
        cur = cur.parent;
      }
      if (cur) {
        const npcId = cur.name.replace('npc-', '');
        this.selectNpc(npcId);
        return;
      }
    }

    // 2. Check Editable Room Objects
    const editableGroups: THREE.Object3D[] = [];
    for (const obj of this.roomObjects) {
      if (!obj.editable) continue;
      const g = this.roomObjectVisuals.get(obj.id);
      if (g) editableGroups.push(g);
    }
    const roomHits = this.raycaster.intersectObjects(editableGroups, true);
    if (roomHits.length > 0) {
      let cur: THREE.Object3D | null = roomHits[0].object;
      while (cur && !cur.userData.roomObjectId) {
        cur = cur.parent;
      }
      if (cur?.userData.roomObjectId) {
        this.selectRoomObject(cur.userData.roomObjectId);
        return;
      }
    }

    // Deselect if clicked empty space
    if (this.selectedRoomObjId) {
      this.selectRoomObject(null);
    }
  };

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.destroyed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop() {
    const tick = (_time?: number, xrFrame?: XRFrame) => {
      if (this.destroyed) return;
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.getElapsedTime();

      if (this.renderer.xr.isPresenting) {
        this.updateWebXRMeshes(xrFrame);
      } else {
        // Smooth camera preset damping
        if (this.cameraTargetPos && this.cameraTargetLook) {
          this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.cameraTargetPos.x, 5.5, dt);
          this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.cameraTargetPos.y, 5.5, dt);
          this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.cameraTargetPos.z, 5.5, dt);
          this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, this.cameraTargetLook.x, 5.5, dt);
          this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, this.cameraTargetLook.y, 5.5, dt);
          this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, this.cameraTargetLook.z, 5.5, dt);
          if (this.camera.position.distanceTo(this.cameraTargetPos) < 0.05) {
            this.cameraTargetPos = null;
            this.cameraTargetLook = null;
          }
        }
        this.controls.update();
      }

      this.stepRigAnimations(dt, elapsed);
      this.stepProjectiles(dt);
      this.stepDeathRayBeam(dt);
      this.stepParticles(dt);
      this.stepAutonomousNpcs(dt, elapsed);

      if (elapsed - this.lastUiSync > 0.22) {
        this.lastUiSync = elapsed;
        this.projectSpeechBubbles();
        this.callbacks.onNpcsUpdated(structuredClone(this.npcs));
        this.callbacks.onCastlesUpdated(structuredClone(this.castles));
        this.callbacks.onRoomObjectsUpdated?.(structuredClone(this.roomObjects));
        this.callbacks.onResourcesUpdated(
          structuredClone(this.resources),
          structuredClone(this.resourceNodes),
        );
      }

      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl && !this.renderer.xr.isPresenting) {
        this.afterDraw(() => tick());
      }
    };

    if (this.isSoftwareGl) {
      tick();
    } else {
      this.renderer.setAnimationLoop(tick);
    }
  }

  public dispose() {
    this.destroyed = true;
    this.renderer.setAnimationLoop(null);
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResize);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('webglcontextlost', this.onContextLost);

    this.transformControls.dispose();
    this.controls.dispose();
    this.textures.dispose();
    this.particleGeo.dispose();
    this.trajectoryGeo.dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
