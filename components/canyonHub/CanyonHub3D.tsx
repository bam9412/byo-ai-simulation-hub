"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { CanyonHubProps } from "./CanyonHub";
import CanyonHub from "./CanyonHub";
import ClassicCanvasBoard from "../ClassicCanvasBoard";
import TouchJoystick from "./TouchJoystick";
import { applyHudLayout, applyHudPosition, clampHudPosition, clearHudLayout, clearHudPositions, collectHudPositions, reanchorHudPositions, recordHudPosition, detectDisplayMode, hudBounds, hudRootPosition, loadHudLayout, orientationOf, hudLayoutKey, saveHudLayout, visibleViewport, HUD_EDIT_CLASS, type HudLayout } from "../../lib/hudLayout";
import SecretRoomPanel from "./SecretRoomPanel";
import BugReportForm from "../BugReportForm";
import { useGamepadClose } from "../../lib/useGamepadClose";
import { buildCanyonWorld, createRifle, createPilotFigure, loadCanyonModels } from "./CanyonWorld3D";
import { ARMOR_COLORS, dedupeShots, findShotTarget, type PlayerShot } from "../../lib/canyonHub/presence";
import { createTrack, pushSample, sampleTrack, type SmoothTrack } from "../../lib/canyonHub/remoteSmooth";
import { CANCEL_KEYS, INTERACT_KEYS, MOVE_KEYS, RUN_KEYS, anyPressed, combineMove, firstGamepad, gamepadFire, gamepadLook, gamepadVector, keyboardVector, pressedEdge } from "../../lib/canyonHub/input";
import { DEFAULT_BOUNDS, cameraRelativeMove, facingYaw, nearestStationAtHeight, resolveWalkableHeight, stepPlayer, stepVertical, applyClimbSlope, type Vec2 } from "../../lib/canyonHub/movement";
import { MeshCollider } from "../../lib/canyonHub/meshCollider";
import { createEchoRig, type EchoRig } from "../../lib/canyonHub/echoPatrol";
import { hubStations, PLAYER_SPAWN, SECRET_DOOR_ID } from "../../lib/canyonHub/stations";
import { terrainHeight, resolveBaseCollisions, resolveCanyonWallCollision } from "../../lib/canyonHub/terrain";
import { GHOST_ENTER_RADIUS, GHOST_MAX_SPEED, createGhostState, ghostBob, ghostCannonForShot, pickEnterVehicle, stepGhost, vehicleExitSpot } from "../../lib/canyonHub/ghostVehicle";
import { createCanyonSky, createOrbitalSky } from "../../lib/canyonHub/skyEnvironment";
import {
  DEFAULT_WORLD_THEME,
  loadWorldTheme,
  saveWorldTheme,
  toggleWorldTheme,
  WORLD_THEME_BACKGROUNDS,
  WORLD_THEME_LABELS,
  type WorldThemeId,
} from "../../lib/canyonHub/worldTheme";
import { HIDDEN_SIM_INTERVAL_MS, catchUpSteps, loadEcoSetting, pixelRatioFor, renderState, saveEcoSetting, shadowMapSizeFor, shouldRender, shouldUpdateShadows } from "../../lib/canyonHub/renderBudget";
import { nextWanderTarget, wanderHeight } from "../../lib/canyonHub/wander";
import { createBotNav, stepBot } from "../../lib/canyonHub/botObstacles";
import { VoiceClient, type VoiceMode } from "../../lib/canyonHub/voiceClient";
import { notifyBotRespawn } from "../../lib/canyonHub/respawnVoice";
import { ACTIONS, ACTION_LABELS, BINDING_KEY, DEFAULT_BINDINGS, DEFAULT_GAMEPAD, DEFAULT_MOUSE, LEGACY_BINDING_KEYS, defaultInputBindings, keyLabel, loadInputBindingsSafe, mouseLabel, padLabel, rebind, rebindButton, type Action, type Bindings } from "../../lib/canyonHub/bindings";
import { DEFAULT_THIRD_PERSON_CAMERA_PRESET, loadThirdPersonCameraPreset, THIRD_PERSON_CAMERA_KEY, THIRD_PERSON_CAMERA_PRESETS, type ThirdPersonCameraPreset } from "../../lib/canyonHub/cameraPresets";
import {
  compressWorkstationImage,
  DEFAULT_WORKSTATION_SCREEN_URL,
  loadWorkstationScreenUrl,
  saveWorkstationScreenUrl,
} from "../../lib/canyonHub/workstationScreen";
import {
  canFireWeapon,
  computeSplashDamage,
  consumeGrenade,
  consumeWeaponAmmo,
  createInitialInventory,
  cycleWeapon,
  GRENADES,
  PICKUP_PADS,
  PICKUP_RESPAWN_MS,
  pickupGrenade,
  pickupWeapon,
  scopeFovFor,
  selectWeapon,
  toggleGrenadeType,
  WEAPONS,
  type GrenadeType,
  type WeaponId,
  type WeaponInventory,
} from "../../lib/canyonHub/weapons";
import {
  createGrenadeMesh,
  createPickupPadMesh,
  createWeaponModel,
  playExplosionSound,
  playGrenadeBounce,
  playPickupSound,
  playPlasmaStick,
  playWeaponSound,
  type WeaponModel,
} from "../../lib/canyonHub/weaponModels";
import { chooseTrooperState, createTrooperInstance, loadTrooperAssets, TROOPER_GROUND_OFFSET, type TrooperAssets } from "../../lib/canyonHub/trooperModel";
import { GHOST_FOOTPRINT, ROVER_FOOTPRINT, resolveVehicleMeshMove, vehicleSupportHeight, vehicleGroundPose } from "../../lib/canyonHub/vehicleCollision";
import { GHOST_PILOT_SEAT, ROVER_DRIVER_SEAT, type VehiclePoseKind } from "../../lib/canyonHub/vehiclePose";
import {
  applyDamage,
  BOT_HIT_DAMAGE,
  createHealthState,
  DAMAGE_FLASH_MS,
  hpBarColor,
  hpFraction,
  isHitFlashing,
  MAX_HP,
  PLAYER_HIT_DAMAGE,
  remainingRespawnSeconds,
  RESPAWN_MS,
  SPAWN_PROTECT_MS,
  tickRespawn,
  type HealthState,
} from "../../lib/canyonHub/combatHealth";

type ViewMode = "first" | "third";
const VIEW_KEY = "canyonHub.view";
const HUD_LAYOUT_BASE = "canyonHub.hudLayout.v2";
const HUD_LAYOUT_LEGACY = "canyonHub.hudLayout.v1";
const HUD_ITEM_SELECTOR = "[data-layout]";
type RemotePlayer = { clientId: string; name: string; color: string; x: number; y: number; z: number; yaw: number; moving: boolean; holstered?: boolean; shots?: PlayerShot[]; hp?: number; down?: boolean };
type PlayerIdentity = { name: string; color: string };

// Arrange HUD stores dragged positions as CSS custom properties + the "hud-dragged" class
// (see app/globals.css). React's own inline position/left/top/right/bottom/transform styles are
// never overwritten or removed, so clearing a drag override always falls back to the React/CSS
// defaults in both portrait and landscape (removing them dropped controls into normal flow and
// pushed the canvas down, leaving a tan bar after rotation).
export default function CanyonHub3D({ bots, phone, onOpenBot, skirmish, worldStatus, worldUpdated, onShootout, aiming, onToggleAiming, soundOn, onToggleSound, fightsOn, onToggleFights, onOpenTray, onOpenHelp, onSwitchToClassic }: CanyonHubProps) {
  const skirmishRef = useRef<CanyonHubProps["skirmish"]>(skirmish); skirmishRef.current = skirmish;
  const soundOnRef = useRef(soundOn); soundOnRef.current = soundOn;
  const [workstationScreenUrl, setWorkstationScreenUrl] = useState<string>(DEFAULT_WORKSTATION_SCREEN_URL);
  const workstationScreenUrlRef = useRef(workstationScreenUrl);
  workstationScreenUrlRef.current = workstationScreenUrl;
  const setWorkstationScreenRef = useRef<((url: string) => void) | null>(null);
  const [wsUrlDraft, setWsUrlDraft] = useState("");
  const [wsScreenMsg, setWsScreenMsg] = useState("");
  const [inventory, setInventory] = useState<WeaponInventory>(() => createInitialInventory());
  const inventoryRef = useRef<WeaponInventory>(inventory);
  inventoryRef.current = inventory;
  const [pickupToast, setPickupToast] = useState("");
  const pickupToastTimerRef = useRef<number | null>(null);
  const [scoped, setScoped] = useState(false);
  const [sprintTouchActive, setSprintTouchActive] = useState(false);
  const scopedRef = useRef(false);
  scopedRef.current = scoped;
  const throwGrenadeRef = useRef<() => void>(() => {});
  const showPickupToast = useCallback((msg: string) => {
    setPickupToast(msg);
    if (pickupToastTimerRef.current !== null) window.clearTimeout(pickupToastTimerRef.current);
    pickupToastTimerRef.current = window.setTimeout(() => setPickupToast(""), 2400);
  }, []);
  const clearZoom = useCallback(() => {
    if (!scopedRef.current) return;
    scopedRef.current = false;
    setScoped(false);
  }, []);
  const updateInventory = useCallback((next: WeaponInventory) => {
    const weaponChanged = next.active !== inventoryRef.current.active;
    inventoryRef.current = next;
    setInventory(next);
    // Switching weapons always drops zoom (every gun can zoom now).
    if (weaponChanged) clearZoom();
  }, [clearZoom]);
  const applyWorkstationScreen = useCallback((url: string | null) => {
    const saved = saveWorkstationScreenUrl(url);
    workstationScreenUrlRef.current = saved;
    setWorkstationScreenUrl(saved);
    setWorkstationScreenRef.current?.(saved);
  }, []);
  useEffect(() => {
    const loaded = loadWorkstationScreenUrl();
    workstationScreenUrlRef.current = loaded;
    setWorkstationScreenUrl(loaded);
    if (loaded !== DEFAULT_WORKSTATION_SCREEN_URL && !loaded.startsWith("data:")) setWsUrlDraft(loaded);
  }, []);
  const host = useRef<HTMLDivElement>(null), touch = useRef<Vec2>({ x: 0, z: 0 });
  const keys = useRef(new Set<string>()), player = useRef<Vec2>({ ...PLAYER_SPAWN }), playerY = useRef(terrainHeight(PLAYER_SPAWN.x, PLAYER_SPAWN.z));
  const yaw = useRef(0), characterYaw = useRef(0), pitch = useRef(-0.08), pointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const modeRef = useRef<ViewMode>("first"), secretRef = useRef(false), identityOpenRef = useRef(false), nearRef = useRef<ReturnType<typeof nearestStationAtHeight>>(null), padPrev = useRef([false, false, false, false]), padExtraPrev = useRef([false, false, false, false]), padHolsterPrev = useRef(false), padSlotPrev = useRef([false, false, false, false]);
  const interactRef = useRef<() => void>(() => {});
  const clientId = useRef(""), identity = useRef<PlayerIdentity>({ name: "Pilot", color: ARMOR_COLORS[0] }), syncBusy = useRef(false), remoteSnapshot = useRef<RemotePlayer[]>([]), localMoving = useRef(false);
  const shots = useRef<PlayerShot[]>([]), holsteredRef=useRef(false), lastShot=useRef(0);
  const pendingHits = useRef<{ shot: string; target: string }[]>([]), remoteSnapAt = useRef(Date.now()), pvpYou = useRef<{ hp: number; down: boolean; hits: number; respawns: number } | null>(null);
  const fireTouch=useRef(false), jumpTouch=useRef(false), sprintTouch=useRef(false), sprintPointer=useRef<number | null>(null), verticalVelocity=useRef(0), grounded=useRef(true);
  const voiceClient = useRef<VoiceClient | null>(null), voicePeers = useRef(new Set<string>()), voiceModeRef = useRef<VoiceMode>("radio");
  const mouseFire=useRef(false), mouseMoveHeld=useRef(false), mouseSprintHeld=useRef(false), mouseBackHeld=useRef(false), mouseLeftHeld=useRef(false), mouseRightHeld=useRef(false);
  const bindingsRef = useRef<Bindings>({ ...DEFAULT_BINDINGS });
  const gamepadRef = useRef({ ...DEFAULT_GAMEPAD }), mouseRef = useRef({ ...DEFAULT_MOUSE });
  const mouseLookEnabledRef=useRef(false);
  const [online, setOnline] = useState(1), [identityOpen, setIdentityOpen] = useState(false), [identityDraft, setIdentityDraft] = useState<PlayerIdentity>(identity.current);
  const [, setIdentityReady] = useState(false);
  const padConnected = useGamepadClose({ anyOpen: false, onClose: () => {} });
  useEffect(() => { const onCancel = () => { setSecretOpen(false); setIdentityOpen(false); setSettingsOpen(false); setBugReportOpen(false); }; window.addEventListener("outpost:controller-cancel", onCancel); return () => window.removeEventListener("outpost:controller-cancel", onCancel); }, []);
  const [near, setNear] = useState(nearRef.current), [settingsOpen,setSettingsOpen]=useState(false), [bugReportOpen,setBugReportOpen]=useState(false), [secretOpen, setSecretOpen] = useState(false), [fallback, setFallback] = useState(false), [mode, setMode] = useState<ViewMode>("first"), [holstered,setHolstered]=useState(false);
  const [bindings,setBindings]=useState<Bindings>({ ...DEFAULT_BINDINGS }),[bindingTarget,setBindingTarget]=useState<Action|null>(null),[bindingError,setBindingError]=useState(""),[captureKind,setCaptureKind]=useState<"keyboard"|"gamepad"|"mouse"|null>(null);
  const [layoutEdit,setLayoutEdit]=useState(false);
  const [ecoMode, setEcoMode] = useState(false); const ecoModeRef = useRef(false);
  useEffect(() => { const on = loadEcoSetting(typeof localStorage === "undefined" ? null : localStorage); ecoModeRef.current = on; setEcoMode(on); }, []);
  const toggleEcoMode = () => { const next = !ecoModeRef.current; ecoModeRef.current = next; setEcoMode(next); saveEcoSetting(typeof localStorage === "undefined" ? null : localStorage, next); };
  const [worldTheme, setWorldTheme] = useState<WorldThemeId>(DEFAULT_WORLD_THEME);
  const [worldThemeReady, setWorldThemeReady] = useState(false);
  useEffect(() => {
    const loaded = loadWorldTheme(
      typeof localStorage === "undefined" ? null : localStorage,
      typeof window === "undefined" ? "" : window.location.search,
    );
    setWorldTheme(loaded);
    setWorldThemeReady(true);
  }, []);
  const toggleTheme = useCallback(() => {
    setWorldTheme(prev => {
      const next = toggleWorldTheme(prev);
      saveWorldTheme(next, typeof localStorage === "undefined" ? null : localStorage);
      return next;
    });
  }, []);
  const roverPoseRef = useRef<{ x: number; z: number; yaw: number } | null>(null);
  const ghostPoseRef = useRef<{ x: number; z: number; yaw: number } | null>(null);
  const [touchDevice,setTouchDevice]=useState(false); useEffect(()=>{setTouchDevice((navigator.maxTouchPoints||0)>0||Boolean(window.matchMedia?.("(pointer: coarse)").matches));},[]); const touchControls = phone || touchDevice;
  // Viewport / display-mode changes never delete a layout: clear the applied overrides and
  // re-apply the layout saved for the current display mode (browser vs installed app) + orientation,
  // clamped inside the visible area. Mobile browser bars showing/hiding only re-clamp.
  const hudSavedRef = useRef<HudLayout>({});
  const hudSlotRef = useRef<string>("");
  const hudApplySaved = () => {
    const root = host.current; if (!root) return;
    const mode = detectDisplayMode(window); const vp = visibleViewport(window); const orient = orientationOf(vp.width, vp.height);
    const slot = hudLayoutKey(HUD_LAYOUT_BASE, mode, orient);
    let store: Storage | null = null; try { store = localStorage; } catch {}
    if (slot !== hudSlotRef.current) { hudSlotRef.current = slot; hudSavedRef.current = loadHudLayout(store, HUD_LAYOUT_BASE, HUD_LAYOUT_LEGACY, mode, orient, vp); }
    clearHudPositions(root, HUD_ITEM_SELECTOR);
    hudSavedRef.current = applyHudLayout(root, HUD_ITEM_SELECTOR, "data-layout", hudSavedRef.current, window);
    reanchorHudPositions(root, HUD_ITEM_SELECTOR, "data-layout", hudSavedRef.current);
  };
  const hudApplySavedRef = useRef(hudApplySaved); hudApplySavedRef.current = hudApplySaved;
  useEffect(() => {
    let raf = 0;
    const onResize = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => hudApplySavedRef.current()); };
    window.addEventListener("resize", onResize); window.addEventListener("orientationchange", onResize); window.visualViewport?.addEventListener("resize", onResize);
    const queries = ["(display-mode: standalone)", "(display-mode: fullscreen)"].map(q => { try { return window.matchMedia(q); } catch { return null; } });
    const onMode = () => { hudSlotRef.current = ""; onResize(); };
    queries.forEach(q => q?.addEventListener?.("change", onMode));
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", onResize); window.removeEventListener("orientationchange", onResize); window.visualViewport?.removeEventListener("resize", onResize); queries.forEach(q => q?.removeEventListener?.("change", onMode)); };
  }, []);
  const [cameraPreset,setCameraPreset]=useState<ThirdPersonCameraPreset>(DEFAULT_THIRD_PERSON_CAMERA_PRESET);
  const cameraPresetRef=useRef<ThirdPersonCameraPreset>(DEFAULT_THIRD_PERSON_CAMERA_PRESET); cameraPresetRef.current=cameraPreset;
  const [mouseLookAvailable, setMouseLookAvailable] = useState(false), [mouseLookEnabled, setMouseLookEnabled] = useState(false), [pointerLocked, setPointerLocked] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState("Off"), [voiceJoined, setVoiceJoined] = useState(false), [voiceMuted, setVoiceMuted] = useState(false), [voiceMode, setVoiceMode] = useState<VoiceMode>("radio"), [localSpeaking, setLocalSpeaking] = useState(false);
  const [playerHp, setPlayerHp] = useState(MAX_HP), [playerRespawnSec, setPlayerRespawnSec] = useState(0), [damageFlash, setDamageFlash] = useState(false);
  const [nearRover, setNearRover] = useState(false), [drivingRover, setDrivingRover] = useState(false);
  const nearRoverRef = useRef(false), drivingRoverRef = useRef(false);
  const [nearGhost, setNearGhost] = useState(false), [drivingGhost, setDrivingGhost] = useState(false);
  const nearGhostRef = useRef(false), drivingGhostRef = useRef(false);
  const toggleGhostRef = useRef<() => void>(() => {});
  const toggleRoverRef = useRef<() => void>(() => {});
  const [showVehicleHint, setShowVehicleHint] = useState(false);
  // Auto-hide the piloting/driving instructions banner 4s after entering a vehicle; Exit buttons stay visible.
  useEffect(() => {
    if (!drivingRover && !drivingGhost) { setShowVehicleHint(false); return; }
    setShowVehicleHint(true);
    const t = window.setTimeout(() => setShowVehicleHint(false), 4000);
    return () => window.clearTimeout(t);
  }, [drivingRover, drivingGhost]);
  const roverXZRef = useRef({ x: 10, z: 14 }), ghostXZRef = useRef({ x: -10, z: -22 });
  const botHudRef = useRef<HTMLDivElement>(null);
  const playerDownRef = useRef(false);
  const stations = useMemo(() => hubStations(), []);
  secretRef.current = secretOpen; identityOpenRef.current = identityOpen; modeRef.current = mode; mouseLookEnabledRef.current = mouseLookEnabled;
  const interact = useCallback(() => {
    if (drivingRoverRef.current) { toggleRoverRef.current(); return; }
    if (drivingGhostRef.current) { toggleGhostRef.current(); return; }
    if ((nearRoverRef.current || nearGhostRef.current) && !nearRef.current && !secretRef.current) {
      const pick = pickEnterVehicle(player.current, roverXZRef.current, ghostXZRef.current, nearRoverRef.current ? 4.5 : 0, nearGhostRef.current ? GHOST_ENTER_RADIUS : 0);
      if (pick === "ghost") toggleGhostRef.current(); else if (pick === "rover") toggleRoverRef.current();
      return;
    }
    const s = nearRef.current;
    if (!s || secretRef.current) return;
    if (s.id === SECRET_DOOR_ID) setSecretOpen(true);
    else if (s.id === "settings") setSettingsOpen(true);
    else onOpenBot(s.id);
  }, [onOpenBot]);
  interactRef.current = interact;
  useEffect(() => {
    try { let id = sessionStorage.getItem("outpost.canyon.clientId"); if (!id) { id = crypto.randomUUID().replace(/-/g, ""); sessionStorage.setItem("outpost.canyon.clientId", id); } clientId.current = id; const saved = JSON.parse(localStorage.getItem("outpost.canyon.identity") || "null"); if (saved && typeof saved.name === "string" && ARMOR_COLORS.includes(saved.color)) identity.current = { name: Array.from(saved.name).slice(0, 20).join("") || "Pilot", color: saved.color };const holster=localStorage.getItem("canyonHub.holstered")==="1";holsteredRef.current=holster;setHolstered(holster);setIdentityReady(true); } catch { clientId.current = `tab_${Math.random().toString(36).slice(2)}_${Date.now()}`; }
  }, []);
  useEffect(() => { try { for (const k of LEGACY_BINDING_KEYS) localStorage.removeItem(k); const loaded=loadInputBindingsSafe(localStorage.getItem(BINDING_KEY)); const b=loaded.bindings; bindingsRef.current=b.keyboard;gamepadRef.current=b.gamepad;mouseRef.current=b.mouse;setBindings(b.keyboard);setBindRev(v=>v+1); if(loaded.reset){localStorage.setItem(BINDING_KEY,JSON.stringify(b));setBindingNotice("Conflicting controls were found and reset to defaults.");} } catch {} }, []);
  useEffect(() => { try { setCameraPreset(loadThirdPersonCameraPreset(localStorage.getItem(THIRD_PERSON_CAMERA_KEY))); } catch {} }, []);
  const chooseCameraPreset=(preset:ThirdPersonCameraPreset)=>{setCameraPreset(preset);try{localStorage.setItem(THIRD_PERSON_CAMERA_KEY,preset);}catch{}};
  useEffect(() => { hudApplySavedRef.current(); }, []);
  useEffect(() => {
    const root = host.current; if (!root) return;
    root.classList.toggle(HUD_EDIT_CLASS, layoutEdit);
    if (!layoutEdit) return;
    let drag: { id: string; el: HTMLElement; dx: number; dy: number; pointerId: number } | null = null;
    const persist = () => {
      const mode = detectDisplayMode(window); const vp = visibleViewport(window); const orient = orientationOf(vp.width, vp.height);
      if (drag && drag.el.isConnected) hudSavedRef.current = recordHudPosition(root, drag.el, drag.id, hudSavedRef.current, window);
      reanchorHudPositions(root, HUD_ITEM_SELECTOR, "data-layout", hudSavedRef.current);
      let store: Storage | null = null; try { store = localStorage; } catch {}
      saveHudLayout(store, HUD_LAYOUT_BASE, mode, orient, hudSavedRef.current, vp);
    };
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest("[role=dialog]") || t?.closest("[data-testid=hub-arrange-bar]")) return;
      const target = t?.closest<HTMLElement>("[data-layout]");
      if (!target || !root.contains(target) || target === root) return;
      e.preventDefault(); e.stopPropagation();
      const rect = target.getBoundingClientRect();
      drag = { id: target.dataset.layout || "", el: target, dx: e.clientX - rect.left, dy: e.clientY - rect.top, pointerId: e.pointerId };
      try { target.setPointerCapture?.(e.pointerId); } catch {}
    };
    const move = (e: PointerEvent) => {
      const d = drag; if (!d || e.pointerId !== d.pointerId) return;
      const el = d.el; if (!el.isConnected) { drag = null; return; }
      e.preventDefault();
      const b = root.getBoundingClientRect(), bounds = hudBounds(root, window), r = el.getBoundingClientRect();
      const want = clampHudPosition(e.clientX - b.left - root.clientLeft - d.dx, e.clientY - b.top - root.clientTop - d.dy, r.width, r.height, bounds.width, bounds.height);
      applyHudPosition(el, root, want.x, want.y);
      persist();
    };
    // pointerup / pointercancel only end the drag; the item always stays where it was dropped (clamped on screen).
    const up = (e: PointerEvent) => { if (drag && e.pointerId === drag.pointerId) { persist(); drag = null; } };
    // Swallow the click that follows a drag/tap so buttons (theme, settings, view...) never toggle while arranging.
    const click = (e: MouseEvent) => { const t = e.target as Element | null; if (t?.closest("[role=dialog]") || t?.closest("[data-testid=hub-arrange-bar]")) return; if (t?.closest("[data-layout]")) { e.preventDefault(); e.stopPropagation(); } };
    root.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    root.addEventListener("click", click, true);
    return () => {
      root.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
      root.removeEventListener("click", click, true);
    };
  }, [layoutEdit]);
  useEffect(() => { const root = host.current; return () => { root?.classList.remove(HUD_EDIT_CLASS); }; }, []);
  const [bindRev,setBindRev]=useState(0),[bindingNotice,setBindingNotice]=useState("");
  const saveAll=()=>{try{localStorage.setItem(BINDING_KEY,JSON.stringify({keyboard:bindingsRef.current,gamepad:gamepadRef.current,mouse:mouseRef.current}));}catch{}};
  const saveBinding = (action: Action, code: string) => {
    const result=rebind(bindingsRef.current,action,code);
    bindingsRef.current=result.bindings;setBindings(result.bindings);setBindingTarget(null);setCaptureKind(null);setBindingError("");setBindingNotice(result.swapped?`Swapped: ${ACTION_LABELS[result.swapped]} now uses ${keyLabel(result.bindings[result.swapped])}.`:"");saveAll();
  };
  useEffect(()=>{if(!bindingTarget||captureKind!=="keyboard")return;const capture=(e:KeyboardEvent)=>{e.preventDefault();e.stopPropagation();saveBinding(bindingTarget,e.code);};window.addEventListener("keydown",capture,true);return()=>window.removeEventListener("keydown",capture,true);},[bindingTarget,captureKind]);
  useEffect(()=>{if(!bindingTarget||captureKind!=="gamepad")return;let prev=false;const id=window.setInterval(()=>{const pad=firstGamepad(navigator.getGamepads?.());const buttons=pad?.buttons??[];const i=buttons.findIndex(b=>b.pressed||(b.value??0)>.6);if(i>=0&&!prev){const r=rebindButton(gamepadRef.current,bindingTarget,i);{gamepadRef.current=r.bindings;setBindRev(v=>v+1);setBindingTarget(null);setCaptureKind(null);setBindingError("");setBindingNotice(r.swapped?`Swapped: ${ACTION_LABELS[r.swapped]} now uses ${padLabel(r.bindings[r.swapped])}.`:"");}}prev=i>=0;},60);return()=>window.clearInterval(id);},[bindingTarget,captureKind]);
  useEffect(()=>{if(!bindingTarget||captureKind!=="mouse")return;const capture=(e:MouseEvent)=>{e.preventDefault();e.stopPropagation();const r=rebindButton(mouseRef.current,bindingTarget,e.button);{mouseRef.current=r.bindings;setBindRev(v=>v+1);setBindingTarget(null);setCaptureKind(null);setBindingError("");setBindingNotice(r.swapped?`Swapped: ${ACTION_LABELS[r.swapped]} now uses ${mouseLabel(r.bindings[r.swapped])}.`:"");}};window.addEventListener("mousedown",capture,true);return()=>window.removeEventListener("mousedown",capture,true);},[bindingTarget,captureKind]);
  useEffect(() => { try { if (localStorage.getItem("canyonHub.voiceMode") === "proximity") { setVoiceMode("proximity"); voiceModeRef.current = "proximity"; } } catch {} }, []);
  useEffect(() => () => { void voiceClient.current?.leave(true); voiceClient.current = null; }, []);
  const joinVoice = useCallback(async () => {
    if (voiceClient.current || !clientId.current) return; setVoiceStatus("Connecting…");
    const client = new VoiceClient(clientId.current, { status: setVoiceStatus, speaking: (local, remotes) => { setLocalSpeaking(local); voicePeers.current = remotes; } }); voiceClient.current = client;
    try { client.setMode(voiceModeRef.current); await client.join(); setVoiceJoined(true); setVoiceMuted(false); } catch (error) { voiceClient.current = null; await client.leave(); setVoiceStatus(error instanceof Error ? error.message : "Voice unavailable"); }
  }, []);
  const leaveVoice = useCallback(async () => { const client = voiceClient.current; voiceClient.current = null; await client?.leave(); setVoiceJoined(false); setVoiceMuted(false); setLocalSpeaking(false); setVoiceStatus("Off"); }, []);
  const toggleVoiceMode = useCallback(() => { const next: VoiceMode = voiceModeRef.current === "radio" ? "proximity" : "radio"; voiceModeRef.current = next; setVoiceMode(next); voiceClient.current?.setMode(next); try { localStorage.setItem("canyonHub.voiceMode", next); } catch {} }, []);
  useEffect(() => { const media = window.matchMedia("(pointer: fine)"); const update = () => setMouseLookAvailable(media.matches && !phone); update(); media.addEventListener?.("change", update); return () => media.removeEventListener?.("change", update); }, [phone]);
  useEffect(() => {
    let stopped = false, last = 0;
    const sync = async () => { if (stopped || !clientId.current || syncBusy.current) return; const now = Date.now(); const wait = localMoving.current ? 120 : 1200; if (now - last < wait) return; last = now; syncBusy.current = true;
      try { const r = await fetch("/api/canyon/presence", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: clientId.current, ...identity.current, x: player.current.x, y: playerY.current, z: player.current.z, yaw: characterYaw.current, moving: localMoving.current, holstered:holsteredRef.current, shots:shots.current.slice(-8), hits: pendingHits.current.splice(0, 8) }) }); if (r.ok) { const data = await r.json(); remoteSnapshot.current = Array.isArray(data.players) ? data.players : []; remoteSnapAt.current = Date.now(); setOnline(Number(data.online) || 1); if (data.you) pvpYou.current = data.you; } } catch {} finally { syncBusy.current = false; }
    };
    const timer = window.setInterval(sync, 100); const leave = () => { if (!clientId.current) return; const body = new Blob([JSON.stringify({ clientId: clientId.current, leave: true })], { type: "application/json" }); try { navigator.sendBeacon("/api/canyon/presence", body); } catch { void fetch(`/api/canyon/presence?clientId=${encodeURIComponent(clientId.current)}`, { method: "DELETE", credentials: "same-origin", keepalive: true }).catch(() => {}); } };
    window.addEventListener("pagehide", leave); window.addEventListener("beforeunload", leave);
    return () => { stopped = true; window.clearInterval(timer); window.removeEventListener("pagehide", leave); window.removeEventListener("beforeunload", leave); leave(); };
  }, []);
  const toggleView = useCallback(() => { clearZoom(); setMode(v => { const next = v === "first" ? "third" : "first"; try { localStorage.setItem(VIEW_KEY, next); } catch {} return next; }); }, [clearZoom]);

  useEffect(() => {
    try { const saved = localStorage.getItem(VIEW_KEY); if (saved === "first" || saved === "third") setMode(saved); } catch {}
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!((document.createElement("canvas").getContext("webgl2")) || document.createElement("canvas").getContext("webgl")) || reduced.matches) setFallback(true);
    const change = () => setFallback(reduced.matches); reduced.addEventListener?.("change", change);
    return () => reduced.removeEventListener?.("change", change);
  }, []);
  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    const down = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const b = bindingsRef.current;
      if (MOVE_KEYS[e.code] || [b.move, b.moveBack, b.moveLeft, b.moveRight, b.interact, b.jump].includes(e.code)) e.preventDefault();
      if (e.code === b.camera && !e.repeat) { toggleView(); return; }
      const scopeOk = !drivingRoverRef.current && !drivingGhostRef.current && !playerDownRef.current && !holsteredRef.current;
      if (e.code === b.holster && !e.repeat) {
        holsteredRef.current = !holsteredRef.current;
        setHolstered(holsteredRef.current);
        clearZoom();
        try { localStorage.setItem("canyonHub.holstered", holsteredRef.current ? "1" : "0"); } catch {}
      }
      if (!e.repeat) {
        if (e.code === b.weapon1) updateInventory(selectWeapon(inventoryRef.current, "ar"));
        else if (e.code === b.weapon2) updateInventory(selectWeapon(inventoryRef.current, "pistol"));
        else if (e.code === b.weapon3) updateInventory(selectWeapon(inventoryRef.current, "sniper"));
        else if (e.code === b.weapon4) updateInventory(selectWeapon(inventoryRef.current, "rocket"));
        else if (e.code === b.nextWeapon) updateInventory(cycleWeapon(inventoryRef.current, 1));
        else if (e.code === b.grenadeType) updateInventory(toggleGrenadeType(inventoryRef.current));
        else if (e.code === b.grenade) throwGrenadeRef.current();
        else if (e.code === b.aim && scopeOk) {
          const next = !scopedRef.current;
          scopedRef.current = next;
          setScoped(next);
        }
      }
      if (e.code === b.interact && !e.repeat) interactRef.current();
      if (e.code === b.cancel) { setSecretOpen(false); setIdentityOpen(false); setSettingsOpen(false); setBugReportOpen(false); clearZoom(); }
      keys.current.add(e.code);
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.code), clear = () => keys.current.clear();
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", clear);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", clear); };
  }, [toggleView, clearZoom]);

  useEffect(() => {
    if (fallback || !worldThemeReady) return; const el = host.current; if (!el) return;
    const isOrbital = worldTheme === "orbital";
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }); } catch { setFallback(true); return; }
    renderer.setPixelRatio(pixelRatioFor(window.devicePixelRatio, ecoModeRef.current)); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = isOrbital ? 0.96 : 1.02;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.dataset.theme = worldTheme;
    renderer.domElement.style.cssText = "position:absolute;inset:0;display:block;width:100%;height:100%;touch-action:none;cursor:grab"; el.appendChild(renderer.domElement);
    const sunDir = (isOrbital ? new THREE.Vector3(-38, 56, 44) : new THREE.Vector3(-42, 62, 28)).normalize();
    const scene = new THREE.Scene();
    const sky = isOrbital ? createOrbitalSky(scene, sunDir) : createCanyonSky(scene, sunDir);
    scene.background = sky.fogColor.clone();
    scene.fog = new THREE.Fog(sky.fogColor.getHex(), isOrbital ? 110 : 85, isOrbital ? 290 : 235);
    // Sunlit sky/ground environment so PBR metal (bases/modules, Echo, Rover) reflects daylight cleanly.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(50, 24, 12); const envPos = envGeo.attributes.position, envColors: number[] = [];
    const envTop = new THREE.Color(isOrbital ? "#1b3f73" : "#3b78b8"), envHorizon = new THREE.Color(isOrbital ? "#7da8d6" : "#e8cfa9"), envGround = new THREE.Color(isOrbital ? "#445870" : "#a8703f");
    for (let i = 0; i < envPos.count; i++) { const y = envPos.getY(i); const c = y >= 0 ? envHorizon.clone().lerp(envTop, THREE.MathUtils.smoothstep(y, 0, 40)) : envHorizon.clone().lerp(envGround, THREE.MathUtils.smoothstep(-y, 0, 18)); const gain = isOrbital ? 0.98 : 1.15; envColors.push(c.r * gain, c.g * gain, c.b * gain); }
    envGeo.setAttribute("color", new THREE.Float32BufferAttribute(envColors, 3));
    const envDome = new THREE.Mesh(envGeo, new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true })); envScene.add(envDome);
    const envSun = new THREE.Mesh(new THREE.SphereGeometry(6, 12, 8), new THREE.MeshBasicMaterial({ color: isOrbital ? new THREE.Color(4.2, 4.5, 4.9) : new THREE.Color(6, 5.2, 4) })); envSun.position.copy(sunDir).multiplyScalar(42); envScene.add(envSun);
    const envTarget = pmrem.fromScene(envScene, 0.03); scene.environment = envTarget.texture; scene.environmentIntensity = isOrbital ? 0.68 : 0.82;
    envGeo.dispose(); (envDome.material as THREE.Material).dispose(); envSun.geometry.dispose(); (envSun.material as THREE.Material).dispose(); pmrem.dispose();
    if (isOrbital) {
      scene.add(new THREE.AmbientLight(0xc8dcf2, 0.22));
      scene.add(new THREE.HemisphereLight(0xbcd8f5, 0x3b4e66, 0.82));
      const fillDir = new THREE.DirectionalLight(0xb9d7f5, 0.26);
      fillDir.position.copy(sunDir).multiplyScalar(-80);
      fillDir.position.y = 48;
      scene.add(fillDir);
    } else {
      scene.add(new THREE.HemisphereLight(0xfff1d6, 0x7c553b, 1.25));
    }
    const sun = new THREE.DirectionalLight(isOrbital ? 0xf4f8ff : 0xffe0b0, isOrbital ? 1.95 : 2.85);
    sun.position.copy(sunDir).multiplyScalar(92);
    sun.castShadow = true;
    const shadowRes = phone ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowRes, shadowRes);
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.08;
    sun.shadow.camera.left = -96; sun.shadow.camera.right = 96; sun.shadow.camera.top = 80; sun.shadow.camera.bottom = -80; sun.shadow.camera.far = 230;
    scene.add(sun);
    const world = buildCanyonWorld(scene, stations, renderer, worldTheme);
    if (roverPoseRef.current) {
      world.rover.root.position.set(roverPoseRef.current.x, terrainHeight(roverPoseRef.current.x, roverPoseRef.current.z), roverPoseRef.current.z);
      world.rover.root.rotation.y = roverPoseRef.current.yaw;
    }
    if (ghostPoseRef.current) {
      world.ghost.root.position.set(ghostPoseRef.current.x, terrainHeight(ghostPoseRef.current.x, ghostPoseRef.current.z) + 0.55, ghostPoseRef.current.z);
      world.ghost.root.rotation.y = ghostPoseRef.current.yaw;
    }
    const bounds = { ...DEFAULT_BOUNDS, obstacles: world.worldObstacles };
    const meshCollider = new MeshCollider();
    const echoStation = stations.find(st => st.slug === "echo");
    const echoRig: EchoRig = createEchoRig(echoStation ? { x: echoStation.x, z: echoStation.z } : undefined);
    scene.add(echoRig.root);
    for (const cm of world.colliderMeshes) { meshCollider.addMesh(cm); cm.userData.outpostColliderBaked = true; }
    let canyonModels: { dispose: () => void; echo?: THREE.Object3D | null; setWorkstationScreen?: (url: string) => void; updateWorkstationDisplays?: (time: number, player?: { x: number; z: number }, remotes?: { x: number; z: number }[]) => void } | null = null;
    void loadCanyonModels(scene, world, stations, meshCollider, workstationScreenUrlRef.current, worldTheme).then(models => { if (sceneDisposed) models.dispose(); else { canyonModels = models; setWorkstationScreenRef.current = models.setWorkstationScreen ?? null; } }).catch(() => {});
    // Drivable Rover 4x4 state
    const roverPos = { x: world.rover.root.position.x, z: world.rover.root.position.z };
    world.rover.root.rotation.order = "YXZ"; world.ghost.root.rotation.order = "YXZ";
    let roverY = terrainHeight(roverPos.x, roverPos.z);
    let roverYaw = world.rover.root.rotation.y, roverSpeed = 0, roverSteer = 0, roverWheelSpin = 0;
    let roverBarrelSpin = 0, roverLastShot = 0, roverMuzzleUntil = 0, roverCamBlend = 0;
    let turretAudioCtx: AudioContext | null = null;
    const playRoverTurretShot = () => {
      if (!soundOnRef.current || typeof window === 'undefined') return;
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        if (!turretAudioCtx) turretAudioCtx = new Ctx();
        if (turretAudioCtx.state === 'suspended') void turretAudioCtx.resume();
        const t0 = turretAudioCtx.currentTime;
        const osc = turretAudioCtx.createOscillator();
        const gain = turretAudioCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(165 + Math.random() * 25, t0);
        osc.frequency.exponentialRampToValueAtTime(48, t0 + 0.065);
        gain.gain.setValueAtTime(0.16, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.075);
        osc.connect(gain); gain.connect(turretAudioCtx.destination);
        osc.start(t0); osc.stop(t0 + 0.08);
      } catch {}
    };
    toggleRoverRef.current = () => {
      if (playerDownRef.current) return;
      if (drivingRoverRef.current) {
        drivingRoverRef.current = false;
        setDrivingRover(false);
        roverSpeed *= 0.25;
        const exitX = THREE.MathUtils.clamp(roverPos.x - Math.cos(roverYaw) * 2.5, DEFAULT_BOUNDS.minX + 2, DEFAULT_BOUNDS.maxX - 2);
        const exitZ = THREE.MathUtils.clamp(roverPos.z + Math.sin(roverYaw) * 2.5, DEFAULT_BOUNDS.minZ + 2, DEFAULT_BOUNDS.maxZ - 2);
        player.current = { x: exitX, z: exitZ };
        playerY.current = vehicleSupportHeight(exitX, exitZ, roverY, meshCollider);
        verticalVelocity.current = 0; grounded.current = true;
      } else {
        clearZoom();
        drivingRoverRef.current = true;
        setDrivingRover(true);
        nearRoverRef.current = false;
        setNearRover(false);
        yaw.current = roverYaw + Math.PI;
      }
    };
    // Drivable Hover Ghost hover vehicle state
    let ghostState = createGhostState(world.ghost.root.position.x, world.ghost.root.position.z, world.ghost.root.rotation.y, terrainHeight(world.ghost.root.position.x, world.ghost.root.position.z));
    let ghostShotCount = 0, ghostLastShot = 0, ghostAudioFlip = 0;
    let ghostParkedTime = 0;
    // Surface under the Ghost: terrain, base floors/ramps, roof ramps & decks, gentle mountain benches.
    const ghostGroundAt = (x: number, z: number) => vehicleSupportHeight(x, z, ghostState.hoverY - 0.55, meshCollider);
    const supportAt = (x: number, z: number, py: number) => vehicleSupportHeight(x, z, py, meshCollider);
    const playGhostPlasmaShot = () => {
      if (!soundOnRef.current || typeof window === 'undefined') return;
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        if (!turretAudioCtx) turretAudioCtx = new Ctx();
        if (turretAudioCtx.state === 'suspended') void turretAudioCtx.resume();
        const t0 = turretAudioCtx.currentTime;
        const osc = turretAudioCtx.createOscillator();
        const gain = turretAudioCtx.createGain();
        osc.type = 'sine';
        ghostAudioFlip ^= 1;
        osc.frequency.setValueAtTime(920 + ghostAudioFlip * 80, t0);
        osc.frequency.exponentialRampToValueAtTime(260, t0 + 0.11);
        gain.gain.setValueAtTime(0.13, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
        osc.connect(gain); gain.connect(turretAudioCtx.destination);
        osc.start(t0); osc.stop(t0 + 0.13);
      } catch {}
    };
    toggleGhostRef.current = () => {
      if (playerDownRef.current || drivingRoverRef.current) return;
      if (drivingGhostRef.current) {
        drivingGhostRef.current = false;
        setDrivingGhost(false);
        ghostState = { ...ghostState, speed: ghostState.speed * 0.25, strafe: 0, boost: 0 };
        // Exit beside the Ghost, trying the left side first, then the right, skipping spots inside obstacles.
        const clear = (p: { x: number; z: number }) => bounds.obstacles.every(o => Math.hypot(p.x - o.x, p.z - o.z) > o.r + 0.6)
          && Math.hypot(p.x - roverPos.x, p.z - roverPos.z) > 2.4;
        let spot = vehicleExitSpot(ghostState, ghostState.yaw, 2.6);
        if (!clear(spot)) { const alt = vehicleExitSpot(ghostState, ghostState.yaw, -2.6); if (clear(alt)) spot = alt; }
        player.current = { x: spot.x, z: spot.z };
        playerY.current = vehicleSupportHeight(spot.x, spot.z, ghostState.hoverY - 0.55, meshCollider);
        verticalVelocity.current = 0; grounded.current = true;
      } else {
        clearZoom();
        drivingGhostRef.current = true;
        setDrivingGhost(true);
        nearGhostRef.current = false;
        setNearGhost(false);
        yaw.current = ghostState.yaw + Math.PI;
      }
    };
    const localFigure = createPilotFigure("#28313a"), playerRoot = localFigure.root;
    playerRoot.position.set(player.current.x, playerY.current + TROOPER_GROUND_OFFSET, player.current.z);
    playerRoot.rotation.y = characterYaw.current;
    scene.add(playerRoot);
    // Seat the local Pilot in a vehicle: attach to the vehicle node (Ghost hovering body / Rover root) at its seat.
    const seatPlayerInVehicle = (parent: THREE.Object3D, seat: { x: number; y: number; z: number }) => {
      if (playerRoot.parent !== parent) parent.add(playerRoot);
      playerRoot.position.set(seat.x, seat.y + TROOPER_GROUND_OFFSET, seat.z);
      playerRoot.rotation.set(0, Math.PI, 0);
    };
    const localProceduralMeshes: THREE.Mesh[] = []; localFigure.root.traverse(o => { if (o instanceof THREE.Mesh) localProceduralMeshes.push(o); });
    const weaponHolder = new THREE.Group();
    const heldWeapons: Record<WeaponId, WeaponModel> = {
      ar: createWeaponModel("ar"),
      pistol: createWeaponModel("pistol"),
      sniper: createWeaponModel("sniper"),
      rocket: createWeaponModel("rocket"),
    };
    for (const wid of ["ar", "pistol", "sniper", "rocket"] as const) {
      heldWeapons[wid].root.visible = wid === inventoryRef.current.active;
      weaponHolder.add(heldWeapons[wid].root);
    }
    const rifle = { root: weaponHolder, get muzzle() { return heldWeapons[inventoryRef.current.active].muzzle; }, dispose() {} };
    playerRoot.add(rifle.root); rifle.root.position.set(.48,1.12,-.38);
    type RigInstance = ReturnType<typeof createTrooperInstance>;
    let rigAssets: TrooperAssets | null = null, localRig: RigInstance | null = null, sceneDisposed = false;
    const botRigs = new Map<string, RigInstance>(), remoteRigs = new Map<string, RigInstance>();
    const botRifles = new Map<string, ReturnType<typeof createRifle>>(), remoteRifles = new Map<string, ReturnType<typeof createRifle>>();
    const activateRig = (parent: THREE.Group, meshes: THREE.Mesh[], color: string) => {
      if (!rigAssets) return null;
      try { const rig = createTrooperInstance(rigAssets, parent, color); meshes.forEach(m => m.visible = false); return rig; } catch { return null; }
    };
    void loadTrooperAssets().then(assets => {
      if (!assets || sceneDisposed) return;
      rigAssets = assets;
      localRig = activateRig(playerRoot, localProceduralMeshes, identity.current.color);
      if (localRig) localRig.attachRifle(rifle.root);
      for (const [id, group] of world.botGroups) if (group.figure) {
        const meshes: THREE.Mesh[] = []; group.figure.root.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
        const color = group.figure.armor.color.getStyle();
        const rig = activateRig(group.figure.root, meshes, color); if (rig) { botRigs.set(id, rig); const handRifle = createRifle(color); if (rig.attachRifle(handRifle.root)) botRifles.set(id, handRifle); else handRifle.dispose(); const pad = world.botGroups.get(id)?.root.getObjectByName("bot-procedural-pad"); if (pad) pad.visible = false; }
      }
      for (const [id, remote] of remotes) {
        const meshes: THREE.Mesh[] = []; remote.figure.root.traverse(o => { if (o instanceof THREE.Mesh && o !== remote.voiceRing) meshes.push(o); });
        const rig = activateRig(remote.figure.root, meshes, remote.target.color); if (rig) { remoteRigs.set(id, rig); const handRifle = createRifle(remote.target.color); if (rig.attachRifle(handRifle.root)) remoteRifles.set(id, handRifle); else handRifle.dispose(); }
      }
    }).catch(() => {});
    const viewWeaponHolder = new THREE.Group();
    const viewWeapons: Record<WeaponId, WeaponModel> = {
      ar: createWeaponModel("ar"),
      pistol: createWeaponModel("pistol"),
      sniper: createWeaponModel("sniper"),
      rocket: createWeaponModel("rocket"),
    };
    for (const wid of ["ar", "pistol", "sniper", "rocket"] as const) {
      viewWeapons[wid].root.visible = wid === inventoryRef.current.active;
      viewWeaponHolder.add(viewWeapons[wid].root);
    }
    const viewRifle = { root: viewWeaponHolder, get muzzle() { return viewWeapons[inventoryRef.current.active].muzzle; }, dispose() {} };
    const { torso, limbs } = localFigure;
    const remotes = new Map<string, { figure: ReturnType<typeof createPilotFigure>; target: RemotePlayer; label: THREE.Sprite; labelTexture: THREE.CanvasTexture; voiceRing: THREE.Mesh; track: SmoothTrack; seenSnap: number; hp: number; hpBar?: THREE.Mesh; hpBg?: THREE.Mesh }>();
    let remoteSeenSnap = 0, remoteSeenSnapAt = -1;
    let raf = 0, last = performance.now(), elapsed = 0, camYaw = yaw.current, camPitch = pitch.current, lastMode = modeRef.current, modeBlend = 1;
    const botState = new Map(stations.filter(s=>s.kind==="bot").map(s=>[s.id,{home:{x:s.x,z:s.z,level:s.level,base:s.base,slug:s.slug},target:{x:s.x,z:s.z},pause:Math.random()*3,turn:0,flash:0,nav:createBotNav(Math.floor(Math.random()*2))}]));
    const botHealth = new Map<string, HealthState>(stations.filter(s=>s.kind==="bot").map(s=>[s.id, createHealthState()]));
    const botDownAt = new Map<string, number>();
    const botReturnQueue: { at: number; fromId: string; color: string }[] = [];
    let echoAim: { x: number; z: number; until: number } | null = null;
    const echoColor = "#ffb347";
    const echoFire = (target: { x: number; y: number; z: number }, nowMs: number) => {
      if (!echoStation || botHealth.get(echoStation.id)?.knockedDown) return;
      const o = echoRig.muzzlePoint();
      const d = new THREE.Vector3(target.x - o.x, target.y - o.y, target.z - o.z);
      if (d.lengthSq() < 1e-6) return;
      d.normalize();
      spawnShot({ id: "echo_" + nowMs + "_" + Math.random().toString(36).slice(2, 6), ox: o.x, oy: o.y, oz: o.z, dx: d.x, dy: d.y, dz: d.z, t: nowMs, owner: echoStation.id } as PlayerShot, echoColor, { speed: 34, damage: 25 });
      burst(o.clone().addScaledVector(d, 0.4), "#ffd27a", 2.4);
      echoAim = { x: target.x, z: target.z, until: nowMs + 2600 };
      fightUntil = Math.max(fightUntil, nowMs + 8000);
    };
    const botLastReturnAt = new Map<string, number>();
    let playerHealth: HealthState = createHealthState();
    let playerSpawnProtectUntil = 0;
    let lastPlayerHpUi = MAX_HP, lastPlayerSecUi = 0, lastDamageFlashUi = false;
    playerDownRef.current = false;
    const damagePlayer3D = (dmg: number, nowMs: number) => {
      if (playerHealth.knockedDown || nowMs < playerSpawnProtectUntil) return;
      const res = applyDamage(playerHealth, dmg, nowMs, { respawnMs: RESPAWN_MS, flashMs: DAMAGE_FLASH_MS });
      if (res.applied <= 0) return;
      playerHealth = res.state;
      if (res.downed) {
        clearZoom();
        playerDownRef.current = true;
        if (drivingRoverRef.current) { drivingRoverRef.current = false; setDrivingRover(false); roverSpeed = 0; }
        if (drivingGhostRef.current) { drivingGhostRef.current = false; setDrivingGhost(false); ghostState = { ...ghostState, speed: 0, strafe: 0, boost: 0 }; }
        fireTouch.current = false;
        mouseFire.current = false;
        jumpTouch.current = false;
        sprintTouch.current = false;
        keys.current.clear();
      }
    };
    const botHudNodes = new Map<string, { wrap: HTMLDivElement; fill: HTMLDivElement; label: HTMLSpanElement }>();
    const botHudHost = botHudRef.current;
    if (botHudHost) {
      botHudHost.innerHTML = "";
      for (const s of stations.filter(st => st.kind === "bot")) {
        const wrap = document.createElement("div");
        wrap.dataset.testid = `hub-bot-hp-${s.slug}`;
        wrap.style.cssText = "position:absolute;display:none;transform:translate(-50%,-100%);pointer-events:none;flex-direction:column;align-items:center;gap:2px;";
        const label = document.createElement("span");
        label.style.cssText = "padding:1px 6px;border-radius:999px;background:rgba(18,12,8,0.88);color:#ffe8b8;border:1px solid rgba(255,255,255,0.38);font-size:10px;font-weight:800;white-space:nowrap;display:none;";
        const bar = document.createElement("div");
        bar.style.cssText = "width:50px;height:6px;border-radius:999px;background:rgba(12,10,8,0.82);border:1px solid rgba(255,255,255,0.45);overflow:hidden;";
        const fill = document.createElement("div");
        fill.style.cssText = "height:100%;width:100%;background:#4ade80;transition:width 80ms linear;";
        bar.appendChild(fill);
        wrap.appendChild(label);
        wrap.appendChild(bar);
        botHudHost.appendChild(wrap);
        botHudNodes.set(s.id, { wrap, fill, label });
      }
    }
    const hudProj = new THREE.Vector3();
    const shields=new Map<string,{mesh:THREE.Mesh;mat:THREE.MeshBasicMaterial;time:number;baseColor:string}>();
    for(const s of stations.filter(s=>s.kind==="bot")){const root=world.botGroups.get(s.id)?.root;if(!root)continue;const baseColor=s.base==="red"?"#ff5555":"#65dfff";const mat=new THREE.MeshBasicMaterial({color:baseColor,transparent:true,opacity:.28,wireframe:true,depthWrite:false});const mesh=new THREE.Mesh(new THREE.SphereGeometry(1,12,8),mat);mesh.scale.set(1.05,1.45,.8);mesh.position.y=1;mesh.visible=false;root.add(mesh);shields.set(s.id,{mesh,mat,time:0,baseColor});}
    const seenShotIds=new Set<string>();
    let lastCueToken=skirmishRef.current?.token??0;const queuedBolts:{at:number;fromId:string;toId:string;color:string}[]=[];let fightUntil=0,nextSkirmish=Date.now()+25_000+Math.random()*35_000;
    const projectileGeo=new THREE.CapsuleGeometry(.11,1.05,4,8), rocketGeo=new THREE.CapsuleGeometry(.16,.85,6,10), sniperGeo=new THREE.CapsuleGeometry(.055,2.2,4,6);
    const projectiles:{mesh:THREE.Mesh;dir:THREE.Vector3;born:number;id:string;owner?:string;speed?:number;damage?:number;splashRadius?:number;isRocket?:boolean}[]=[];
    const explosions:{mesh:THREE.Mesh;born:number;maxScale:number;duration:number}[]=[];
    const explosionGeo=new THREE.SphereGeometry(1,16,12);
    const activeGrenades:{type:GrenadeType;visual:ReturnType<typeof createGrenadeMesh>;pos:THREE.Vector3;vel:THREE.Vector3;born:number;fuseMs:number;stuckBotId:string|null;stuckEcho:boolean;stuckWorld:boolean;stuckOffset:THREE.Vector3}[]=[];
    const pickupPads = PICKUP_PADS.map(def => {
      const pad = createPickupPadMesh(def.kind, def.item);
      const y = terrainHeight(def.x, def.z);
      pad.root.position.set(def.x, y, def.z);
      scene.add(pad.root);
      return { def, pad, respawnAt: 0, baseY: y };
    });
    const detonateExplosion = (center: THREE.Vector3, maxDmg: number, radius: number, kind: "rocket" | "frag" | "plasma", nowMs: number) => {
      const col = kind === "plasma" ? "#38bdf8" : "#ff7b24";
      const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(explosionGeo, mat);
      mesh.position.copy(center);
      mesh.scale.setScalar(0.35);
      scene.add(mesh);
      explosions.push({ mesh, born: nowMs, maxScale: radius * 0.92, duration: 420 });
      for (let k = 0; k < 5; k++) {
        const sp = center.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, Math.random() * 1.1, (Math.random() - 0.5) * 1.4));
        burst(sp, kind === "plasma" ? "#7ff4ff" : "#ffd166", 1.7 + Math.random() * 0.9);
      }
      if (soundOnRef.current) playExplosionSound(kind);
      fightUntil = Math.max(fightUntil, nowMs + 10_000);
      for (const [id, g] of world.botGroups) {
        const st = stations.find(x => x.id === id);
        const bh = botHealth.get(id);
        const targetPos = st?.slug === "echo"
          ? echoRig.root.position.clone().add(new THREE.Vector3(0, 1.3, 0))
          : g.root.position.clone().add(new THREE.Vector3(0, 1.0, 0));
        const dist = targetPos.distanceTo(center);
        const dmg = computeSplashDamage(dist, maxDmg, radius);
        if (dmg <= 0) continue;
        const sh = shields.get(id);
        if (sh) { sh.time = 0.65; sh.mesh.visible = true; }
        if (bh && !bh.knockedDown) {
          const res = applyDamage(bh, dmg, nowMs, { respawnMs: RESPAWN_MS });
          botHealth.set(id, res.state);
          if (res.downed) botDownAt.set(id, nowMs);
        }
      }
    };
    const sparkGeo=new THREE.SphereGeometry(.16,6,5),sparks:{mesh:THREE.Mesh;born:number}[]=[];const BOLT_SPEED=20;const burst=(pos:THREE.Vector3,color:string,scale=1)=>{if(sparks.length>=48)return;const mat=new THREE.MeshBasicMaterial({color,transparent:true,opacity:.95,blending:THREE.AdditiveBlending,depthWrite:false});const mesh=new THREE.Mesh(sparkGeo,mat);mesh.position.copy(pos);mesh.scale.setScalar(scale);scene.add(mesh);sparks.push({mesh,born:Date.now()});};
    const spawnShot=(shot:PlayerShot,color:string,opts?:{speed?:number;damage?:number;splashRadius?:number;isRocket?:boolean;isSniper?:boolean})=>{const age=Math.max(0,(Date.now()-shot.t)/1000);if(projectiles.length>=72||age>2.6)return;const spd=opts?.speed??BOLT_SPEED;const geo=opts?.isRocket?rocketGeo:opts?.isSniper?sniperGeo:projectileGeo;const mat=new THREE.MeshBasicMaterial({color,transparent:true,opacity:1});const mesh=new THREE.Mesh(geo,mat);const glow=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color,transparent:true,opacity:opts?.isRocket?.6:.42,blending:THREE.AdditiveBlending,depthWrite:false}));glow.scale.set(opts?.isRocket?2.6:2.4,1.25,opts?.isRocket?2.6:2.4);mesh.add(glow);const dir=new THREE.Vector3(shot.dx,shot.dy,shot.dz);mesh.position.set(shot.ox,shot.oy,shot.oz).addScaledVector(dir,spd*age);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir);scene.add(mesh);projectiles.push({mesh,dir,born:shot.t,id:shot.id,owner:(shot as PlayerShot&{owner?:string}).owner,speed:spd,damage:opts?.damage,splashRadius:opts?.splashRadius,isRocket:opts?.isRocket});};
    const targetVec = new THREE.Vector3(), desired = new THREE.Vector3(), ray = new THREE.Raycaster();
    const cameraExtras: THREE.Object3D[] = []; let cameraExtrasAt = -1;
    const scratchEye = new THREE.Vector3(), scratchForward = new THREE.Vector3(), scratchEyeTarget = new THREE.Vector3(), scratchThird = new THREE.Vector3(), scratchRayDir = new THREE.Vector3(), scratchThirdTarget = new THREE.Vector3(), scratchRemote = new THREE.Vector3(), scratchHpA = new THREE.Vector3(), scratchHpB = new THREE.Vector3();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const resize = () => { const r = el.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.fov = r.width < 500 && modeRef.current === "third" ? 66 : 58; camera.updateProjectionMatrix(); };
    const camera = new THREE.PerspectiveCamera(58, 1, 0.05, 360); scene.add(camera); camera.add(viewRifle.root); viewRifle.root.position.set(0.30, -0.24, -0.52); viewRifle.root.rotation.set(0.03, 0.08, 0); resize(); window.addEventListener("resize", resize);
    let dragged=false, viewRecoil=0;
    const fireRoverTurret=()=>{
      const now=Date.now();
      if(playerDownRef.current||now-roverLastShot<110)return;
      roverLastShot=now; fightUntil=now+10_000;
      roverBarrelSpin=24;
      world.rover.muzzle.visible=true; roverMuzzleUntil=now+60;
      world.rover.root.updateMatrixWorld(true);
      const o=world.rover.muzzlePoint.getWorldPosition(new THREE.Vector3());
      const d=new THREE.Vector3(); camera.getWorldDirection(d);
      const aim=camera.getWorldPosition(new THREE.Vector3()).addScaledVector(d,55);
      d.copy(aim.sub(o)).normalize();
      const shot:PlayerShot={id:'hog_'+clientId.current.slice(0,10)+'_'+now.toString(36)+'_'+Math.random().toString(36).slice(2,5),ox:o.x,oy:o.y,oz:o.z,dx:d.x,dy:d.y,dz:d.z,t:now};
      shots.current=[...shots.current.slice(-7),shot];
      { const tgt = findShotTarget(shot, remoteSnapshot.current); if (tgt) pendingHits.current.push({ shot: shot.id, target: tgt.clientId }); }
      spawnShot(shot,'#ffcf54',{speed:36,damage:22});
      burst(o,'#ffe28a',1.15);
      playRoverTurretShot();
    };
    const fireGhostPlasma = () => {
      const now = Date.now();
      if (playerDownRef.current || now - ghostLastShot < 120) return;
      ghostLastShot = now; fightUntil = now + 10_000;
      world.ghost.root.updateMatrixWorld(true);
      const d = new THREE.Vector3(); camera.getWorldDirection(d);
      const camPos = camera.getWorldPosition(new THREE.Vector3());
      const aim = camPos.clone().addScaledVector(d, 70);
      // Twin cannons fire together, alternating which bolt is spawned a hair later for the classic stutter.
      const first = ghostCannonForShot(ghostShotCount++);
      for (const idx of [first, (1 - first) as 0 | 1]) {
        const o = world.ghost.cannons[idx].getWorldPosition(new THREE.Vector3());
        const dd = aim.clone().sub(o).normalize();
        const shot: PlayerShot = { id: 'ghost_' + clientId.current.slice(0, 10) + '_' + now.toString(36) + '_' + idx + Math.random().toString(36).slice(2, 5), ox: o.x, oy: o.y, oz: o.z, dx: dd.x, dy: dd.y, dz: dd.z, t: now };
        shots.current = [...shots.current.slice(-7), shot];
        { const tgt = findShotTarget(shot, remoteSnapshot.current); if (tgt) pendingHits.current.push({ shot: shot.id, target: tgt.clientId }); }
        spawnShot(shot, '#4fe3ff', { speed: 34, damage: 16 });
        burst(o, '#8af2ff', 1.0);
        world.ghost.flashMuzzle(idx);
      }
      playGhostPlasmaShot();
    };
    const fireOnce = () => {
      if (drivingRoverRef.current) { fireRoverTurret(); return; }
      if (drivingGhostRef.current) { fireGhostPlasma(); return; }
      const inv = inventoryRef.current;
      const spec = WEAPONS[inv.active];
      const now = Date.now();
      if (playerDownRef.current || holsteredRef.current || now - lastShot.current < spec.cooldownMs) return;
      if (!canFireWeapon(inv)) { updateInventory(consumeWeaponAmmo(inv)); return; }
      lastShot.current = now;
      fightUntil = now + 10_000;
      const vm = viewWeapons[inv.active].muzzle;
      const hm = heldWeapons[inv.active].muzzle;
      vm.visible = true;
      hm.visible = true;
      viewRecoil = inv.active === "rocket" ? 1.8 : inv.active === "sniper" ? 1.5 : inv.active === "pistol" ? 1.15 : 0.9;
      window.setTimeout(() => { vm.visible = false; hm.visible = false; }, inv.active === "rocket" ? 110 : 75);
      const d = new THREE.Vector3();
      camera.getWorldDirection(d);
      rifle.root.updateMatrixWorld(true);
      const o = modeRef.current === "first"
        ? camera.getWorldPosition(new THREE.Vector3()).addScaledVector(d, 0.75).add(new THREE.Vector3(0, -0.08, 0))
        : hm.getWorldPosition(new THREE.Vector3());
      const aim = camera.getWorldPosition(new THREE.Vector3()).addScaledVector(d, 65);
      d.copy(aim.sub(o)).normalize();
      const shotId = clientId.current.slice(0, 12) + "_" + now.toString(36) + "_" + Math.random().toString(36).slice(2, 6);
      const shot: PlayerShot = { id: shotId, ox: o.x, oy: o.y, oz: o.z, dx: d.x, dy: d.y, dz: d.z, t: now };
      shots.current = [...shots.current.slice(-7), shot];
      { const tgt = findShotTarget(shot, remoteSnapshot.current); if (tgt) pendingHits.current.push({ shot: shot.id, target: tgt.clientId }); }
      spawnShot(shot, inv.active === "ar" ? identity.current.color : spec.color, {
        speed: spec.projectileSpeed,
        damage: spec.damage,
        splashRadius: spec.splashRadius,
        isRocket: inv.active === "rocket",
        isSniper: inv.active === "sniper",
      });
      if (soundOnRef.current) playWeaponSound(inv.active);
      updateInventory(consumeWeaponAmmo(inv));
    };
    let lastGrenadeAt = 0;
    throwGrenadeRef.current = () => {
      const now = Date.now();
      if (playerDownRef.current || drivingRoverRef.current || drivingGhostRef.current || now - lastGrenadeAt < 450) return;
      const res = consumeGrenade(inventoryRef.current);
      if (!res.thrown) return;
      lastGrenadeAt = now;
      updateInventory(res.inv);
      const gSpec = GRENADES[res.thrown];
      const visual = createGrenadeMesh(res.thrown);
      const dir = new THREE.Vector3();
      camera.getWorldDirection(dir);
      const startPos = modeRef.current === "first"
        ? camera.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, 0.65)
        : new THREE.Vector3(player.current.x, playerY.current + 1.55, player.current.z).addScaledVector(dir, 0.65);
      visual.mesh.position.copy(startPos);
      scene.add(visual.mesh);
      const vel = dir.multiplyScalar(17.5);
      vel.y += 4.6;
      activeGrenades.push({
        type: res.thrown,
        visual,
        pos: startPos,
        vel,
        born: now,
        fuseMs: gSpec.fuseMs,
        stuckBotId: null,
        stuckEcho: false,
        stuckWorld: false,
        stuckOffset: new THREE.Vector3(),
      });
    };
    const clickFire=(e:MouseEvent)=>{if(document.pointerLockElement===renderer.domElement){e.preventDefault();return;}const m=mouseRef.current;if(e.button===m.shoot&&!dragged)fireOnce();else if(e.button===m.interact)interactRef.current();else if(e.button===m.camera)toggleView();else if(e.button===m.cancel){setSecretOpen(false);setIdentityOpen(false);}else if(e.button===m.jump)jumpTouch.current=true;dragged=false;};
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null; ro?.observe(el); const onOrient = () => { resize(); window.setTimeout(resize, 250); }; window.addEventListener("orientationchange", onOrient); window.visualViewport?.addEventListener("resize", resize);
    const requestLock = () => { if (!mouseLookEnabledRef.current) return; if (!renderer.domElement.requestPointerLock) { mouseLookEnabledRef.current = false; setMouseLookEnabled(false); return; } try { const result = renderer.domElement.requestPointerLock(); if (result && "catch" in result) void result.catch(() => { mouseLookEnabledRef.current = false; setMouseLookEnabled(false); }); } catch { mouseLookEnabledRef.current = false; setMouseLookEnabled(false); } };
    const lookDown = (e: PointerEvent) => { const m=mouseRef.current;if(e.button===m.move)mouseMoveHeld.current=true;if(e.button===m.moveBack)mouseBackHeld.current=true;if(e.button===m.moveLeft)mouseLeftHeld.current=true;if(e.button===m.moveRight)mouseRightHeld.current=true;if(e.button===m.sprint)mouseSprintHeld.current=true;if(e.pointerType==="mouse"&&e.button===m.aim&&m.aim!==2&&!drivingRoverRef.current&&!drivingGhostRef.current&&!playerDownRef.current&&!holsteredRef.current){const next=!scopedRef.current;scopedRef.current=next;setScoped(next);}if(e.pointerType==="mouse"){if(m.grenade>=0&&e.button===m.grenade)throwGrenadeRef.current();if(m.grenadeType>=0&&e.button===m.grenadeType)updateInventory(toggleGrenadeType(inventoryRef.current));if(m.nextWeapon>=0&&e.button===m.nextWeapon)updateInventory(cycleWeapon(inventoryRef.current,1));if(m.holster>=0&&e.button===m.holster){holsteredRef.current=!holsteredRef.current;setHolstered(holsteredRef.current);clearZoom();}const slot=(["weapon1","weapon2","weapon3","weapon4"] as const).findIndex(k=>m[k]>=0&&e.button===m[k]);if(slot>=0)updateInventory(selectWeapon(inventoryRef.current,(["ar","pistol","sniper","rocket"] as const)[slot]));} if (e.target instanceof Element && e.target.closest("button,[data-testid='hub-joystick']")) return; if (document.pointerLockElement===renderer.domElement) { if(e.button===mouseRef.current.shoot)mouseFire.current=true; return; } if(mouseRef.current.look===-2||e.button===mouseRef.current.look){if(mouseLookEnabledRef.current){requestLock();return;} if (pointer.current) return; pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY }; renderer.domElement.setPointerCapture(e.pointerId); renderer.domElement.style.cursor = "grabbing"; e.preventDefault();} };
    const lookMove = (e: PointerEvent) => { if(document.pointerLockElement===renderer.domElement){yaw.current-=e.movementX*.005;pitch.current=THREE.MathUtils.clamp(pitch.current-e.movementY*.005,modeRef.current==="first"?-1.05:-.18,modeRef.current==="first"?1.05:.96);return;} const p = pointer.current; if (!p || e.pointerId !== p.id) return; if(Math.abs(e.clientX-p.x)+Math.abs(e.clientY-p.y)>3)dragged=true; yaw.current -= (e.clientX - p.x) * .005; pitch.current = THREE.MathUtils.clamp(pitch.current - (e.clientY - p.y) * .005, modeRef.current === "first" ? -1.05 : -.18, modeRef.current === "first" ? 1.05 : .96); p.x = e.clientX; p.y = e.clientY; };
    const lookEnd = (e: PointerEvent) => { if (pointer.current?.id !== e.pointerId) return; if (renderer.domElement.hasPointerCapture(e.pointerId)) renderer.domElement.releasePointerCapture(e.pointerId); pointer.current = null; renderer.domElement.style.cursor = "grab"; };
    const mouseUp=(e:PointerEvent)=>{if(e.button===mouseRef.current.shoot)mouseFire.current=false;if(e.button===mouseRef.current.move)mouseMoveHeld.current=false;if(e.button===mouseRef.current.moveBack)mouseBackHeld.current=false;if(e.button===mouseRef.current.moveLeft)mouseLeftHeld.current=false;if(e.button===mouseRef.current.moveRight)mouseRightHeld.current=false;if(e.button===mouseRef.current.sprint)mouseSprintHeld.current=false;};
    const lockChange=()=>{const locked=document.pointerLockElement===renderer.domElement;setPointerLocked(locked);renderer.domElement.style.cursor=locked?"none":"grab";mouseFire.current=false;};
    const lockError=()=>setMouseLookEnabled(false);
    const onWheel = (e: WheelEvent) => {
      if (drivingRoverRef.current || drivingGhostRef.current || playerDownRef.current) return;
      if (Math.abs(e.deltaY) < 4) return;
      updateInventory(cycleWeapon(inventoryRef.current, e.deltaY > 0 ? 1 : -1));
    };
    const onContextScope = (e: MouseEvent) => {
      e.preventDefault();
      if (mouseRef.current.aim !== 2) return;
      if (!drivingRoverRef.current && !drivingGhostRef.current && !playerDownRef.current && !holsteredRef.current) {
        e.preventDefault();
        const next = !scopedRef.current;
        scopedRef.current = next;
        setScoped(next);
      }
    };
    renderer.domElement.addEventListener("wheel", onWheel, { passive: true });
    renderer.domElement.addEventListener("contextmenu", onContextScope);
    renderer.domElement.addEventListener("pointerdown", lookDown); renderer.domElement.addEventListener("pointermove", lookMove); renderer.domElement.addEventListener("pointerup", lookEnd); renderer.domElement.addEventListener("pointerup",mouseUp); renderer.domElement.addEventListener("pointercancel", lookEnd);renderer.domElement.addEventListener("click",clickFire);document.addEventListener("pointerlockchange",lockChange);document.addEventListener("pointerlockerror",lockError);
    // Render budget: GPU drawing pauses while hidden / unfocused, simulation keeps running.
    let drawThisFrame = true, forceRender = true, lastRenderAt = -Infinity, renderedFrames = 0, appliedEco: boolean | null = null;
    let bgSimTimer = 0, windowFocused = document.hasFocus();
    const applyQuality = () => {
      const eco = ecoModeRef.current;
      if (appliedEco === eco) return;
      appliedEco = eco;
      const dpr = pixelRatioFor(window.devicePixelRatio, eco);
      if (renderer.getPixelRatio() !== dpr) { renderer.setPixelRatio(dpr); resize(); }
      const res = shadowMapSizeFor(phone, eco);
      if (sun.shadow.mapSize.x !== res) { sun.shadow.mapSize.set(res, res); sun.shadow.map?.dispose(); sun.shadow.map = null; }
      renderer.shadowMap.autoUpdate = !eco;
      renderer.shadowMap.needsUpdate = true;
      forceRender = true;
    };
    const simulateTo = (now: number) => {
      // Catch up time lost while background timers were throttled, in <=50 ms steps (frameBody clamps dt to 50 ms).
      for (const stepMs of catchUpSteps(now - last)) { drawThisFrame = false; frameBody(last + stepMs); }
      frameBody(now);
    };
    const runFrame = (now: number, canRender: boolean) => {
      applyQuality();
      const state = renderState(document.visibilityState === "hidden", windowFocused && document.hasFocus());
      const render = canRender && shouldRender(state, ecoModeRef.current, now, lastRenderAt, forceRender);
      drawThisFrame = render;
      if (render) {
        lastRenderAt = now; forceRender = false;
        renderer.shadowMap.needsUpdate = shouldUpdateShadows(ecoModeRef.current, renderedFrames);
        renderedFrames++;
      }
      simulateTo(now);
      drawThisFrame = true;
    };
    const stopBackgroundSim = () => { if (bgSimTimer) { window.clearInterval(bgSimTimer); bgSimTimer = 0; } };
    const startBackgroundSim = () => {
      if (bgSimTimer) return;
      // RAF stops in hidden tabs; this timer keeps movement, bots, remote players and HUD state current on the CPU.
      bgSimTimer = window.setInterval(() => {
        if (sceneDisposed || document.visibilityState !== "hidden") return;
        try { runFrame(performance.now(), false); } catch (error) { if (!loopErrorLogged) { loopErrorLogged = true; console.error("Canyon hub background step error", error); } }
      }, HIDDEN_SIM_INTERVAL_MS);
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") { cancelAnimationFrame(raf); raf = 0; startBackgroundSim(); }
      else { stopBackgroundSim(); forceRender = true; windowFocused = document.hasFocus(); if (!raf) raf = requestAnimationFrame(frame); }
    };
    const onWindowBlur = () => { windowFocused = false; };
    const onWindowFocus = () => { windowFocused = true; forceRender = true; };
    const onPointerWake = () => { if (!windowFocused || forceRender) { windowFocused = true; forceRender = true; } };
    const frame = (now: number) => { raf = 0; if (document.visibilityState === "hidden") { startBackgroundSim(); return; } try { runFrame(now, true); } catch (error) { if (!loopErrorLogged) { loopErrorLogged = true; console.error("Canyon hub frame error", error); } } finally { if (!raf) raf = requestAnimationFrame(frame); } };
    let loopErrorLogged = false;
    const frameBody = (now: number) => { const dt = Math.min((now - last) / 1000, .05); last = now; elapsed += dt; const nowMs = Date.now(); world.update(elapsed); sky.update(dt); canyonModels?.updateWorkstationDisplays?.(elapsed, player.current, remoteSnapshot.current);
      const pTick = tickRespawn(playerHealth, nowMs);
      if (pTick.respawned) {
        clearZoom();
        playerHealth = pTick.state;
        playerDownRef.current = false;
        playerSpawnProtectUntil = nowMs + SPAWN_PROTECT_MS;
        player.current = { ...PLAYER_SPAWN };
        playerY.current = terrainHeight(PLAYER_SPAWN.x, PLAYER_SPAWN.z);
        verticalVelocity.current = 0;
        grounded.current = true;
      }
      const pSec = remainingRespawnSeconds(playerHealth, nowMs);
      const you = pvpYou.current;
      if (you) {
        pvpYou.current = null;
        const tNow = Date.now();
        if (you.hp < playerHealth.hp && !playerHealth.knockedDown) damagePlayer3D(playerHealth.hp - you.hp, tNow);
        if (you.down && !playerHealth.knockedDown) damagePlayer3D(Math.max(1, playerHealth.hp), tNow);
      }
      if (playerHealth.hp !== lastPlayerHpUi) { lastPlayerHpUi = playerHealth.hp; setPlayerHp(playerHealth.hp); }
      if (pSec !== lastPlayerSecUi) { lastPlayerSecUi = pSec; setPlayerRespawnSec(pSec); }
      const flashNow = isHitFlashing(playerHealth, nowMs);
      if (flashNow !== lastDamageFlashUi) { lastDamageFlashUi = flashNow; setDamageFlash(flashNow); }
      for (const [id, state] of botState) {
        const bh = botHealth.get(id);
        if (!bh) continue;
        const bt = tickRespawn(bh, nowMs);
        if (bt.respawned) {
          botHealth.set(id, bt.state);
          botDownAt.delete(id);
          notifyBotRespawn(stations.find(s => s.id === id)?.slug);
          if (stations.find(s => s.id === id)?.slug === "echo") echoRig.setKnockedDown(false);
          const obj = world.botGroups.get(id);
          const st = stations.find(s => s.id === id);
          if (obj && st) {
            obj.root.position.set(state.home.x, wanderHeight(state.home, state.home), state.home.z);
            obj.root.rotation.z = 0;
            state.target = { x: state.home.x, z: state.home.z };
            state.pause = 1.5;
            st.x = obj.root.position.x; st.z = obj.root.position.z; st.y = obj.root.position.y;
          }
        }
      }
      const pad = firstGamepad(navigator.getGamepads?.()), gp = gamepadVector(pad);
      const look = gamepadLook(pad, dt); yaw.current -= look.x; pitch.current = THREE.MathUtils.clamp(pitch.current - look.z, modeRef.current === "first" ? -1.05 : -.18, modeRef.current === "first" ? 1.05 : .96);
      const active = document.activeElement; const typing = active instanceof HTMLElement && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable);
      const buttons = typing ? [] : (pad?.buttons ?? []); const gb=gamepadRef.current;
      const held=(action:Action)=>gb[action]>=0&&Boolean(buttons[gb[action]]?.pressed||(buttons[gb[action]]?.value??0)>.5);
      if(!typing&&(keys.current.has(bindingsRef.current.look)||held("look")))yaw.current-=dt*1.8;
      const nowButtons = [held("jump"),held("camera"),held("cancel"),held("interact")];
      if (!playerDownRef.current && pressedEdge(nowButtons[0], padPrev.current[0])) jumpTouch.current = true;
      if (pressedEdge(nowButtons[1], padPrev.current[1])) toggleView();
      if (pressedEdge(nowButtons[2], padPrev.current[2])) { if (drivingRoverRef.current) toggleRoverRef.current(); if (drivingGhostRef.current) toggleGhostRef.current(); setSecretOpen(false); setIdentityOpen(false); setSettingsOpen(false); setBugReportOpen(false); }
      const gpY = held("nextWeapon");
      const gpLB = held("grenade");
      const gpRB = held("grenadeType");
      const gpLT = held("aim");
      if (!typing && held("holster") && pressedEdge(held("holster"), padHolsterPrev.current)) { holsteredRef.current = !holsteredRef.current; setHolstered(holsteredRef.current); clearZoom(); }
      padHolsterPrev.current = !typing && held("holster");
      (["weapon1","weapon2","weapon3","weapon4"] as const).forEach((k, i) => { const on = !typing && held(k); if (pressedEdge(on, padSlotPrev.current[i])) updateInventory(selectWeapon(inventoryRef.current, (["ar","pistol","sniper","rocket"] as const)[i])); padSlotPrev.current[i] = on; });
      // Extra pad edges live in their own ref: padPrev is replaced by nowButtons (4 entries) at the end of each frame.
      const padExtra = padExtraPrev.current;
      if (pressedEdge(gpY, padExtra[0])) updateInventory(cycleWeapon(inventoryRef.current, 1));
      if (pressedEdge(gpLB, padExtra[1])) throwGrenadeRef.current();
      if (pressedEdge(gpRB, padExtra[2])) updateInventory(toggleGrenadeType(inventoryRef.current));
      // L2 / LT: press once to zoom in, press again to zoom out (same toggle as right-click / Z), for every gun.
      if (pressedEdge(gpLT, padExtra[3]) && !drivingRoverRef.current && !drivingGhostRef.current && !playerDownRef.current && !holsteredRef.current) {
        const next = !scopedRef.current;
        scopedRef.current = next;
        setScoped(next);
      }
      padExtraPrev.current = [gpY, gpLB, gpRB, gpLT];
      if (!playerDownRef.current && pressedEdge(nowButtons[3], padPrev.current[3])) interactRef.current();
      padPrev.current = nowButtons;
      const btnMove={x:(held("moveRight")||mouseRightHeld.current?1:0)-(held("moveLeft")||mouseLeftHeld.current?1:0),z:(held("move")||mouseMoveHeld.current?1:0)-(held("moveBack")||mouseBackHeld.current?1:0)};
      const configuredPadMove=btnMove.x||btnMove.z?btnMove:gp.move;
      const input = secretRef.current || identityOpenRef.current || playerDownRef.current ? { x: 0, z: 0 } : combineMove(keyboardVector(keys.current,bindingsRef.current), configuredPadMove, touch.current);
      // Camera yaw transforms the canonical input (up is -z) into world XZ.
      const move = cameraRelativeMove(input, yaw.current);
      const aimingFire = !drivingRoverRef.current && !drivingGhostRef.current && !playerDownRef.current && (fireTouch.current || (!typing && held("shoot")) || keys.current.has(bindingsRef.current.shoot) || (document.pointerLockElement === renderer.domElement && mouseFire.current));
      const echoChat = Boolean(echoStation && nearRef.current?.id === echoStation.id && document.querySelector("[data-testid='outpost-spot']"));
      if (echoStation) echoRig.setKnockedDown(Boolean(botHealth.get(echoStation.id)?.knockedDown));
      echoRig.update(dt, elapsed, player.current, echoChat, bounds.obstacles);
      if (echoStation) {
        echoStation.x = echoRig.position.x;
        echoStation.z = echoRig.position.z;
        echoStation.y = terrainHeight(echoRig.position.x, echoRig.position.z);
        const echoAnchor = world.botGroups.get(echoStation.id);
        if (echoAnchor) echoAnchor.root.position.set(echoStation.x, echoStation.y, echoStation.z);
      }
      if (drivingGhostRef.current) {
        // Hover Ghost: W/S throttle, A/D steer (A = left), Shift = boost, Click/RT = twin plasma cannons.
        const boostHeld = sprintTouch.current || (!typing && (keys.current.has("ShiftLeft") || keys.current.has("ShiftRight") || keys.current.has(bindingsRef.current.sprint) || held("sprint") || mouseSprintHeld.current));
        const prevG = { x: ghostState.x, z: ghostState.z };
        ghostState = stepGhost(ghostState, { throttle: input.z, steer: -input.x, strafe: 0, boost: boostHeld }, dt, ghostGroundAt);
        let cand = {
          x: THREE.MathUtils.clamp(ghostState.x, DEFAULT_BOUNDS.minX + 2.4, DEFAULT_BOUNDS.maxX - 2.4),
          z: THREE.MathUtils.clamp(ghostState.z, DEFAULT_BOUNDS.minZ + 2.4, DEFAULT_BOUNDS.maxZ - 2.4),
        };
        cand = resolveCanyonWallCollision(prevG, cand, GHOST_FOOTPRINT.halfWidth);
        const ghostSupport = ghostState.hoverY - 0.55;
        const meshG = resolveVehicleMeshMove(meshCollider, prevG, cand, ghostState.yaw, ghostSupport, GHOST_FOOTPRINT, supportAt);
        // Analytic base walls only as a fallback before the mesh colliders exist.
        let safe = meshCollider.triangleCount > 0 ? { x: meshG.x, z: meshG.z } : resolveBaseCollisions(prevG, cand, ghostSupport, GHOST_FOOTPRINT.halfWidth);
        let bumped = meshG.blocked;
        for (const obs of bounds.obstacles) {
          const dx = safe.x - obs.x, dz = safe.z - obs.z, d = Math.hypot(dx, dz), minD = obs.r + 1.7;
          if (d < minD) { const ux = d > 1e-3 ? dx / d : 1, uz = d > 1e-3 ? dz / d : 0; safe = { x: obs.x + ux * minD, z: obs.z + uz * minD }; bumped = true; }
        }
        {
          const dx = safe.x - echoRig.position.x, dz = safe.z - echoRig.position.z, d = Math.hypot(dx, dz), minD = 4.4;
          if (d < minD) { const ux = d > 1e-3 ? dx / d : 1, uz = d > 1e-3 ? dz / d : 0; safe = { x: echoRig.position.x + ux * minD, z: echoRig.position.z + uz * minD }; bumped = true; }
        }
        {
          const dx = safe.x - roverPos.x, dz = safe.z - roverPos.z, d = Math.hypot(dx, dz), minD = 4.0;
          if (d < minD) { const ux = d > 1e-3 ? dx / d : 1, uz = d > 1e-3 ? dz / d : 0; safe = { x: roverPos.x + ux * minD, z: roverPos.z + uz * minD }; bumped = true; }
        }
        if (bumped || safe.x !== ghostState.x || safe.z !== ghostState.z) ghostState = { ...ghostState, speed: ghostState.speed * 0.45, strafe: ghostState.strafe * 0.45 };
        ghostState = { ...ghostState, x: safe.x, z: safe.z };
        ghostXZRef.current = { x: safe.x, z: safe.z };
        world.ghost.root.position.set(safe.x, ghostState.hoverY, safe.z);
        world.ghost.root.rotation.y = ghostState.yaw;
        {
          const pose = vehicleGroundPose(safe.x, safe.z, ghostState.yaw, ghostState.hoverY - 0.55, GHOST_FOOTPRINT, meshCollider);
          const k = Math.min(1, dt * 8);
          world.ghost.root.rotation.x += (-pose.pitch - world.ghost.root.rotation.x) * k;
          world.ghost.root.rotation.z += (pose.roll - world.ghost.root.rotation.z) * k;
        }
        const gSpeed01 = Math.min(1, Math.abs(ghostState.speed) / GHOST_MAX_SPEED);
        world.ghost.update(elapsed, ghostBob(ghostState.time, ghostState.boost), ghostState.bank, ghostState.pitchTilt, ghostState.boost, gSpeed01);
        const padRtOrXG = Boolean(pad && (pad.buttons[7]?.pressed || (pad.buttons[7]?.value ?? 0) > 0.4 || pad.buttons[2]?.pressed));
        const ghostFireHeld = !playerDownRef.current && (
          fireTouch.current ||
          (!typing && (keys.current.has(bindingsRef.current.shoot) || held("shoot") || padRtOrXG)) ||
          (document.pointerLockElement === renderer.domElement && mouseFire.current)
        );
        if (ghostFireHeld) fireGhostPlasma();
        player.current = { x: safe.x, z: safe.z };
        const bodyY = ghostState.hoverY + world.ghost.body.position.y;
        playerY.current = bodyY + 0.35;
        verticalVelocity.current = 0; grounded.current = true;
        localMoving.current = false;
        jumpTouch.current = false;
        // Pilot sits in the saddle, facing the nose; parented to the hovering body so bob/bank/pitch carry the Pilot.
        seatPlayerInVehicle(world.ghost.body, GHOST_PILOT_SEAT);
        playerRoot.visible = modeRef.current !== "first" && !playerDownRef.current;
        rifle.root.visible = false;
        if (Math.abs(ghostState.speed) > 1.2) {
          const wantCamYaw = ghostState.yaw + Math.PI;
          yaw.current += Math.atan2(Math.sin(wantCamYaw - yaw.current), Math.cos(wantCamYaw - yaw.current)) * Math.min(1, dt * 2.2);
        }
      } else if (drivingRoverRef.current) {
        // W / Up / stick-forward gives input.z = +1 -> positive speed along +Z (hood/headlights first).
        // A / Left / stick-left gives input.x = -1 -> steerIn = +1 -> +roverYaw (left turn).
        const throttle = input.z;
        const steerIn = -input.x;
        const maxSpd = 16.5;
        if (Math.abs(throttle) > 0.05) {
          roverSpeed = THREE.MathUtils.clamp(roverSpeed + throttle * 22 * dt, -8, maxSpd);
        } else {
          roverSpeed *= Math.max(0, 1 - dt * 4.5);
          if (Math.abs(roverSpeed) < 0.08) roverSpeed = 0;
        }
        roverSteer += (steerIn * 0.48 - roverSteer) * Math.min(1, dt * 10);
        if (Math.abs(roverSpeed) > 0.25) {
          const dirSign = roverSpeed >= 0 ? 1 : -1;
          roverYaw += roverSteer * dirSign * Math.min(1, Math.abs(roverSpeed) / 6) * 2.4 * dt;
        }
        const prevW = { x: roverPos.x, z: roverPos.z };
        const candW = {
          x: THREE.MathUtils.clamp(prevW.x + Math.sin(roverYaw) * roverSpeed * dt, DEFAULT_BOUNDS.minX + 2.4, DEFAULT_BOUNDS.maxX - 2.4),
          z: THREE.MathUtils.clamp(prevW.z + Math.cos(roverYaw) * roverSpeed * dt, DEFAULT_BOUNDS.minZ + 2.4, DEFAULT_BOUNDS.maxZ - 2.4),
        };
        const wallW = resolveCanyonWallCollision(prevW, candW, ROVER_FOOTPRINT.halfWidth);
        const meshW = resolveVehicleMeshMove(meshCollider, prevW, wallW, roverYaw, roverY, ROVER_FOOTPRINT, supportAt);
        // Analytic base walls only as a fallback before the mesh colliders exist.
        let safeW = meshCollider.triangleCount > 0 ? { x: meshW.x, z: meshW.z } : resolveBaseCollisions(prevW, wallW, roverY, ROVER_FOOTPRINT.halfWidth);
        if (meshW.blocked && Math.hypot(meshW.x - candW.x, meshW.z - candW.z) > 0.05) roverSpeed *= 0.6;
        for (const obs of bounds.obstacles) {
          const dx = safeW.x - obs.x, dz = safeW.z - obs.z, d = Math.hypot(dx, dz), minD = obs.r + 1.8;
          if (d < minD) { const ux = d > 1e-3 ? dx / d : 1, uz = d > 1e-3 ? dz / d : 0; safeW = { x: obs.x + ux * minD, z: obs.z + uz * minD }; roverSpeed *= 0.4; }
        }
        {
          const dx = safeW.x - echoRig.position.x, dz = safeW.z - echoRig.position.z, d = Math.hypot(dx, dz), minD = 4.6;
          if (d < minD) { const ux = d > 1e-3 ? dx / d : 1, uz = d > 1e-3 ? dz / d : 0; safeW = { x: echoRig.position.x + ux * minD, z: echoRig.position.z + uz * minD }; roverSpeed *= 0.3; }
        }
        {
          const dx = safeW.x - ghostState.x, dz = safeW.z - ghostState.z, d = Math.hypot(dx, dz), minD = 4.0;
          if (d < minD) { const ux = d > 1e-3 ? dx / d : 1, uz = d > 1e-3 ? dz / d : 0; safeW = { x: ghostState.x + ux * minD, z: ghostState.z + uz * minD }; roverSpeed *= 0.3; }
        }
        roverPos.x = safeW.x; roverPos.z = safeW.z;
        const wpose = vehicleGroundPose(roverPos.x, roverPos.z, roverYaw, roverY, ROVER_FOOTPRINT, meshCollider);
        roverY += (wpose.y - roverY) * Math.min(1, dt * 14);
        const wy = roverY;
        world.rover.root.position.set(roverPos.x, wy, roverPos.z);
        world.rover.root.rotation.y = roverYaw;
        {
          const k = Math.min(1, dt * 10);
          world.rover.root.rotation.x += (-wpose.pitch - world.rover.root.rotation.x) * k;
          world.rover.root.rotation.z += (wpose.roll - world.rover.root.rotation.z) * k;
        }
        roverXZRef.current = { x: roverPos.x, z: roverPos.z };
        roverWheelSpin += roverSpeed * dt * 1.9;
        for (const w of world.rover.wheels) w.rotation.x = roverWheelSpin;
        for (const fp of world.rover.frontPivots) fp.rotation.y = roverSteer;
        world.rover.turret.rotation.y = yaw.current + Math.PI - roverYaw;
        world.rover.turretPitch.rotation.x = THREE.MathUtils.clamp(-pitch.current * 0.65, -0.35, 0.35);
        const padRtOrX = Boolean(pad && (pad.buttons[7]?.pressed || (pad.buttons[7]?.value ?? 0) > 0.4 || pad.buttons[2]?.pressed));
        const turretFireHeld = !playerDownRef.current && (
          fireTouch.current ||
          (!typing && (keys.current.has("ShiftLeft") || keys.current.has("ShiftRight") || keys.current.has("ControlLeft") || keys.current.has("ControlRight") || keys.current.has(bindingsRef.current.shoot) || held("shoot") || padRtOrX)) ||
          (document.pointerLockElement === renderer.domElement && mouseFire.current)
        );
        if (turretFireHeld) fireRoverTurret();
        roverBarrelSpin = Math.max(0, roverBarrelSpin - dt * 28);
        if (roverBarrelSpin > 0.05) world.rover.barrels.rotation.z += roverBarrelSpin * dt;
        if (world.rover.muzzle.visible && Date.now() >= roverMuzzleUntil) world.rover.muzzle.visible = false;
        ghostParkedTime += dt;
        ghostState = stepGhost({ ...ghostState, speed: 0, strafe: 0, boost: 0, steer: 0 }, { throttle: 0, steer: 0, strafe: 0, boost: false }, dt, ghostGroundAt);
        world.ghost.root.position.set(ghostState.x, ghostState.hoverY, ghostState.z);
        world.ghost.update(elapsed, ghostBob(ghostParkedTime, 0), 0, 0, 0, 0);
        ghostXZRef.current = { x: ghostState.x, z: ghostState.z };
        player.current = { x: roverPos.x, z: roverPos.z };
        playerY.current = wy + 0.55;
        verticalVelocity.current = 0; grounded.current = true;
        localMoving.current = false;
        jumpTouch.current = false;
        // Driver stays visible in the left (driver) seat in third person, attached to the Rover so it follows position/yaw/tilt.
        seatPlayerInVehicle(world.rover.root, ROVER_DRIVER_SEAT);
        playerRoot.visible = modeRef.current !== "first" && !playerDownRef.current;
        if (Math.abs(roverSpeed) > 1.2) {
          const wantCamYaw = roverYaw + Math.PI;
          yaw.current += Math.atan2(Math.sin(wantCamYaw - yaw.current), Math.cos(wantCamYaw - yaw.current)) * Math.min(1, dt * 2.2);
        }
      } else {
        if (playerRoot.parent !== scene) { scene.attach(playerRoot); playerRoot.rotation.x = 0; playerRoot.rotation.z = 0; }
        world.rover.turret.rotation.y = Math.sin(elapsed * 0.45) * 0.55; world.rover.turretPitch.rotation.x = 0; world.rover.muzzle.visible = false;
        {
          // Parked Rover rests on whatever it was left on (ramp, roof deck, base floor) and follows its tilt.
          const pp = vehicleGroundPose(roverPos.x, roverPos.z, roverYaw, roverY, ROVER_FOOTPRINT, meshCollider);
          roverY += (pp.y - roverY) * Math.min(1, dt * 6);
          world.rover.root.position.y = roverY;
          world.rover.root.rotation.x += (-pp.pitch - world.rover.root.rotation.x) * Math.min(1, dt * 6);
          world.rover.root.rotation.z += (pp.roll - world.rover.root.rotation.z) * Math.min(1, dt * 6);
        }
        const climbPrev = player.current;
        player.current = stepPlayer(player.current, move, dt, bounds, { run: sprintTouch.current || keys.current.has(bindingsRef.current.sprint) || held("sprint") || mouseSprintHeld.current, playerY: playerY.current, collider: meshCollider });
        localMoving.current = Math.hypot(move.x, move.z) > .05;
        {
          const ddx = player.current.x - echoRig.position.x, ddz = player.current.z - echoRig.position.z, dd = Math.hypot(ddx, ddz), minD = 3.1;
          if (dd < minD) { const ux = dd > 1e-3 ? ddx / dd : 1, uz = dd > 1e-3 ? ddz / dd : 0; player.current = { ...player.current, x: echoRig.position.x + ux * minD, z: echoRig.position.z + uz * minD }; }
        }
        {
          const wdx = player.current.x - roverPos.x, wdz = player.current.z - roverPos.z, wd = Math.hypot(wdx, wdz), minW = 2.35;
          if (wd < minW) { const ux = wd > 1e-3 ? wdx / wd : 1, uz = wd > 1e-3 ? wdz / wd : 0; player.current = { ...player.current, x: roverPos.x + ux * minW, z: roverPos.z + uz * minW }; }
          roverXZRef.current = { x: roverPos.x, z: roverPos.z };
          const isNearHog = wd < 4.5 && !playerDownRef.current;
          if (isNearHog !== nearRoverRef.current) { nearRoverRef.current = isNearHog; setNearRover(isNearHog); }
        }
        {
          // Keep a parked Ghost hovering (or let an unoccupied one settle) and block walking through it.
          ghostParkedTime += dt;
          ghostState = stepGhost({ ...ghostState, speed: 0, strafe: 0, boost: 0, steer: 0 }, { throttle: 0, steer: 0, strafe: 0, boost: false }, dt, ghostGroundAt);
          world.ghost.root.position.set(ghostState.x, ghostState.hoverY, ghostState.z);
          world.ghost.update(elapsed, ghostBob(ghostParkedTime, 0), 0, 0, 0, 0);
          ghostXZRef.current = { x: ghostState.x, z: ghostState.z };
          const gdx = player.current.x - ghostState.x, gdz = player.current.z - ghostState.z, gd = Math.hypot(gdx, gdz), minG = 2.1;
          if (gd < minG) { const ux = gd > 1e-3 ? gdx / gd : 1, uz = gd > 1e-3 ? gdz / gd : 0; player.current = { ...player.current, x: ghostState.x + ux * minG, z: ghostState.z + uz * minG }; }
          const isNearGhost = gd < GHOST_ENTER_RADIUS && !playerDownRef.current;
          if (isNearGhost !== nearGhostRef.current) { nearGhostRef.current = isNearGhost; setNearGhost(isNearGhost); }
        }
        const targetY = resolveWalkableHeight(player.current.x, player.current.z, playerY.current, meshCollider);
        const jumpPressed = !playerDownRef.current && (keys.current.has(bindingsRef.current.jump) || jumpTouch.current || Boolean(pad?.buttons[0]?.pressed));
        jumpTouch.current = false;
        const vertical = stepVertical({ y: playerY.current, velocity: verticalVelocity.current, grounded: grounded.current }, dt, targetY, jumpPressed);
        playerY.current = vertical.y; verticalVelocity.current = vertical.velocity; grounded.current = vertical.grounded;
        player.current = applyClimbSlope(climbPrev, player.current, move, dt, playerY.current, grounded.current);
        const zoomHeld = scopedRef.current && !holsteredRef.current && !playerDownRef.current;
        if (modeRef.current === "first" || ((aimingFire || zoomHeld) && modeRef.current === "third")) playerRoot.rotation.y = yaw.current;
        else if (Math.hypot(move.x, move.z) > .05) { const face = facingYaw(move); playerRoot.rotation.y += Math.atan2(Math.sin(face - playerRoot.rotation.y), Math.cos(face - playerRoot.rotation.y)) * Math.min(1, dt * 10); }
        characterYaw.current = playerRoot.rotation.y;
        playerRoot.position.set(player.current.x, playerY.current + TROOPER_GROUND_OFFSET, player.current.z); playerRoot.visible = modeRef.current !== "first" && !playerDownRef.current;
      }
      const vehiclePose: VehiclePoseKind | null = drivingGhostRef.current ? "ghost" : drivingRoverRef.current ? "rover" : null;
      if (localRig) { localRig.setColor(identity.current.color); localRig.setState(chooseTrooperState(localMoving.current, !grounded.current)); localRig.update(dt); localRig.setVehiclePose(playerDownRef.current ? null : vehiclePose); }
      else {
        localFigure.animate(elapsed,localMoving.current,!grounded.current);
        if (vehiclePose && !playerDownRef.current) {
          // Procedural fallback figure: seated legs + arms reaching forward.
          for (const leg of localFigure.legPivots) leg.rotation.x = vehiclePose === "ghost" ? 1.15 : 1.4;
          for (const arm of localFigure.armPivots) arm.rotation.x = 1.2;
        }
      }
      const activeW = inventoryRef.current.active;
      const isScopedNow = scopedRef.current && !holsteredRef.current && !playerDownRef.current && !drivingRoverRef.current;
      for (const wid of ["ar", "pistol", "sniper", "rocket"] as const) {
        viewWeapons[wid].root.visible = wid === activeW;
        heldWeapons[wid].root.visible = wid === activeW;
      }
      viewRifle.root.visible = modeRef.current === "first" && !holsteredRef.current && !playerDownRef.current && !drivingRoverRef.current && !isScopedNow;
      rifle.root.visible = !holsteredRef.current && modeRef.current === "third" && !playerDownRef.current && !drivingGhostRef.current && !drivingRoverRef.current;
      const baseFov = el.clientWidth < 500 && modeRef.current === "third" ? 66 : 58;
      const targetFov = isScopedNow ? scopeFovFor(activeW, baseFov) : baseFov;
      if (Math.abs(camera.fov - targetFov) > 0.15) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 14);
        camera.updateProjectionMatrix();
      }
      if (rifle.root.parent === playerRoot) rifle.root.position.y=1.12+(localMoving.current?Math.sin(elapsed*10)*.025:0);
      viewRecoil = Math.max(0, viewRecoil - dt * 7.5);
      const vBobX = localMoving.current && grounded.current ? Math.sin(elapsed * 9) * 0.014 : 0;
      const vBobY = localMoving.current && grounded.current ? Math.abs(Math.sin(elapsed * 9)) * 0.016 : Math.sin(elapsed * 1.8) * 0.004;
      viewRifle.root.position.set(0.30 + vBobX, -0.24 - vBobY + viewRecoil * 0.018, -0.52 + viewRecoil * 0.055);
      viewRifle.root.rotation.set(0.03 + viewRecoil * 0.09, 0.08, 0);
      if(aimingFire)fireOnce();
      const talking=nearRef.current?.kind==="bot"?stations.find(s=>s.id===nearRef.current?.id):null;
      for(const [id,state] of botState){const obj=world.botGroups.get(id);const st=stations.find(s=>s.id===id);if(!obj||!st)continue;state.pause-=dt;state.flash=Math.max(0,state.flash-dt);const bh=botHealth.get(id);if(bh?.knockedDown){const downAge=Math.max(0,(nowMs-(botDownAt.get(id)??nowMs))/1000);const fall=Math.min(1,downAge/0.28);obj.root.rotation.z=fall*1.28;obj.root.position.y=wanderHeight(state.home,obj.root.position)-fall*0.35;const botRig=botRigs.get(id);botRig?.setState("idle");botRig?.update(dt);continue;}obj.root.rotation.z=0;if(state.pause<=0){state.target=nextWanderTarget(state.home,obj.root.position,stations.filter(s=>s.kind==="bot"&&s.id!==id).map(s=>({x:s.x,z:s.z})),state.home.slug==="echo"?0:30);state.pause=2+Math.random()*4;}
        if(state.home.slug==="echo"){if(obj.turret){const aim=echoAim&&nowMs<echoAim.until?echoAim:null;const px=(aim?aim.x:player.current.x)-obj.root.position.x,pz=(aim?aim.z:player.current.z)-obj.root.position.z;obj.turret.rotation.y=aim||Math.hypot(px,pz)<12?Math.atan2(px,-pz):Math.sin(elapsed*.35)*.85;}const rr=botRigs.get(id);rr?.setState("idle");rr?.update(dt);continue;}
        let tx=state.target.x,tz=state.target.z; const talkingNow=!!talking&&Math.hypot(talking.x-player.current.x,talking.z-player.current.z)<talking.radius; if(talkingNow){state.pause=1;tx=obj.root.position.x;tz=obj.root.position.z;const face=facingYaw({x:player.current.x-obj.root.position.x,z:player.current.z-obj.root.position.z});obj.root.rotation.y+=Math.atan2(Math.sin(face-obj.root.rotation.y),Math.cos(face-obj.root.rotation.y))*Math.min(1,dt*5);}
        const vx=tx-obj.root.position.x,vz=tz-obj.root.position.z,dist=Math.hypot(vx,vz),speed=state.home.level==="roof"?.65:.72;if(dist>.12){const step=stepBot({x:obj.root.position.x,z:obj.root.position.z},{x:tx,z:tz},dt,speed,state.nav,{obstacles:bounds.obstacles,collider:meshCollider,y:obj.root.position.y});const mx=step.x-obj.root.position.x,mz=step.z-obj.root.position.z;obj.root.position.x=step.x;obj.root.position.z=step.z;obj.root.rotation.y=facingYaw(Math.hypot(mx,mz)>1e-4?{x:mx,z:mz}:{x:vx,z:vz});obj.legs.rotation.x=Math.sin(elapsed*8)*.22;}else obj.legs.rotation.x=0;
        obj.root.position.y=wanderHeight(state.home,obj.root.position);st.x=obj.root.position.x;st.z=obj.root.position.z;st.y=obj.root.position.y;
        const botRig=botRigs.get(id); if(botRig){botRig.setState(chooseTrooperState(dist>.12,false));botRig.update(dt);} else obj.legs.rotation.x=dist>.12?Math.sin(elapsed*8)*.22:0;
      }
      const cue=skirmishRef.current; if(cue&&cue.token!==lastCueToken){lastCueToken=cue.token;fightUntil=Math.max(fightUntil,Date.now()+10_000);nextSkirmish=Math.max(nextSkirmish,fightUntil+25_000);const teamShot=(fromId:string,toId:string,delay:number)=>{const shooter=stations.find(st=>st.id===fromId);const col=shooter?.slug==="sol"?"#71eaff":shooter?.base==="red"?"#ff3b47":"#3fa9ff";queuedBolts.push({at:Date.now()+delay,fromId,toId,color:col});};teamShot(cue.attackerId,cue.targetId,0);teamShot(cue.attackerId,cue.targetId,260);teamShot(cue.attackerId,cue.targetId,520);teamShot(cue.targetId,cue.attackerId,650);teamShot(cue.targetId,cue.attackerId,950);teamShot(cue.attackerId,cue.targetId,1250);}
      for(let qi=queuedBolts.length-1;qi>=0;qi--){const q=queuedBolts[qi];if(Date.now()<q.at)continue;queuedBolts.splice(qi,1);const g=world.botGroups.get(q.fromId),tg=world.botGroups.get(q.toId);if(!g||!tg||botHealth.get(q.fromId)?.knockedDown||botHealth.get(q.toId)?.knockedDown)continue;const echo=stations.find(st=>st.id===q.fromId)?.slug==="echo";const o=echo?echoRig.muzzlePoint():g.root.localToWorld(new THREE.Vector3(0,1.12,-1.18));if(echo)echoAim={x:tg.root.position.x,z:tg.root.position.z,until:Date.now()+2600};const t=(stations.find(st=>st.id===q.toId)?.slug==="echo"?echoRig.root.position.clone().add(new THREE.Vector3(0,1.3,0)):tg.root.position.clone().add(new THREE.Vector3(0,1,0)));const d=t.sub(o);const len=d.length()||1;d.divideScalar(len);spawnShot({id:"cue_"+q.fromId+"_"+Date.now()+"_"+Math.random().toString(36).slice(2,6),ox:o.x,oy:o.y,oz:o.z,dx:d.x,dy:d.y,dz:d.z,t:Date.now(),owner:q.fromId} as PlayerShot,q.color);burst(o.clone().addScaledVector(d,.6),q.color,1.3);}
      for(let qi=botReturnQueue.length-1;qi>=0;qi--){const q=botReturnQueue[qi];if(nowMs<q.at)continue;botReturnQueue.splice(qi,1);const g=world.botGroups.get(q.fromId);if(!g||botHealth.get(q.fromId)?.knockedDown)continue;const o=stations.find(st=>st.id===q.fromId)?.slug==="echo"?echoRig.muzzlePoint():g.root.localToWorld(new THREE.Vector3(0,1.12,-1.18));if(stations.find(st=>st.id===q.fromId)?.slug==="echo")echoAim={x:player.current.x,z:player.current.z,until:nowMs+2600};const t=new THREE.Vector3(player.current.x+(Math.random()-0.5)*2.4,playerY.current+1.15+(Math.random()-0.5)*0.6,player.current.z+(Math.random()-0.5)*2.4);const d=t.sub(o).normalize();spawnShot({id:`ret_${q.fromId}_${nowMs}_${Math.random().toString(36).slice(2,6)}`,ox:o.x,oy:o.y,oz:o.z,dx:d.x,dy:d.y,dz:d.z,t:nowMs,owner:q.fromId} as PlayerShot,q.color);burst(o.clone().addScaledVector(d,.6),q.color,1.1);}
      if(Date.now()>=nextSkirmish&&Date.now()>fightUntil){fightUntil=Date.now()+8_000+Math.random()*7_000;nextSkirmish=fightUntil+25_000+Math.random()*35_000;}
      if(Date.now()<fightUntil&&Math.random()<dt*1.4){const shooters=[...botState.keys()].filter(id=>!botHealth.get(id)?.knockedDown);const shooterId=shooters[Math.floor(Math.random()*shooters.length)],shooter=stations.find(s=>s.id===shooterId),group=shooterId?world.botGroups.get(shooterId):undefined;const targets=stations.filter(s=>s.kind==="bot"&&!botHealth.get(s.id)?.knockedDown&&s.base!==shooter?.base);const target=targets[Math.floor(Math.random()*targets.length)];if(shooter&&group&&target){if(shooter.slug==="echo"){echoFire({x:target.x,y:target.y+(target.slug==="echo"?1.3:1),z:target.z},Date.now());}else{const origin=group.root.localToWorld(new THREE.Vector3(0,1.12,-1.18));const targetPos=new THREE.Vector3(target.x,target.y+1,target.z);const dir=targetPos.sub(origin).normalize();const col=shooter.slug==="sol"?"#71eaff":shooter.base==="red"?"#ef3a47":"#47aaff";spawnShot({id:`bot_${shooter.slug}_${Date.now()}_${Math.random().toString(36).slice(2,5)}`,ox:origin.x,oy:origin.y,oz:origin.z,dx:dir.x,dy:dir.y,dz:dir.z,t:Date.now(),owner:shooterId} as PlayerShot,col);}}}
      for(const p of remoteSnapshot.current) if(Array.isArray(p.shots)){const fresh=dedupeShots(p.shots,seenShotIds);for(const s of fresh)spawnShot(s,p.color);}
      for(let i=projectiles.length-1;i>=0;i--){const p=projectiles[i],age=(Date.now()-p.born)/1000;if(age>2.6){p.mesh.traverse(o=>{if(o instanceof THREE.Mesh)(o.material as THREE.Material).dispose();});scene.remove(p.mesh);projectiles.splice(i,1);continue;}p.mesh.position.addScaledVector(p.dir,(p.speed??BOLT_SPEED)*dt);let hit=false;for(const [id,g] of world.botGroups){if(p.owner&&id===p.owner)continue;const bh=botHealth.get(id);if(bh?.knockedDown)continue;const st=stations.find(s=>s.id===id);const hitR=st?.slug==="echo"?1.7:.82;const center=g.root.position.clone().add(new THREE.Vector3(0,1,0));if(center.distanceTo(p.mesh.position)<hitR){const sh=shields.get(id);if(sh){sh.time=.45;sh.mesh.visible=true;}burst(p.mesh.position,(p.mesh.material as THREE.MeshBasicMaterial).color.getStyle(),1.6);if(!p.owner&&bh){const res=applyDamage(bh,p.damage??BOT_HIT_DAMAGE,nowMs,{respawnMs:RESPAWN_MS});botHealth.set(id,res.state);if(res.downed){botDownAt.set(id,nowMs);}else{const lastRet=botLastReturnAt.get(id)??0;if(nowMs-lastRet>1100&&Math.random()<0.72){botLastReturnAt.set(id,nowMs);const col=st?.slug==="sol"?"#71eaff":st?.base==="red"?"#ff3b47":"#3fa9ff";botReturnQueue.push({at:nowMs+260,fromId:id,color:col});if(Math.random()<0.45)botReturnQueue.push({at:nowMs+540,fromId:id,color:col});}}}hit=true;break;}}if(!hit&&p.owner&&!playerDownRef.current){const pCenter=new THREE.Vector3(player.current.x,playerY.current+1.0,player.current.z);if(pCenter.distanceTo(p.mesh.position)<0.95){burst(p.mesh.position,"#ff4b4b",1.5);damagePlayer3D(PLAYER_HIT_DAMAGE,nowMs);hit=true;}}if(!hit)for(const [id,remote] of remotes){const center=remote.figure.root.position.clone().add(new THREE.Vector3(0,1,0));if(center.distanceTo(p.mesh.position)<.78){const sh=shields.get(id);if(sh){sh.time=.45;sh.mesh.visible=true;}burst(p.mesh.position,(p.mesh.material as THREE.MeshBasicMaterial).color.getStyle(),1.6);hit=true;break;}}if(!hit&&p.isRocket){
  if(Math.random()<0.65) burst(p.mesh.position.clone().addScaledVector(p.dir,-0.45),"#ff9a3c",0.65);
  const clamped = resolveBaseCollisions({x:p.mesh.position.x,z:p.mesh.position.z},{x:p.mesh.position.x,z:p.mesh.position.z},p.mesh.position.y,0.3);
  if(Math.hypot(clamped.x-p.mesh.position.x,clamped.z-p.mesh.position.z)>0.08) hit=true;
}
if(!hit&&p.mesh.position.y<=terrainHeight(p.mesh.position.x,p.mesh.position.z)+.08){hit=true;burst(p.mesh.position,"#ffd16b",1.1+Math.random()*.8);}
if(hit){
  if(p.isRocket&&p.splashRadius) detonateExplosion(p.mesh.position.clone(),p.damage??100,p.splashRadius,"rocket",nowMs);
  p.mesh.traverse(o=>{if(o instanceof THREE.Mesh)(o.material as THREE.Material).dispose();});scene.remove(p.mesh);projectiles.splice(i,1);
}}
      for (const item of pickupPads) {
        const available = nowMs >= item.respawnAt;
        item.pad.spinner.visible = available;
        (item.pad.ring.material as THREE.MeshBasicMaterial).opacity = available ? 0.85 : 0.2;
        if (available) {
          item.pad.spinner.rotation.y = elapsed * 1.9;
          item.pad.spinner.position.y = 0.86 + Math.sin(elapsed * 2.8 + item.def.x) * 0.14;
          if (!playerDownRef.current && !drivingRoverRef.current) {
            const dist = Math.hypot(player.current.x - item.def.x, player.current.z - item.def.z);
            if (dist < 1.85 && Math.abs(playerY.current - item.baseY) < 2.4) {
              if (item.def.kind === "weapon") {
                const picked = pickupWeapon(inventoryRef.current, item.def.item as WeaponId);
                updateInventory(picked.inv);
                showPickupToast(picked.toast);
                if (soundOnRef.current) playPickupSound();
                item.respawnAt = nowMs + PICKUP_RESPAWN_MS;
              } else {
                const picked = pickupGrenade(inventoryRef.current, item.def.item as GrenadeType, 2);
                if (picked.picked) {
                  updateInventory(picked.inv);
                  showPickupToast(picked.toast);
                  if (soundOnRef.current) playPickupSound();
                  item.respawnAt = nowMs + PICKUP_RESPAWN_MS;
                }
              }
            }
          }
        }
      }
      for (let gi = activeGrenades.length - 1; gi >= 0; gi--) {
        const g = activeGrenades[gi];
        const ageMs = nowMs - g.born;
        if (g.stuckBotId) {
          const botGroup = world.botGroups.get(g.stuckBotId);
          if (botGroup) g.pos.copy(botGroup.root.position).add(g.stuckOffset);
        } else if (g.stuckEcho) {
          g.pos.copy(echoRig.root.position).add(g.stuckOffset);
        } else if (!g.stuckWorld) {
          const prevX = g.pos.x, prevZ = g.pos.z;
          g.vel.y -= 18 * dt;
          g.pos.addScaledVector(g.vel, dt);
          g.visual.mesh.rotation.x += dt * 7;
          g.visual.mesh.rotation.z += dt * 5;
          if (g.type === "plasma") {
            let stuck = false;
            const dEcho = g.pos.distanceTo(echoRig.root.position.clone().add(new THREE.Vector3(0, 1.3, 0)));
            if (dEcho < 2.9) {
              g.stuckEcho = true;
              g.stuckOffset.copy(g.pos).sub(echoRig.root.position);
              g.born = nowMs;
              if (soundOnRef.current) playPlasmaStick();
              stuck = true;
            }
            if (!stuck) {
              for (const [id, bg] of world.botGroups) {
                const bh = botHealth.get(id);
                if (bh?.knockedDown) continue;
                const center = bg.root.position.clone().add(new THREE.Vector3(0, 1.0, 0));
                if (g.pos.distanceTo(center) < 1.18) {
                  g.stuckBotId = id;
                  g.stuckOffset.copy(g.pos).sub(bg.root.position);
                  g.born = nowMs;
                  if (soundOnRef.current) playPlasmaStick();
                  stuck = true;
                  break;
                }
              }
            }
            if (stuck) {
              g.vel.set(0, 0, 0);
            }
          }
          if (!g.stuckBotId && !g.stuckEcho) {
            const wallRes = resolveCanyonWallCollision({ x: prevX, z: prevZ }, { x: g.pos.x, z: g.pos.z }, 0.25);
            const baseRes = resolveBaseCollisions({ x: prevX, z: prevZ }, wallRes, g.pos.y, 0.25);
            const hitWall = Math.hypot(baseRes.x - g.pos.x, baseRes.z - g.pos.z) > 0.04;
            if (hitWall) {
              g.pos.x = baseRes.x;
              g.pos.z = baseRes.z;
              if (g.type === "plasma") {
                g.stuckWorld = true;
                g.vel.set(0, 0, 0);
                g.born = nowMs;
                if (soundOnRef.current) playPlasmaStick();
              } else {
                g.vel.x *= -0.48;
                g.vel.z *= -0.48;
                if (soundOnRef.current) playGrenadeBounce();
              }
            }
            const floorY = terrainHeight(g.pos.x, g.pos.z) + 0.16;
            if (g.pos.y <= floorY) {
              g.pos.y = floorY;
              if (g.type === "plasma") {
                g.stuckWorld = true;
                g.vel.set(0, 0, 0);
                g.born = nowMs;
                if (soundOnRef.current) playPlasmaStick();
              } else if (Math.abs(g.vel.y) > 1.2) {
                g.vel.y = -g.vel.y * 0.45;
                g.vel.x *= 0.72;
                g.vel.z *= 0.72;
                if (soundOnRef.current) playGrenadeBounce();
              } else {
                g.vel.y = 0;
                g.vel.x *= 0.84;
                g.vel.z *= 0.84;
              }
            }
          }
        }
        g.visual.mesh.position.copy(g.pos);
        if (g.type === "plasma" && g.visual.lightMat) {
          const pulse = 0.65 + 0.55 * Math.sin(nowMs * 0.035);
          g.visual.lightMat.opacity = Math.min(1, pulse);
          g.visual.mesh.scale.setScalar(g.stuckBotId || g.stuckEcho || g.stuckWorld ? 1.15 + 0.28 * Math.sin(nowMs * 0.04) : 1);
        }
        if (ageMs >= g.fuseMs) {
          const spec = GRENADES[g.type];
          detonateExplosion(g.pos.clone(), spec.damage, spec.radius, g.type, nowMs);
          scene.remove(g.visual.mesh);
          g.visual.dispose();
          activeGrenades.splice(gi, 1);
        }
      }
      for (let ei = explosions.length - 1; ei >= 0; ei--) {
        const ex = explosions[ei];
        const t = (nowMs - ex.born) / ex.duration;
        if (t >= 1) {
          scene.remove(ex.mesh);
          (ex.mesh.material as THREE.Material).dispose();
          explosions.splice(ei, 1);
        } else {
          ex.mesh.scale.setScalar(0.35 + ex.maxScale * Math.pow(t, 0.55));
          (ex.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.85 * (1 - t));
        }
      }
      for(const [id,sh] of shields){sh.time=Math.max(0,sh.time-dt);sh.mesh.visible=sh.time>0;sh.mat.opacity=Math.min(.42,sh.time);const bh=botHealth.get(id);if(bh&&isHitFlashing(bh,nowMs))sh.mat.color.set("#ffffff");else sh.mat.color.set(sh.baseColor);}
      for(let i=sparks.length-1;i>=0;i--){const s=sparks[i],age=(Date.now()-s.born)/1000;if(age>.38){scene.remove(s.mesh);(s.mesh.material as THREE.Material).dispose();sparks.splice(i,1);}else{(s.mesh.material as THREE.MeshBasicMaterial).opacity=1-age/.22;s.mesh.scale.multiplyScalar(.985);}}
      const walking = Math.hypot(move.x, move.z) > .05; limbs.rotation.x = walking ? Math.sin(elapsed * 10) * .24 : 0;
      const present = new Set(remoteSnapshot.current.map(p => p.clientId));
      for (const p of remoteSnapshot.current) { let remote = remotes.get(p.clientId); if (!remote) { const figure = createPilotFigure(p.color); const canvas = document.createElement("canvas"); canvas.width = 384; canvas.height = 96; const ctx = canvas.getContext("2d")!; ctx.fillStyle = "rgba(20,16,12,.82)"; ctx.beginPath(); ctx.roundRect(4, 4, 376, 88, 24); ctx.fill(); ctx.font = "bold 48px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff"; ctx.fillText(p.name.slice(0, 20), 192, 50, 350); const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false })); label.scale.set(2.3, .58, 1); const voiceRing = new THREE.Mesh(new THREE.TorusGeometry(.18, .045, 6, 18), new THREE.MeshBasicMaterial({ color: "#7cffb2" })); voiceRing.position.set(1.22, 2.35, 0); voiceRing.visible = false; figure.root.add(voiceRing); scene.add(figure.root, label); remote = { figure, target: p, label, labelTexture: texture, voiceRing, track: createTrack(), seenSnap: -1, hp: 100 }; remotes.set(p.clientId, remote); if(rigAssets){const meshes:THREE.Mesh[]=[];figure.root.traverse(o=>{if(o instanceof THREE.Mesh&&o!==voiceRing)meshes.push(o);});const rr=activateRig(figure.root,meshes,p.color);if(rr)remoteRigs.set(p.clientId,rr);}const sm=new THREE.MeshBasicMaterial({color:p.color,transparent:true,opacity:.28,wireframe:true,depthWrite:false});const bubble=new THREE.Mesh(new THREE.SphereGeometry(1,12,8),sm);bubble.scale.set(1.05,1.45,.8);bubble.position.y=1;bubble.visible=false;figure.root.add(bubble);shields.set(p.clientId,{mesh:bubble,mat:sm,time:0,baseColor:p.color}); } remote.target = p; if (remote.figure.armor.color.getHexString() !== p.color.slice(1)) remote.figure.armor.color.set(p.color);
        if (remoteSeenSnapAt !== remoteSnapAt.current) { remoteSeenSnapAt = remoteSnapAt.current; remoteSeenSnap++; }
        if (remote.seenSnap !== remoteSeenSnap) {
          remote.seenSnap = remoteSeenSnap;
          pushSample(remote.track, { t: remoteSnapAt.current, x: p.x, y: p.y, z: p.z, yaw: p.yaw });
          remote.hp = typeof p.hp === "number" ? p.hp : 100;
          if (!remote.hpBar) {
            const bg = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.16), new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.7, depthTest: false }));
            const bar = new THREE.Mesh(new THREE.PlaneGeometry(1.22, 0.1), new THREE.MeshBasicMaterial({ color: "#4ade80", depthTest: false }));
            bg.renderOrder = 998; bar.renderOrder = 999;
            scene.add(bg, bar); remote.hpBg = bg; remote.hpBar = bar;
          }
          const frac = Math.max(0.0001, Math.min(1, remote.hp / 100));
          remote.hpBar.scale.x = frac; remote.hpBar.position.x = 0;
          (remote.hpBar.material as THREE.MeshBasicMaterial).color.set(remote.hp > 50 ? "#4ade80" : remote.hp > 25 ? "#facc15" : "#ef4444");
          remote.hpBar.userData.frac = frac;
        }
        const pose = sampleTrack(remote.track, Date.now());
        const rx = pose ? pose.x : p.x, ry = pose ? pose.y : p.y, rz = pose ? pose.z : p.z, ryaw = pose ? pose.yaw : p.yaw; const remoteRig=remoteRigs.get(p.clientId);remoteRig?.setColor(p.color); remote.figure.root.position.lerp(scratchRemote.set(rx, ry + TROOPER_GROUND_OFFSET, rz), Math.min(1, dt * 20)); remote.figure.root.rotation.y += Math.atan2(Math.sin(ryaw - remote.figure.root.rotation.y), Math.cos(ryaw - remote.figure.root.rotation.y)) * Math.min(1, dt * 20); remote.figure.root.visible = !p.down; if(remoteRig){remoteRig.setState(chooseTrooperState(p.moving,false));remoteRig.update(dt);}else remote.figure.animate(elapsed,p.moving); remote.label.position.set(remote.figure.root.position.x, remote.figure.root.position.y + 2.35, remote.figure.root.position.z);
        if (remote.hpBar && remote.hpBg) {
          const bx = remote.figure.root.position.x, by = remote.figure.root.position.y + 2.8, bz = remote.figure.root.position.z;
          remote.hpBg.position.set(bx, by, bz); remote.hpBg.quaternion.copy(camera.quaternion);
          const frac = typeof remote.hpBar.userData.frac === "number" ? remote.hpBar.userData.frac : 1;
          remote.hpBar.position.set(bx, by, bz).add(scratchHpA.set(0, 0, 0.01).applyQuaternion(camera.quaternion)).add(scratchHpB.set(-0.61 * (1 - frac), 0, 0).applyQuaternion(camera.quaternion));
          remote.hpBar.quaternion.copy(camera.quaternion);
          remote.hpBg.visible = remote.hpBar.visible = !p.down;
        } remote.voiceRing.visible = voicePeers.current.has(p.clientId); remote.voiceRing.rotation.z = elapsed * 1.8; }
      for(const p of remoteSnapshot.current){let r=remoteRifles.get(p.clientId);if(!r){r=createRifle(p.color);const rr=remoteRigs.get(p.clientId);if(!rr?.attachRifle(r.root)){remotes.get(p.clientId)?.figure.root.add(r.root);r.root.position.set(.48,1.12,-.38);}remoteRifles.set(p.clientId,r);}r.root.visible=!p.holstered;}
      for (const [id, remote] of remotes) if (!present.has(id)) { if (remote.hpBar) scene.remove(remote.hpBar); if (remote.hpBg) scene.remove(remote.hpBg); scene.remove(remote.figure.root, remote.label); remote.voiceRing.geometry.dispose(); (remote.voiceRing.material as THREE.Material).dispose(); remoteRigs.get(id)?.dispose();remoteRigs.delete(id); remote.figure.dispose(); remote.labelTexture.dispose(); (remote.label.material as THREE.Material).dispose();remoteRifles.get(id)?.dispose();remoteRifles.delete(id);const sh=shields.get(id);sh?.mesh.geometry.dispose();sh?.mat.dispose();shields.delete(id);remotes.delete(id); }
      voiceClient.current?.updateProximity(player.current.x, player.current.z, new Map(remoteSnapshot.current.map(p => [p.clientId, { x: p.x, z: p.z }])));
      if (lastMode !== modeRef.current) { lastMode = modeRef.current; modeBlend = 0; }
      const blendTarget = modeRef.current === "third" ? 1 : 0;
      modeBlend += (blendTarget - modeBlend) * (reduced ? 1 : Math.min(1, dt / .3)); const desiredYaw = yaw.current, desiredPitch = pitch.current;
      camYaw += (desiredYaw - camYaw) * Math.min(1, dt * 10); camPitch += (desiredPitch - camPitch) * Math.min(1, dt * 10);
      const eye = scratchEye.set(player.current.x, playerY.current + 1.65, player.current.z);
      const forward = scratchForward.set(-Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch), -Math.cos(camYaw) * Math.cos(camPitch));
      const eyeTarget = scratchEyeTarget.copy(eye).add(forward);
      const preset = THIRD_PERSON_CAMERA_PRESETS[cameraPresetRef.current];
      // Rover chase cam: blend in extra pull-back (+5.5) and height (+1.8) while driving, out again on exit.
      const hogCamTarget = drivingRoverRef.current || drivingGhostRef.current ? 1 : 0;
      roverCamBlend += (hogCamTarget - roverCamBlend) * (reduced ? 1 : Math.min(1, dt * 3.2));
      const camDistance = preset.distance + 5.5 * roverCamBlend;
      const thirdPosition = scratchThird.copy(eye).addScaledVector(forward, -camDistance); thirdPosition.y += preset.height + 1.8 * roverCamBlend;
      const distance = thirdPosition.distanceTo(eye);
      ray.set(eye, scratchRayDir.copy(thirdPosition).sub(eye).normalize()); ray.camera = camera;
      // Camera obstruction probe. The mountain / ridge / cave GLBs and the big cliff meshes are ~600k
      // triangles, and Three.js tests every triangle of each mesh whose bounding sphere the ray crosses,
      // which cost tens of ms per frame on slower CPUs. Those static meshes are already baked into the
      // spatial-grid mesh collider, so probe them there and only run Three.js raycasts on the remaining
      // meshes (trees, rocks, base trim, bots, remote players), with the same filters as before.
      let hitDistance = Infinity;
      {
        const camOrigin = ray.ray.origin, camDir = ray.ray.direction;
        const colHit = meshCollider.triangleCount > 0 ? meshCollider.raycast(camOrigin.x, camOrigin.y, camOrigin.z, camDir.x, camDir.y, camDir.z, distance, "any") : null;
        if (colHit && colHit.t < distance) hitDistance = colHit.t;
        // Refresh the extra-mesh list now and then (models load in, bots/remotes/effects come and go).
        if (elapsed - cameraExtrasAt > 0.5 || cameraExtrasAt < 0) {
          cameraExtrasAt = elapsed;
          cameraExtras.length = 0;
          scene.traverse(o => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || m.userData.outpostColliderBaked) return;
            for (let p: THREE.Object3D | null = m; p; p = p.parent) if (p === world.rover.root || p === world.ghost.root || p === playerRoot) return;
            if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
            cameraExtras.push(m);
          });
        }
        const extraHits = ray.intersectObjects(cameraExtras, false);
        for (const h of extraHits) {
          if (h.distance >= hitDistance) break;
          let object: THREE.Object3D | null = h.object; while (object && object !== playerRoot) object = object.parent;
          if (h.distance < distance && object !== playerRoot && !(h.object instanceof THREE.Sprite)) { hitDistance = h.distance; break; }
        }
      }
      const hit = hitDistance < Infinity ? { distance: hitDistance } : null;
      if (hit) thirdPosition.copy(eye).addScaledVector(ray.ray.direction, Math.max(1.2, hit.distance - .55)); thirdPosition.y = Math.max(terrainHeight(thirdPosition.x, thirdPosition.z) + .65 + .15 * roverCamBlend, thirdPosition.y);
      const thirdTarget = scratchThirdTarget.copy(eye).addScaledVector(forward, 2.5 + 3.5 * roverCamBlend); thirdTarget.y += 0.15 * roverCamBlend;
      desired.lerpVectors(eye, thirdPosition, modeBlend); targetVec.lerpVectors(eyeTarget, thirdTarget, modeBlend);
      camera.position.lerp(desired, reduced ? 1 : Math.min(1, dt * 12)); camera.lookAt(targetVec);
      const cw = el.clientWidth || 1, ch = el.clientHeight || 1;
      for (const [id, g] of world.botGroups) {
        const node = botHudNodes.get(id), bh = botHealth.get(id);
        if (!node || !bh) continue;
        const damaged = bh.hp < bh.maxHp && !bh.knockedDown;
        if (!damaged && !bh.knockedDown) { node.wrap.style.display = "none"; continue; }
        hudProj.set(g.root.position.x, g.root.position.y + 2.45, g.root.position.z);
        hudProj.project(camera);
        const sx = (hudProj.x * 0.5 + 0.5) * cw, sy = (-hudProj.y * 0.5 + 0.5) * ch;
        const vis = hudProj.z < 1 && hudProj.x > -1.2 && hudProj.x < 1.2 && hudProj.y > -1.2 && hudProj.y < 1.2;
        if (!vis) { node.wrap.style.display = "none"; continue; }
        node.wrap.style.display = "flex";
        node.wrap.style.left = `${sx.toFixed(1)}px`;
        node.wrap.style.top = `${sy.toFixed(1)}px`;
        node.fill.style.width = `${(hpFraction(bh) * 100).toFixed(1)}%`;
        node.fill.style.background = hpBarColor(bh.hp, bh.maxHp);
        if (bh.knockedDown) {
          const sec = remainingRespawnSeconds(bh, nowMs);
          node.label.style.display = "inline-block";
          node.label.textContent = sec > 0 ? `Respawn ${sec}s` : "Respawn";
        } else node.label.style.display = "none";
      }
      const aliveStations = stations.filter(s => s.kind !== "bot" || !botHealth.get(s.id)?.knockedDown);
      const found = nearestStationAtHeight(player.current, playerY.current, aliveStations); if (found?.id !== nearRef.current?.id) { nearRef.current = found; setNear(found); }
      if (drawThisFrame) {
        renderer.render(scene, camera);
        if (renderer.domElement.dataset.ready !== "1") renderer.domElement.dataset.ready = "1";
      }
    };
    document.addEventListener("visibilitychange", onVis); window.addEventListener("blur", onWindowBlur); window.addEventListener("focus", onWindowFocus); window.addEventListener("pointerdown", onPointerWake, true); if (document.visibilityState === "hidden") startBackgroundSim(); else raf = requestAnimationFrame(frame);
    return () => { roverPoseRef.current = { x: roverPos.x, z: roverPos.z, yaw: roverYaw }; ghostPoseRef.current = { x: ghostState.x, z: ghostState.z, yaw: ghostState.yaw }; sceneDisposed=true;cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", onVis); stopBackgroundSim(); window.removeEventListener("blur", onWindowBlur); window.removeEventListener("focus", onWindowFocus); window.removeEventListener("pointerdown", onPointerWake, true); document.removeEventListener("pointerlockchange",lockChange);document.removeEventListener("pointerlockerror",lockError);if(document.pointerLockElement===renderer.domElement)document.exitPointerLock?.();window.removeEventListener("resize", resize); ro?.disconnect(); window.removeEventListener("orientationchange", onOrient); window.visualViewport?.removeEventListener("resize", resize); renderer.domElement.removeEventListener("pointerdown", lookDown); renderer.domElement.removeEventListener("pointermove", lookMove); renderer.domElement.removeEventListener("pointerup", lookEnd);renderer.domElement.removeEventListener("pointerup",mouseUp); renderer.domElement.removeEventListener("pointercancel", lookEnd);renderer.domElement.removeEventListener("click",clickFire); for (const r of remotes.values()) { remoteRigs.get(r.target.clientId)?.dispose();r.figure.dispose(); r.labelTexture.dispose(); (r.label.material as THREE.Material).dispose(); } botRigs.forEach(r=>r.dispose()); botRifles.forEach(r=>r.dispose()); localRig?.dispose();remoteRigs.clear();botRigs.clear(); remoteRifles.forEach(r=>r.dispose());for(const sh of shields.values()){sh.mesh.geometry.dispose();sh.mat.dispose();}for(const p of projectiles)(p.mesh.material as THREE.Material).dispose();for(const s of sparks)(s.mesh.material as THREE.Material).dispose();sparkGeo.dispose();meshCollider.clear(); canyonModels?.dispose(); envTarget.dispose();localFigure.dispose();rifle.dispose();viewRifle.dispose();projectileGeo.dispose();if (turretAudioCtx) { void turretAudioCtx.close().catch(() => {}); turretAudioCtx = null; }
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("contextmenu", onContextScope);
      setWorkstationScreenRef.current = null;
      for (const wid of ["ar", "pistol", "sniper", "rocket"] as const) { viewWeapons[wid].dispose(); heldWeapons[wid].dispose(); }
      for (const item of pickupPads) { scene.remove(item.pad.root); item.pad.dispose(); }
      for (const g of activeGrenades) { scene.remove(g.visual.mesh); g.visual.dispose(); }
      for (const ex of explosions) { scene.remove(ex.mesh); (ex.mesh.material as THREE.Material).dispose(); }
      rocketGeo.dispose(); sniperGeo.dispose(); explosionGeo.dispose();
      world.dispose(); scene.remove(echoRig.root); echoRig.dispose(); sky.dispose(); scene.environment = null; renderer.dispose(); renderer.domElement.remove(); };
  }, [fallback, stations, worldTheme, worldThemeReady]);

  if (fallback) return <>
    <ClassicCanvasBoard bots={bots} onOpenBot={onOpenBot} />
    {onSwitchToClassic && <button data-layout="classic-view" type="button" onClick={onSwitchToClassic} style={{position:"absolute",left:14,top:"calc(12px + env(safe-area-inset-top))",zIndex:22,minHeight:40,padding:"0 12px",borderRadius:10,background:"#20160dcc",color:"#fff6ea",border:"1px solid #ffffff70"}}>2D Classic</button>}
  </>;
  return <div data-testid="canyon-hub-3d" data-theme={worldTheme} className="hub3d-root" ref={host} style={{ position: "absolute", inset: 0, overflow: "hidden", background: WORLD_THEME_BACKGROUNDS[worldTheme], touchAction: "none", overscrollBehavior: "none", userSelect: "none" }}>
    <div ref={botHudRef} style={{ position: "absolute", inset: 0, zIndex: 12, pointerEvents: "none", overflow: "hidden" }} />
    {damageFlash && <div aria-hidden data-testid="hub-damage-flash" style={{ position: "absolute", inset: 0, zIndex: 19, pointerEvents: "none", boxShadow: "inset 0 0 90px 28px rgba(220,38,38,0.62)", background: "rgba(220,38,38,0.14)" }} />}
    {playerRespawnSec > 0 && <div role="status" data-testid="hub-respawning" style={{ position: "absolute", inset: 0, zIndex: 29, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(20,8,8,0.45)", pointerEvents: "none" }}><div style={{ padding: "14px 26px", borderRadius: 12, background: "#20160dee", border: "2px solid #f87171", color: "#fff6ea", fontSize: 20, fontWeight: 800 }}>Respawning… {playerRespawnSec}s</div></div>}
    {!holstered && playerRespawnSec === 0 && <div aria-label="Aim reticle" style={{position:"absolute",left:"50%",top:"50%",width:10,height:10,transform:"translate(-50%,-50%)",border:"1px solid #fff",borderRadius:"50%",boxShadow:"0 0 3px #000",zIndex:10,pointerEvents:"none"}}/>}
    <div data-layout="player-hp" data-testid="hub-player-hp" aria-label={`Player health ${playerHp} out of ${MAX_HP}`} style={{ position: "absolute", left: 14, top: "calc(60px + env(safe-area-inset-top))", zIndex: 22, display: "flex", alignItems: "center", gap: 8, padding: "5px 10px", borderRadius: 999, border: "1px solid #ffffff70", background: "#20160dcc", color: "#fff6ea", fontSize: 12, fontWeight: 800, pointerEvents: "none" }}><span>main server</span><div style={{ width: 68, height: 7, borderRadius: 999, background: "#ffffff2e", overflow: "hidden" }}><div style={{ width: `${(playerHp / MAX_HP) * 100}%`, height: "100%", background: hpBarColor(playerHp, MAX_HP), transition: "width 100ms linear" }} /></div><span style={{ minWidth: 24, textAlign: "right", color: hpBarColor(playerHp, MAX_HP) }}>{playerHp}</span></div>
    <div className="hub-top-right" style={{ position: "absolute", top: "calc(12px + env(safe-area-inset-top))", right: "calc(14px + env(safe-area-inset-right))", zIndex: 23, display: "flex", alignItems: "center", gap: 6, flexWrap: "nowrap", maxWidth: "calc(100% - 150px - env(safe-area-inset-left) - env(safe-area-inset-right))" }}>
  <button data-layout="identity" type="button" onClick={() => { setIdentityDraft(identity.current); setIdentityOpen(true); }} style={{ overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", minHeight: 40, padding: "0 12px", borderRadius: 999, maxWidth: "46vw", minWidth: 0, border: "1px solid #ffffff70", background: "#20160dcc", color: "#fff6ea", fontWeight: 700 }}><span style={{ display: "inline-block", width: 11, height: 11, marginRight: 7, borderRadius: "50%", background: identity.current.color , flex: "0 0 auto"}} />{identity.current.name} · {online} online</button>
  <button data-layout="theme" data-testid="hub-theme-toggle" data-theme={worldTheme} type="button" onClick={toggleTheme} aria-label={`Switch 3D world theme (current: ${WORLD_THEME_LABELS[worldTheme]})`} title={`World theme: ${WORLD_THEME_LABELS[worldTheme]}`} style={{minHeight:40,padding:"0 10px",borderRadius:10,background:worldTheme==="orbital"?"#0f2e4edd":"#20160dcc",color:worldTheme==="orbital"?"#e0f2fe":"#fff6ea",border:worldTheme==="orbital"?"1px solid #38bdf8":"1px solid #ffffff70",fontWeight:700,whiteSpace:"nowrap",flex:"0 0 auto"}}>{worldTheme === "orbital" ? "Theme: Orbital" : "Theme: Canyon"}</button>
  <button data-layout="eco" data-testid="hub-eco-toggle" type="button" aria-pressed={ecoMode} aria-label={ecoMode ? "Eco mode on: lower resolution, 30 FPS, lighter shadows. Switch to standard" : "Eco mode off: standard quality. Switch to eco"} title={ecoMode ? "Eco: 1x resolution, ~30 FPS, lighter shadows" : "Standard: up to 1.5x resolution, full FPS"} onClick={toggleEcoMode} style={{minHeight:40,padding:"0 10px",borderRadius:10,background:ecoMode?"#2f6b3acc":"#20160dcc",color:"#fff6ea",border:ecoMode?"1px solid #9be7a8":"1px solid #ffffff70",fontWeight:700,whiteSpace:"nowrap",flex:"0 0 auto"}}>Eco: {ecoMode ? "On" : "Off"}</button>
  <button data-layout="settings" type="button" onClick={()=>setSettingsOpen(true)} style={{minHeight:40,padding:"0 12px",borderRadius:10,background:"#20160dcc",color:"#fff6ea",border:"1px solid #ffffff70", flex: "0 0 auto"}}>Settings</button>
  <button data-layout="camera" type="button" aria-label={`Switch to ${mode === "first" ? "third" : "first"} person view`} onClick={toggleView} style={{ minWidth: 52, minHeight: 44, borderRadius: 12, border: "1px solid #ffffff70", background: "#20160dcc", color: "#fff6ea", fontWeight: 800, touchAction: "manipulation" , flex: "0 0 auto"}}>{mode === "first" ? "3P" : "1P"}</button>
    </div>
    {touchControls && !secretOpen && <><button data-layout="jump" type="button" aria-label="Jump" onPointerDown={e=>{e.preventDefault();jumpTouch.current=true;}} style={{position:"absolute",right:102,bottom:"calc(136px + env(safe-area-inset-bottom))",zIndex:24,width:58,height:58,borderRadius:"50%",background:"#315d8ddd",color:"white",border:"2px solid #ffffffaa",fontWeight:800,touchAction:"none"}}>Jump</button><button data-layout="shoot" type="button" aria-label="Fire" onPointerDown={e=>{e.preventDefault();fireTouch.current=true;}} onPointerUp={()=>fireTouch.current=false} onPointerCancel={()=>fireTouch.current=false} onPointerLeave={()=>fireTouch.current=false} style={{position:"absolute",right:22,bottom:"calc(126px + env(safe-area-inset-bottom))",zIndex:24,width:68,height:68,borderRadius:"50%",background:"#9d3c32dd",color:"white",border:"2px solid #ffffffaa",fontWeight:800,touchAction:"none"}}>Fire</button></>}
    {drivingRover && showVehicleHint && !secretOpen && <div data-testid="hub-rover-hint" style={{ position: "absolute", left: "50%", bottom: phone ? "calc(120px + env(safe-area-inset-bottom))" : 96, transform: "translateX(-50%)", padding: "6px 14px", borderRadius: 999, border: "1px solid #a8d96f77", background: "#141d0fdd", color: "#eefce0", fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", zIndex: 22, pointerEvents: "none" }}>Driving Rover · WASD/Stick Drive · Click/Shift/RT Fire Turret · E/B Exit</div>}
    {drivingRover && !secretOpen && <button data-layout="interact" type="button" data-testid="hub-rover-exit" onClick={() => toggleRoverRef.current()} style={{ position: "absolute", left: "50%", bottom: phone ? "calc(64px + env(safe-area-inset-bottom))" : 40, transform: "translateX(-50%)", minHeight: 48, padding: "10px 18px", borderRadius: 999, border: "1px solid #a8d96f99", background: "#1b2614dd", color: "#eefce0", fontSize: 15, fontWeight: 700, whiteSpace: "nowrap", zIndex: 22, touchAction: "manipulation" }}>Exit Rover {phone ? "" : "(E / B)"}</button>}
    {drivingGhost && showVehicleHint && !secretOpen && <div data-testid="hub-ghost-hint" style={{ position: "absolute", left: "50%", bottom: phone ? "calc(120px + env(safe-area-inset-bottom))" : 96, transform: "translateX(-50%)", padding: "6px 14px", borderRadius: 999, border: "1px solid #b58cff88", background: "#1d1230dd", color: "#f1e8ff", fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", zIndex: 22, pointerEvents: "none" }}>Piloting Hover Ghost · WASD/Stick Hover & Steer · Shift Boost · Click/RT Plasma Cannons · E/B Exit</div>}
    {drivingGhost && !secretOpen && <button data-layout="interact" type="button" data-testid="hub-ghost-exit" onClick={() => toggleGhostRef.current()} style={{ position: "absolute", left: "50%", bottom: phone ? "calc(64px + env(safe-area-inset-bottom))" : 40, transform: "translateX(-50%)", minHeight: 48, padding: "10px 18px", borderRadius: 999, border: "1px solid #b58cff99", background: "#241640dd", color: "#f1e8ff", fontSize: 15, fontWeight: 700, whiteSpace: "nowrap", zIndex: 22, touchAction: "manipulation" }}>Exit Ghost {phone ? "" : "(E / B)"}</button>}
    {!drivingRover && nearRover && !near && !secretOpen && <button data-layout="interact" type="button" data-testid="hub-rover-drive" onClick={() => toggleRoverRef.current()} style={{ position: "absolute", left: "50%", bottom: phone ? "calc(64px + env(safe-area-inset-bottom))" : 40, transform: "translateX(-50%)", minHeight: 48, padding: "10px 18px", borderRadius: 999, border: "1px solid #a8d96f99", background: "#1b2614dd", color: "#eefce0", fontSize: 15, fontWeight: 700, whiteSpace: "nowrap", zIndex: 22, touchAction: "manipulation" }}>Drive Rover {phone ? "" : "(E)"}</button>}
    {!drivingRover && !drivingGhost && !nearRover && nearGhost && !near && !secretOpen && <button data-layout="interact" type="button" data-testid="hub-ghost-drive" onClick={() => toggleGhostRef.current()} style={{ position: "absolute", left: "50%", bottom: phone ? "calc(64px + env(safe-area-inset-bottom))" : 40, transform: "translateX(-50%)", minHeight: 48, padding: "10px 18px", borderRadius: 999, border: "1px solid #b58cff99", background: "#241640dd", color: "#f1e8ff", fontSize: 15, fontWeight: 700, whiteSpace: "nowrap", zIndex: 22, touchAction: "manipulation" }}>Pilot Ghost {phone ? "" : "(E)"}</button>}
    {!drivingRover && near && !secretOpen && <button data-layout="interact" type="button" data-testid="hub-interact" onClick={interact} style={{ position: "absolute", left: phone ? "calc(50% + 68px)" : "50%", bottom: phone ? "calc(64px + env(safe-area-inset-bottom))" : 40, transform: "translateX(-50%)", maxWidth: phone ? "calc(100% - 152px)" : undefined, minHeight: 48, padding: "10px 18px", borderRadius: 999, border: "1px solid #ffffff70", background: "#20160dcc", color: "#fff6ea", fontSize: 16, whiteSpace: "nowrap", zIndex: 21, touchAction: "manipulation" }}>{near.kind === "secret-door" ? "Open the hidden door" : near.kind === "settings" ? "Open Settings" : `Talk to ${near.label}`} {phone ? "" : "(E)"}</button>}
    {onSwitchToClassic && <button data-layout="classic-view" type="button" onClick={onSwitchToClassic} style={{position:"absolute",left:14,top:"calc(12px + env(safe-area-inset-top))",zIndex:22,minHeight:40,padding:"0 12px",borderRadius:10,background:"#20160dcc",color:"#fff6ea",border:"1px solid #ffffff70"}}>2D Classic</button>}
    {settingsOpen && <div role="dialog" aria-label="Settings" style={{position:"absolute",zIndex:31,top:"50%",left:"50%",transform:"translate(-50%,-50%)",width:"min(540px,calc(100% - 28px))",maxHeight:"min(82vh,680px)",overflowY:"auto",padding:18,borderRadius:14,background:"#20160fee",color:"#fff6ea",boxShadow:"0 8px 30px #0009"}}><h2 style={{marginTop:0}}>Controls & layout</h2><section aria-label="Board status" style={{padding:"10px 12px",marginBottom:12,borderRadius:10,background:"#ffffff12",fontSize:13,lineHeight:1.45}}><strong>Board status</strong><div>{worldStatus || "Status unavailable"}</div><div style={{opacity:.8}}>Updated {worldUpdated || "—"}</div></section><div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>{onSwitchToClassic && <button type="button" onClick={onSwitchToClassic}>2D Classic</button>}{onShootout && <button type="button" onClick={onShootout}>Shootout</button>}{onToggleAiming && <button type="button" aria-pressed={aiming} onClick={onToggleAiming}>{aiming ? "Aim on" : "Aim"}</button>}{onToggleSound && <button type="button" onClick={onToggleSound}>{soundOn ? "Sound on" : "Muted"}</button>}{onToggleFights && <button type="button" onClick={onToggleFights}>{fightsOn ? "Fights on" : "Fights off"}</button>}{onOpenTray && <button type="button" onClick={() => { setSettingsOpen(false); onOpenTray(); }}>Tray</button>}{onOpenHelp && <button type="button" onClick={() => { setSettingsOpen(false); onOpenHelp(); }}>Help</button>}<button type="button" onClick={voiceJoined ? () => void leaveVoice() : () => void joinVoice()}>{voiceJoined ? "Leave Voice" : "Join Voice"}</button>{voiceJoined && <><button type="button" onClick={() => { const next = !voiceMuted; setVoiceMuted(next); voiceClient.current?.setMuted(next); }}>{voiceMuted ? "Unmute" : "Mute"}</button><button type="button" onClick={toggleVoiceMode}>{voiceMode === "radio" ? "Radio" : "Proximity"}</button></>}<button type="button" onClick={()=>{holsteredRef.current=!holsteredRef.current;setHolstered(holsteredRef.current);try{localStorage.setItem("canyonHub.holstered",holsteredRef.current?"1":"0")}catch{}}}>{holstered?"Equip rifle":"Holster rifle"}</button><button type="button" onClick={()=>{const enable=!mouseLookEnabled;mouseLookEnabledRef.current=enable;setMouseLookEnabled(enable);if(enable)host.current?.querySelector("canvas")?.requestPointerLock?.();else if(document.pointerLockElement)document.exitPointerLock?.();}}>{mouseLookEnabled?"Mouse look on":"Mouse look"}</button></div>{mode === "third" && <section aria-label="Third-person camera distance"><strong>Third-person camera</strong><div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8}}>{(Object.keys(THIRD_PERSON_CAMERA_PRESETS) as ThirdPersonCameraPreset[]).map(preset=><button key={preset} type="button" aria-pressed={cameraPreset===preset} onClick={()=>chooseCameraPreset(preset)} style={{minHeight:40,padding:"0 12px",borderRadius:8,border:"1px solid #ffffff70",background:cameraPreset===preset?"#76502dcc":"#20160dcc",color:"#fff6ea"}}>{preset}</button>)}</div></section>}<div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:12}}><button type="button" onClick={()=>setLayoutEdit(v=>{const n=!v;window.dispatchEvent(new CustomEvent("outposthub-hud-layout",{detail:n}));if(n)setSettingsOpen(false);return n;})}>{layoutEdit?"Done arranging":"Arrange HUD"}</button><button type="button" onClick={()=>{try{let store: Storage | null = null; try { store = localStorage; } catch {} const vp = visibleViewport(window); clearHudLayout(store, HUD_LAYOUT_BASE, HUD_LAYOUT_LEGACY, detectDisplayMode(window), orientationOf(vp.width, vp.height)); hudSavedRef.current = {}; window.dispatchEvent(new Event("outposthub-hud-layout-reset"));clearHudPositions(host.current, HUD_ITEM_SELECTOR);setLayoutEdit(false);}catch{}}}>Reset Layout</button></div><p>Tap a Keyboard, Controller, or Mouse cell, then press the new key or button. If it is already used, the two actions swap.</p><div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:10}}><button type="button" data-testid="reset-controls" onClick={()=>{const d=defaultInputBindings();bindingsRef.current=d.keyboard;gamepadRef.current=d.gamepad;mouseRef.current=d.mouse;setBindings(d.keyboard);setBindRev(v=>v+1);setBindingTarget(null);setCaptureKind(null);setBindingError("");setBindingNotice("Controls reset to defaults.");try{localStorage.removeItem(BINDING_KEY);for(const k of LEGACY_BINDING_KEYS)localStorage.removeItem(k);}catch{}}} style={{minHeight:40,fontWeight:700}}>Reset to Defaults</button></div>{bindingError&&<p role="alert" style={{color:"#ffb2a8"}}>{bindingError}</p>}{bindingNotice&&<p role="status" data-testid="binding-notice" style={{color:"#b8f0b0"}}>{bindingNotice}</p>}<div style={{display:"grid",gridTemplateColumns:"minmax(0,1.3fr) repeat(3,minmax(0,1fr))",gap:6,alignItems:"center",fontSize:13}} data-bindrev={bindRev}><strong>Action</strong><strong>Keyboard</strong><strong>Controller</strong><strong>Mouse</strong>{ACTIONS.map(action=><Fragment key={action}><span>{ACTION_LABELS[action]}</span><button type="button" onClick={()=>{setBindingTarget(action);setCaptureKind("keyboard");setBindingNotice("");setBindingError("Press a key…")}}>{bindingTarget===action&&captureKind==="keyboard"?"Press key":keyLabel(bindings[action])}</button><button type="button" onClick={()=>{setBindingTarget(action);setCaptureKind("gamepad");setBindingNotice("");setBindingError("Press a controller button…")}}>{bindingTarget===action&&captureKind==="gamepad"?"Press button":padLabel(gamepadRef.current[action])}</button><button type="button" onClick={()=>{setBindingTarget(action);setCaptureKind("mouse");setBindingNotice("");setBindingError("Press a mouse button…")}}>{bindingTarget===action&&captureKind==="mouse"?"Press button":mouseLabel(mouseRef.current[action])}</button></Fragment>)}</div><div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:14}}><div style={{marginTop:14,marginBottom:14,padding:12,borderRadius:10,background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.16)"}}>
  <div style={{fontWeight:800,fontSize:14,marginBottom:6}}>Workstation Screen</div>
  <div style={{fontSize:12,opacity:0.82,marginBottom:8}}>Customize the monitor image shown on Red &amp; Blue Base workstations.</div>
  <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",marginBottom:8}}>
    <img src={workstationScreenUrl} alt="Workstation monitor preview" style={{width:112,height:70,objectFit:"cover",borderRadius:6,border:"1px solid rgba(255,255,255,0.35)",background:"#0b1116"}} />
    <label style={{display:"inline-flex",alignItems:"center",justifyContent:"center",minHeight:36,padding:"0 12px",borderRadius:8,background:"#335c7d",color:"#fff",fontSize:12,fontWeight:700,cursor:"pointer"}}>
      Upload image
      <input
        type="file"
        accept="image/*"
        style={{display:"none"}}
        onChange={async e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setWsScreenMsg("Optimizing image...");
          try {
            const dataUrl = await compressWorkstationImage(file, 1024, 0.85);
            applyWorkstationScreen(dataUrl);
            setWsUrlDraft("");
            setWsScreenMsg("Workstation screen updated!");
          } catch {
            setWsScreenMsg("Could not read that image file.");
          }
        }}
      />
    </label>
    <button
      type="button"
      onClick={() => {
        applyWorkstationScreen(null);
        setWsUrlDraft("");
        setWsScreenMsg("Reset to default wallpaper.");
      }}
      style={{minHeight:36,padding:"0 12px",borderRadius:8}}
    >
      Reset to default
    </button>
  </div>
  <div style={{display:"flex",gap:6}}>
    <input
      type="url"
      placeholder="Or paste image URL..."
      value={wsUrlDraft}
      onChange={e => setWsUrlDraft(e.target.value)}
      onKeyDown={e => e.stopPropagation()}
      style={{flex:1,minHeight:34,padding:"0 8px",borderRadius:6}}
    />
    <button
      type="button"
      onClick={() => {
        const u = wsUrlDraft.trim();
        if (!u) return;
        applyWorkstationScreen(u);
        setWsScreenMsg("Applied image URL.");
      }}
      style={{minHeight:34,padding:"0 10px",borderRadius:6}}
    >
      Apply
    </button>
  </div>
  {wsScreenMsg && <div style={{fontSize:11,marginTop:6,color:"#9ae6ff"}}>{wsScreenMsg}</div>}
</div>
<button type="button" onClick={()=>{bindingsRef.current={...DEFAULT_BINDINGS};gamepadRef.current={...DEFAULT_GAMEPAD};mouseRef.current={...DEFAULT_MOUSE};setBindings({...DEFAULT_BINDINGS});setBindingTarget(null);setCaptureKind(null);setBindingError("");try{localStorage.removeItem(BINDING_KEY)}catch{}}} style={{minHeight:40}} hidden>Reset controls</button><div data-testid="hub-controller-legend" style={{flexBasis:"100%",marginTop:10,padding:"10px 12px",borderRadius:10,background:"#ffffff10",fontSize:12,lineHeight:1.55}}><strong>Controller (PlayStation)</strong><br />Triangle: switch weapon &middot; R3 (right stick click): 1st / 3rd person view &middot; L2: zoom in / out (press again to zoom out) &middot; R2: fire &middot; Cross: jump &middot; L1: interact / Talk &middot; Circle: cancel / exit &middot; L1 also throws a grenade, R1 switches grenade type &middot; L3: sprint</div><div style={{marginTop:12,padding:"10px 12px",borderRadius:10,background:"#ffffff10",fontSize:13,lineHeight:1.5}}><strong>Bug Report / Diagnostics</strong><div style={{opacity:.82,marginBottom:8}}>Found a glitch or have a suggestion? Send a report from this workstation.</div><button type="button" data-testid="workstation-bug-report" onClick={()=>setBugReportOpen(true)} style={{minHeight:40,padding:"0 12px",borderRadius:8}}>Report a Bug</button></div><button type="button" onClick={()=>setSettingsOpen(false)} style={{minHeight:40}}>Close</button></div></div>}
    {bugReportOpen && <div role="dialog" aria-modal="true" aria-label="Report a Bug" data-testid="bug-report-terminal" onKeyDown={e=>e.stopPropagation()} style={{position:"absolute",zIndex:45,top:"50%",left:"50%",transform:"translate(-50%,-50%)",width:"min(460px,calc(100% - 28px))",maxHeight:"min(86vh,720px)",overflowY:"auto",padding:18,borderRadius:14,background:"#10141af5",color:"#eef2f6",boxShadow:"0 8px 30px #0009",fontFamily:"system-ui, sans-serif"}}><div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10}}><h2 style={{margin:0,fontSize:18}}>Report a Bug</h2><button type="button" onClick={()=>setBugReportOpen(false)} aria-label="Close Bug Report" style={{minHeight:36,padding:"0 12px",borderRadius:8}}>Close</button></div><BugReportForm /></div>}
    {identityOpen && <div role="dialog" aria-label="Player identity" style={{ position: "absolute", zIndex: 30, top: "calc(62px + env(safe-area-inset-top))", left: "50%", transform: "translateX(-50%)", width: "min(320px, calc(100% - 32px))", padding: 16, borderRadius: 14, background: "#20160fee", color: "#fff6ea", boxShadow: "0 8px 30px #0008" }}><label style={{ display: "block", fontSize: 14 }}>Display name<input autoFocus maxLength={20} value={identityDraft.name} onChange={e => setIdentityDraft(v => ({ ...v, name: e.target.value.slice(0, 20) }))} onKeyDown={e => e.stopPropagation()} style={{ display: "block", boxSizing: "border-box", width: "100%", minHeight: 40, marginTop: 5, padding: 8 }} /></label><div style={{ display: "flex", gap: 9, flexWrap: "wrap", margin: "14px 0" }}>{ARMOR_COLORS.map(color => <button key={color} type="button" aria-label={`Choose ${color}`} onClick={() => setIdentityDraft(v => ({ ...v, color }))} style={{ width: 32, height: 32, borderRadius: "50%", border: identityDraft.color === color ? "3px solid white" : "1px solid #fff8", background: color }} />)}</div><button type="button" onClick={() => { identity.current = { name: identityDraft.name.trim() || "Pilot", color: identityDraft.color }; try { localStorage.setItem("outpost.canyon.identity", JSON.stringify(identity.current)); } catch {} setIdentityOpen(false); }} style={{ minHeight: 40, padding: "0 14px" }}>Save</button><button type="button" onClick={() => setIdentityOpen(false)} style={{ minHeight: 40, marginLeft: 8, padding: "0 14px" }}>Close</button></div>}
    {scoped && !drivingRover && !drivingGhost && !holstered && playerRespawnSec === 0 && inventory.active === "sniper" && (
      <div
        aria-hidden
        data-testid="hub-sniper-scope"
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 18,
          pointerEvents: "none",
          background: "radial-gradient(circle at center, transparent 28%, rgba(4, 14, 22, 0.58) 44%, rgba(2, 6, 12, 0.94) 68%)",
        }}
      >
        <div style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: 1, background: "rgba(120, 230, 255, 0.45)" }} />
        <div style={{ position: "absolute", top: "50%", left: 0, right: 0, height: 1, background: "rgba(120, 230, 255, 0.45)" }} />
        <div style={{ position: "absolute", left: "50%", top: "50%", width: 140, height: 140, transform: "translate(-50%, -50%)", borderRadius: "50%", border: "1.5px solid rgba(120, 230, 255, 0.6)" }} />
      </div>
    )}
    {scoped && !drivingRover && !drivingGhost && !holstered && playerRespawnSec === 0 && inventory.active !== "sniper" && (
      <div
        aria-hidden
        data-testid="hub-tactical-scope"
        data-weapon={inventory.active}
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 18,
          pointerEvents: "none",
          background: "radial-gradient(circle at center, transparent 46%, rgba(4, 14, 22, 0.32) 62%, rgba(2, 6, 12, 0.72) 86%)",
        }}
      >
        {/* Wider, lighter tactical sight: thin outer ring, short crosshair ticks and a center dot. */}
        <div style={{ position: "absolute", left: "50%", top: "50%", width: "min(62vmin, 560px)", height: "min(62vmin, 560px)", transform: "translate(-50%, -50%)", borderRadius: "50%", border: "1.5px solid rgba(120, 230, 255, 0.42)", boxShadow: "0 0 0 1px rgba(0,0,0,0.25), inset 0 0 40px rgba(0,0,0,0.18)" }} />
        <div style={{ position: "absolute", left: "calc(50% - 46px)", top: "50%", width: 32, height: 1.5, marginTop: -0.75, background: "rgba(120, 230, 255, 0.7)" }} />
        <div style={{ position: "absolute", left: "calc(50% + 14px)", top: "50%", width: 32, height: 1.5, marginTop: -0.75, background: "rgba(120, 230, 255, 0.7)" }} />
        <div style={{ position: "absolute", top: "calc(50% - 46px)", left: "50%", height: 32, width: 1.5, marginLeft: -0.75, background: "rgba(120, 230, 255, 0.7)" }} />
        <div style={{ position: "absolute", top: "calc(50% + 14px)", left: "50%", height: 32, width: 1.5, marginLeft: -0.75, background: "rgba(120, 230, 255, 0.7)" }} />
        <div style={{ position: "absolute", left: "50%", top: "50%", width: 4, height: 4, marginLeft: -2, marginTop: -2, borderRadius: "50%", background: "rgba(190, 245, 255, 0.95)", boxShadow: "0 0 3px #000" }} />
      </div>
    )}
    {pickupToast && (
      <div
        role="status"
        data-testid="hub-pickup-toast"
        style={{
          position: "absolute",
          left: "50%",
          top: "calc(62px + env(safe-area-inset-top))",
          transform: "translateX(-50%)",
          zIndex: 25,
          pointerEvents: "none",
          padding: "5px 14px",
          borderRadius: 999,
          background: "rgba(16, 22, 28, 0.9)",
          border: "1px solid rgba(120, 230, 255, 0.55)",
          color: "#e8fbff",
          fontSize: 13,
          fontWeight: 800,
          whiteSpace: "nowrap",
        }}
      >
        {pickupToast}
      </div>
    )}
    {!secretOpen && !drivingRover && !drivingGhost && playerRespawnSec === 0 && (
      <div
        data-layout="weapons" data-testid="hub-weapon-hud"
        style={{
          position: "absolute",
          left: "50%",
          bottom: "calc(12px + env(safe-area-inset-bottom))",
          transform: "translateX(-50%)",
          zIndex: 22,
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "4px 6px",
          borderRadius: 999,
          background: "rgba(20, 14, 10, 0.84)",
          border: "1px solid rgba(255, 255, 255, 0.36)",
          color: "#fff6ea",
          fontSize: 12,
          fontWeight: 800,
          whiteSpace: "nowrap",
        }}
      >
        <button
          type="button"
          data-testid="hub-weapon-pill"
          aria-label="Switch weapon"
          onClick={() => updateInventory(cycleWeapon(inventoryRef.current, 1))}
          style={{
            border: 0,
            borderRadius: 999,
            padding: "4px 10px",
            background: "rgba(255,255,255,0.12)",
            color: WEAPONS[inventory.active].color,
            font: "inherit",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <span>{WEAPONS[inventory.active].shortName}</span>
          <span style={{ color: "#fff6ea", opacity: 0.9 }}>
            {WEAPONS[inventory.active].ammoCap === null ? "∞" : inventory.ammo[inventory.active]}
          </span>
        </button>
        <button
          type="button"
          data-testid="hub-grenade-pill"
          aria-label="Switch grenade type"
          onClick={() => updateInventory(toggleGrenadeType(inventoryRef.current))}
          style={{
            border: 0,
            borderRadius: 999,
            padding: "4px 10px",
            background: inventory.grenadeType === "plasma" ? "rgba(34, 211, 238, 0.24)" : "rgba(107, 142, 78, 0.28)",
            color: inventory.grenadeType === "plasma" ? "#7ff4ff" : "#cfe8b0",
            font: "inherit",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 5,
          }}
        >
          <span>{inventory.grenadeType === "plasma" ? "Plasma" : "Frag"}</span>
          <span style={{ color: "#fff" }}>{inventory.grenades[inventory.grenadeType]}</span>
        </button>
      </div>
    )}
    {touchControls && !secretOpen && !drivingRover && (
      <>
        <button
          type="button"
          data-layout="grenade" data-testid="hub-touch-grenade"
          aria-label="Throw grenade"
          onPointerDown={e => { e.preventDefault(); throwGrenadeRef.current(); }}
          style={{
            position: "absolute",
            right: "calc(102px + env(safe-area-inset-right))",
            bottom: "calc(204px + env(safe-area-inset-bottom))",
            zIndex: 22,
            width: 52,
            height: 52,
            borderRadius: "50%",
            border: "1px solid rgba(255,255,255,0.5)",
            background: inventory.grenadeType === "plasma" ? "rgba(14, 116, 144, 0.88)" : "rgba(77, 102, 54, 0.88)",
            color: "#fff6ea",
            fontSize: 12,
            fontWeight: 800,
            touchAction: "none",
          }}
        >
          {inventory.grenadeType === "plasma" ? "Plsm" : "Frag"}
        </button>
        {!drivingRover && (
          <button
            type="button"
            data-layout="scope" data-testid="hub-touch-scope"
            aria-label={inventory.active === "sniper" ? "Toggle sniper scope" : "Toggle zoom"}
            onPointerDown={e => {
              e.preventDefault();
              const next = !scopedRef.current;
              scopedRef.current = next;
              setScoped(next);
            }}
            style={{
              position: "absolute",
              right: "calc(164px + env(safe-area-inset-right))",
              bottom: "calc(136px + env(safe-area-inset-bottom))",
              zIndex: 22,
              width: 52,
              height: 52,
              borderRadius: "50%",
              border: "1px solid rgba(120,230,255,0.7)",
              background: scoped ? "rgba(14, 116, 144, 0.94)" : "rgba(20, 26, 34, 0.86)",
              color: "#e8fbff",
              fontSize: 11,
              fontWeight: 800,
              touchAction: "none",
            }}
          >
            Scope
          </button>
        )}
      </>
    )}
    {touchControls && !secretOpen && !drivingRover && (
      <button
        type="button"
        data-layout="sprint"
        data-testid="hub-touch-sprint"
        aria-label={drivingGhost ? "Boost (hold)" : "Sprint (hold)"}
        aria-pressed={sprintTouchActive}
        onPointerDown={e => {
          e.preventDefault();
          e.stopPropagation();
          if (sprintPointer.current !== null) return; // ignore a second finger on the button
          sprintPointer.current = e.pointerId;
          // Capture on the button itself so this finger keeps tracking here without touching the joystick's capture.
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
          sprintTouch.current = true;
          setSprintTouchActive(true);
        }}
        onPointerUp={e => {
          if (sprintPointer.current !== e.pointerId) return;
          sprintPointer.current = null;
          sprintTouch.current = false;
          setSprintTouchActive(false);
        }}
        onPointerCancel={e => {
          if (sprintPointer.current !== e.pointerId) return;
          sprintPointer.current = null;
          sprintTouch.current = false;
          setSprintTouchActive(false);
        }}
        onLostPointerCapture={e => {
          if (sprintPointer.current !== e.pointerId) return;
          sprintPointer.current = null;
          sprintTouch.current = false;
          setSprintTouchActive(false);
        }}
        onContextMenu={e => e.preventDefault()}
        style={{
          position: "absolute",
          right: "calc(26px + env(safe-area-inset-right))",
          bottom: "calc(206px + env(safe-area-inset-bottom))",
          zIndex: 24,
          width: 60,
          height: 60,
          borderRadius: "50%",
          border: sprintTouchActive ? "2px solid #ffffff" : drivingGhost ? "2px solid #c9a6ffcc" : "2px solid #ffe0a3bb",
          background: sprintTouchActive ? (drivingGhost ? "rgba(139, 92, 246, 0.96)" : "rgba(234, 150, 38, 0.96)") : drivingGhost ? "rgba(58, 34, 102, 0.86)" : "rgba(92, 62, 20, 0.84)",
          color: "#fff6ea",
          fontSize: 12,
          fontWeight: 800,
          letterSpacing: 0.2,
          touchAction: "none",
          userSelect: "none",
          WebkitUserSelect: "none",
          WebkitTapHighlightColor: "transparent",
          transform: sprintTouchActive ? "scale(0.93)" : "scale(1)",
          boxShadow: sprintTouchActive ? "0 0 0 4px rgba(255,255,255,0.28)" : "none",
          transition: "transform 80ms ease, background 80ms ease",
        }}
      >
        {drivingGhost ? "Boost" : "Sprint"}
      </button>
    )}
    {touchControls && !secretOpen && <TouchJoystick onMove={v => touch.current = v} />}{layoutEdit && <div role="toolbar" aria-label="Arrange HUD" data-testid="hub-arrange-bar" style={{ position: "absolute", left: "50%", top: "calc(50% - 20px)", transform: "translateX(-50%)", zIndex: 40, display: "flex", gap: 8, alignItems: "center", padding: "6px 10px", borderRadius: 12, background: "#20160dee", border: "1px solid #ffe082aa", color: "#fff6ea", fontSize: 12, fontWeight: 700 }}><span>Drag any HUD item</span><button type="button" onClick={() => { setLayoutEdit(false); window.dispatchEvent(new CustomEvent("outposthub-hud-layout", { detail: false })); }} style={{ minHeight: 36, padding: "0 10px", borderRadius: 8, fontWeight: 800 }}>Done</button></div>}
    {secretOpen && <SecretRoomPanel onClose={() => setSecretOpen(false)} />}
    {padConnected && (settingsOpen || secretOpen || identityOpen) && <div data-testid="pad-close-hint-hub" style={{ position: "absolute", left: "50%", top: "calc(58px + env(safe-area-inset-top))", transform: "translateX(-50%)", zIndex: 40, pointerEvents: "none", padding: "4px 12px", borderRadius: 999, background: "#120c08cc", border: "1px solid #ffffff55", color: "#fff6ea", fontSize: 13, fontWeight: 700 }}>B to close</div>}
  </div>;
}
