import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { Camera, Crosshair, Eye, RotateCcw } from 'lucide-react';
import type {
  CameraPreset,
  LightItem,
  MaterialItem,
  RenderProfile,
} from '../types/nexa';
import { getAspectNumericRatio, hexToRgb } from '../utils/nexaMath';
import {
  makeArtworkCanvas,
  makeBrickCanvas,
  makePlasterCanvas,
  makeWoodCanvas,
} from '../utils/proceduralTextures';

export interface Viewport3DHandle {
  captureFrame: (
    width?: number,
    height?: number,
    pose?: { position: [number, number, number]; target: [number, number, number]; fov?: number },
    overrideProfile?: RenderProfile,
  ) => string | null;
  captureChannels: (
    width?: number,
    height?: number,
    pose?: { position: [number, number, number]; target: [number, number, number]; fov?: number },
    depthRange?: number,
  ) => Record<string, string> | null;
  getCameraState: () => { position: [number, number, number]; target: [number, number, number]; fov: number };
  setCameraPreset: (preset: CameraPreset) => void;
  resetCamera: () => void;
  getRendererInfo: () => { gpuLabel: string; isSoftwareGl: boolean };
}

interface Viewport3DProps {
  profile: RenderProfile;
  materials: MaterialItem[];
  lights: LightItem[];
  activeSceneId: string;
  scenes: CameraPreset[];
  pickMode: boolean;
  onSelectScene: (sceneId: string) => void;
  onTogglePickMode: () => void;
  onPickMaterial: (materialId: string, objectLabel: string) => void;
  onRendererReady?: (info: { gpuLabel: string; isSoftwareGl: boolean }) => void;
}

function detectSoftwareGl(): { isSoftwareGl: boolean; gpuLabel: string } {
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') || probe.getContext('webgl');
  if (!gl) return { isSoftwareGl: true, gpuLabel: 'Software WebGL (Fallback)' };
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param) || 'WebGL Renderer');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  const isSoft = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  return { isSoftwareGl: isSoft, gpuLabel: gpu };
}

function buildMeetingChair(
  x: number,
  z: number,
  rotY: number,
  fabricMat: THREE.MeshStandardMaterial,
  frameMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const chair = new THREE.Group();
  chair.position.set(x, 0, z);
  chair.rotation.y = rotY;
  chair.name = 'Meeting Chair';

  // Tapered legs (bottom flush at y=0, thickened cleanly to avoid aliasing)
  const legGeo = new THREE.CylinderGeometry(0.022, 0.017, 0.44, 12);
  const legOffsets: Array<[number, number, number, number]> = [
    [-0.18, -0.17, 0.06, 0.06],
    [0.18, -0.17, -0.06, 0.06],
    [-0.18, 0.17, 0.06, -0.06],
    [0.18, 0.17, -0.06, -0.06],
  ];
  for (const [lx, lz, rz, rx] of legOffsets) {
    const leg = new THREE.Mesh(legGeo, frameMat);
    leg.position.set(lx, 0.22, lz);
    leg.rotation.set(rx, 0, rz);
    leg.castShadow = true;
    leg.receiveShadow = true;
    chair.add(leg);

    // Leveling glide foot
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.014, 10), frameMat);
    foot.position.set(lx * 1.08, 0.007, lz * 1.08);
    chair.add(foot);
  }

  // Seat base frame
  const apron = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.025, 0.36), frameMat);
  apron.position.set(0, 0.425, 0);
  chair.add(apron);

  // Upholstered seat cushion
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.065, 0.44), fabricMat);
  seat.position.set(0, 0.465, 0.01);
  seat.castShadow = true;
  seat.receiveShadow = true;
  chair.add(seat);

  // Backrest support spine
  const spineL = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 10), frameMat);
  spineL.position.set(-0.14, 0.61, -0.19);
  spineL.rotation.x = -0.16;
  chair.add(spineL);
  const spineR = spineL.clone();
  spineR.position.x = 0.14;
  chair.add(spineR);

  // Contoured backrest shell
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.34, 0.055), fabricMat);
  back.position.set(0, 0.72, -0.21);
  back.rotation.x = -0.12;
  back.castShadow = true;
  back.receiveShadow = true;
  chair.add(back);

  return chair;
}

function createSpotGizmo(coneDeg: number, colorHex: string): THREE.Group {
  const group = new THREE.Group();
  const radius = Math.tan(THREE.MathUtils.degToRad(Math.min(Math.max(coneDeg, 8), 75) / 2)) * 0.75;
  const coneGeo = new THREE.ConeGeometry(radius, 0.75, 16, 1, true);
  coneGeo.translate(0, -0.375, 0);
  const wire = new THREE.LineSegments(
    new THREE.EdgesGeometry(coneGeo),
    new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.75 }),
  );
  group.add(wire);
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.07, 0.09, 12),
    new THREE.MeshBasicMaterial({ color: colorHex }),
  );
  group.add(cap);
  return group;
}

function createColorTempOverlay(kelvin: number): string {
  // Neutral at 6500K, warm amber tint below 6500K, cool cyan-blue tint above 6500K
  const diff = (kelvin - 6500) / 5500;
  if (Math.abs(diff) < 0.03) return 'transparent';
  if (diff < 0) {
    const a = Math.min(0.24, Math.abs(diff) * 0.28);
    return `rgba(255, 178, 92, ${a.toFixed(3)})`;
  }
  const a = Math.min(0.2, diff * 0.22);
  return `rgba(130, 185, 255, ${a.toFixed(3)})`;
}

export const Viewport3D = React.forwardRef<Viewport3DHandle, Viewport3DProps>(function Viewport3D(
  {
    profile,
    materials,
    lights,
    activeSceneId,
    scenes,
    pickMode,
    onSelectScene,
    onTogglePickMode,
    onPickMaterial,
    onRendererReady,
  },
  ref,
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);

  // Refs holding mutable latest props so WebGL initializes once
  const profileRef = useRef(profile);
  const materialsRef = useRef(materials);
  const lightsRef = useRef(lights);
  const pickModeRef = useRef(pickMode);
  const onPickRef = useRef(onPickMaterial);
  const onReadyRef = useRef(onRendererReady);
  profileRef.current = profile;
  materialsRef.current = materials;
  lightsRef.current = lights;
  pickModeRef.current = pickMode;
  onPickRef.current = onPickMaterial;
  onReadyRef.current = onRendererReady;

  const sceneApiRef = useRef<{
    applyMaterials: () => void;
    applyLights: () => void;
    applyStyleMode: () => void;
    flyTo: (pos: [number, number, number], target: [number, number, number], fov?: number) => void;
    capture: (
      w?: number,
      h?: number,
      pose?: { position: [number, number, number]; target: [number, number, number]; fov?: number },
      overrideProfile?: RenderProfile,
    ) => string | null;
    captureChannels: (
      w?: number,
      h?: number,
      pose?: { position: [number, number, number]; target: [number, number, number]; fov?: number },
      depthRange?: number,
    ) => Record<string, string> | null;
    getPose: () => { position: [number, number, number]; target: [number, number, number]; fov: number };
    getInfo: () => { gpuLabel: string; isSoftwareGl: boolean };
  } | null>(null);

  useImperativeHandle(ref, () => ({
    captureFrame: (w, h, pose, overrideProfile) =>
      sceneApiRef.current?.capture(w, h, pose, overrideProfile) ?? null,
    captureChannels: (w, h, pose, depthRange) =>
      sceneApiRef.current?.captureChannels(w, h, pose, depthRange) ?? null,
    getCameraState: () =>
      sceneApiRef.current?.getPose() ?? { position: [4.2, 2.35, 5.1], target: [-0.2, 0.95, -0.5], fov: 45 },
    setCameraPreset: (preset) => {
      sceneApiRef.current?.flyTo(preset.position, preset.target, preset.fov);
    },
    resetCamera: () => {
      const def = scenes[0];
      if (def) sceneApiRef.current?.flyTo(def.position, def.target, def.fov);
    },
    getRendererInfo: () => sceneApiRef.current?.getInfo() ?? { gpuLabel: 'WebGL', isSoftwareGl: false },
  }));

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const { isSoftwareGl, gpuLabel } = detectSoftwareGl();
    onReadyRef.current?.({ gpuLabel, isSoftwareGl });

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#dfe5ec');
    scene.fog = new THREE.Fog('#dfe5ec', 14, 28);

    const width = Math.max(mountEl.clientWidth, 320);
    const height = Math.max(mountEl.clientHeight, 240);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 80);
    const startPose = scenes[0] || {
      position: [4.2, 2.35, 5.1] as [number, number, number],
      target: [-0.2, 0.95, -0.5] as [number, number, number],
      fov: 45,
    };
    camera.position.set(...startPose.position);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);

    // Handle WebGL context loss safely
    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => {
      setContextLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onLost);
    renderer.domElement.addEventListener('webglcontextrestored', onRestored);

    // Procedural Studio Environment (RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...startPose.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 1.8;
    controls.maxDistance = 12.0;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.update();

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // Base procedural textures
    const oakTex = new THREE.CanvasTexture(makeWoodCanvas('#b4926e', '#6f5137', 6, 256));
    oakTex.colorSpace = THREE.SRGBColorSpace;
    oakTex.wrapS = THREE.RepeatWrapping;
    oakTex.wrapT = THREE.RepeatWrapping;
    oakTex.repeat.set(3.5, 3.5);
    oakTex.anisotropy = maxAniso;

    const walnutTex = new THREE.CanvasTexture(makeWoodCanvas('#5a3925', '#2a180d', 5, 256));
    walnutTex.colorSpace = THREE.SRGBColorSpace;
    walnutTex.wrapS = THREE.RepeatWrapping;
    walnutTex.wrapT = THREE.RepeatWrapping;
    walnutTex.repeat.set(1.5, 1.5);
    walnutTex.anisotropy = maxAniso;

    const plasterTex = new THREE.CanvasTexture(makePlasterCanvas(256));
    plasterTex.colorSpace = THREE.SRGBColorSpace;
    plasterTex.wrapS = THREE.RepeatWrapping;
    plasterTex.wrapT = THREE.RepeatWrapping;
    plasterTex.repeat.set(2, 2);

    const brickTex = new THREE.CanvasTexture(makeBrickCanvas(256));
    brickTex.colorSpace = THREE.SRGBColorSpace;
    brickTex.wrapS = THREE.RepeatWrapping;
    brickTex.wrapT = THREE.RepeatWrapping;
    brickTex.repeat.set(2.2, 1.5);
    brickTex.anisotropy = maxAniso;

    const artTex = new THREE.CanvasTexture(makeArtworkCanvas(256));
    artTex.colorSpace = THREE.SRGBColorSpace;
    artTex.anisotropy = maxAniso;

    // Shared static architectural materials
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: oakTex,
      roughness: 0.58,
      metalness: 0.04,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xe6e4df,
      map: plasterTex,
      roughness: 0.9,
      metalness: 0.0,
    });
    const ceilingMat = new THREE.MeshStandardMaterial({
      color: 0xf1f1ee,
      roughness: 0.92,
      metalness: 0.0,
    });
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0xd0cec8,
      roughness: 0.65,
      metalness: 0.05,
    });
    const walnutMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: walnutTex,
      roughness: 0.36,
      metalness: 0.05,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x262a30,
      roughness: 0.42,
      metalness: 0.78,
    });
    const fabricTealMat = new THREE.MeshStandardMaterial({
      color: 0x1e5568,
      roughness: 0.86,
      metalness: 0.02,
    });
    const frameAluMat = new THREE.MeshStandardMaterial({
      color: 0x2b3036,
      roughness: 0.35,
      metalness: 0.85,
    });
    const artMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: artTex,
      roughness: 0.78,
      metalness: 0.0,
    });

    // Editable materials mapped directly to Materials tab items!
    const editableMats = {
      brick: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: brickTex,
        roughness: 0.68,
        metalness: 0.02,
      }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0xcce8f4,
        roughness: 0.08,
        metalness: 0.0,
        transparent: true,
        opacity: isSoftwareGl ? 0.38 : 0.88,
        transmission: isSoftwareGl ? 0 : 0.72,
        ior: 1.5,
        thickness: 0.12,
        depthWrite: false,
      }),
      grass: new THREE.MeshStandardMaterial({
        color: 0x4c7d2b,
        roughness: 0.86,
        metalness: 0.0,
      }),
      metal: new THREE.MeshStandardMaterial({
        color: 0xc7cdd6,
        roughness: 0.28,
        metalness: 0.92,
      }),
      water: new THREE.MeshStandardMaterial({
        color: 0x1e90b8,
        roughness: 0.06,
        metalness: 0.15,
        transparent: true,
        opacity: 0.82,
      }),
      emit: new THREE.MeshStandardMaterial({
        color: 0xffd494,
        emissive: new THREE.Color(0xffd28a),
        emissiveIntensity: 1.8,
        roughness: 0.2,
        metalness: 0.0,
      }),
    };

    // Track original material properties for Style mode overrides (White / Polystyrol / Light View)
    const allRoomMeshes: Array<{ mesh: THREE.Mesh; baseMat: THREE.Material }> = [];
    const pickables: THREE.Mesh[] = [];

    const registerMesh = (
      mesh: THREE.Mesh,
      matId?: keyof typeof editableMats,
      label?: string,
    ) => {
      allRoomMeshes.push({ mesh, baseMat: mesh.material as THREE.Material });
      if (matId && label) {
        mesh.userData.materialId = matId;
        mesh.userData.objectLabel = label;
        pickables.push(mesh);
      }
    };

    const styleOverrides = {
      White: new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.85, metalness: 0 }),
      Polystyrol: new THREE.MeshStandardMaterial({ color: 0xefe9dd, roughness: 0.94, metalness: 0 }),
      'Light View': new THREE.MeshStandardMaterial({ color: 0xd9e4ef, roughness: 0.72, metalness: 0.05 }),
    };

    // Build Room Shell
    const room = new THREE.Group();
    scene.add(room);

    // Oak Floor (top at y = 0)
    const floor = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.08, 6.8), floorMat);
    floor.position.set(0, -0.04, 0);
    floor.receiveShadow = true;
    room.add(floor);
    registerMesh(floor);

    // Woven neutral area rug grounding the meeting table and chairs
    const rugMat = new THREE.MeshStandardMaterial({
      color: 0xd8d3ca,
      roughness: 0.96,
      metalness: 0.0,
    });
    const rug = new THREE.Mesh(new THREE.BoxGeometry(3.85, 0.016, 2.75), rugMat);
    rug.position.set(-0.1, 0.008, -0.2);
    rug.receiveShadow = true;
    room.add(rug);
    registerMesh(rug);

    // Exterior terrace deck (beyond right window, y offset cleanly)
    const terrace = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.08, 6.8),
      new THREE.MeshStandardMaterial({ color: 0xc2c5c8, roughness: 0.78 }),
    );
    terrace.position.set(5.2, -0.06, 0);
    terrace.receiveShadow = true;
    room.add(terrace);
    registerMesh(terrace);

    // Exterior Grass Planter (mapped to Grass_Lawn_01!)
    const planterBase = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.28, 5.2), frameAluMat);
    planterBase.position.set(5.85, 0.12, -0.2);
    room.add(planterBase);
    registerMesh(planterBase);
    const grassMesh = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.08, 5.02), editableMats.grass);
    grassMesh.position.set(5.85, 0.28, -0.2);
    grassMesh.receiveShadow = true;
    room.add(grassMesh);
    registerMesh(grassMesh, 'grass', 'Grass_Lawn_01');

    // Decorative exterior reflecting pool strip (mapped to Water_Pool!)
    const poolBasin = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.12, 4.6), skirtMat);
    poolBasin.position.set(4.48, 0.02, -0.2);
    room.add(poolBasin);
    registerMesh(poolBasin);
    const waterMesh = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.04, 4.44), editableMats.water);
    waterMesh.position.set(4.48, 0.09, -0.2);
    room.add(waterMesh);
    registerMesh(waterMesh, 'water', 'Water_Pool');

    // Back wall (z = -3.3)
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.3, 0.18), wallMat);
    backWall.position.set(0, 1.65, -3.3);
    backWall.receiveShadow = true;
    room.add(backWall);
    registerMesh(backWall);

    // Brick accent feature panel on back-left wall (mapped to Brick_Wall_Aged!)
    const brickPanel = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.75, 0.06), editableMats.brick);
    brickPanel.position.set(-2.05, 1.5, -3.19);
    brickPanel.receiveShadow = true;
    brickPanel.castShadow = true;
    room.add(brickPanel);
    registerMesh(brickPanel, 'brick', 'Brick_Wall_Aged');

    // Minimalist framed artwork on right-center back wall
    const artFrame = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.9, 0.05), frameAluMat);
    artFrame.position.set(1.35, 1.72, -3.19);
    artFrame.castShadow = true;
    room.add(artFrame);
    registerMesh(artFrame);
    const artCanvasMesh = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.8, 0.02), artMat);
    artCanvasMesh.position.set(1.35, 1.72, -3.16);
    room.add(artCanvasMesh);
    registerMesh(artCanvasMesh);

    // Left wall (x = -3.5)
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.3, 6.8), wallMat);
    leftWall.position.set(-3.5, 1.65, 0);
    leftWall.receiveShadow = true;
    room.add(leftWall);
    registerMesh(leftWall);

    // Baseboard skirting
    const backSkirt = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.12, 0.03), skirtMat);
    backSkirt.position.set(0, 0.06, -3.2);
    room.add(backSkirt);
    const leftSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 6.6), skirtMat);
    leftSkirt.position.set(-3.4, 0.06, 0);
    room.add(leftSkirt);

    // Ceiling & recessed soffit
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.12, 6.8), ceilingMat);
    ceiling.position.set(0, 3.3, 0);
    room.add(ceiling);
    registerMesh(ceiling);

    // LED Cove Emissive Strip along ceiling perimeter (mapped to LED_Strip_Warm!)
    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.035, 0.08), editableMats.emit);
    ledStrip.position.set(-0.2, 3.21, -2.85);
    room.add(ledStrip);
    registerMesh(ledStrip, 'emit', 'LED_Strip_Warm');

    // Ceiling right window lintel & mullions framing the Glass_Basic_01 partition
    const mullionPositions = [-3.1, -1.05, 1.0, 3.05];
    for (const mz of mullionPositions) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.07, 3.24, 0.07), frameAluMat);
      m.position.set(3.52, 1.62, mz);
      m.castShadow = true;
      room.add(m);
      registerMesh(m);
    }
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 6.4), frameAluMat);
    sill.position.set(3.52, 0.04, 0);
    room.add(sill);
    const header = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 6.4), frameAluMat);
    header.position.set(3.52, 3.16, 0);
    room.add(header);

    // Architectural Glass Window Panel (mapped to Glass_Basic_01!)
    const glassWindow = new THREE.Mesh(new THREE.PlaneGeometry(6.1, 2.98), editableMats.glass);
    glassWindow.rotation.y = -Math.PI / 2;
    glassWindow.position.set(3.52, 1.56, 0);
    glassWindow.renderOrder = 3;
    room.add(glassWindow);
    registerMesh(glassWindow, 'glass', 'Glass_Basic_01');

    // Solid Walnut Meeting Table (Composite multi-part model)
    const tableGroup = new THREE.Group();
    tableGroup.name = 'Meeting Table';
    tableGroup.position.set(-0.1, 0, -0.2);
    scene.add(tableGroup);

    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.065, 1.35), walnutMat);
    tableTop.position.set(0, 0.74, 0);
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    tableGroup.add(tableTop);
    registerMesh(tableTop);

    // Subtle steel apron frame
    const apronBeam = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.055, 0.96), steelMat);
    apronBeam.position.set(0, 0.68, 0);
    tableGroup.add(apronBeam);
    registerMesh(apronBeam);

    // 4 tapered meeting table legs
    const tableLegGeo = new THREE.CylinderGeometry(0.036, 0.025, 0.7, 14);
    const tLegs: Array<[number, number]> = [
      [-1.12, -0.46],
      [1.12, -0.46],
      [-1.12, 0.46],
      [1.12, 0.46],
    ];
    for (const [lx, lz] of tLegs) {
      const leg = new THREE.Mesh(tableLegGeo, steelMat);
      leg.position.set(lx, 0.35, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      tableGroup.add(leg);
      registerMesh(leg);
    }

    // Tabletop sculptural props: Brushed Metal Tray & Bowl (Metal_Brushed!)
    const metalTray = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.025, 28), editableMats.metal);
    metalTray.position.set(-0.15, 0.785, 0.0);
    metalTray.castShadow = true;
    metalTray.receiveShadow = true;
    tableGroup.add(metalTray);
    registerMesh(metalTray, 'metal', 'Metal_Brushed');

    const metalBowl = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.0, 0.0),
          new THREE.Vector2(0.07, 0.0),
          new THREE.Vector2(0.13, 0.05),
          new THREE.Vector2(0.14, 0.11),
          new THREE.Vector2(0.128, 0.11),
          new THREE.Vector2(0.11, 0.04),
          new THREE.Vector2(0.0, 0.015),
        ],
        24,
      ),
      editableMats.metal,
    );
    metalBowl.position.set(0.32, 0.772, -0.05);
    metalBowl.castShadow = true;
    tableGroup.add(metalBowl);
    registerMesh(metalBowl, 'metal', 'Metal_Brushed');

    // Tabletop Glass Carafe (Glass_Basic_01!)
    const carafe = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.0, 0.0),
          new THREE.Vector2(0.068, 0.0),
          new THREE.Vector2(0.072, 0.09),
          new THREE.Vector2(0.042, 0.18),
          new THREE.Vector2(0.048, 0.23),
        ],
        20,
      ),
      editableMats.glass,
    );
    carafe.position.set(-0.15, 0.798, 0.0);
    carafe.renderOrder = 4;
    tableGroup.add(carafe);
    registerMesh(carafe, 'glass', 'Glass_Basic_01');

    // Suspended Linear Pendant above table (Metal frame + Emissive diffuser)
    const pendantBody = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.06, 0.12), editableMats.metal);
    pendantBody.position.set(-0.1, 2.38, -0.2);
    pendantBody.castShadow = true;
    scene.add(pendantBody);
    registerMesh(pendantBody, 'metal', 'Metal_Brushed');

    const pendantDiffuser = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.025, 0.09), editableMats.emit);
    pendantDiffuser.position.set(-0.1, 2.345, -0.2);
    scene.add(pendantDiffuser);
    registerMesh(pendantDiffuser, 'emit', 'LED_Strip_Warm');

    const wireGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.9, 6);
    for (const wx of [-0.78, 0.58]) {
      const wire = new THREE.Mesh(wireGeo, steelMat);
      wire.position.set(wx, 2.86, -0.2);
      scene.add(wire);
    }

    // 6 Upholstered Teal-Blue Meeting Chairs (3 on each side matching 02_noise_render.webp!)
    const chairXs = [-0.92, -0.1, 0.72];
    for (const cx of chairXs) {
      const cBack = buildMeetingChair(cx, -1.06, 0, fabricTealMat, steelMat);
      scene.add(cBack);
      cBack.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) registerMesh(child as THREE.Mesh);
      });
      const cFront = buildMeetingChair(cx, 0.66, Math.PI, fabricTealMat, steelMat);
      scene.add(cFront);
      cFront.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) registerMesh(child as THREE.Mesh);
      });
    }

    // Ambient Base Lighting (warm/cool architectural contrast)
    const hemiLight = new THREE.HemisphereLight(0xdde8f5, 0x7b6a58, 0.55);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1dc, 1.35);
    sunLight.position.set(6.5, 4.8, 2.5);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 1;
    sunLight.shadow.camera.far = 18;
    sunLight.shadow.camera.left = -6;
    sunLight.shadow.camera.right = 6;
    sunLight.shadow.camera.top = 5;
    sunLight.shadow.camera.bottom = -4;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);

    // Dynamic User Lights Group
    const userLightsGroup = new THREE.Group();
    scene.add(userLightsGroup);

    // On-demand render scheduler (software-WebGL safe)
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    let animTarget: {
      pos: THREE.Vector3;
      target: THREE.Vector3;
      fov: number;
    } | null = null;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 65);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 65);
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = window.requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;

        if (animTarget) {
          if (isSoftwareGl) {
            camera.position.copy(animTarget.pos);
            controls.target.copy(animTarget.target);
            camera.fov = animTarget.fov;
            camera.updateProjectionMatrix();
            animTarget = null;
          } else {
            camera.position.lerp(animTarget.pos, 0.14);
            controls.target.lerp(animTarget.target, 0.14);
            camera.fov = THREE.MathUtils.lerp(camera.fov, animTarget.fov, 0.14);
            camera.updateProjectionMatrix();
            if (
              camera.position.distanceTo(animTarget.pos) < 0.02 &&
              controls.target.distanceTo(animTarget.target) < 0.02
            ) {
              animTarget = null;
            } else {
              renderDirty = true;
            }
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    controls.addEventListener('start', () => {
      animTarget = null;
    });
    controls.addEventListener('change', requestRender);

    // Sync Materials from React state
    const applyMaterials = () => {
      const list = materialsRef.current;
      for (const m of list) {
        if (m.id === 'brick') {
          const mat = editableMats.brick;
          mat.color.set(m.baseColor);
          mat.roughness = m.roughness;
          mat.metalness = m.metalness;
          if (m.emissiveEnabled && m.luminance && m.luminance > 0) {
            mat.emissive.set(m.emitColor || '#ffd28a');
            mat.emissiveIntensity = Math.min(2.2, m.luminance / 1500);
          } else {
            mat.emissive.set('#000000');
            mat.emissiveIntensity = 0;
          }
        } else if (m.id === 'glass') {
          const mat = editableMats.glass;
          mat.color.set(m.glassTint || m.baseColor);
          const frost = m.sandMode === 'None' ? 0 : (m.sandIntensity ?? 50) / 100;
          mat.roughness = Math.min(0.85, (m.roughness ?? 0.08) + frost * 0.38);
          mat.ior = m.ior ?? 1.5;
          const tr = (m.transparency ?? 72) / 100;
          if (isSoftwareGl) {
            mat.opacity = 1 - tr * 0.68 + frost * 0.16;
          } else {
            mat.transmission = tr * (1 - frost * 0.55);
            mat.opacity = Math.max(0.25, 1 - tr * 0.3 + frost * 0.2);
          }
          mat.needsUpdate = true;
        } else if (m.id === 'grass') {
          editableMats.grass.color.set(m.baseColor);
          editableMats.grass.roughness = m.roughness;
        } else if (m.id === 'metal') {
          editableMats.metal.color.set(m.baseColor);
          editableMats.metal.roughness = m.roughness;
          editableMats.metal.metalness = m.metalness;
        } else if (m.id === 'water') {
          editableMats.water.color.set(m.waterTint || m.baseColor);
          editableMats.water.roughness = Math.max(0.02, m.roughness);
          editableMats.water.opacity = 0.92 - ((m.clarity ?? 78) / 100) * 0.32;
        } else if (m.id === 'emit') {
          const active = m.emissiveEnabled !== false && (m.luminance ?? 2400) > 0;
          editableMats.emit.color.set(m.emitColor || m.baseColor);
          editableMats.emit.emissive.set(active ? m.emitColor || '#ffd28a' : '#000000');
          editableMats.emit.emissiveIntensity = active ? Math.min(3.5, (m.luminance ?? 2400) / 1000) : 0;
        }
      }
      requestRender();
    };

    const applyStyleMode = () => {
      const p = profileRef.current;
      const override = p.mode !== 'None' ? styleOverrides[p.mode] : null;
      for (const entry of allRoomMeshes) {
        entry.mesh.material = override || entry.baseMat;
      }
      // Rotate sun direction subtly with HDRI Rotation
      const rad = THREE.MathUtils.degToRad(p.hdriRotation || 0);
      sunLight.position.set(Math.cos(rad) * 6.5, 4.8, Math.sin(rad) * 5.0 + 1.5);
      // Adjust exposure from highlights / shadows
      const hsOffset = p.autoContrast ? 0.08 : (p.highlights + p.shadows) / 600;
      renderer.toneMappingExposure = THREE.MathUtils.clamp(1.08 + hsOffset, 0.72, 1.55);
      requestRender();
    };

    const applyLights = () => {
      while (userLightsGroup.children.length > 0) {
        const ch = userLightsGroup.children.pop()!;
        ch.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          if (mesh.material) {
            if (Array.isArray(mesh.material)) mesh.material.forEach((mm) => mm.dispose());
            else mesh.material.dispose();
          }
        });
      }

      const list = lightsRef.current;
      let activePointCount = 0;
      for (const l of list) {
        if (!l.enabled) continue;
        const color = new THREE.Color(l.color || '#ffffff');
        const intensityScale = l.power / 100;

        if (l.type === 'Point' && activePointCount < 4) {
          activePointCount += 1;
          const pt = new THREE.PointLight(color, intensityScale * 3.2, 12, 2);
          pt.position.set(...l.position);
          userLightsGroup.add(pt);
        } else if (l.type === 'Spot') {
          const spreadDeg = l.iesProfile ? l.iesProfile.beamSpreadDeg : l.cone;
          const penumbra = l.iesProfile ? l.iesProfile.penumbra : l.edgeBlend;
          const boost = l.iesProfile ? l.iesProfile.intensityScale : 1;
          const spot = new THREE.SpotLight(
            color,
            intensityScale * 8.5 * boost,
            14,
            THREE.MathUtils.degToRad(Math.min(Math.max(spreadDeg, 10), 85)),
            penumbra,
            1.7,
          );
          spot.position.set(...l.position);
          const targetObj = new THREE.Object3D();
          targetObj.position.set(...l.target);
          userLightsGroup.add(targetObj);
          spot.target = targetObj;
          userLightsGroup.add(spot);

          if (l.gizmo) {
            const g = createSpotGizmo(spreadDeg, l.color || '#ec6a18');
            g.position.set(...l.position);
            g.lookAt(...l.target);
            g.rotateX(Math.PI / 2);
            userLightsGroup.add(g);
          }
          continue;
        } else if (l.type === 'Rect') {
          if (!isSoftwareGl) {
            const rect = new THREE.RectAreaLight(color, intensityScale * 1.4, l.width, l.height);
            rect.position.set(...l.position);
            rect.lookAt(...l.target);
            userLightsGroup.add(rect);
          } else {
            // Soft fill proxy on software WebGL so brightness changes match GPU
            const fill = new THREE.PointLight(color, intensityScale * 1.8, 10, 1.8);
            fill.position.set(...l.position);
            userLightsGroup.add(fill);
          }
          if (l.gizmo) {
            const planeGeo = new THREE.PlaneGeometry(l.width, l.height);
            const edges = new THREE.LineSegments(
              new THREE.EdgesGeometry(planeGeo),
              new THREE.LineBasicMaterial({ color: l.color || '#ec6a18' }),
            );
            edges.position.set(...l.position);
            edges.lookAt(...l.target);
            userLightsGroup.add(edges);
            planeGeo.dispose();
          }
          continue;
        }

        if (l.gizmo) {
          const bulb = new THREE.Mesh(
            new THREE.SphereGeometry(0.065, 10, 10),
            new THREE.MeshBasicMaterial({ color: l.color || '#ec6a18', wireframe: true }),
          );
          bulb.position.set(...l.position);
          userLightsGroup.add(bulb);
        }
      }
      requestRender();
    };

    // Raycast hover/pick for Materials
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const updatePointer = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!pickModeRef.current) {
        if (hoveredLabel) setHoveredLabel(null);
        return;
      }
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length > 0) {
        const label = String(hits[0].object.userData.objectLabel || 'Material');
        setHoveredLabel(label);
        renderer.domElement.style.cursor = 'crosshair';
      } else {
        setHoveredLabel(null);
        renderer.domElement.style.cursor = 'default';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pickModeRef.current) return;
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length > 0) {
        const matId = String(hits[0].object.userData.materialId || '');
        const label = String(hits[0].object.userData.objectLabel || matId);
        if (matId) onPickRef.current(matId, label);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // Resize observer keeping canvas crisp
    const resizeObserver = new ResizeObserver(() => {
      if (disposed || !mountEl) return;
      const w = Math.max(mountEl.clientWidth, 160);
      const h = Math.max(mountEl.clientHeight, 120);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(mountEl);

    // Initial sync
    applyMaterials();
    applyLights();
    applyStyleMode();

    sceneApiRef.current = {
      applyMaterials,
      applyLights,
      applyStyleMode,
      flyTo: (pos, target, fov) => {
        animTarget = {
          pos: new THREE.Vector3(...pos),
          target: new THREE.Vector3(...target),
          fov: fov ?? 45,
        };
        requestRender();
      },
      getPose: () => ({
        position: [camera.position.x, camera.position.y, camera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z],
        fov: camera.fov,
      }),
      getInfo: () => ({ gpuLabel, isSoftwareGl }),
      capture: (outW = 640, outH = 360, pose, overrideProfile) => {
        try {
          const prevPos = camera.position.clone();
          const prevTarget = controls.target.clone();
          const prevFov = camera.fov;
          const prevAspect = camera.aspect;
          const prevW = mountEl.clientWidth;
          const prevH = mountEl.clientHeight;
          const prevPixelRatio = renderer.getPixelRatio();
          const p = overrideProfile || profileRef.current;

          if (pose) {
            camera.position.set(...pose.position);
            controls.target.set(...pose.target);
            if (pose.fov) camera.fov = pose.fov;
          }
          camera.aspect = outW / outH;
          camera.updateProjectionMatrix();
          controls.update();

          // Render at crisp exact native pixel dimensions (e.g. 3840x2160 4K) — zero blur!
          renderer.setPixelRatio(1);
          renderer.setSize(outW, outH, false);
          if (overrideProfile) {
            const savedProfile = profileRef.current;
            profileRef.current = overrideProfile;
            applyStyleMode();
            renderer.render(scene, camera);
            profileRef.current = savedProfile;
            applyStyleMode();
          } else {
            renderer.render(scene, camera);
          }

          const outCanvas = document.createElement('canvas');
          outCanvas.width = outW;
          outCanvas.height = outH;
          const ctx = outCanvas.getContext('2d')!;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          // Apply selected profile color grading cleanly to exported PNG
          const sat = p.saturation ?? 100;
          const contrast = p.autoContrast ? 112 : 100;
          ctx.filter = `saturate(${sat}%) contrast(${contrast}%)`;
          ctx.drawImage(renderer.domElement, 0, 0, outW, outH);
          ctx.filter = 'none';

          // Color temp overlay
          const tint = createColorTempOverlay(p.colorTemp);
          if (tint !== 'transparent') {
            ctx.fillStyle = tint;
            ctx.fillRect(0, 0, outW, outH);
          }

          // Subtle vignette matching Profil Effects
          if (p.vignette > 0) {
            const grad = ctx.createRadialGradient(
              outW / 2,
              outH / 2,
              Math.min(outW, outH) * 0.25,
              outW / 2,
              outH / 2,
              Math.max(outW, outH) * 0.65,
            );
            grad.addColorStop(0, 'rgba(0,0,0,0)');
            grad.addColorStop(1, `rgba(0,0,0,${(p.vignette / 100) * 0.55})`);
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, outW, outH);
          }

          const url = outCanvas.toDataURL('image/png');

          // Restore viewport size, pixelRatio & camera
          camera.position.copy(prevPos);
          controls.target.copy(prevTarget);
          camera.fov = prevFov;
          camera.aspect = prevAspect;
          camera.updateProjectionMatrix();
          controls.update();
          renderer.setPixelRatio(prevPixelRatio);
          renderer.setSize(Math.max(prevW, 160), Math.max(prevH, 120), true);
          requestRender();
          return url;
        } catch {
          return null;
        }
      },
      captureChannels: (outW = 960, outH = 540, pose, depthRange = 20) => {
        try {
          const prevPos = camera.position.clone();
          const prevTarget = controls.target.clone();
          const prevFov = camera.fov;
          const prevFar = camera.far;
          const prevAspect = camera.aspect;
          const prevW = mountEl.clientWidth;
          const prevH = mountEl.clientHeight;
          const prevPixelRatio = renderer.getPixelRatio();
          const prevBg = scene.background;
          const prevEnv = scene.environment;
          const prevTone = renderer.toneMapping;
          const prevOverride = scene.overrideMaterial;
          const prevLightsVisible = userLightsGroup.visible;
          const prevMats = allRoomMeshes.map((entry) => entry.mesh.material);

          // Cap channel pass raster size slightly so 4 multi-pass PNG exports stay snappy
          const maxChW = 1280;
          const scale = outW > maxChW ? maxChW / outW : 1;
          const cw = Math.max(160, Math.round(outW * scale));
          const ch = Math.max(90, Math.round(outH * scale));

          if (pose) {
            camera.position.set(...pose.position);
            controls.target.set(...pose.target);
            if (pose.fov) camera.fov = pose.fov;
          }
          camera.aspect = cw / ch;
          camera.updateProjectionMatrix();
          controls.update();

          renderer.setPixelRatio(1);
          renderer.setSize(cw, ch, false);
          renderer.toneMapping = THREE.NoToneMapping;
          scene.environment = null;
          userLightsGroup.visible = false;

          const grab = (): string => {
            const c = document.createElement('canvas');
            c.width = cw;
            c.height = ch;
            const ctx = c.getContext('2d')!;
            ctx.drawImage(renderer.domElement, 0, 0, cw, ch);
            return c.toDataURL('image/png');
          };

          // 1. Linear Z-Depth Pass (white near, black at profile.depthRange)
          const effectiveDepthFar = Math.max(4, Math.min(40, depthRange));
          scene.background = new THREE.Color(0x000000);
          const depthMat = new THREE.ShaderMaterial({
            uniforms: {
              uNear: { value: Math.max(0.1, camera.near) },
              uFar: { value: effectiveDepthFar },
            },
            vertexShader: `
              varying float vViewDist;
              void main() {
                vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
                vViewDist = -mvPos.z;
                gl_Position = projectionMatrix * mvPos;
              }
            `,
            fragmentShader: `
              uniform float uNear;
              uniform float uFar;
              varying float vViewDist;
              void main() {
                float d = clamp((vViewDist - uNear) / max(0.001, uFar - uNear), 0.0, 1.0);
                float g = 1.0 - d;
                gl_FragColor = vec4(g, g, g, 1.0);
              }
            `,
            side: THREE.FrontSide,
          });
          scene.overrideMaterial = depthMat;
          renderer.render(scene, camera);
          const depthUrl = grab();
          depthMat.dispose();

          // 2. Material-ID Pass (distinct flat color per material type)
          scene.overrideMaterial = null;
          scene.background = new THREE.Color(0x0f1115);
          const matIdColorMap: Record<string, number> = {
            brick: 0xe66a2c,
            glass: 0x38bdf8,
            grass: 0x4ade80,
            metal: 0xcbd5e1,
            water: 0x0284c7,
            emit: 0xfde047,
          };
          const createdMats: THREE.Material[] = [];
          const matCache = new Map<string, THREE.MeshBasicMaterial>();
          let matIdx = 0;
          for (const entry of allRoomMeshes) {
            const tag = entry.mesh.userData.materialId as string | undefined;
            const key = tag || entry.baseMat.uuid;
            let flat = matCache.get(key);
            if (!flat) {
              const color =
                tag && matIdColorMap[tag] !== undefined
                  ? new THREE.Color(matIdColorMap[tag])
                  : new THREE.Color().setHSL(((matIdx++ * 0.23 + 0.08) % 1), 0.72, 0.56);
              flat = new THREE.MeshBasicMaterial({ color });
              matCache.set(key, flat);
              createdMats.push(flat);
            }
            entry.mesh.material = flat;
          }
          renderer.render(scene, camera);
          const materialIdUrl = grab();

          // 3. Object-ID Pass (unique flat hue per mesh)
          allRoomMeshes.forEach((entry, i) => {
            const flat = new THREE.MeshBasicMaterial({
              color: new THREE.Color().setHSL(((i * 0.61803398875) % 1), 0.78, 0.55),
            });
            createdMats.push(flat);
            entry.mesh.material = flat;
          });
          renderer.render(scene, camera);
          const objectIdUrl = grab();

          // 4. Alpha Mask Pass (crisp foreground silhouette)
          scene.background = new THREE.Color(0x000000);
          const alphaMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
          scene.overrideMaterial = alphaMat;
          renderer.render(scene, camera);
          const alphaUrl = grab();
          alphaMat.dispose();
          createdMats.forEach((m) => m.dispose());

          // Restore everything cleanly
          allRoomMeshes.forEach((entry, i) => {
            entry.mesh.material = prevMats[i];
          });
          scene.overrideMaterial = prevOverride;
          scene.background = prevBg;
          scene.environment = prevEnv;
          userLightsGroup.visible = prevLightsVisible;
          renderer.toneMapping = prevTone;
          camera.position.copy(prevPos);
          controls.target.copy(prevTarget);
          camera.fov = prevFov;
          camera.far = prevFar;
          camera.aspect = prevAspect;
          camera.updateProjectionMatrix();
          controls.update();
          renderer.setPixelRatio(prevPixelRatio);
          renderer.setSize(Math.max(prevW, 160), Math.max(prevH, 120), true);
          requestRender();

          return {
            Depth: depthUrl,
            'Material-ID': materialIdUrl,
            'Object-ID': objectIdUrl,
            Alpha: alphaUrl,
          };
        } catch {
          return null;
        }
      },
    };

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      envTex.dispose();
      renderer.dispose();
      sceneApiRef.current = null;
    };
  }, []);

  // Reactive updates without recreating WebGL context
  useEffect(() => {
    sceneApiRef.current?.applyMaterials();
  }, [materials]);

  useEffect(() => {
    sceneApiRef.current?.applyLights();
  }, [lights]);

  useEffect(() => {
    sceneApiRef.current?.applyStyleMode();
  }, [profile.mode, profile.hdriRotation, profile.autoContrast, profile.highlights, profile.shadows]);

  // Safe frame dimensions computed cleanly from profile aspect ratio
  const aspectRatioNum = getAspectNumericRatio(profile);
  const satVal = profile.saturation ?? 100;
  const contrastVal = profile.autoContrast ? 110 : 100;
  const tempOverlay = createColorTempOverlay(profile.colorTemp);
  const vignetteOpacity = (profile.vignette / 100) * 0.55;
  const bloomGlow = (profile.bloom / 100) * 0.22;

  return (
    <div
      ref={containerRef}
      className="flex flex-col bg-white border border-[#d5dbe3] rounded-[10px] overflow-hidden h-full min-h-[380px] shadow-[0_18px_42px_rgba(24,24,27,0.09),0_2px_6px_rgba(24,24,27,0.04)]"
    >
      {/* Window Title Bar matching Settings window */}
      <div className="h-[42px] bg-white border-b border-[#e2e6ec] flex items-center justify-between gap-2 px-3.5 shrink-0">
        <div className="flex items-center gap-2 text-[12.5px] font-bold text-[#18181b] min-w-0">
          <Eye className="w-3.5 h-3.5 text-[#ec6a18] shrink-0" />
          <span className="truncate">NEXA Render | Preview</span>
          <span className="text-[#94a3b8] font-normal hidden xl:inline">·</span>
          <span className="text-[11px] text-[#64748b] font-mono-num hidden xl:inline whitespace-nowrap">
            {profile.previewW}×{profile.previewH} px
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <select
            aria-label="Active SketchUp scene"
            value={activeSceneId}
            onChange={(e) => {
              const id = e.target.value;
              onSelectScene(id);
              const found = scenes.find((s) => s.id === id);
              if (found) sceneApiRef.current?.flyTo(found.position, found.target, found.fov);
            }}
            className="h-6 px-2 text-[11px] font-medium rounded-[5px] border border-[#cbd2dc] bg-[#f8fafc] text-[#18181b] outline-none focus:border-[#ec6a18]"
          >
            {scenes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onTogglePickMode}
            title="Click a surface in Preview to edit its material"
            aria-pressed={pickMode}
            className={`h-6 px-2 rounded-[5px] border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              pickMode
                ? 'bg-[#fff3ea] border-[#ec6a18] text-[#d45c10]'
                : 'bg-[#f8fafc] border-[#cbd2dc] text-[#18181b] hover:border-[#f7c7a5]'
            }`}
          >
            <Crosshair className="w-3 h-3" />
            <span>{pickMode ? 'Picking...' : 'Pick'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const found = scenes.find((s) => s.id === activeSceneId) || scenes[0];
              if (found) sceneApiRef.current?.flyTo(found.position, found.target, found.fov);
            }}
            title="Reset camera view"
            aria-label="Reset camera view"
            className="h-6 w-6 rounded-[5px] border border-[#cbd2dc] bg-[#f8fafc] text-[#526273] hover:text-[#18181b] hover:border-[#94a3b8] inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* 3D Canvas Stage */}
      <div className="relative flex-1 min-h-[300px] bg-[#161b22] overflow-hidden select-none">
        <div
          ref={mountRef}
          data-testid="nexa-preview-canvas"
          className="absolute inset-0 w-full h-full"
          style={{
            filter: `saturate(${satVal}%) contrast(${contrastVal}%)`,
          }}
        />

        {/* Color Temperature Overlay (solid alpha, no backdrop-blur) */}
        {tempOverlay !== 'transparent' && (
          <div
            className="pointer-events-none absolute inset-0"
            style={{ backgroundColor: tempOverlay, mixBlendMode: 'soft-light' }}
          />
        )}

        {/* Bloom soft glow hint */}
        {bloomGlow > 0.01 && (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(circle at 50% 24%, rgba(255,232,196,${bloomGlow.toFixed(3)}) 0%, transparent 55%)`,
            }}
          />
        )}

        {/* Vignette Overlay */}
        {vignetteOpacity > 0.01 && (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(circle at 50% 50%, transparent 48%, rgba(10,12,16,${vignetteOpacity.toFixed(3)}) 100%)`,
            }}
          />
        )}

        {/* Safe Frame Letterbox Overlay synced to Profil tab */}
        {profile.showSafeFrame && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <div
              className="relative border border-[#ec6a18] shadow-[0_0_0_9999px_rgba(12,15,20,0.42)]"
              style={{
                aspectRatio: String(aspectRatioNum),
                maxWidth: '100%',
                maxHeight: '100%',
                width: aspectRatioNum >= 1 ? '100%' : 'auto',
                height: aspectRatioNum < 1 ? '100%' : 'auto',
              }}
            >
              <span className="absolute top-1.5 left-2 text-[10px] font-mono-num text-white bg-[#18181b]/75 px-1.5 py-0.5 rounded-[3px]">
                Safe Frame · {profile.aspectRatio} · {profile.finalW}×{profile.finalH}
              </span>
            </div>
          </div>
        )}

        {/* Pick Mode Guidance Banner (only when active) */}
        {pickMode && (
          <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 bg-[#18181b]/90 text-white text-[11px] font-medium px-3 py-1 rounded-[6px] whitespace-nowrap">
            {hoveredLabel ? `Click to select ${hoveredLabel}` : 'Click brick wall, glass, metal bowl, grass, pool, or LED strip'}
          </div>
        )}

        {/* WebGL context lost fallback */}
        {contextLost && (
          <div className="absolute inset-0 bg-[#18181b] text-white flex flex-col items-center justify-center p-6 text-center gap-2">
            <Camera className="w-6 h-6 text-[#ec6a18]" />
            <p className="text-sm font-semibold">WebGL preview context paused</p>
            <p className="text-xs text-[#94a3b8]">Waiting for graphics context to restore.</p>
          </div>
        )}
      </div>

      {/* Slim Preview Status Footer matching Settings Footer */}
      <div className="h-[38px] bg-white border-t border-[#e2e6ec] px-3 flex items-center justify-between gap-3 text-[11px] text-[#64748b] shrink-0">
        <div className="flex items-center gap-2 min-w-0 truncate">
          <span className="font-medium text-[#18181b] whitespace-nowrap">
            {profile.mode === 'None' ? 'Standard PBR' : profile.mode}
          </span>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span className="font-mono-num whitespace-nowrap hidden sm:inline">
            {profile.qualityProfile === 'adaptive' ? 'Adaptive 24 / 64 spp' : 'Legacy 8 / 32 spp'}
          </span>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span className="hidden sm:inline whitespace-nowrap">
            {profile.denoising ? 'OIDN Auto' : 'Raw'}
          </span>
        </div>
        <span className="text-[11px] text-[#64748b] whitespace-nowrap shrink-0">
          Drag to orbit · Scroll to zoom
        </span>
      </div>
    </div>
  );
});

export function getRgbTupleFromHex(hex: string): [number, number, number] {
  return hexToRgb(hex);
}
