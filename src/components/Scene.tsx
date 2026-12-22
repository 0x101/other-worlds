import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { CameraViewState, Catalogue, PlanetRow, ViewName } from '../types';
import { displayOrbit, generateWorld, seededRandom, systemArchitecture } from '../lib/world';
import { hashString, skyPosition } from '../lib/catalogue';
import { hostColor, lookBackGeometry, nearbyHosts, solarDisplayBodies } from '../lib/goldenPath';
import { BARNARD_SOURCE_ID, GAIA_BY_ID, GAIA_NEIGHBOURHOOD, gaiaDisplayColour, gaiaObserverViewAt, gaiaReferencePatternAt, gaiaStateAt, gaiaSunViewAt, gaiaVisibleStars, type GaiaObserver, type GaiaStar } from '../lib/gaia';
import { GALACTIC_CENTRE_DISPLAY, GALACTIC_CENTRE_ICRS, GALACTIC_GUIDE_RADIUS, GALACTIC_PLANE_SEGMENTS, galacticPlaneDisplayCircle } from '../lib/galactic';
import { GaiaSpatialIndex, type GaiaSpatialSelection } from '../lib/gaiaSpatial';
import { issStateAt, issTraceAt } from '../lib/iss';
import { moonStateAt, moonTraceAt } from '../lib/moon';
import { SOLAR_MAX_EPOCH, advanceSolarEpochMs, solarEpochAtMs, solarEpochMs } from '../lib/solarTime';
import { dampingFactorForDelta, fitPerspectiveDistance, perspectiveViewOffset, type FrameRect } from '../lib/framing';
import { gaiaInspection, hostInspection, nearestPointInspection, placeInspectionTooltip, planetInspection, solarInspection, type InspectionRect, type ObjectInspection, type PointInspectionCandidate } from '../lib/inspection';
import { displayRangeFeedback, placeDirectionCue, systemHomeGeometry } from '../lib/wayfinding';
import { applyBoundaryInput, boundaryReady, boundaryScore, decayBoundaryIntent, type BoundaryDirection, type BoundaryIntentState } from '../lib/boundary-travel';
import { narrativeShouldRest } from '../lib/narrative-rest';
import { viewRequiresCatalogue } from '../lib/catalogueLoader';

interface SceneProps {
  catalogue: Catalogue;
  view: ViewName;
  planet: PlanetRow | null;
  cameraState: CameraViewState;
  solarEpoch: string;
  solarPlaying: boolean;
  solarPlaybackRate: number;
  solarApproach: string | null;
  fitRequest: number;
  issEpoch: string | null;
  moonEpoch: string | null;
  gaiaYearOffset: number;
  gaiaObserver: GaiaObserver;
  galacticFrame: boolean;
  reducedMotion: boolean;
  lowPower: boolean;
  onSelect: (planet: PlanetRow) => void;
  onGaiaSelect: (star: GaiaStar) => void;
  onSolarApproach: (body: string | null) => void;
  onCameraChange: (camera: CameraViewState) => void;
  onSolarPlaybackFrame: (epoch: string) => void;
  onSolarPlaybackReadout: (epoch: string) => void;
  onSolarPlaybackCommit: (epoch: string) => void;
  onBoundaryTravel: (direction: BoundaryDirection) => void;
  onReady: () => void;
  onFailure: () => void;
}

interface EngineCallbacks {
  onSelect: (planet: PlanetRow) => void;
  onGaiaSelect: (star: GaiaStar) => void;
  onSolarApproach: (body: string | null) => void;
  onCameraChange: (camera: CameraViewState) => void;
  onSolarPlaybackFrame: (epoch: string) => void;
  onSolarPlaybackReadout: (epoch: string) => void;
  onSolarPlaybackCommit: (epoch: string) => void;
  onBoundaryTravel: (direction: BoundaryDirection) => void;
  onFailure: () => void;
}

const vertexShader = `
  varying vec3 vObjectPosition;
  varying vec3 vWorldNormal;
  varying vec3 vViewDirection;
  void main() {
    vObjectPosition = position;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vViewDirection = normalize(cameraPosition - worldPosition.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const fragmentShader = `
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec3 uColorC;
  uniform vec3 uLightColor;
  uniform vec3 uLightDirection;
  uniform float uIllumination;
  uniform float uNoiseScale;
  uniform float uBandCount;
  uniform float uSeed;
  uniform float uCloudCover;
  uniform float uRelief;
  uniform float uStorminess;
  uniform float uHeat;
  uniform int uSurface;
  varying vec3 vObjectPosition;
  varying vec3 vWorldNormal;
  varying vec3 vViewDirection;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z
    );
  }
  float fbm(vec3 p) {
    float value = 0.0;
    float amplitude = 0.55;
    for (int i = 0; i < 5; i++) {
      value += amplitude * noise3(p);
      p = p * 2.03 + vec3(7.1, 3.4, 5.7);
      amplitude *= 0.48;
    }
    return value;
  }
  void main() {
    vec3 p = normalize(vObjectPosition);
    vec3 offset = vec3(uSeed * 0.000013, uSeed * 0.000021, uSeed * 0.000008);
    float broad = fbm(p * uNoiseScale + offset);
    float fine = fbm(p * uNoiseScale * 3.4 - offset);
    float height = broad;
    vec3 albedo;
    vec3 emission = vec3(0.0);
    if (uSurface == 0) {
      float warp = fbm(p * 2.2 + offset * 0.37);
      float provinces = fbm(p * uNoiseScale + vec3(warp * 0.72) + offset);
      float ridges = 1.0 - abs(2.0 * noise3(p * 24.0 + offset) - 1.0);
      height = provinces * 0.76 + fine * 0.18 + ridges * 0.06;
      albedo = mix(uColorA, uColorB, smoothstep(0.3, 0.68, provinces));
      albedo = mix(albedo, uColorC, smoothstep(0.67, 0.91, fine) * 0.38);
      albedo *= 0.76 + ridges * 0.36;
      float fracture = pow(1.0 - abs(2.0 * fbm(p * 8.0 + offset) - 1.0), 22.0);
      float lava = fracture * smoothstep(0.35, 0.82, uHeat) * smoothstep(0.58, 0.78, broad);
      albedo = mix(albedo, uColorC * 1.12, lava * 0.24);
      emission = uColorC * lava * uHeat * 0.38;
    } else if (uSurface == 1 || uSurface == 3) {
      float flow = fbm(vec3(p.x * 3.0, p.y * 2.2, p.z * 3.0) + offset);
      float streaks = fbm(vec3(p.x * 7.0, p.y * 30.0, p.z * 7.0) - offset);
      float ice = uSurface == 3 ? 1.0 : 0.0;
      float distortion = mix(0.72, 0.12, ice) * (0.65 + uStorminess * 0.65);
      float bands = sin((p.y + (flow - 0.5) * distortion + (broad - 0.5) * 0.14) * uBandCount * 6.28318);
      float bandMask = smoothstep(-1.15, 1.15, bands + (streaks - 0.5) * 0.68);
      albedo = mix(uColorA, uColorB, 0.32 + bandMask * 0.54);
      albedo = mix(albedo, uColorC, smoothstep(0.62, 0.94, fine) * mix(0.24, 0.14, ice));
      vec3 stormCenter = normalize(vec3(0.48, -0.2 + uStorminess * 0.42, 0.82));
      float stormDistance = length((p - stormCenter) * vec3(1.15, 3.3, 1.15)) + (flow - 0.5) * 0.045;
      float storm = (1.0 - smoothstep(0.035, 0.32, stormDistance)) * (1.0 - ice) * (0.38 + uStorminess * 0.62);
      float stormBands = 0.82 + streaks * 0.3 + 0.05 * sin(stormDistance * 75.0 + streaks * 4.0);
      albedo = mix(albedo, uColorC * stormBands * (0.9 + streaks * 0.3), storm * 0.42);
      height = bandMask * 0.28 + streaks * 0.36 + storm * 0.12;
    } else {
      float billow = fbm(p * uNoiseScale * 1.15 + vec3(broad * 0.55) + offset);
      float cloudMask = smoothstep(0.64 - uCloudCover * 0.18, 0.91 - uCloudCover * 0.08, billow + fine * 0.1);
      if (uSurface == 4) {
        float current = fbm(vec3(p.x * 4.2, p.y * 12.0, p.z * 4.2) + offset);
        float folds = fbm(p * uNoiseScale * 1.8 + vec3(current * 0.9, broad * 0.4, current * 0.6));
        float deck = smoothstep(0.25, 0.74, folds + current * 0.18);
        albedo = mix(uColorA * 0.64, uColorB * 0.86, deck);
        albedo = mix(albedo, uColorC * (0.62 + current * 0.24), cloudMask * (0.52 + current * 0.2));
        albedo *= 0.82 + fine * 0.32;
        height = deck * 0.38 + cloudMask * 0.4 + fine * 0.12;
      } else if (uSurface == 5) {
        float veil = smoothstep(0.3, 0.78, broad + fine * 0.16);
        albedo = mix(uColorA * 0.7, uColorB * 0.72, veil);
        albedo = mix(albedo, uColorC * 0.76, cloudMask * 0.38);
        height = veil * 0.24 + cloudMask * 0.18;
      } else {
        float veil = smoothstep(0.32, 0.76, broad);
        albedo = mix(uColorA * 0.7, uColorB * 0.88, veil);
        albedo = mix(albedo, uColorC * 0.92, cloudMask * 0.68);
        albedo *= 0.84 + fine * 0.28;
        height = cloudMask * 0.5 + fine * 0.18;
      }
    }
    vec3 geometricNormal = normalize(vWorldNormal);
    float reliefWeight = uSurface == 0 ? uRelief * 1.35 : (uSurface == 1 ? 0.08 : 0.035);
    vec3 normal = normalize(geometricNormal + vec3(dFdx(height), dFdy(height), 0.0) * reliefWeight);
    float ndl = dot(normal, normalize(uLightDirection));
    float geometricLight = dot(geometricNormal, normalize(uLightDirection));
    float terminator = smoothstep(-0.16, 0.3, geometricLight);
    float diffuse = max(ndl, 0.0);
    float light = 0.035 + terminator * (0.21 + diffuse * 0.92) * uIllumination;
    float rim = pow(1.0 - max(dot(geometricNormal, normalize(vViewDirection)), 0.0), 4.0);
    vec3 color = albedo * light * uLightColor + uColorB * rim * 0.035 + emission;
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const atmosphereVertex = `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-viewPosition.xyz);
    gl_Position = projectionMatrix * viewPosition;
  }
`;

const atmosphereFragment = `
  uniform vec3 uColor;
  uniform float uStrength;
  uniform vec3 uLightDirection;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 3.2);
    float illumination = 0.1 + 0.9 * smoothstep(-0.35, 0.55, dot(normalize(vNormal), normalize(uLightDirection)));
    gl_FragColor = vec4(uColor, fresnel * uStrength * illumination);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function circleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d')!;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.2, 'rgba(255,255,255,.95)');
  gradient.addColorStop(0.48, 'rgba(255,255,255,.35)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

function disposeGroup(group: THREE.Group): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  group.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line) {
      geometries.add(object.geometry);
      const values = Array.isArray(object.material) ? object.material : [object.material];
      values.forEach((material) => materials.add(material));
    }
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => {
    (material.userData.ownedTexture as THREE.Texture | undefined)?.dispose();
    material.dispose();
  });
  group.clear();
}

interface PickTarget {
  inspection: ObjectInspection;
  object: THREE.Object3D;
  index?: number;
}

interface HoverLayout {
  frame: InspectionRect;
  obstacles: InspectionRect[];
  width: number;
  height: number;
}

interface CameraPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
  minDistance: number;
  maxDistance: number;
  far: number;
}

interface SolarApproachState {
  body: string;
  returnPose: CameraPose;
}

class WorldEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(46, 1, 0.1, 500);
  private controls: OrbitControls;
  private content = new THREE.Group();
  private departing: { group: THREE.Group; started: number; isolated: boolean }[] = [];
  private currentView: ViewName = 'earth';
  private currentPlanet: PlanetRow | null = null;
  private currentSolarEpoch = '';
  private currentIssEpoch: string | null = null;
  private currentMoonEpoch: string | null = null;
  private currentGaiaYearOffset = 0;
  private currentGaiaObserver: GaiaObserver = 'sun';
  private currentGalacticFrame = false;
  private gaiaSources: { star: GaiaStar; position: { x: number; y: number; z: number }; color: THREE.Color }[] = [];
  private gaiaSpatialIndex: GaiaSpatialIndex | null = null;
  private gaiaSpatialSelection: GaiaSpatialSelection | null = null;
  private gaiaSpatialUpdateMs = 0;
  private gaiaVisibilityDirty = true;
  private catalogue: Catalogue;
  private cataloguePending = false;
  private callbacks: EngineCallbacks;
  private reducedMotion: boolean;
  private lowPower: boolean;
  private spriteTexture = circleTexture();
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerStart = new THREE.Vector2();
  private pointerClient = new THREE.Vector2();
  private activePointers = new Set<number>();
  private pointerInside = false;
  private pointerDragged = false;
  private multiPointerGesture = false;
  private hoverDirty = false;
  private hoverSuppressed = true;
  private pendingActivation: { x: number; y: number } | null = null;
  private hoverTarget: PickTarget | null = null;
  private hoverLayout: HoverLayout | null = null;
  private hoverLayoutDirty = true;
  private homeCueLayout = '';
  private tooltip: HTMLDivElement;
  private tooltipLabel: HTMLElement;
  private tooltipDetail: HTMLElement;
  private hoverRing: THREE.Mesh;
  private homeCue: HTMLDivElement;
  private homeCueArrow: HTMLSpanElement;
  private homeCueText: HTMLSpanElement;
  private rangeCue: HTMLDivElement;
  private rangeCueText: HTMLSpanElement;
  private boundaryCue: HTMLDivElement;
  private boundaryCueText: HTMLSpanElement;
  private boundaryMeterFill: HTMLElement;
  private boundaryIntent: BoundaryIntentState | null = null;
  private boundaryFired = false;
  private pinchSpan: number | null = null;
  private touchPositions = new Map<number, { x: number; y: number }>();
  private renderFrame = 0;
  private raycastCount = 0;
  private hoverRaycastCount = 0;
  private resizeObserver: ResizeObserver;
  private frameObserver: ResizeObserver;
  private planetDistance = 7.4;
  private systemFitRadius = 25;
  private fitReferenceDistance = 7.8;
  private lastRangeDistance: number | null = null;
  private solarApproachState: SolarApproachState | null = null;
  private systemCameraMemory: { hostname: string; pose: CameraPose } | null = null;
  private transition: { started: number; from: THREE.Vector3; to: THREE.Vector3; targetFrom: THREE.Vector3; targetTo: THREE.Vector3 } | null = null;
  private framingPristine = true;
  private ready = false;
  private frameCount = 0;
  private frameWindowStart = performance.now();
  private lastFrameAt = performance.now();
  private lastDiagnosticAt = 0;
  private playbackEpochMs = 0;
  private solarPlaying = false;
  private solarPlaybackRate = 1;
  private lastSolarReadoutAt = 0;
  private narrativeReceded: boolean | null = null;
  private lastManipulationAt = 0;

  constructor(private container: HTMLDivElement, catalogue: Catalogue, callbacks: EngineCallbacks, reducedMotion: boolean, lowPower: boolean) {
    this.catalogue = catalogue;
    this.callbacks = callbacks;
    this.reducedMotion = reducedMotion;
    this.lowPower = lowPower;
    this.renderer = new THREE.WebGLRenderer({ antialias: !lowPower, alpha: true, powerPreference: lowPower ? 'low-power' : 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowPower ? 1 : 1.75));
    this.renderer.setClearColor(0x080d0e, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    this.renderer.domElement.tabIndex = -1;
    container.appendChild(this.renderer.domElement);
    this.tooltip = document.createElement('div');
    this.tooltip.className = 'scene-object-tooltip';
    this.tooltip.setAttribute('role', 'tooltip');
    this.tooltip.setAttribute('aria-hidden', 'true');
    this.tooltip.hidden = true;
    this.tooltipLabel = document.createElement('strong');
    this.tooltipDetail = document.createElement('span');
    this.tooltip.append(this.tooltipLabel, this.tooltipDetail);
    const overlayParent = container.parentElement ?? container;
    this.setNarrativeReceded(false);
    overlayParent.appendChild(this.tooltip);
    this.homeCue = document.createElement('div');
    this.homeCue.className = 'scene-home-cue';
    this.homeCue.setAttribute('role', 'note');
    this.homeCue.hidden = true;
    this.homeCueArrow = document.createElement('span');
    this.homeCueArrow.className = 'scene-home-arrow';
    this.homeCueArrow.setAttribute('aria-hidden', 'true');
    this.homeCueArrow.textContent = '→';
    this.homeCueText = document.createElement('span');
    this.homeCue.append(this.homeCueArrow, this.homeCueText);
    this.rangeCue = document.createElement('div');
    this.rangeCue.className = 'scene-range-cue';
    this.rangeCue.setAttribute('role', 'note');
    this.rangeCue.setAttribute('aria-label', 'Compressed camera range relative to the whole-place fit, not physical distance');
    this.rangeCue.hidden = true;
    const rangeLabel = document.createElement('small');
    rangeLabel.textContent = 'DISPLAY MOVEMENT · NOT PHYSICAL ALTITUDE';
    this.rangeCueText = document.createElement('span');
    this.rangeCue.append(rangeLabel, this.rangeCueText);
    this.boundaryCue = document.createElement('div');
    this.boundaryCue.className = 'scene-boundary-cue';
    this.boundaryCue.setAttribute('role', 'status');
    this.boundaryCue.hidden = true;
    this.boundaryCueText = document.createElement('span');
    const boundaryMeter = document.createElement('i');
    boundaryMeter.setAttribute('aria-hidden', 'true');
    this.boundaryMeterFill = document.createElement('b');
    boundaryMeter.appendChild(this.boundaryMeterFill);
    this.boundaryCue.append(this.boundaryCueText, boundaryMeter);
    overlayParent.append(this.homeCue, this.rangeCue, this.boundaryCue);
    this.hoverRing = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1, 48),
      new THREE.MeshBasicMaterial({ color: 0xe5c49a, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }),
    );
    this.hoverRing.name = 'object-inspection-ring';
    this.hoverRing.visible = false;
    this.hoverRing.renderOrder = 50;
    this.scene.fog = new THREE.FogExp2(0x080d0e, 0.0065);
    this.scene.add(this.content);
    this.scene.add(this.hoverRing);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !reducedMotion;
    this.controls.dampingFactor = 0.055;
    this.controls.enablePan = false;
    this.controls.minDistance = 4.5;
    this.controls.maxDistance = 80;
    this.controls.rotateSpeed = 0.45;
    this.controls.zoomSpeed = 0.65;
    this.renderer.domElement.addEventListener('pointerdown', this.beginInteraction, { capture: true });
    this.renderer.domElement.addEventListener('wheel', this.beginInteraction, { capture: true, passive: true });
    // Registered after OrbitControls so each gesture is measured against the already-clamped camera.
    this.renderer.domElement.addEventListener('wheel', this.handleBoundaryWheel, { passive: true });
    this.controls.addEventListener('start', this.beginInteraction);
    this.controls.addEventListener('end', () => this.emitCamera());
    // OrbitControls can apply wheel input before the next animation frame.
    this.controls.addEventListener('change', () => {
      if (this.currentView === 'neighbourhood') this.gaiaVisibilityDirty = true;
      if (!this.hoverSuppressed) this.hoverDirty = true;
    });
    this.camera.position.set(0, 0.45, 7.8);
    this.controls.target.set(0, 0, 0);
    this.bindPointer();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.frameObserver = new ResizeObserver(() => {
      this.hoverLayoutDirty = true;
      if (this.currentView === 'earth' || this.currentView === 'solar' || this.currentView === 'system') this.applySafeFrame(this.safeFrame());
    });
    this.resize();
    document.fonts.ready.then(() => {
      // Font arrival changes the real overlay bounds; refit only an untouched cold-start composition.
      if (this.container.isConnected && this.framingPristine && !this.transition) this.fitCurrentView(true);
    }).catch(() => {});
    document.addEventListener('visibilitychange', this.resetFrameClock);
    this.renderer.domElement.addEventListener('webglcontextlost', this.contextLost);
    this.renderer.setAnimationLoop(() => this.animate());
  }

  private resetFrameClock = () => {
    this.lastFrameAt = performance.now();
  };

  private interruptCamera = () => {
    if (!this.transition) return;
    this.transition = null;
    this.controls.enabled = true;
    this.container.dataset.cameraTransitioning = 'false';
  };

  private setNarrativeReceded(receded: boolean): void {
    if (this.narrativeReceded === receded) return;
    this.narrativeReceded = receded;
    const state = receded ? 'active' : 'rest';
    this.container.dataset.manipulation = state;
    const app = this.container.parentElement;
    if (app) app.dataset.sceneManipulation = state;
  }

  private noteManipulation(): void {
    this.lastManipulationAt = performance.now();
    this.setNarrativeReceded(true);
  }

  private beginInteraction = (event?: { type: string }) => {
    this.framingPristine = false;
    this.interruptCamera();
    // A pointer-down may become an inspection tap, not a drag. Wheel input is
    // unambiguous manipulation; single-pointer recession begins after travel.
    if (event?.type === 'wheel' && (this.controls.enableRotate || this.controls.enableZoom)) this.noteManipulation();
    this.pendingActivation = null;
    this.hoverSuppressed = true;
    this.hoverDirty = false;
    this.clearHover();
  };

  private clearControlInertia(): void {
    const livePosition = this.camera.position.clone();
    const liveTarget = this.controls.target.clone();
    const damping = this.controls.enableDamping;
    const autoRotate = this.controls.autoRotate;
    this.controls.enableDamping = false;
    this.controls.autoRotate = false;
    // OrbitControls converts a zero delta to a zero damping factor, so use one frame to clear its private deltas.
    this.controls.update(1 / 60);
    this.controls.enableDamping = damping;
    this.controls.autoRotate = autoRotate;
    this.camera.position.copy(livePosition);
    this.controls.target.copy(liveTarget);
    this.camera.lookAt(liveTarget);
  }

  private moveCamera(destination: THREE.Vector3, target: THREE.Vector3, instant: boolean): void {
    this.controls.enabled = true;
    this.transition = null;
    const livePosition = this.camera.position.clone();
    const liveTarget = this.controls.target.clone();
    this.clearControlInertia();
    if (instant) {
      this.camera.position.copy(destination);
      this.controls.target.copy(target);
      this.controls.update(0);
      this.container.dataset.cameraTransitioning = 'false';
      return;
    }
    this.transition = {
      started: performance.now(),
      from: livePosition,
      to: destination,
      targetFrom: liveTarget,
      targetTo: target,
    };
    this.controls.enabled = false;
    this.container.dataset.cameraTransitioning = 'true';
  }

  /**
   * The declared gesture boundary for the current place: the whole-place fit
   * distance for outward travel, or a fraction of the neighbourhood reference
   * distance for the inward return toward the Sun. Display-space only.
   */
  private boundarySpec(): { direction: BoundaryDirection; boundary: number } | null {
    if (this.currentView === 'earth' || (this.currentView === 'solar' && !this.solarApproachState)) return { direction: 'out', boundary: this.fitReferenceDistance * 1.001 };
    if (this.currentView === 'neighbourhood') return { direction: 'in', boundary: Math.hypot(7, 44) * 0.72 };
    return null;
  }

  private setBoundaryIntent(intent: BoundaryIntentState | null): void {
    this.boundaryIntent = intent;
    this.syncBoundaryCue();
  }

  private accumulateBoundary(direction: BoundaryDirection, units: number): void {
    if (this.boundaryFired) return;
    const now = performance.now();
    const intent = applyBoundaryInput(this.boundaryIntent, direction, units, now);
    this.boundaryIntent = intent;
    if (boundaryReady(intent)) {
      this.boundaryFired = true;
      this.boundaryIntent = null;
      this.container.dataset.boundaryState = 'ready';
      this.boundaryCue.hidden = true;
      this.callbacks.onBoundaryTravel(direction);
      return;
    }
    this.syncBoundaryCue();
  }

  private advanceBoundaryDecay(): void {
    if (!this.boundaryIntent) return;
    const next = decayBoundaryIntent(this.boundaryIntent, performance.now());
    if (next && next.units === this.boundaryIntent.units && next.lastAt === this.boundaryIntent.lastAt) return;
    this.boundaryIntent = next;
    this.syncBoundaryCue();
  }

  private syncBoundaryCue(): void {
    const intent = this.boundaryIntent;
    const spec = this.boundarySpec();
    if (!intent || !spec || intent.direction !== spec.direction) {
      this.boundaryCue.hidden = true;
      this.container.dataset.boundaryState = 'idle';
      delete this.container.dataset.boundaryDirection;
      delete this.container.dataset.boundaryScore;
      return;
    }
    const score = boundaryScore(intent);
    this.container.dataset.boundaryState = 'gathering';
    this.container.dataset.boundaryDirection = intent.direction;
    this.container.dataset.boundaryScore = score.toFixed(3);
    if (score <= 0.02) {
      this.boundaryCue.hidden = true;
      return;
    }
    this.boundaryCueText.textContent = this.currentView === 'earth'
      ? 'Whole Earth framed · keep zooming out to travel to the Solar System'
      : this.currentView === 'solar'
        ? 'Whole system framed · keep zooming out to travel to the nearby suns'
        : 'Keep zooming toward the Sun to return to the Solar System';
    this.boundaryMeterFill.style.transform = `scaleX(${score.toFixed(3)})`;
    this.boundaryCue.hidden = false;
  }

  private handleBoundaryWheel = (event: WheelEvent): void => {
    const spec = this.boundarySpec();
    if (!spec || !this.controls.enabled || this.transition) {
      if (this.boundaryIntent) this.setBoundaryIntent(null);
      return;
    }
    const pushing = spec.direction === 'out' ? event.deltaY > 0 : event.deltaY < 0;
    if (!pushing) {
      // An explicit retreat cancels a gathered crossing immediately.
      if (this.boundaryIntent) this.setBoundaryIntent(null);
      return;
    }
    const distance = this.camera.position.distanceTo(this.controls.target);
    const pastBoundary = spec.direction === 'out' ? distance >= spec.boundary : distance <= spec.boundary;
    if (!pastBoundary) return;
    this.accumulateBoundary(spec.direction, 1);
  };

  private trackPinchBoundary(): void {
    if (this.touchPositions.size !== 2) {
      this.pinchSpan = null;
      return;
    }
    const [first, second] = [...this.touchPositions.values()];
    const span = Math.hypot(first.x - second.x, first.y - second.y);
    const previous = this.pinchSpan;
    this.pinchSpan = span;
    if (previous === null) return;
    const spec = this.boundarySpec();
    if (!spec || !this.controls.enabled || this.transition) return;
    const delta = span - previous;
    if (Math.abs(delta) < 0.5) return;
    // OrbitControls pinch: spreading the fingers dollies IN (radius shrinks),
    // closing them dollies OUT — the same mapping as a map app.
    const pushing = spec.direction === 'out' ? delta < 0 : delta > 0;
    if (!pushing) {
      if (this.boundaryIntent) this.setBoundaryIntent(null);
      return;
    }
    const distance = this.camera.position.distanceTo(this.controls.target);
    const pastBoundary = spec.direction === 'out' ? distance >= spec.boundary : distance <= spec.boundary;
    if (!pastBoundary) return;
    this.accumulateBoundary(spec.direction, Math.abs(delta) / 48);
  }

  private safeFrame(): FrameRect {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    const compact = width <= 640;
    const margin = compact ? 16 : 28;
    const containerBounds = this.container.getBoundingClientRect();
    const box = (selector: string, untransformed = false): DOMRect | null => {
      const element = this.container.parentElement?.querySelector(selector);
      if (!(element instanceof HTMLElement)) return null;
      const parent = this.container.parentElement;
      if (untransformed && parent && element.offsetParent === parent) {
        // Entrance scale must not alter projection memory; use the narrative's stable layout box.
        const parentBounds = parent.getBoundingClientRect();
        return new DOMRect(parentBounds.left + element.offsetLeft - containerBounds.left, parentBounds.top + element.offsetTop - containerBounds.top, element.offsetWidth, element.offsetHeight);
      }
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      return new DOMRect(rect.left - containerBounds.left, rect.top - containerBounds.top, rect.width, rect.height);
    };
    const header = box('.app-header');
    const narrative = box(this.currentView === 'system' ? '.world-intro' : `.${this.currentView}-copy`, true);
    let left = margin;
    let right = width - margin;
    let top = Math.max(margin, (header?.bottom ?? 0) + 12);
    let bottom = height - margin;
    if (!compact && narrative) left = Math.max(left, narrative.right + 24);

    const bottomSelectors = this.currentView === 'earth'
      ? ['.earth-credit', '.scene-context']
      : this.currentView === 'solar'
        ? ['.solar-time', '.solar-worlds', '.scene-context', '.scene-return']
        : ['.system-actions', '.sibling-rail'];
    for (const selector of bottomSelectors) {
      const rect = box(selector);
      if (rect) bottom = Math.min(bottom, rect.top - 12);
    }
    // Compact layouts reserve a real stage below the narrative; never fall back to rendering behind it.
    if (compact && narrative) top = Math.max(top, narrative.bottom + 12);
    if (this.currentView === 'system') {
      const fingerprint = box('.system-fingerprint');
      if (fingerprint && fingerprint.top < bottom && fingerprint.bottom > top) {
        const gap = compact ? 8 : 24;
        const rightCapacity = Math.min(fingerprint.left - gap - left, bottom - top);
        const belowCapacity = Math.min(right - left, bottom - fingerprint.bottom - gap);
        // Choose the larger honest rectangle: beside the fingerprint on wide screens, below it on tall ones.
        if (belowCapacity > rightCapacity) top = Math.max(top, fingerprint.bottom + gap);
        else right = Math.min(right, fingerprint.left - gap);
      }
    }
    return { left, top, right, bottom };
  }

  private syncFrameObservers(): void {
    this.frameObserver.disconnect();
    const selectors = ['.app-header', '.earth-copy', '.solar-copy', '.world-intro', '.earth-credit', '.scene-context', '.solar-time', '.solar-worlds', '.system-actions', '.sibling-rail', '.system-fingerprint'];
    this.container.parentElement?.querySelectorAll(selectors.join(',')).forEach((element) => {
      if (element instanceof HTMLElement) this.frameObserver.observe(element);
    });
  }

  private applySafeFrame(frame: FrameRect): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    const offset = perspectiveViewOffset(frame, width, height);
    this.camera.setViewOffset(offset.fullWidth, offset.fullHeight, offset.x, offset.y, offset.width, offset.height);
    this.container.dataset.safeFrame = [frame.left, frame.top, frame.right, frame.bottom].join(',');
  }

  private capturePose(): CameraPose {
    // Spatial memory starts at the visible pose, with no hidden orbit delta left to contaminate the return.
    this.clearControlInertia();
    return {
      position: this.camera.position.clone(),
      target: this.controls.target.clone(),
      minDistance: this.controls.minDistance,
      maxDistance: this.controls.maxDistance,
      far: this.camera.far,
    };
  }

  private currentFitRadius(): number | null {
    if (this.currentView === 'earth') return 2.2;
    if (this.currentView === 'solar') return Math.max(...solarDisplayBodies(this.currentSolarEpoch).map((body) => body.displayRadius)) + 1.2;
    if (this.currentView === 'system' && this.currentPlanet) return this.systemFitRadius;
    return null;
  }

  private updateFitReference(frame: FrameRect): number {
    const radius = this.currentFitRadius();
    if (radius === null) throw new Error('The current view has no whole-place fit.');
    const distance = fitPerspectiveDistance(radius, frame, this.container.clientWidth, this.container.clientHeight, this.camera.fov, this.currentView === 'earth' ? 0.82 : 0.88);
    this.fitReferenceDistance = distance;
    this.container.dataset.fitRadius = String(radius);
    this.container.dataset.fitDistance = String(distance);
    return distance;
  }

  fitCurrentView(instant = this.reducedMotion): void {
    if (this.currentView !== 'earth' && this.currentView !== 'solar' && this.currentView !== 'system') return;
    if (this.currentView === 'system' && !this.currentPlanet) return;
    this.framingPristine = true;
    const frame = this.safeFrame();
    this.applySafeFrame(frame);
    const distance = this.updateFitReference(frame);
    const direction = new THREE.Vector3(0, this.currentView === 'earth' ? 0.06 : 0.62, 1).normalize();
    const destination = direction.multiplyScalar(distance);
    this.controls.minDistance = this.currentView === 'earth' ? 3.1 : this.currentView === 'solar' ? 8 : 5;
    this.controls.maxDistance = Math.max(42, distance * 2.4);
    this.camera.far = Math.max(500, distance * 3.5);
    this.camera.updateProjectionMatrix();
    this.lastRangeDistance = null;
    this.moveCamera(destination, new THREE.Vector3(0, 0, 0), instant);
  }

  private syncSolarEarthLocator(): void {
    const marker = this.content.getObjectByName('solar-earth-marker');
    const visible = this.solarApproachState?.body !== 'Earth';
    if (marker) marker.visible = visible;
    this.container.dataset.solarEarthLocator = visible ? 'visible' : 'hidden-close-study';
  }

  setSolarApproach(body: string | null): void {
    if (this.currentView !== 'solar') return;
    if (!body) {
      const approach = this.solarApproachState;
      if (!approach) return;
      this.solarApproachState = null;
      this.syncSolarEarthLocator();
      delete this.container.dataset.solarApproachBody;
      const frame = this.safeFrame();
      this.applySafeFrame(frame);
      this.updateFitReference(frame);
      this.controls.minDistance = approach.returnPose.minDistance;
      this.controls.maxDistance = approach.returnPose.maxDistance;
      this.camera.far = approach.returnPose.far;
      this.camera.updateProjectionMatrix();
      this.lastRangeDistance = null;
      this.clearHover();
      this.moveCamera(approach.returnPose.position, approach.returnPose.target, this.reducedMotion);
      return;
    }
    if (body === 'Sun' || this.solarApproachState?.body === body) return;
    const mesh = this.content.getObjectByName(`solar-${body.toLowerCase()}`);
    if (!(mesh instanceof THREE.Mesh)) return;
    this.stopSolarPlayback(true);
    this.framingPristine = false;
    const returnPose = this.solarApproachState?.returnPose ?? this.capturePose();
    this.solarApproachState = { body, returnPose };
    this.syncSolarEarthLocator();
    this.container.dataset.solarApproachBody = body;
    this.clearHover();
    this.content.updateMatrixWorld(true);
    const target = mesh.getWorldPosition(new THREE.Vector3());
    mesh.geometry.computeBoundingSphere();
    const radius = (mesh.geometry.boundingSphere?.radius ?? 0.4) * mesh.getWorldScale(new THREE.Vector3()).length() / Math.sqrt(3);
    const frame = this.safeFrame();
    this.applySafeFrame(frame);
    this.updateFitReference(frame);
    const approachDistance = fitPerspectiveDistance(radius, frame, this.container.clientWidth, this.container.clientHeight, this.camera.fov, 0.28);
    const viewDirection = this.camera.position.clone().sub(this.controls.target);
    if (viewDirection.lengthSq() < 1e-9) viewDirection.set(0, 0.4, 1);
    const destination = target.clone().add(viewDirection.normalize().multiplyScalar(approachDistance));
    this.controls.minDistance = Math.max(0.25, radius * 1.6);
    this.controls.maxDistance = Math.max(returnPose.maxDistance, approachDistance * 2.4);
    this.camera.far = Math.max(500, approachDistance * 4, target.length() + approachDistance * 2);
    this.camera.updateProjectionMatrix();
    this.lastRangeDistance = null;
    this.moveCamera(destination, target, this.reducedMotion);
  }

  private contextLost = (event: Event) => {
    event.preventDefault();
    this.callbacks.onFailure();
  };

  private bindPointer(): void {
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', (event) => {
      this.pointerInside = true;
      this.pointerClient.set(event.clientX, event.clientY);
      if (event.pointerType === 'touch') this.touchPositions.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.activePointers.size === 0) {
        this.pointerStart.set(event.clientX, event.clientY);
        this.pointerDragged = false;
        this.multiPointerGesture = false;
      }
      this.activePointers.add(event.pointerId);
      if (this.activePointers.size > 1) {
        this.multiPointerGesture = true;
        if (this.controls.enableZoom) this.noteManipulation();
      }
    });
    canvas.addEventListener('pointermove', (event) => {
      this.pointerClient.set(event.clientX, event.clientY);
      if (this.touchPositions.has(event.pointerId)) {
        this.touchPositions.set(event.pointerId, { x: event.clientX, y: event.clientY });
        this.trackPinchBoundary();
      }
      if (this.activePointers.has(event.pointerId)) {
        const dragged = this.pointerStart.distanceTo(this.pointerClient) > 6;
        if (dragged) this.pointerDragged = true;
        if ((dragged && this.controls.enableRotate) || (this.activePointers.size > 1 && this.controls.enableZoom)) this.noteManipulation();
        else if (this.narrativeReceded) this.lastManipulationAt = performance.now();
      }
      if (this.activePointers.size > 0 || event.pointerType === 'touch') return;
      this.pointerInside = true;
      this.hoverSuppressed = false;
      this.container.dataset.hoverSuppressed = 'false';
      this.hoverDirty = true;
    });
    canvas.addEventListener('pointerup', (event) => {
      this.pointerClient.set(event.clientX, event.clientY);
      const activate = this.activePointers.size === 1 && this.activePointers.has(event.pointerId) && !this.pointerDragged && !this.multiPointerGesture;
      this.activePointers.delete(event.pointerId);
      this.touchPositions.delete(event.pointerId);
      if (this.narrativeReceded) this.lastManipulationAt = performance.now();
      if (this.touchPositions.size < 2) this.pinchSpan = null;
      this.pendingActivation = activate ? { x: event.clientX, y: event.clientY } : null;
      this.hoverSuppressed = true;
      this.container.dataset.hoverSuppressed = 'true';
      this.clearHover();
    });
    canvas.addEventListener('pointercancel', (event) => {
      this.activePointers.delete(event.pointerId);
      this.touchPositions.delete(event.pointerId);
      if (this.narrativeReceded) this.lastManipulationAt = performance.now();
      if (this.touchPositions.size < 2) this.pinchSpan = null;
      this.pendingActivation = null;
      this.hoverSuppressed = true;
      this.container.dataset.hoverSuppressed = 'true';
      this.clearHover();
    });
    canvas.addEventListener('pointerleave', () => {
      if (this.activePointers.size > 0) return;
      this.pointerInside = false;
      this.hoverDirty = false;
      this.clearHover();
    });
  }

  private pickTarget(clientX: number, clientY: number, hover: boolean): PickTarget | null {
    const bounds = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((clientX - bounds.left) / bounds.width) * 2 - 1, -((clientY - bounds.top) / bounds.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.raycaster.params.Points.threshold = this.currentView === 'atlas' ? 0.55 : this.currentView === 'neighbourhood' ? 0.45 : 0.2;
    this.content.updateMatrixWorld(true);
    const intersections = this.raycaster.intersectObjects(this.content.children, true);
    this.raycastCount += 1;
    if (hover) this.hoverRaycastCount += 1;
    this.container.dataset.raycastCount = String(this.raycastCount);
    this.container.dataset.hoverRaycastCount = String(this.hoverRaycastCount);
    this.container.dataset.lastRaycastFrame = String(this.renderFrame);
    const hostTargets: PointInspectionCandidate<PickTarget>[] = [];
    const gaiaTargets: PointInspectionCandidate<PickTarget>[] = [];
    for (const intersection of intersections) {
      if (intersection.object instanceof THREE.Points && intersection.index !== undefined && (this.currentView === 'atlas' || this.currentView === 'neighbourhood')) {
        const candidate = {
          distanceToRay: intersection.distanceToRay ?? Number.POSITIVE_INFINITY,
          cameraDistance: intersection.distance,
        };
        const names = intersection.object.userData.systems as string[] | undefined;
        const host = names?.[intersection.index];
        const siblings = host ? this.catalogue.systems.get(host) : undefined;
        const hostPlanet = siblings?.[0];
        if (hostPlanet) {
          hostTargets.push({ ...candidate, target: { object: intersection.object, index: intersection.index, inspection: hostInspection(hostPlanet, siblings.length) } });
          continue;
        }
        const stars = intersection.object.userData.gaiaStars as GaiaStar[] | undefined;
        const star = this.currentView === 'neighbourhood' ? stars?.[intersection.index] : undefined;
        if (star) {
          const tier = intersection.object.name === 'gaia-dr3-neighbourhood-reduced' ? 'reduced' : 'full';
          gaiaTargets.push({ ...candidate, target: { object: intersection.object, index: intersection.index, inspection: gaiaInspection(star, tier, this.currentGaiaObserver) } });
        }
      }
      const solar = intersection.object.userData.solarBody as { name: string; heliocentricAu: number | null } | undefined;
      if (solar) return { object: intersection.object, inspection: solarInspection(solar.name, solar.heliocentricAu) };
      const name = intersection.object.userData.planetName as string | undefined;
      if (name) {
        const planet = this.catalogue.byName.get(name);
        if (planet) return { object: intersection.object, inspection: planetInspection(planet) };
      }
    }
    // A real NASA host retains priority over underlying Gaia points; within either point layer the pointer wins over depth order.
    return nearestPointInspection(hostTargets) ?? nearestPointInspection(gaiaTargets);
  }

  private processPointer(): void {
    this.container.dataset.hoverSuppressed = String(this.hoverSuppressed || this.activePointers.size > 0);
    if (this.pendingActivation) {
      const activation = this.pendingActivation;
      this.pendingActivation = null;
      const target = this.pickTarget(activation.x, activation.y, false);
      this.clearHover();
      if (target?.inspection.planet) this.callbacks.onSelect(target.inspection.planet);
      else if (target?.inspection.gaiaStar) this.callbacks.onGaiaSelect(target.inspection.gaiaStar);
      else if (target?.inspection.kind === 'solar' && target.inspection.actionable && this.currentView === 'solar') this.callbacks.onSolarApproach(target.inspection.label);
      return;
    }
    if (!this.hoverDirty || this.hoverSuppressed || !this.pointerInside || this.activePointers.size > 0) return;
    this.hoverDirty = false;
    const target = this.pickTarget(this.pointerClient.x, this.pointerClient.y, true);
    if (target) this.showHover(target);
    else this.clearHover();
  }

  private clearHover(): void {
    this.hoverTarget = null;
    this.hoverLayout = null;
    this.hoverRing.visible = false;
    this.tooltip.hidden = true;
    this.renderer.domElement.style.cursor = '';
    for (const key of ['hoverKey', 'hoverKind', 'hoverSourceId', 'hoverTier', 'hoverActionable']) delete this.container.dataset[key];
  }

  private showHover(target: PickTarget): void {
    if (this.hoverTarget?.inspection.key !== target.inspection.key || this.hoverTarget.inspection.detail !== target.inspection.detail) {
      this.tooltipLabel.textContent = target.inspection.label;
      this.tooltipDetail.textContent = target.inspection.detail;
      this.hoverLayoutDirty = true;
    }
    this.hoverTarget = target;
    this.container.dataset.hoverKey = target.inspection.key;
    this.container.dataset.hoverKind = target.inspection.kind;
    this.container.dataset.hoverActionable = String(target.inspection.actionable);
    if (target.inspection.sourceId) this.container.dataset.hoverSourceId = target.inspection.sourceId;
    else delete this.container.dataset.hoverSourceId;
    if (target.inspection.tier) this.container.dataset.hoverTier = target.inspection.tier;
    else delete this.container.dataset.hoverTier;
    this.tooltip.dataset.inspectionKind = target.inspection.kind;
    this.tooltip.hidden = false;
    this.hoverRing.visible = true;
    this.renderer.domElement.style.cursor = target.inspection.actionable ? 'pointer' : 'crosshair';
  }

  private targetPosition(target: PickTarget): THREE.Vector3 {
    if (target.object instanceof THREE.Points && target.index !== undefined) {
      const position = target.object.geometry.getAttribute('position');
      return new THREE.Vector3(position.getX(target.index), position.getY(target.index), position.getZ(target.index)).applyMatrix4(target.object.matrixWorld);
    }
    return target.object.getWorldPosition(new THREE.Vector3());
  }

  private inspectionFrame(): InspectionRect {
    if (this.currentView === 'earth' || this.currentView === 'solar' || this.currentView === 'system') return this.safeFrame();
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    const compact = width <= 640;
    const margin = compact ? 12 : 28;
    const containerBounds = this.container.getBoundingClientRect();
    const box = (selector: string): DOMRect | null => {
      const element = this.container.parentElement?.querySelector(selector);
      if (!(element instanceof HTMLElement)) return null;
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      return new DOMRect(rect.left - containerBounds.left, rect.top - containerBounds.top, rect.width, rect.height);
    };
    const narrative = box(this.currentView === 'neighbourhood' ? '.neighbourhood-copy' : '.atlas-intro');
    const header = box('.app-header');
    let left = margin;
    let top = Math.max(margin, (header?.bottom ?? 0) + 12);
    const right = width - margin;
    let bottom = height - margin;
    if (narrative) {
      if (compact) top = Math.max(top, narrative.bottom + 12);
      else left = Math.max(left, narrative.right + 24);
    }
    const bottomSelectors = this.currentView === 'neighbourhood' ? ['.gaia-time', '.scene-context', '.expedition-disclosure'] : ['.atlas-hint'];
    for (const selector of bottomSelectors) {
      const rect = box(selector);
      if (rect) bottom = Math.min(bottom, rect.top - 12);
    }
    return { left, top, right, bottom };
  }

  private inspectionObstacles(includeHome = false): InspectionRect[] {
    const containerBounds = this.container.getBoundingClientRect();
    const selectors = ['.app-header', '.expedition-copy', '.world-intro', '.atlas-intro', '.search-dock', '.atlas-hint', '.earth-credit', '.scene-context', '.expedition-disclosure', '.solar-time', '.solar-worlds', '.system-actions', '.sibling-rail', '.system-fingerprint', '.gaia-time', '.gaia-inspector', '.scene-fit', '.scene-return', '.scene-range-cue'];
    // The home cue must avoid controls, not itself; only another object's tooltip treats it as an obstacle.
    if (includeHome) selectors.push('.scene-home-cue');
    const obstacles: InspectionRect[] = [];
    this.container.parentElement?.querySelectorAll(selectors.join(',')).forEach((element) => {
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      obstacles.push({ left: rect.left - containerBounds.left, top: rect.top - containerBounds.top, right: rect.right - containerBounds.left, bottom: rect.bottom - containerBounds.top });
    });
    return obstacles;
  }

  private updateHoverPresentation(): void {
    const target = this.hoverTarget;
    if (!target) return;
    const position = this.targetPosition(target);
    const projected = position.clone().project(this.camera);
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    const x = (projected.x + 1) * width / 2;
    const y = (1 - projected.y) * height / 2;
    if (projected.z < -1 || projected.z > 1 || x < 0 || x > width || y < 0 || y > height) {
      this.hoverRing.visible = false;
      this.tooltip.hidden = true;
      return;
    }
    const distance = Math.max(0.001, this.camera.position.distanceTo(position));
    let objectRadius = 0;
    if (target.object instanceof THREE.Mesh) {
      target.object.geometry.computeBoundingSphere();
      objectRadius = (target.object.geometry.boundingSphere?.radius ?? 0) * target.object.getWorldScale(new THREE.Vector3()).length() / Math.sqrt(3);
    }
    const worldPerPixel = 2 * distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / height;
    const ringPixels = Math.max(18, objectRadius / worldPerPixel + 8);
    this.hoverRing.position.copy(position);
    this.hoverRing.quaternion.copy(this.camera.quaternion);
    this.hoverRing.scale.setScalar(ringPixels * worldPerPixel);
    this.hoverRing.visible = true;
    if (this.hoverLayoutDirty || !this.hoverLayout) {
      const tooltipBounds = this.tooltip.getBoundingClientRect();
      this.hoverLayout = { frame: this.inspectionFrame(), obstacles: this.inspectionObstacles(true), width: tooltipBounds.width, height: tooltipBounds.height };
      this.hoverLayoutDirty = false;
    }
    const placement = placeInspectionTooltip({ x, y }, this.hoverLayout, this.hoverLayout.frame, this.hoverLayout.obstacles);
    this.tooltip.style.transform = `translate3d(${placement.left}px, ${placement.top}px, 0)`;
    this.tooltip.dataset.alignment = placement.alignment;
    this.tooltip.hidden = false;
  }

  private buildEarth(): void {
    const centerX = 0;
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
    const texture = new THREE.TextureLoader().load(
      `${import.meta.env.BASE_URL}textures/earth-blue-marble.jpg`,
      () => { material.needsUpdate = true; },
      undefined,
      () => { material.map = null; material.color.set(0x416d78); material.needsUpdate = true; },
    );
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    material.map = texture;
    material.userData.ownedTexture = texture;
    const globe = new THREE.Mesh(new THREE.SphereGeometry(2, this.lowPower ? 64 : 96, this.lowPower ? 48 : 64), material);
    globe.name = 'earth-globe';
    globe.position.x = centerX;
    globe.rotation.y = -Math.PI / 2;
    this.content.add(globe);
    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(2.055, this.lowPower ? 48 : 80, this.lowPower ? 32 : 56),
      new THREE.ShaderMaterial({
        vertexShader: atmosphereVertex,
        fragmentShader: atmosphereFragment,
        uniforms: {
          uColor: { value: new THREE.Color(0x76b7d0) },
          uStrength: { value: 0.34 },
          uLightDirection: { value: new THREE.Vector3(-0.7, 0.38, 0.85).normalize() },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    atmosphere.name = 'earth-atmosphere';
    atmosphere.position.x = centerX;
    this.content.add(atmosphere);
    this.content.add(new THREE.AmbientLight(0x9db5b4, 0.28));
    const sunlight = new THREE.DirectionalLight(0xfff1da, 3.2);
    sunlight.position.set(-4, 2.5, 5);
    this.content.add(sunlight);
    if (this.currentIssEpoch) this.buildIss();
    if (this.currentMoonEpoch) this.buildMoon();
    this.updateEarthDisplayScale();
  }

  private updateEarthDisplayScale(): void {
    // Fit each expedition with one common Earth/orbit scale; never move the camera to fake a direction.
    const mobile = this.container.clientWidth < 700;
    const scale = this.currentMoonEpoch ? (mobile ? 0.48 : 0.82) : mobile && this.currentIssEpoch ? 0.74 : 1;
    for (const name of ['earth-globe', 'earth-atmosphere', 'iss-expedition', 'moon-expedition']) {
      this.content.getObjectByName(name)?.scale.setScalar(scale);
    }
  }

  private buildIss(): void {
    if (!this.currentIssEpoch || this.content.getObjectByName('iss-expedition')) return;
    const group = new THREE.Group();
    group.name = 'iss-expedition';
    group.position.x = 0;
    const trace = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xc3b18e, transparent: true, opacity: 0.34, depthWrite: false }),
    );
    trace.name = 'iss-derived-trace';
    group.add(trace);
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), new THREE.MeshBasicMaterial({ color: 0xf4d7a1 }));
    marker.name = 'iss-derived-marker';
    group.add(marker);
    const markerRing = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.012, 8, 40), new THREE.MeshBasicMaterial({ color: 0xdac39e, transparent: true, opacity: 0.8, depthWrite: false }));
    markerRing.name = 'iss-derived-marker-ring';
    group.add(markerRing);
    this.content.add(group);
    this.updateIssGroup(group);
  }

  private updateIssGroup(group: THREE.Group): void {
    if (!this.currentIssEpoch) return;
    const state = issStateAt(this.currentIssEpoch);
    const position = new THREE.Vector3(state.displayPosition.x, state.displayPosition.y, state.displayPosition.z);
    this.content.getObjectByName('iss-derived-marker')?.position.copy(position);
    this.content.getObjectByName('iss-derived-marker-ring')?.position.copy(position);
    const trace = this.content.getObjectByName('iss-derived-trace');
    if (trace instanceof THREE.Line) trace.geometry.setFromPoints(issTraceAt(this.currentIssEpoch).map((point) => new THREE.Vector3(point.x, point.y, point.z)));
    group.userData.temeKm = state.temeKm;
    this.container.dataset.issTemeKm = state.temeKm.join(',');
  }

  setIssEpoch(epoch: string | null): void {
    this.currentIssEpoch = epoch;
    if (epoch) this.container.dataset.issEpoch = epoch;
    else {
      delete this.container.dataset.issEpoch;
      delete this.container.dataset.issTemeKm;
    }
    if (this.currentView !== 'earth') return;
    const group = this.content.getObjectByName('iss-expedition');
    if (!epoch) {
      if (group instanceof THREE.Group) {
        this.content.remove(group);
        disposeGroup(group);
      }
      this.updateEarthDisplayScale();
      return;
    }
    if (group instanceof THREE.Group) this.updateIssGroup(group);
    else this.buildIss();
    this.updateEarthDisplayScale();
  }

  private buildMoon(): void {
    if (!this.currentMoonEpoch || this.content.getObjectByName('moon-expedition')) return;
    const group = new THREE.Group();
    group.name = 'moon-expedition';
    group.position.x = 0;
    const trace = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xb9b8ae, transparent: true, opacity: 0.38, depthWrite: false }),
    );
    trace.name = 'moon-derived-trace';
    group.add(trace);
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.24, 28, 20), new THREE.MeshStandardMaterial({ color: 0xd9d4c7, roughness: 1, metalness: 0 }));
    marker.name = 'moon-derived-marker';
    group.add(marker);
    const markerRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.012, 8, 48), new THREE.MeshBasicMaterial({ color: 0xc7c4b8, transparent: true, opacity: 0.72, depthWrite: false }));
    markerRing.name = 'moon-derived-marker-ring';
    group.add(markerRing);
    this.content.add(group);
    this.updateMoonGroup(group);
  }

  private updateMoonGroup(group: THREE.Group): void {
    if (!this.currentMoonEpoch) return;
    const state = moonStateAt(this.currentMoonEpoch);
    const position = new THREE.Vector3(state.displayPosition.x, state.displayPosition.y, state.displayPosition.z);
    this.content.getObjectByName('moon-derived-marker')?.position.copy(position);
    this.content.getObjectByName('moon-derived-marker-ring')?.position.copy(position);
    const trace = this.content.getObjectByName('moon-derived-trace');
    if (trace instanceof THREE.Line) trace.geometry.setFromPoints(moonTraceAt(this.currentMoonEpoch).map((point) => new THREE.Vector3(point.x, point.y, point.z)));
    group.userData.eqjAu = state.eqjAu;
    group.userData.eclipticAu = state.eclipticAu;
    this.container.dataset.moonEqjAu = state.eqjAu.join(',');
    this.container.dataset.moonEclAu = state.eclipticAu.join(',');
  }

  setMoonEpoch(epoch: string | null): void {
    this.currentMoonEpoch = epoch;
    if (epoch) this.container.dataset.moonEpoch = epoch;
    else {
      delete this.container.dataset.moonEpoch;
      delete this.container.dataset.moonEqjAu;
      delete this.container.dataset.moonEclAu;
    }
    if (this.currentView !== 'earth') return;
    const group = this.content.getObjectByName('moon-expedition');
    if (!epoch) {
      if (group instanceof THREE.Group) {
        this.content.remove(group);
        disposeGroup(group);
      }
      this.updateEarthDisplayScale();
      return;
    }
    if (group instanceof THREE.Group) this.updateMoonGroup(group);
    else this.buildMoon();
    this.updateEarthDisplayScale();
  }

  private buildSolar(): void {
    const sun = new THREE.Mesh(new THREE.SphereGeometry(1.05, 48, 32), new THREE.MeshBasicMaterial({ color: 0xe7c28d }));
    sun.name = 'solar-sun';
    sun.userData.solarBody = { name: 'Sun', heliocentricAu: null };
    this.content.add(sun);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.spriteTexture, color: 0xe7c28d, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(8);
    this.content.add(glow);
    this.content.add(new THREE.AmbientLight(0x91a49c, 0.3));
    this.content.add(new THREE.PointLight(0xffe0ae, 240, 120, 1.4));
    for (const body of solarDisplayBodies(this.currentSolarEpoch)) {
      const ring = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(new THREE.EllipseCurve(0, 0, body.displayRadius, body.displayRadius, 0, Math.PI * 2).getPoints(180).map((point) => new THREE.Vector3(point.x, 0, point.y))),
        new THREE.LineBasicMaterial({ color: body.name === 'Earth' ? 0xc3b18e : 0x75847c, transparent: true, opacity: body.name === 'Earth' ? 0.2 : 0.075 }),
      );
      ring.name = `solar-ring-${body.name.toLowerCase()}`;
      ring.userData.displayRadius = body.displayRadius;
      this.content.add(ring);
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(body.radius, this.lowPower ? 20 : 32, this.lowPower ? 14 : 22),
        new THREE.MeshStandardMaterial({ color: body.color, roughness: 0.88, metalness: 0.01 }),
      );
      mesh.name = `solar-${body.name.toLowerCase()}`;
      mesh.position.set(body.position.x, body.position.y, body.position.z);
      mesh.userData.solarBody = { name: body.name, heliocentricAu: body.heliocentricAu };
      this.content.add(mesh);
      if (body.name === 'Earth') {
        const marker = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.018, 8, 64), new THREE.MeshBasicMaterial({ color: 0xdac39e, transparent: true, opacity: 0.85 }));
        marker.name = 'solar-earth-marker';
        marker.position.copy(mesh.position);
        marker.rotation.x = Math.PI / 2;
        this.content.add(marker);
      }
    }
    this.syncSolarEarthLocator();
  }

  setSolarEpoch(epoch: string): void {
    if (epoch === this.currentSolarEpoch) {
      this.applySolarEpoch(epoch);
      return;
    }
    // A manual/external epoch is authoritative and cancels playback without recommitting the old instant.
    this.stopSolarPlayback(false);
    this.playbackEpochMs = solarEpochMs(epoch);
    this.applySolarEpoch(epoch);
  }

  private applySolarEpoch(epoch: string): void {
    this.currentSolarEpoch = epoch;
    this.container.dataset.solarEpoch = epoch;
    if (this.currentView !== 'solar') return;
    const bodies = solarDisplayBodies(epoch);
    this.container.dataset.solarBodyPositions = JSON.stringify(Object.fromEntries(bodies.map((body) => [body.name, [body.position.x, body.position.y, body.position.z]])));
    for (const body of bodies) {
      const mesh = this.content.getObjectByName(`solar-${body.name.toLowerCase()}`);
      const followsApproach = this.solarApproachState?.body === body.name && mesh instanceof THREE.Mesh;
      const previousPosition = followsApproach ? mesh.position.clone() : null;
      mesh?.position.set(body.position.x, body.position.y, body.position.z);
      if (previousPosition && mesh) {
        const delta = mesh.position.clone().sub(previousPosition);
        this.camera.position.add(delta);
        this.controls.target.add(delta);
        if (this.transition) {
          this.transition.from.add(delta);
          this.transition.to.add(delta);
          this.transition.targetFrom.add(delta);
          this.transition.targetTo.add(delta);
        }
      }
      if (mesh?.userData.solarBody) mesh.userData.solarBody.heliocentricAu = body.heliocentricAu;
      const ring = this.content.getObjectByName(`solar-ring-${body.name.toLowerCase()}`);
      if (ring) ring.scale.setScalar(body.displayRadius / (ring.userData.displayRadius as number));
      if (body.name === 'Earth') this.content.getObjectByName('solar-earth-marker')?.position.set(body.position.x, body.position.y, body.position.z);
    }
    if (this.solarPlaying && !this.hoverSuppressed) this.hoverDirty = true;
  }

  setSolarPlaying(playing: boolean, rate: number): void {
    this.solarPlaybackRate = rate;
    this.container.dataset.solarPlaybackRate = String(rate);
    const requested = playing && this.currentView === 'solar' && !this.reducedMotion;
    if (requested === this.solarPlaying) return;
    if (requested) {
      this.playbackEpochMs = solarEpochMs(this.currentSolarEpoch);
      this.lastFrameAt = performance.now();
      this.lastSolarReadoutAt = 0;
      this.solarPlaying = true;
      this.container.dataset.solarPlaying = 'true';
    } else {
      this.stopSolarPlayback(true);
    }
  }

  private stopSolarPlayback(commit: boolean): void {
    if (!this.solarPlaying) {
      this.container.dataset.solarPlaying = 'false';
      return;
    }
    this.solarPlaying = false;
    this.container.dataset.solarPlaying = 'false';
    if (!commit) return;
    const epoch = solarEpochAtMs(this.playbackEpochMs);
    this.applySolarEpoch(epoch);
    this.callbacks.onSolarPlaybackFrame(epoch);
    this.callbacks.onSolarPlaybackReadout(epoch);
    this.callbacks.onSolarPlaybackCommit(epoch);
  }

  private advanceSolarPlayback(elapsedSeconds: number, now: number): void {
    if (!this.solarPlaying || this.currentView !== 'solar') return;
    this.playbackEpochMs = advanceSolarEpochMs(this.playbackEpochMs, elapsedSeconds, this.solarPlaybackRate);
    const epoch = solarEpochAtMs(this.playbackEpochMs);
    this.applySolarEpoch(epoch);
    this.callbacks.onSolarPlaybackFrame(epoch);
    if (now - this.lastSolarReadoutAt >= 100) {
      this.callbacks.onSolarPlaybackReadout(epoch);
      this.lastSolarReadoutAt = now;
    }
    if (this.playbackEpochMs >= solarEpochMs(SOLAR_MAX_EPOCH)) this.stopSolarPlayback(true);
  }

  private buildNeighbourhood(): void {
    const capacity = GAIA_NEIGHBOURHOOD.stars.length;
    const createGaiaPoints = (name: string, size: number, opacity: number): THREE.Points => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage));
      geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const points = new THREE.Points(geometry, new THREE.PointsMaterial({ size, map: this.spriteTexture, vertexColors: true, transparent: true, opacity, alphaTest: 0.035, depthWrite: false }));
      points.name = name;
      this.content.add(points);
      return points;
    };
    createGaiaPoints('gaia-dr3-neighbourhood', 0.48, 0.88);
    createGaiaPoints('gaia-dr3-neighbourhood-reduced', 0.32, 0.62);

    const hosts = nearbyHosts(this.catalogue);
    const positions = new Float32Array(hosts.length * 3);
    const colors = new Float32Array(hosts.length * 3);
    const names: string[] = [];
    hosts.forEach((host, index) => {
      positions.set([host.position.x, host.position.y, host.position.z], index * 3);
      const color = new THREE.Color(hostColor(host)).lerp(new THREE.Color(0xf1dec0), 0.2);
      colors.set([color.r, color.g, color.b], index * 3);
      names.push(host.planet.hostname);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.82, map: this.spriteTexture, vertexColors: true, transparent: true, opacity: 0.98, alphaTest: 0.035, depthWrite: false }));
    points.name = 'nasa-exoplanet-hosts';
    points.userData.sunSystems = names;
    points.userData.sunPositions = Array.from(positions, (value) => value.toFixed(9)).join(',');
    this.container.dataset.nasaHostNames = JSON.stringify(names);
    this.content.add(points);

    const threadGeometry = new THREE.BufferGeometry();
    threadGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const thread = new THREE.LineLoop(threadGeometry, new THREE.LineBasicMaterial({ color: 0xc3b18e, transparent: true, opacity: 0.3, depthWrite: false }));
    thread.name = 'gaia-reference-thread';
    thread.userData.sourceIds = [...GAIA_NEIGHBOURHOOD.observerModel.referencePattern.sourceIds];
    this.content.add(thread);

    const home = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.spriteTexture, color: 0xe5c49a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    home.name = 'gaia-home';
    home.scale.setScalar(1.6);
    this.content.add(home);
    const observer = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.spriteTexture, color: 0xdc7957, transparent: true, opacity: 0.82, depthWrite: false, blending: THREE.AdditiveBlending }));
    observer.name = 'gaia-observer';
    observer.scale.setScalar(1.05);
    this.content.add(observer);

    // Derived Galactic orientation guides (D037): definitional b = 0 direction
    // circle plus the Sun-defined centre direction. Static geometry — a pure
    // direction's (l, b) never moves with selected time or observer translation.
    const planeCircle = galacticPlaneDisplayCircle();
    const planePositions = new Float32Array(planeCircle.length * 3);
    planeCircle.forEach((point, index) => planePositions.set([point.x, point.y, point.z], index * 3));
    const planeGeometry = new THREE.BufferGeometry();
    planeGeometry.setAttribute('position', new THREE.BufferAttribute(planePositions, 3));
    const planeGuide = new THREE.LineLoop(planeGeometry, new THREE.LineBasicMaterial({ color: 0x9db8d9, transparent: true, opacity: 0.26, depthWrite: false }));
    planeGuide.name = 'galactic-plane-guide';
    planeGuide.visible = false;
    this.content.add(planeGuide);
    const centreGuide = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.spriteTexture, color: 0x9db8d9, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
    centreGuide.name = 'galactic-centre-guide';
    centreGuide.scale.setScalar(0.9);
    centreGuide.position.set(GALACTIC_CENTRE_DISPLAY.x, GALACTIC_CENTRE_DISPLAY.y, GALACTIC_CENTRE_DISPLAY.z);
    centreGuide.visible = false;
    this.content.add(centreGuide);
    this.updateNeighbourhood();
  }

  private getGaiaPoints(): [THREE.Points, THREE.Points] | null {
    const full = this.content.getObjectByName('gaia-dr3-neighbourhood');
    const reduced = this.content.getObjectByName('gaia-dr3-neighbourhood-reduced');
    return full instanceof THREE.Points && reduced instanceof THREE.Points ? [full, reduced] : null;
  }

  private clearGaiaDiagnostics(): void {
    for (const key of ['gaiaBarnardRaDeg', 'gaiaBarnardDecDeg', 'gaiaBarnardDisplay', 'gaiaBarnardRendered', 'nasaHostPositions', 'nasaHostNames', 'gaiaObserver', 'gaiaVisibleCount', 'gaiaCatalogueCount', 'gaiaCulledCount', 'gaiaFullDetailCount', 'gaiaReducedDetailCount', 'gaiaDrawnSourceIds', 'gaiaReducedSourceIds', 'gaiaSpatialNodeCount', 'gaiaSpatialLeafCount', 'gaiaSpatialMaxDepth', 'gaiaSpatialVisitedNodes', 'gaiaSpatialCulledNodes', 'gaiaSpatialUpdateMs', 'gaiaPatternSourceId', 'gaiaPatternRaDeg', 'gaiaPatternDecDeg', 'gaiaPatternPositionPc', 'gaiaPatternObserverDistancePc', 'gaiaPatternDisplay', 'gaiaReferenceThread', 'gaiaReferenceThreadSourceIds', 'gaiaObserverSourceId', 'gaiaObserverDisplay', 'gaiaHomeDisplay', 'gaiaHomePositionPc', 'gaiaHomeDistancePc', 'gaiaHomeRaDeg', 'gaiaHomeDecDeg', 'galacticFrame', 'galacticCentreRaDeg', 'galacticCentreDecDeg', 'galacticCentreDisplay', 'galacticCentreRendered', 'galacticPlaneRadius', 'galacticPlaneSegments', 'galacticPlaneCircle']) delete this.container.dataset[key];
    this.gaiaSources = [];
    this.gaiaSpatialIndex = null;
    this.gaiaSpatialSelection = null;
  }

  private getGaiaSourceVertex(sourceId: string): [number, number, number] | null {
    for (const points of this.getGaiaPoints() ?? []) {
      const stars = points.userData.gaiaStars as GaiaStar[] | undefined;
      const index = stars?.findIndex((star) => star.source_id === sourceId) ?? -1;
      if (index < 0 || index >= points.geometry.drawRange.count) continue;
      const attribute = points.geometry.getAttribute('position');
      return [attribute.getX(index), attribute.getY(index), attribute.getZ(index)];
    }
    return null;
  }

  private updateGaiaDiagnostics(): void {
    const barnard = GAIA_BY_ID.get(BARNARD_SOURCE_ID)!;
    const shifted = this.currentGaiaObserver === 'barnard';
    const visibleStars = gaiaVisibleStars(this.currentGaiaObserver);
    const selection = this.gaiaSpatialSelection;
    const pattern = gaiaReferencePatternAt(this.currentGaiaYearOffset, this.currentGaiaObserver);
    const probe = pattern[0];
    const thread = this.content.getObjectByName('gaia-reference-thread');
    const threadAttribute = thread instanceof THREE.LineLoop ? thread.geometry.getAttribute('position') : undefined;
    const probeDisplay = this.getGaiaSourceVertex(probe.sourceId) ?? (threadAttribute
      ? [threadAttribute.getX(0), threadAttribute.getY(0), threadAttribute.getZ(0)]
      : [probe.displayPosition.x, probe.displayPosition.y, probe.displayPosition.z]);
    const fullDetailCount = selection?.fullDetailIndices.length ?? 0;
    const reducedDetailCount = selection?.reducedDetailIndices.length ?? 0;
    const drawnIndices = selection ? [...selection.fullDetailIndices, ...selection.reducedDetailIndices].sort((a, b) => a - b) : [];
    this.container.dataset.gaiaYearOffset = String(this.currentGaiaYearOffset);
    this.container.dataset.gaiaObserver = this.currentGaiaObserver;
    this.container.dataset.gaiaVisibleCount = String(fullDetailCount + reducedDetailCount);
    this.container.dataset.gaiaCatalogueCount = String(visibleStars.length);
    this.container.dataset.gaiaCulledCount = String(selection?.culledSources ?? visibleStars.length);
    this.container.dataset.gaiaFullDetailCount = String(fullDetailCount);
    this.container.dataset.gaiaReducedDetailCount = String(reducedDetailCount);
    this.container.dataset.gaiaDrawnSourceIds = drawnIndices.map((index) => this.gaiaSources[index].star.source_id).join(',');
    this.container.dataset.gaiaReducedSourceIds = (selection?.reducedDetailIndices ?? []).map((index) => this.gaiaSources[index].star.source_id).join(',');
    this.container.dataset.gaiaSpatialNodeCount = String(this.gaiaSpatialIndex?.nodeCount ?? 0);
    this.container.dataset.gaiaSpatialLeafCount = String(this.gaiaSpatialIndex?.leafCount ?? 0);
    this.container.dataset.gaiaSpatialMaxDepth = String(this.gaiaSpatialIndex?.maxDepth ?? 0);
    this.container.dataset.gaiaSpatialVisitedNodes = String(selection?.visitedNodes ?? 0);
    this.container.dataset.gaiaSpatialCulledNodes = String(selection?.culledNodes ?? 0);
    this.container.dataset.gaiaSpatialUpdateMs = String(this.gaiaSpatialUpdateMs);
    this.container.dataset.gaiaPatternSourceId = probe.sourceId;
    this.container.dataset.gaiaPatternRaDeg = String(probe.ra);
    this.container.dataset.gaiaPatternDecDeg = String(probe.dec);
    this.container.dataset.gaiaPatternPositionPc = [probe.relativePositionPc.x, probe.relativePositionPc.y, probe.relativePositionPc.z].join(',');
    this.container.dataset.gaiaPatternObserverDistancePc = String(probe.observerDistancePc);
    this.container.dataset.gaiaPatternDisplay = probeDisplay.join(',');
    this.container.dataset.gaiaReferenceThreadSourceIds = pattern.map((view) => view.sourceId).join(',');
    this.container.dataset.gaiaReferenceThread = threadAttribute
      ? Array.from({ length: 6 }, (_, index) => [threadAttribute.getX(index), threadAttribute.getY(index), threadAttribute.getZ(index)].join(',')).join('|')
      : pattern.map((view) => [view.displayPosition.x, view.displayPosition.y, view.displayPosition.z].join(',')).join('|');
    const home = this.content.getObjectByName('gaia-home');
    if (home) this.container.dataset.gaiaHomeDisplay = [home.position.x, home.position.y, home.position.z].join(',');
    if (this.currentGalacticFrame) {
      const planeGuide = this.content.getObjectByName('galactic-plane-guide');
      const planeAttribute = planeGuide instanceof THREE.LineLoop ? planeGuide.geometry.getAttribute('position') : undefined;
      this.container.dataset.galacticFrame = 'on';
      this.container.dataset.galacticCentreRaDeg = String(GALACTIC_CENTRE_ICRS.ra);
      this.container.dataset.galacticCentreDecDeg = String(GALACTIC_CENTRE_ICRS.dec);
      this.container.dataset.galacticCentreDisplay = [GALACTIC_CENTRE_DISPLAY.x, GALACTIC_CENTRE_DISPLAY.y, GALACTIC_CENTRE_DISPLAY.z].join(',');
      this.container.dataset.galacticCentreRendered = shifted ? 'hidden-observer' : 'visible';
      this.container.dataset.galacticPlaneRadius = String(GALACTIC_GUIDE_RADIUS);
      this.container.dataset.galacticPlaneSegments = String(planeAttribute?.count ?? GALACTIC_PLANE_SEGMENTS);
      if (planeAttribute) this.container.dataset.galacticPlaneCircle = Array.from({ length: planeAttribute.count }, (_, index) => [planeAttribute.getX(index), planeAttribute.getY(index), planeAttribute.getZ(index)].join(',')).join('|');
    } else {
      for (const key of ['galacticFrame', 'galacticCentreRaDeg', 'galacticCentreDecDeg', 'galacticCentreDisplay', 'galacticCentreRendered', 'galacticPlaneRadius', 'galacticPlaneSegments', 'galacticPlaneCircle']) delete this.container.dataset[key];
    }
    if (shifted) {
      delete this.container.dataset.gaiaBarnardRaDeg;
      delete this.container.dataset.gaiaBarnardDecDeg;
      delete this.container.dataset.gaiaBarnardDisplay;
      delete this.container.dataset.gaiaBarnardRendered;
      const homeView = gaiaSunViewAt(this.currentGaiaYearOffset, 'barnard')!;
      this.container.dataset.gaiaObserverSourceId = BARNARD_SOURCE_ID;
      this.container.dataset.gaiaObserverDisplay = '0,0,0';
      this.container.dataset.gaiaHomePositionPc = [homeView.relativePositionPc.x, homeView.relativePositionPc.y, homeView.relativePositionPc.z].join(',');
      this.container.dataset.gaiaHomeDistancePc = String(homeView.observerDistancePc);
      this.container.dataset.gaiaHomeRaDeg = String(homeView.ra);
      this.container.dataset.gaiaHomeDecDeg = String(homeView.dec);
    } else {
      const state = gaiaStateAt(barnard, this.currentGaiaYearOffset);
      const vertex = this.getGaiaSourceVertex(BARNARD_SOURCE_ID);
      const displayPosition = vertex ?? [state.displayPosition.x, state.displayPosition.y, state.displayPosition.z];
      this.container.dataset.gaiaBarnardRaDeg = String(state.ra);
      this.container.dataset.gaiaBarnardDecDeg = String(state.dec);
      this.container.dataset.gaiaBarnardDisplay = displayPosition.join(',');
      this.container.dataset.gaiaBarnardRendered = vertex ? 'point' : 'derived';
      for (const key of ['gaiaObserverSourceId', 'gaiaObserverDisplay', 'gaiaHomePositionPc', 'gaiaHomeDistancePc', 'gaiaHomeRaDeg', 'gaiaHomeDecDeg']) delete this.container.dataset[key];
    }
  }

  private updateGaiaVisibility(): void {
    if (this.currentView !== 'neighbourhood' || !this.gaiaSpatialIndex) return;
    const gaiaPoints = this.getGaiaPoints();
    if (!gaiaPoints) return;
    this.gaiaVisibilityDirty = false;
    const started = performance.now();
    const selection = this.gaiaSpatialIndex.select(this.camera, this.container.clientHeight);
    const tiers = [
      { points: gaiaPoints[0], sourceIndices: selection.fullDetailIndices, tier: 'full' as const },
      { points: gaiaPoints[1], sourceIndices: selection.reducedDetailIndices, tier: 'reduced' as const },
    ];
    tiers.forEach(({ points, sourceIndices }) => {
      const positionAttribute = points.geometry.getAttribute('position');
      const colorAttribute = points.geometry.getAttribute('color');
      sourceIndices.forEach((sourceIndex, index) => {
        const source = this.gaiaSources[sourceIndex];
        positionAttribute.setXYZ(index, source.position.x, source.position.y, source.position.z);
        colorAttribute.setXYZ(index, source.color.r, source.color.g, source.color.b);
      });
      positionAttribute.needsUpdate = true;
      colorAttribute.needsUpdate = true;
      points.geometry.setDrawRange(0, sourceIndices.length);
      points.geometry.computeBoundingSphere();
      points.userData.gaiaStars = sourceIndices.map((index) => this.gaiaSources[index].star);
    });
    const hoveredSourceId = this.hoverTarget?.inspection.gaiaStar?.source_id;
    if (hoveredSourceId) {
      let remapped: PickTarget | null = null;
      for (const { points, tier } of tiers) {
        const stars = points.userData.gaiaStars as GaiaStar[];
        const index = stars.findIndex((star) => star.source_id === hoveredSourceId);
        if (index >= 0) {
          remapped = { object: points, index, inspection: gaiaInspection(stars[index], tier, this.currentGaiaObserver) };
          break;
        }
      }
      if (remapped) this.showHover(remapped);
      else this.clearHover();
    }
    if (!this.hoverSuppressed) this.hoverDirty = true;
    this.gaiaSpatialSelection = selection;
    this.gaiaSpatialUpdateMs = performance.now() - started;
    this.updateGaiaDiagnostics();
  }

  private updateNeighbourhood(): void {
    if (this.currentView !== 'neighbourhood') { this.clearGaiaDiagnostics(); return; }
    const shifted = this.currentGaiaObserver === 'barnard';
    const stars = gaiaVisibleStars(this.currentGaiaObserver);
    this.gaiaSources = stars.map((star) => ({
      star,
      position: gaiaObserverViewAt(star, this.currentGaiaYearOffset, this.currentGaiaObserver).displayPosition,
      color: new THREE.Color(gaiaDisplayColour(star.bp_rp)),
    }));
    this.gaiaSpatialIndex = new GaiaSpatialIndex(this.gaiaSources.map((source) => ({ sourceId: source.star.source_id, position: source.position })));
    const hosts = this.content.getObjectByName('nasa-exoplanet-hosts');
    if (hosts instanceof THREE.Points) {
      hosts.visible = !shifted;
      hosts.userData.systems = shifted ? [] : hosts.userData.sunSystems;
      if (shifted) {
        delete this.container.dataset.nasaHostPositions;
        delete this.container.dataset.nasaHostNames;
      } else {
        this.container.dataset.nasaHostPositions = hosts.userData.sunPositions as string;
        this.container.dataset.nasaHostNames = JSON.stringify(hosts.userData.sunSystems ?? []);
      }
    }
    const thread = this.content.getObjectByName('gaia-reference-thread');
    if (thread instanceof THREE.LineLoop) {
      const attribute = thread.geometry.getAttribute('position');
      gaiaReferencePatternAt(this.currentGaiaYearOffset, this.currentGaiaObserver).forEach((view, index) => attribute.setXYZ(index, view.displayPosition.x, view.displayPosition.y, view.displayPosition.z));
      attribute.needsUpdate = true;
      thread.geometry.computeBoundingSphere();
    }
    const home = this.content.getObjectByName('gaia-home');
    const homeView = gaiaSunViewAt(this.currentGaiaYearOffset, this.currentGaiaObserver);
    if (home) home.position.set(homeView?.displayPosition.x ?? 0, homeView?.displayPosition.y ?? 0, homeView?.displayPosition.z ?? 0);
    const observer = this.content.getObjectByName('gaia-observer');
    if (observer) { observer.visible = shifted; observer.position.set(0, 0, 0); }
    this.syncGalacticGuides();
    this.updateGaiaVisibility();
  }

  private syncGalacticGuides(): void {
    const on = this.currentView === 'neighbourhood' && this.currentGalacticFrame;
    const planeGuide = this.content.getObjectByName('galactic-plane-guide');
    if (planeGuide) planeGuide.visible = on;
    const centreGuide = this.content.getObjectByName('galactic-centre-guide');
    // The centre marker is the Sun-defined direction; the b = 0 direction
    // circle is observer-invariant and remains in the Barnard view.
    if (centreGuide) centreGuide.visible = on && this.currentGaiaObserver !== 'barnard';
  }

  setGalacticFrame(on: boolean): void {
    this.currentGalacticFrame = on === true;
    this.syncGalacticGuides();
    if (this.currentView === 'neighbourhood' && this.gaiaSources.length) this.updateGaiaDiagnostics();
  }

  setGaiaYearOffset(offset: number): void {
    this.currentGaiaYearOffset = offset;
    this.container.dataset.gaiaYearOffset = String(offset);
    this.hoverSuppressed = true;
    this.clearHover();
    this.updateNeighbourhood();
  }

  setGaiaObserver(observer: GaiaObserver): void {
    this.currentGaiaObserver = observer;
    this.container.dataset.gaiaObserver = observer;
    this.hoverSuppressed = true;
    this.clearHover();
    this.updateNeighbourhood();
  }

  private clearWayfinding(): void {
    this.homeCue.hidden = true;
    this.rangeCue.hidden = true;
    this.lastRangeDistance = null;
    for (const key of ['homeCueState', 'homeCueTarget', 'homeDistanceAu', 'homeDistancePc', 'displayRangeRatio', 'cameraTravel']) delete this.container.dataset[key];
  }

  private updateWayfinding(): void {
    this.updateWayfindingCue();
    const layout = [this.homeCue.hidden, this.homeCue.dataset.state, this.homeCueArrow.hidden, this.homeCueText.textContent, this.homeCue.style.transform].join('|');
    if (layout !== this.homeCueLayout) {
      this.homeCueLayout = layout;
      this.hoverLayoutDirty = true;
    }
  }

  private updateWayfindingCue(): void {
    if (this.currentView !== 'earth' && this.currentView !== 'solar' && this.currentView !== 'system') {
      this.clearWayfinding();
      return;
    }
    const frame = this.safeFrame();
    const usableFrame = [frame.left, frame.top, frame.right, frame.bottom, this.fitReferenceDistance].every(Number.isFinite)
      && frame.right > frame.left && frame.bottom > frame.top && this.fitReferenceDistance > 0;
    if (!usableFrame) {
      this.homeCue.hidden = true;
      this.rangeCue.hidden = true;
      delete this.container.dataset.homeCueState;
      delete this.container.dataset.homeCueTarget;
      return;
    }
    this.rangeCue.hidden = false;
    this.rangeCue.style.left = `${frame.left}px`;
    this.rangeCue.style.top = `${frame.top}px`;
    const range = this.camera.position.distanceTo(this.controls.target);
    const feedback = displayRangeFeedback(range, this.fitReferenceDistance, this.lastRangeDistance ?? range);
    if (this.rangeCueText.textContent !== feedback.label) this.rangeCueText.textContent = feedback.label;
    this.container.dataset.displayRangeRatio = String(feedback.ratio);
    this.container.dataset.cameraTravel = feedback.travel;
    this.lastRangeDistance = range;

    let homePosition: THREE.Vector3 | null = null;
    let label = '';
    let detail = '';
    if (this.currentView === 'solar') {
      const earth = this.content.getObjectByName('solar-earth');
      const body = earth?.userData.solarBody as { heliocentricAu: number } | undefined;
      if (earth && body) {
        this.content.updateMatrixWorld(true);
        homePosition = earth.getWorldPosition(new THREE.Vector3());
        label = `Earth / home · ${body.heliocentricAu.toFixed(3)} au from Sun`;
        detail = 'Derived geometric heliocentric distance at the selected UTC epoch; the direction follows the retained ECL/J2000 display model.';
        this.container.dataset.homeDistanceAu = String(body.heliocentricAu);
        delete this.container.dataset.homeDistancePc;
      }
    } else if (this.currentView === 'system' && this.currentPlanet) {
      const home = systemHomeGeometry(this.currentPlanet);
      label = home.label;
      detail = home.detail;
      delete this.container.dataset.homeDistanceAu;
      if (home.status === 'unknown') {
        this.homeCue.hidden = false;
        this.homeCue.dataset.state = 'unknown';
        this.homeCueArrow.hidden = true;
        this.homeCueText.textContent = label;
        this.homeCue.title = detail;
        this.homeCue.setAttribute('aria-label', `${label}. ${detail}`);
        this.homeCue.style.transform = `translate3d(${frame.left}px, ${frame.top + this.rangeCue.getBoundingClientRect().height + 10}px, 0)`;
        this.container.dataset.homeCueState = 'unknown';
        this.container.dataset.homeCueTarget = 'Sun';
        delete this.container.dataset.homeDistancePc;
        return;
      }
      const marker = this.content.getObjectByName('system-home-direction');
      if (marker) {
        this.content.updateMatrixWorld(true);
        homePosition = marker.getWorldPosition(new THREE.Vector3());
        this.container.dataset.homeDistancePc = String(home.distancePc);
      }
    }
    if (!homePosition) {
      this.homeCue.hidden = true;
      delete this.container.dataset.homeCueState;
      delete this.container.dataset.homeCueTarget;
      return;
    }

    this.camera.updateMatrixWorld();
    const viewPosition = homePosition.clone().applyMatrix4(this.camera.matrixWorldInverse);
    const projected = homePosition.clone().project(this.camera);
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    const point = { x: (projected.x + 1) * width / 2, y: (1 - projected.y) * height / 2, z: projected.z, behind: viewPosition.z > 0 };
    this.homeCue.hidden = false;
    this.homeCueText.textContent = label;
    this.homeCue.title = detail;
    this.homeCue.setAttribute('aria-label', `${label}. ${detail}`);
    const cueBounds = this.homeCue.getBoundingClientRect();
    const size = { width: cueBounds.width, height: cueBounds.height };
    const placement = placeDirectionCue(point, frame, size);
    let left = placement.left;
    let top = placement.top;
    if (!placement.offscreen) {
      const obstacles = this.inspectionObstacles();
      const containerBounds = this.container.getBoundingClientRect();
      const rangeBounds = this.rangeCue.getBoundingClientRect();
      obstacles.push({ left: rangeBounds.left - containerBounds.left, top: rangeBounds.top - containerBounds.top, right: rangeBounds.right - containerBounds.left, bottom: rangeBounds.bottom - containerBounds.top });
      let gap = 12;
      if (this.solarApproachState?.body === 'Earth') {
        const earth = this.content.getObjectByName('solar-earth');
        if (earth instanceof THREE.Mesh) {
          earth.geometry.computeBoundingSphere();
          const radius = (earth.geometry.boundingSphere?.radius ?? 0) * earth.getWorldScale(new THREE.Vector3()).length() / Math.sqrt(3);
          const worldPerPixel = 2 * Math.max(0.001, this.camera.position.distanceTo(homePosition)) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / height;
          gap += radius / worldPerPixel;
        }
      }
      const onscreen = placeInspectionTooltip(point, size, frame, obstacles, gap);
      left = onscreen.left;
      top = onscreen.top;
    }
    this.homeCue.dataset.state = placement.offscreen ? 'offscreen' : 'onscreen';
    this.homeCueArrow.hidden = !placement.offscreen;
    this.homeCueArrow.style.transform = `rotate(${placement.angle}rad)`;
    this.homeCue.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    this.container.dataset.homeCueState = placement.offscreen ? 'offscreen' : 'onscreen';
    this.container.dataset.homeCueTarget = this.currentView === 'solar' ? 'Earth' : 'Sun';
  }

  private buildLookback(planet: PlanetRow): void {
    const geometry = lookBackGeometry(planet);
    if (!geometry) return;
    const home = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.spriteTexture, color: 0xf0d7a7, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }));
    home.name = 'lookback-home';
    home.scale.setScalar(1.75);
    this.content.add(home);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.18, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffe4b5 }));
    this.content.add(core);
    const path = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(geometry.camera.x, geometry.camera.y, geometry.camera.z)]),
      new THREE.LineBasicMaterial({ color: 0xc8b48e, transparent: true, opacity: 0.12, depthWrite: false }),
    );
    this.content.add(path);
  }

  setCatalogue(catalogue: Catalogue): void {
    this.catalogue = catalogue;
  }

  setView(view: ViewName, planet: PlanetRow | null, solarEpoch: string, issEpoch: string | null, moonEpoch: string | null, gaiaYearOffset: number, gaiaObserver: GaiaObserver): void {
    // A pending deep link must not erase the retained local scene or expose a partial scientific view.
    this.cataloguePending = viewRequiresCatalogue(view) && this.catalogue.planets.length === 0;
    if (this.cataloguePending) {
      this.pendingActivation = null;
      this.clearHover();
      this.clearWayfinding();
      this.boundaryCue.hidden = true;
      this.controls.enabled = false;
      this.container.dataset.cataloguePending = 'true';
      return;
    }
    delete this.container.dataset.cataloguePending;
    const instant = this.reducedMotion || !this.ready;
    const previousView = this.currentView;
    const previousPlanet = this.currentPlanet;
    if (previousView === 'system' && previousPlanet && this.content.children.length) {
      this.systemCameraMemory = { hostname: previousPlanet.hostname, pose: this.capturePose() };
    }
    const restoreSystemPose = view === 'system' && planet && (previousView === 'planet' || previousView === 'system') && this.systemCameraMemory?.hostname === planet.hostname
      ? this.systemCameraMemory.pose
      : null;
    this.framingPristine = restoreSystemPose === null;
    this.setNarrativeReceded(false);
    this.pendingActivation = null;
    this.hoverSuppressed = true;
    this.hoverDirty = false;
    this.clearHover();
    this.clearWayfinding();
    this.solarApproachState = null;
    delete this.container.dataset.solarApproachBody;
    this.stopSolarPlayback(false);
    this.camera.clearViewOffset();
    this.camera.far = 500;
    this.camera.updateProjectionMatrix();
    for (const key of ['safeFrame', 'fitRadius', 'fitDistance', 'solarBodyPositions', 'solarEarthLocator', 'systemPlanetPositions']) delete this.container.dataset[key];
    const previous = this.content;
    this.scene.remove(previous);
    if (instant || !previous.children.length) disposeGroup(previous);
    else {
      previous.traverse((object) => {
        if (!(object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line)) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => {
          material.userData.journeyOpacity = material.opacity;
          material.transparent = true;
          material.depthWrite = false;
        });
      });
      // Local scale travel keeps the fade, but not a temporary mixture of Earth
      // and Solar lights that would compile extra shader variants for both scenes.
      const isolated = (previousView === 'earth' && view === 'solar') || (previousView === 'solar' && view === 'earth');
      if (!isolated) this.scene.add(previous);
      this.departing.push({ group: previous, started: performance.now(), isolated });
    }
    this.content = new THREE.Group();
    this.scene.add(this.content);
    this.currentView = view;
    this.boundaryIntent = null;
    this.boundaryFired = false;
    this.pinchSpan = null;
    this.boundaryCue.hidden = true;
    this.container.dataset.boundaryState = 'idle';
    delete this.container.dataset.boundaryDirection;
    delete this.container.dataset.boundaryScore;
    this.currentPlanet = planet;
    this.currentIssEpoch = view === 'earth' ? issEpoch : null;
    this.currentMoonEpoch = view === 'earth' ? moonEpoch : null;
    this.currentGaiaObserver = view === 'neighbourhood' ? gaiaObserver : 'sun';
    for (const key of ['systemArchitecture', 'systemStarCount', 'systemCircumbinary', 'systemCompanionGeometry', 'systemHostDisplay', 'systemCompanionDisplay', 'systemSelectedOrbitBasis', 'systemSelectedOrbitAu', 'systemDisplayScale', 'systemDisplayOffsetY', 'systemHomeStatus', 'systemHomeDirection', 'systemHomeDistancePc', 'systemHomeDisplay']) {
      delete this.container.dataset[key];
    }
    this.setGaiaYearOffset(gaiaYearOffset);
    if (this.currentIssEpoch) this.container.dataset.issEpoch = this.currentIssEpoch;
    else {
      delete this.container.dataset.issEpoch;
      delete this.container.dataset.issTemeKm;
    }
    if (this.currentMoonEpoch) this.container.dataset.moonEpoch = this.currentMoonEpoch;
    else {
      delete this.container.dataset.moonEpoch;
      delete this.container.dataset.moonEqjAu;
      delete this.container.dataset.moonEclAu;
    }
    this.setSolarEpoch(solarEpoch);
    this.controls.autoRotate = view === 'atlas' && !this.reducedMotion;
    this.controls.autoRotateSpeed = 0.12;
    this.controls.enableZoom = view !== 'planet' && view !== 'lookback';
    this.controls.enableRotate = view !== 'lookback';
    this.controls.minDistance = view === 'planet' ? 4.8 : view === 'lookback' ? 42 : 5;
    this.controls.maxDistance = view === 'planet' ? 20 : view === 'lookback' ? 42 : 80;
    let destination = new THREE.Vector3(0, 0.45, 7.8);
    const target = new THREE.Vector3(0, 0, 0);
    if (view === 'earth') this.buildEarth();
    else if (view === 'solar') this.buildSolar();
    else if (view === 'neighbourhood') {
      this.buildNeighbourhood();
      destination = new THREE.Vector3(0, 7, 44);
    } else if (view === 'atlas') this.buildAtlas();
    else if (view === 'system' && planet) this.buildSystem(planet);
    else if (view === 'planet' && planet) {
      this.buildPlanet(planet);
      destination = new THREE.Vector3(0, 0.45, this.planetDistance);
    } else if (view === 'lookback' && planet) {
      this.buildLookback(planet);
      const geometry = lookBackGeometry(planet);
      if (geometry) destination = new THREE.Vector3(geometry.camera.x, geometry.camera.y, geometry.camera.z);
    }
    if (view !== 'neighbourhood' && view !== 'atlas') {
      // Camera fitting is not physical atmospheric depth: never let legacy sky fog erase a fitted local place.
      this.content.traverse((object) => {
        if (!(object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line || object instanceof THREE.Sprite)) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => { material.fog = false; });
      });
    }
    this.syncFrameObservers();
    if (restoreSystemPose) {
      const frame = this.safeFrame();
      this.applySafeFrame(frame);
      this.updateFitReference(frame);
      this.controls.minDistance = restoreSystemPose.minDistance;
      this.controls.maxDistance = restoreSystemPose.maxDistance;
      this.camera.far = restoreSystemPose.far;
      this.camera.updateProjectionMatrix();
      this.container.dataset.cameraRestored = 'true';
      this.moveCamera(restoreSystemPose.position, restoreSystemPose.target, instant);
    } else {
      this.container.dataset.cameraRestored = 'false';
      if (view === 'earth' || view === 'solar' || (view === 'system' && planet)) this.fitCurrentView(instant);
      else this.moveCamera(destination, target, instant);
    }
    if (this.currentView === 'neighbourhood') this.updateGaiaVisibility();
  }

  private buildAtlas(): void {
    const systems = [...this.catalogue.systems.values()];
    const positions = new Float32Array(systems.length * 3);
    const colors = new Float32Array(systems.length * 3);
    const multiplePositions: number[] = [];
    const names: string[] = [];
    systems.forEach((siblings, index) => {
      const representative = siblings[0];
      const point = skyPosition(representative);
      positions.set([point.x, point.y, point.z], index * 3);
      if (siblings.length > 1) multiplePositions.push(point.x, point.y, point.z);
      const world = generateWorld(representative);
      const color = new THREE.Color(world.starColor).lerp(new THREE.Color(0xaebbb1), 0.48);
      colors.set([color.r, color.g, color.b], index * 3);
      names.push(representative.hostname);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({ size: 0.42, map: this.spriteTexture, vertexColors: true, transparent: true, opacity: 0.96, alphaTest: 0.035, depthWrite: false, blending: THREE.NormalBlending });
    const points = new THREE.Points(geometry, material);
    points.userData.systems = names;
    this.content.add(points);
    const multipleGeometry = new THREE.BufferGeometry();
    multipleGeometry.setAttribute('position', new THREE.Float32BufferAttribute(multiplePositions, 3));
    const multiples = new THREE.Points(multipleGeometry, new THREE.PointsMaterial({ size: 0.9, map: this.spriteTexture, color: 0xc5b18c, transparent: true, opacity: 0.21, alphaTest: 0.02, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.content.add(multiples);
    [15, 24, 33].forEach((radius, index) => {
      const curve = new THREE.EllipseCurve(0, 0, radius, radius, 0, Math.PI * 2);
      const line = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(160).map((point) => new THREE.Vector3(point.x, 0, point.y))),
        new THREE.LineBasicMaterial({ color: 0x789087, transparent: true, opacity: 0.045 }),
      );
      line.rotation.set(0.28 + index * 0.17, 0, index * 0.31);
      this.content.add(line);
    });
    const home = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.spriteTexture, color: 0xe5c49a, transparent: true, opacity: 0.64, depthWrite: false, blending: THREE.AdditiveBlending }));
    home.scale.setScalar(0.78);
    this.content.add(home);
  }

  private updateSystemDisplay(): void {
    let system = this.content.getObjectByName('archive-system');
    if (!(system instanceof THREE.Group)) {
      system = new THREE.Group();
      system.name = 'archive-system';
      for (const child of [...this.content.children]) system.add(child);
      this.content.add(system);
    }
    // Responsive framing belongs to the camera; archive-derived display vectors remain unmodified.
    const scale = 1;
    const offsetY = 0;
    system.scale.setScalar(scale);
    system.position.set(0, offsetY, 0);
    this.container.dataset.systemDisplayScale = String(scale);
    this.container.dataset.systemDisplayOffsetY = String(offsetY);
    const circumbinary = this.container.dataset.systemArchitecture === 'circumbinary';
    this.container.dataset.systemHostDisplay = [circumbinary ? -1.2 : 0, 0, 0].join(',');
    if (circumbinary) this.container.dataset.systemCompanionDisplay = '1.2,0,0';
    else delete this.container.dataset.systemCompanionDisplay;
  }

  private buildSystem(selected: PlanetRow): void {
    const siblings = this.catalogue.systems.get(selected.hostname) ?? [selected];
    const architecture = systemArchitecture(selected);
    const circumbinary = architecture.kind === 'circumbinary';
    const orbits = siblings.map((planet, index) => displayOrbit(planet, index));
    this.systemFitRadius = Math.max(...orbits.map((orbit) => orbit.radius)) + 1;
    const homeGeometry = systemHomeGeometry(selected);
    this.container.dataset.systemHomeStatus = homeGeometry.status;
    if (homeGeometry.status === 'ready') {
      const homeDisplay = new THREE.Vector3(homeGeometry.direction.x, homeGeometry.direction.y, homeGeometry.direction.z).multiplyScalar(Math.max(10, this.systemFitRadius * 1.35));
      const home = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.spriteTexture, color: 0xe5c49a, transparent: true, opacity: 0.86, depthWrite: false, depthTest: false }));
      home.name = 'system-home-direction';
      home.position.copy(homeDisplay);
      home.scale.setScalar(1.15);
      home.renderOrder = 4;
      this.content.add(home);
      this.container.dataset.systemHomeDirection = [homeGeometry.direction.x, homeGeometry.direction.y, homeGeometry.direction.z].join(',');
      this.container.dataset.systemHomeDistancePc = String(homeGeometry.distancePc);
      this.container.dataset.systemHomeDisplay = homeDisplay.toArray().join(',');
    } else {
      for (const key of ['systemHomeDirection', 'systemHomeDistancePc', 'systemHomeDisplay']) delete this.container.dataset[key];
    }
    const selectedIndex = Math.max(0, siblings.findIndex((planet) => planet.pl_name === selected.pl_name));
    const selectedOrbit = orbits[selectedIndex];
    const starColor = generateWorld(selected).starColor;
    const starRadius = Math.min(1.7, Math.max(0.72, 0.75 + (selected.st_rad ?? 1) * 0.42));
    const starPosition = new THREE.Vector3(circumbinary ? -1.2 : 0, 0, 0);
    const star = new THREE.Mesh(new THREE.SphereGeometry(starRadius, 48, 32), new THREE.MeshBasicMaterial({ color: starColor }));
    star.name = 'archive-host-star';
    star.position.copy(starPosition);
    this.content.add(star);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.spriteTexture, color: starColor, transparent: true, opacity: 0.56, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.position.copy(starPosition);
    glow.scale.setScalar(starRadius * 7.5);
    this.content.add(glow);
    if (circumbinary) {
      // Only the archive flags establish the second star. Marker geometry and separation are explicitly illustrative.
      const companionPosition = new THREE.Vector3(1.2, 0, 0);
      const companion = new THREE.Mesh(
        new THREE.TorusGeometry(0.48, 0.035, 8, 64),
        new THREE.MeshBasicMaterial({ color: 0x9eaaa2, transparent: true, opacity: 0.72, depthWrite: false }),
      );
      companion.name = 'circumbinary-companion-marker';
      companion.position.copy(companionPosition);
      companion.userData.status = 'IMAGINED';
      this.content.add(companion);
      const separation = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([starPosition, companionPosition]),
        new THREE.LineDashedMaterial({ color: 0x75847c, transparent: true, opacity: 0.34, dashSize: 0.16, gapSize: 0.12, depthWrite: false }),
      );
      separation.name = 'circumbinary-schematic-separation';
      separation.computeLineDistances();
      this.content.add(separation);
      this.container.dataset.systemCompanionDisplay = companionPosition.toArray().join(',');
    }
    this.content.add(new THREE.AmbientLight(0x91a49c, 0.24));
    const light = new THREE.PointLight(starColor, 85, 100, 1.5);
    light.position.copy(starPosition);
    this.content.add(light);
    this.container.dataset.systemArchitecture = architecture.kind;
    if (architecture.starCount !== null) this.container.dataset.systemStarCount = String(architecture.starCount);
    this.container.dataset.systemCircumbinary = String(architecture.circumbinary);
    this.container.dataset.systemCompanionGeometry = circumbinary ? 'IMAGINED' : 'NONE';
    this.container.dataset.systemHostDisplay = starPosition.toArray().join(',');
    this.container.dataset.systemSelectedOrbitBasis = selectedOrbit.basis;
    this.container.dataset.systemSelectedOrbitAu = selectedOrbit.au === null ? 'null' : String(selectedOrbit.au);
    const planetPositions: Record<string, number[]> = {};
    siblings.forEach((planet, index) => {
      const orbit = orbits[index];
      const seed = hashString(planet.pl_name);
      const random = seededRandom(seed);
      const eccentricity = Math.min(0.82, Math.max(0, planet.pl_orbeccen ?? 0));
      const curve = new THREE.EllipseCurve(0, 0, orbit.radius, orbit.radius * Math.sqrt(1 - eccentricity ** 2), 0, Math.PI * 2);
      const orbitLine = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(160).map((point) => new THREE.Vector3(point.x, 0, point.y))),
        new THREE.LineBasicMaterial({ color: planet.pl_name === selected.pl_name ? 0xc3b18e : 0x75847c, transparent: true, opacity: planet.pl_name === selected.pl_name ? 0.38 : 0.15 }),
      );
      orbitLine.rotation.y = random() * 0.12;
      this.content.add(orbitLine);
      const angle = random() * Math.PI * 2;
      const world = generateWorld(planet);
      const radius = Math.min(0.8, Math.max(0.18, 0.16 + Math.cbrt(planet.pl_rade ?? 1) * 0.17));
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(radius, this.lowPower ? 24 : 40, this.lowPower ? 16 : 28),
        new THREE.MeshStandardMaterial({ color: world.palette[1], roughness: 0.88, metalness: 0.02, emissive: world.palette[0], emissiveIntensity: 0.1 }),
      );
      mesh.position.set(Math.cos(angle) * orbit.radius, 0, Math.sin(angle) * orbit.radius * Math.sqrt(1 - eccentricity ** 2));
      mesh.userData.planetName = planet.pl_name;
      planetPositions[planet.pl_name] = mesh.position.toArray();
      this.content.add(mesh);
      if (planet.pl_name === selected.pl_name) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.75, 0.016, 8, 64), new THREE.MeshBasicMaterial({ color: 0xdac39e, transparent: true, opacity: 0.85 }));
        ring.position.copy(mesh.position);
        ring.rotation.x = Math.PI / 2;
        this.content.add(ring);
      }
    });
    this.container.dataset.systemPlanetPositions = JSON.stringify(planetPositions);
    this.updateSystemDisplay();
  }

  private buildPlanet(planet: PlanetRow): void {
    const world = generateWorld(planet);
    this.planetDistance = world.displayRadius * (this.container.clientWidth < 700 ? 4.8 : 3.85);
    const geometry = new THREE.SphereGeometry(world.displayRadius, this.lowPower ? 56 : 112, this.lowPower ? 36 : 80);
    const surfaceValue = world.kind === 'sub-neptune' ? 4 : world.kind === 'unknown' ? 5 : { terrain: 0, bands: 1, clouds: 2, 'ice-bands': 3 }[world.surface];
    const lightColor = new THREE.Color(world.starColor).lerp(new THREE.Color(0xfff4e4), 0.52);
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uColorA: { value: new THREE.Color(world.palette[0]) },
        uColorB: { value: new THREE.Color(world.palette[1]) },
        uColorC: { value: new THREE.Color(world.palette[2]) },
        uLightColor: { value: lightColor },
        uLightDirection: { value: new THREE.Vector3(-0.7, 0.38, 0.85).normalize() },
        uIllumination: { value: world.illumination },
        uNoiseScale: { value: world.noiseScale },
        uBandCount: { value: world.bandCount },
        uSeed: { value: world.seed % 100000 },
        uCloudCover: { value: world.cloudCover },
        uRelief: { value: world.relief },
        uStorminess: { value: world.storminess },
        uHeat: { value: world.heat },
        uSurface: { value: surfaceValue },
      },
    });
    const globe = new THREE.Mesh(geometry, material);
    globe.name = 'portrait-globe';
    globe.position.x = this.container.clientWidth < 700 ? 0 : 1.05;
    globe.rotation.z = world.axialTilt;
    globe.rotation.y = (world.seed % 628) / 100;
    this.content.add(globe);
    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(world.displayRadius * 1.025, this.lowPower ? 48 : 80, this.lowPower ? 32 : 56),
      new THREE.ShaderMaterial({
        vertexShader: atmosphereVertex,
        fragmentShader: atmosphereFragment,
        uniforms: {
          uColor: { value: new THREE.Color(world.atmosphereColor) },
          uStrength: { value: world.atmosphereStrength },
          uLightDirection: { value: new THREE.Vector3(-0.7, 0.38, 0.85).normalize() },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.FrontSide,
      }),
    );
    atmosphere.name = 'portrait-atmosphere';
    atmosphere.position.copy(globe.position);
    this.content.add(atmosphere);
    const orbitCurve = new THREE.EllipseCurve(0, 0, world.displayRadius * 1.62, world.displayRadius * 1.62, 0.12, Math.PI * 1.55);
    const orbit = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(orbitCurve.getPoints(180).map((point) => new THREE.Vector3(point.x + globe.position.x, point.y, -world.displayRadius * 0.9))),
      new THREE.LineBasicMaterial({ color: 0xa6b4a9, transparent: true, opacity: 0.12, depthWrite: false }),
    );
    orbit.rotation.z = -0.32;
    this.content.add(orbit);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.spriteTexture, color: world.starColor, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.position.set(-6, 3.4, -3);
    glow.scale.setScalar(8);
    this.content.add(glow);
  }

  setCamera(state: CameraViewState): void {
    if (this.currentView !== 'planet' || this.transition) return;
    const target = new THREE.Vector3(0, 0, 0);
    const desired = new THREE.Vector3(
      this.planetDistance * Math.cos(state.elevation) * Math.sin(state.azimuth),
      this.planetDistance * Math.sin(state.elevation),
      this.planetDistance * Math.cos(state.elevation) * Math.cos(state.azimuth),
    );
    if (desired.distanceTo(this.camera.position) > 0.03) {
      this.camera.position.copy(desired);
      this.controls.target.copy(target);
      this.controls.update();
    }
  }

  private emitCamera(): void {
    if (this.currentView !== 'planet') return;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    this.callbacks.onCameraChange({ azimuth: spherical.theta, elevation: Math.PI / 2 - spherical.phi });
  }

  private resize(): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (!width || !height) return;
    this.hoverLayoutDirty = true;
    if (!this.hoverSuppressed) this.hoverDirty = true;
    this.camera.aspect = width / height;
    this.camera.fov = width < 700 ? 54 : 46;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    if (this.currentView === 'planet' && this.currentPlanet) {
      const nextDistance = generateWorld(this.currentPlanet).displayRadius * (width < 700 ? 4.8 : 3.85);
      if (!this.transition) {
        const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(nextDistance / this.planetDistance);
        this.camera.position.copy(this.controls.target).add(offset);
      }
      this.planetDistance = nextDistance;
      const centerX = width < 700 ? 0 : 1.05;
      const globe = this.content.getObjectByName('portrait-globe');
      const atmosphere = this.content.getObjectByName('portrait-atmosphere');
      if (globe) globe.position.x = centerX;
      if (atmosphere) atmosphere.position.x = centerX;
    }
    if (this.currentView === 'earth') {
      const centerX = 0;
      const globe = this.content.getObjectByName('earth-globe');
      const atmosphere = this.content.getObjectByName('earth-atmosphere');
      const iss = this.content.getObjectByName('iss-expedition');
      const moon = this.content.getObjectByName('moon-expedition');
      if (globe) globe.position.x = centerX;
      if (atmosphere) atmosphere.position.x = centerX;
      if (iss) iss.position.x = centerX;
      if (moon) moon.position.x = centerX;
      this.updateEarthDisplayScale();
    }
    if (this.currentView === 'system') this.updateSystemDisplay();
    if (this.currentView === 'earth' || this.currentView === 'solar' || this.currentView === 'system') {
      const frame = this.safeFrame();
      this.applySafeFrame(frame);
      this.updateFitReference(frame);
      this.lastRangeDistance = null;
    }
    if (this.currentView === 'neighbourhood') this.updateGaiaVisibility();
  }

  private animate(): void {
    if (document.hidden) return;
    this.renderFrame += 1;
    const now = performance.now();
    const elapsedSeconds = Math.max(0, (now - this.lastFrameAt) / 1000);
    this.lastFrameAt = now;
    this.advanceSolarPlayback(elapsedSeconds, now);
    this.advanceBoundaryDecay();
    if (this.transition) {
      const raw = Math.min(1, (now - this.transition.started) / 1500);
      const progress = raw < 0.5 ? 4 * raw ** 3 : 1 - ((-2 * raw + 2) ** 3) / 2;
      this.camera.position.lerpVectors(this.transition.from, this.transition.to, progress);
      this.camera.position.y += Math.sin(progress * Math.PI) * Math.min(2.2, this.transition.from.distanceTo(this.transition.to) * 0.05);
      this.controls.target.lerpVectors(this.transition.targetFrom, this.transition.targetTo, progress);
      this.camera.lookAt(this.controls.target);
      if (raw >= 1) {
        this.transition = null;
        this.controls.enabled = true;
        this.container.dataset.cameraTransitioning = 'false';
        this.gaiaVisibilityDirty = true;
      }
    }
    this.departing = this.departing.filter((departing) => {
      const opacity = 1 - Math.min(1, (now - departing.started) / 850);
      departing.group.traverse((object) => {
        if (!(object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line)) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => { material.opacity = (material.userData.journeyOpacity ?? 1) * opacity; });
      });
      if (opacity > 0) return true;
      this.scene.remove(departing.group);
      disposeGroup(departing.group);
      return false;
    });
    let controlsChanged = false;
    if (!this.transition) {
      if (this.controls.enableDamping) this.controls.dampingFactor = dampingFactorForDelta(0.055, elapsedSeconds);
      controlsChanged = this.controls.update(elapsedSeconds);
    }
    if (this.narrativeReceded && narrativeShouldRest({
      elapsedMs: now - this.lastManipulationAt,
      activePointers: this.activePointers.size,
      // Ambient atlas rotation is not unresolved direct-manipulation damping.
      controlsChanging: controlsChanged && !this.controls.autoRotate,
      reducedMotion: this.reducedMotion,
    })) this.setNarrativeReceded(false);
    if (this.currentView === 'neighbourhood' && (controlsChanged || this.gaiaVisibilityDirty)) this.updateGaiaVisibility();
    this.processPointer();
    this.updateHoverPresentation();
    if (now - this.lastDiagnosticAt >= 100) {
      this.container.dataset.cameraPose = [this.camera.position.x, this.camera.position.y, this.camera.position.z, this.controls.target.x, this.controls.target.y, this.controls.target.z].join(',');
      this.container.dataset.cameraTransitioning = String(this.transition !== null);
      if (!this.cataloguePending) this.updateWayfinding();
      this.lastDiagnosticAt = now;
    }
    const isolatedDepartures = this.departing.filter((departing) => departing.isolated);
    if (isolatedDepartures.length) {
      this.renderer.info.autoReset = false;
      this.renderer.info.reset();
    }
    this.renderer.render(this.scene, this.camera);
    if (isolatedDepartures.length) {
      // Render over the current frame with its original local lights, preserving
      // the same depth buffer, fade, and aggregate draw diagnostics.
      this.renderer.autoClear = false;
      for (const departing of isolatedDepartures) this.renderer.render(departing.group, this.camera);
      this.renderer.autoClear = true;
      this.renderer.info.autoReset = true;
    }
    this.frameCount += 1;
    if (now - this.frameWindowStart >= 2000) {
      const fps = Math.round(this.frameCount * 1000 / (now - this.frameWindowStart));
      window.__OTHER_WORLDS__ = {
        ready: true,
        view: this.currentView,
        planet: this.currentPlanet?.pl_name ?? null,
        fps,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        systems: this.catalogue.systems.size,
        planets: this.catalogue.planets.length,
        solarEpoch: this.currentSolarEpoch,
        issEpoch: this.currentIssEpoch,
        moonEpoch: this.currentMoonEpoch,
        gaiaYearOffset: this.currentGaiaYearOffset,
        gaiaObserver: this.currentGaiaObserver,
        camera: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z, targetX: this.controls.target.x, targetY: this.controls.target.y, targetZ: this.controls.target.z },
        transitioning: this.transition !== null,
      };
      this.frameCount = 0;
      this.frameWindowStart = now;
    }
    if (!this.ready) {
      this.ready = true;
      this.container.dataset.ready = 'true';
      window.__OTHER_WORLDS__ = {
        ready: true,
        view: this.currentView,
        planet: this.currentPlanet?.pl_name ?? null,
        fps: 0,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        systems: this.catalogue.systems.size,
        planets: this.catalogue.planets.length,
        solarEpoch: this.currentSolarEpoch,
        issEpoch: this.currentIssEpoch,
        moonEpoch: this.currentMoonEpoch,
        gaiaYearOffset: this.currentGaiaYearOffset,
        gaiaObserver: this.currentGaiaObserver,
        camera: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z, targetX: this.controls.target.x, targetY: this.controls.target.y, targetZ: this.controls.target.z },
        transitioning: this.transition !== null,
      };
    }
  }

  dispose(): void {
    this.setNarrativeReceded(false);
    this.stopSolarPlayback(false);
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.frameObserver.disconnect();
    document.removeEventListener('visibilitychange', this.resetFrameClock);
    this.renderer.domElement.removeEventListener('pointerdown', this.beginInteraction, { capture: true });
    this.renderer.domElement.removeEventListener('wheel', this.beginInteraction, { capture: true });
    this.renderer.domElement.removeEventListener('wheel', this.handleBoundaryWheel);
    this.controls.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.contextLost);
    this.clearHover();
    this.scene.remove(this.hoverRing);
    this.hoverRing.geometry.dispose();
    (this.hoverRing.material as THREE.Material).dispose();
    this.tooltip.remove();
    this.homeCue.remove();
    this.rangeCue.remove();
    this.boundaryCue.remove();
    disposeGroup(this.content);
    this.departing.forEach((departing) => disposeGroup(departing.group));
    this.departing = [];
    this.spriteTexture.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

export default function Scene(props: SceneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<WorldEngine | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    if (!containerRef.current) return;
    try {
      engineRef.current = new WorldEngine(containerRef.current, props.catalogue, {
        onSelect: (planet) => latest.current.onSelect(planet),
        onGaiaSelect: (star) => latest.current.onGaiaSelect(star),
        onSolarApproach: (body) => latest.current.onSolarApproach(body),
        onCameraChange: (camera) => latest.current.onCameraChange(camera),
        onSolarPlaybackFrame: (epoch) => latest.current.onSolarPlaybackFrame(epoch),
        onSolarPlaybackReadout: (epoch) => latest.current.onSolarPlaybackReadout(epoch),
        onSolarPlaybackCommit: (epoch) => latest.current.onSolarPlaybackCommit(epoch),
        onBoundaryTravel: (direction) => latest.current.onBoundaryTravel(direction),
        onFailure: () => latest.current.onFailure(),
      }, props.reducedMotion, props.lowPower);
      engineRef.current.setView(props.view, props.planet, props.solarEpoch, props.issEpoch, props.moonEpoch, props.gaiaYearOffset, props.gaiaObserver);
      if (props.view === 'solar') engineRef.current.setSolarApproach(props.solarApproach);
      props.onReady();
    } catch (error) {
      console.warn('WebGL scene unavailable; using static reconstruction.', error);
      props.onFailure();
    }
    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
    // The engine is created once; prop changes flow through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.setCatalogue(props.catalogue);
    engineRef.current?.setView(props.view, props.planet, props.solarEpoch, props.issEpoch, props.moonEpoch, props.gaiaYearOffset, props.gaiaObserver);
    if (props.view === 'solar') engineRef.current?.setSolarApproach(props.solarApproach);
    if (props.view === 'planet') engineRef.current?.setCamera(props.cameraState);
  }, [props.view, props.planet, props.catalogue]);

  useEffect(() => {
    engineRef.current?.setSolarEpoch(props.solarEpoch);
  }, [props.solarEpoch]);

  useEffect(() => {
    engineRef.current?.setSolarPlaying(props.solarPlaying, props.solarPlaybackRate);
  }, [props.solarPlaying, props.solarPlaybackRate]);

  useEffect(() => {
    if (props.view === 'solar') engineRef.current?.setSolarApproach(props.solarApproach);
  }, [props.solarApproach, props.view]);

  useEffect(() => {
    if (props.fitRequest > 0) {
      engineRef.current?.setSolarApproach(null);
      engineRef.current?.fitCurrentView();
    }
  }, [props.fitRequest]);

  useEffect(() => {
    engineRef.current?.setIssEpoch(props.issEpoch);
  }, [props.issEpoch]);

  useEffect(() => {
    engineRef.current?.setMoonEpoch(props.moonEpoch);
  }, [props.moonEpoch]);

  useEffect(() => {
    engineRef.current?.setGaiaYearOffset(props.gaiaYearOffset);
  }, [props.gaiaYearOffset]);

  useEffect(() => {
    engineRef.current?.setGaiaObserver(props.gaiaObserver);
  }, [props.gaiaObserver]);

  useEffect(() => {
    engineRef.current?.setGalacticFrame(props.galacticFrame);
  }, [props.galacticFrame, props.view]);

  useEffect(() => {
    engineRef.current?.setCamera(props.cameraState);
  }, [props.cameraState]);

  return <div className="scene-canvas" ref={containerRef} data-testid="scene" />;
}
