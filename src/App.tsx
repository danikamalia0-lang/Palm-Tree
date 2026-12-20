import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Columns2, Monitor, Play, SlidersHorizontal } from 'lucide-react';
import type {
  LightItem,
  LightType,
  MaterialItem,
  QueueItem,
  RenderProfile,
  RenderResultView,
  StudioTab,
  UatChecklistItem,
  WorkspaceLayout,
} from './types/nexa';
import {
  CAMERA_PRESETS,
  INITIAL_UAT_CHECKLIST,
  createDefaultProfiles,
  createInitialLights,
  createInitialMaterials,
  createInitialQueue,
} from './data/defaults';
import {
  MAX_LIGHTS,
  kelvinToHex,
  makeUniqueProfileName,
  reorderQueue,
  sanitizeProfileImport,
} from './utils/nexaMath';
import { synthesizeDraftNoisyImage } from './utils/proceduralTextures';
import { Viewport3D, type Viewport3DHandle } from './components/Viewport3D';
import { ProfilTab } from './components/ProfilTab';
import { MaterialsTab } from './components/MaterialsTab';
import { LightsTab } from './components/LightsTab';
import { RenderTab } from './components/RenderTab';
import { SystemTab } from './components/SystemTab';
import { InPageModal, type ModalConfig } from './components/InPageModal';
import { RenderPreviewModal } from './components/RenderPreviewModal';

const STORAGE_KEY = 'nexa-render-studio-v2';

interface PersistedState {
  profiles?: Record<string, RenderProfile>;
  activeProfileName?: string;
  lights?: LightItem[];
  materials?: Array<Omit<MaterialItem, 'maps'>>;
  checklist?: UatChecklistItem[];
  liveSync?: boolean;
}

function loadPersisted(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function hydrateMaterials(saved?: Array<Omit<MaterialItem, 'maps'>>): MaterialItem[] {
  const defaults = createInitialMaterials();
  if (!saved || !Array.isArray(saved) || saved.length === 0) return defaults;
  return defaults.map((def) => {
    const match = saved.find((s) => s.id === def.id);
    if (!match) return def;
    return { ...def, ...match, maps: def.maps };
  });
}

function triggerDownload(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}

const TABS: Array<{ id: StudioTab; label: string }> = [
  { id: 'profil', label: 'Profil' },
  { id: 'materials', label: 'Materials' },
  { id: 'lights', label: 'Lights' },
  { id: 'render', label: 'Render' },
  { id: 'system', label: 'System' },
];

export default function App() {
  const initialRef = useRef<PersistedState | null>(null);
  if (initialRef.current === null) {
    initialRef.current = loadPersisted();
  }
  const initial = initialRef.current;

  const [layout, setLayout] = useState<WorkspaceLayout>('split');
  const [activeTab, setActiveTab] = useState<StudioTab>('render');

  const [profiles, setProfiles] = useState<Record<string, RenderProfile>>(() => {
    if (initial.profiles && Object.keys(initial.profiles).length > 0) {
      return initial.profiles;
    }
    return createDefaultProfiles();
  });
  const [activeProfileName, setActiveProfileName] = useState<string>(() => {
    const fallback = Object.keys(
      initial.profiles && Object.keys(initial.profiles).length > 0
        ? initial.profiles
        : createDefaultProfiles(),
    )[0];
    if (initial.activeProfileName && initial.profiles?.[initial.activeProfileName]) {
      return initial.activeProfileName;
    }
    return fallback;
  });
  const [profileDirty, setProfileDirty] = useState(false);
  const [liveSync, setLiveSync] = useState<boolean>(() =>
    typeof initial.liveSync === 'boolean' ? initial.liveSync : true,
  );

  const [materials, setMaterials] = useState<MaterialItem[]>(() =>
    hydrateMaterials(initial.materials),
  );
  const [selectedMaterialId, setSelectedMaterialId] = useState<string>(
    () => createInitialMaterials()[0].id,
  );
  const [pickMode, setPickMode] = useState(false);

  const [lights, setLights] = useState<LightItem[]>(() =>
    initial.lights && initial.lights.length > 0 ? initial.lights : createInitialLights(),
  );
  const [selectedLightId, setSelectedLightId] = useState<string>(
    () =>
      (initial.lights && initial.lights.length > 0 ? initial.lights : createInitialLights())[0].id,
  );

  const [queue, setQueue] = useState<QueueItem[]>(() => createInitialQueue());
  const [activeSceneId] = useState<string>(CAMERA_PRESETS[0].id);
  const [renderJob, setRenderJob] = useState<{
    ids: number[];
    idx: number;
    paused: boolean;
  } | null>(null);
  const [previewResult, setPreviewResult] = useState<RenderResultView | null>(null);

  const [checklist, setChecklist] = useState<UatChecklistItem[]>(() =>
    initial.checklist && initial.checklist.length > 0 ? initial.checklist : INITIAL_UAT_CHECKLIST,
  );
  const [rendererInfo, setRendererInfo] = useState<{ gpuLabel: string; isSoftwareGl: boolean }>({
    gpuLabel: 'WebGL Preview Engine',
    isSoftwareGl: false,
  });

  const [modalConfig, setModalConfig] = useState<ModalConfig | null>(null);
  const [toasts, setToasts] = useState<Array<{ id: number; text: string }>>([]);
  const toastSeqRef = useRef(1);

  const viewportRef = useRef<Viewport3DHandle | null>(null);
  const thumbnailsSeededRef = useRef(false);
  const nextQueueIdRef = useRef(10);

  const activeProfile = profiles[activeProfileName] || Object.values(profiles)[0];
  const [previewSnapshot, setPreviewSnapshot] = useState<{
    profile: RenderProfile;
    materials: MaterialItem[];
    lights: LightItem[];
  }>(() => ({
    profile: activeProfile,
    materials,
    lights,
  }));

  // Keep refs fresh inside interval ticks without restarting intervals prematurely
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;
  const activeProfileRef = useRef(activeProfile);
  activeProfileRef.current = activeProfile;
  const activeProfileNameRef = useRef(activeProfileName);
  activeProfileNameRef.current = activeProfileName;
  const renderJobRef = useRef(renderJob);
  renderJobRef.current = renderJob;
  const finishingIdRef = useRef<number | null>(null);

  const showToast = useCallback((text: string) => {
    const id = toastSeqRef.current++;
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  // Persist user settings to localStorage (excluding large raw pixel buffers)
  useEffect(() => {
    try {
      const matMeta = materials.map(({ maps: _maps, ...rest }) => rest);
      const payload: PersistedState = {
        profiles,
        activeProfileName,
        lights,
        materials: matMeta,
        checklist,
        liveSync,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [profiles, activeProfileName, lights, materials, checklist, liveSync]);

  // Seed live 3D PNG thumbnails for the initial queue rows once WebGL renders first frame
  const seedInitialThumbnails = useCallback(() => {
    if (thumbnailsSeededRef.current) return;
    const handle = viewportRef.current;
    if (!handle) return;
    thumbnailsSeededRef.current = true;
    window.setTimeout(() => {
      const vh = viewportRef.current;
      if (!vh) return;
      setQueue((prev) =>
        prev.map((item) => {
          if (item.thumbnailUrl) return item;
          const preset =
            CAMERA_PRESETS.find((c) => c.id === item.sceneId) || CAMERA_PRESETS[0];
          const url = vh.captureFrame(320, 180, {
            position: preset.position,
            target: preset.target,
            fov: preset.fov,
          });
          if (!url) return item;
          return {
            ...item,
            thumbnailUrl: url,
            renderedUrl: item.status === 'Done' && !item.renderedUrl ? url : item.renderedUrl,
          };
        }),
      );
    }, 220);
  }, []);

  const handleRendererReady = useCallback(
    (info: { gpuLabel: string; isSoftwareGl: boolean }) => {
      setRendererInfo(info);
      seedInitialThumbnails();
    },
    [seedInitialThumbnails],
  );

  // Build RenderResultView from a captured or stored frame
  const buildResultView = useCallback(
    async (opts: {
      title: string;
      profileName: string;
      width: number;
      height: number;
      finalUrl: string;
      draftUrl?: string;
      channelUrls?: Record<string, string>;
      renderedAt?: string;
    }): Promise<RenderResultView> => {
      const p = profiles[opts.profileName] || activeProfile;
      const draft = opts.draftUrl || (await synthesizeDraftNoisyImage(opts.finalUrl, 24));
      const chUrls = p.exportChannels ? opts.channelUrls : undefined;
      return {
        title: opts.title,
        profileName: opts.profileName,
        width: opts.width,
        height: opts.height,
        format: p.fileFormat,
        samples: p.qualityProfile === 'adaptive' ? 24 : 64,
        denoised: p.denoising,
        finalUrl: opts.finalUrl,
        draftUrl: draft,
        renderedAt: opts.renderedAt || new Date().toLocaleTimeString(),
        channels: chUrls ? ['RGB', ...Object.keys(chUrls)] : ['RGB'],
        channelUrls: chUrls,
      };
    },
    [profiles, activeProfile],
  );

  // Render live viewport view immediately at crisp native resolution (up to 4K 3840×2160)
  const handleRenderCurrentView = useCallback(async () => {
    const vh = viewportRef.current;
    if (!vh) return;
    const capW = activeProfile.finalW;
    const capH = activeProfile.finalH;
    const captured = vh.captureFrame(capW, capH, undefined, activeProfile);
    if (!captured) {
      showToast('Preview viewport is still initializing.');
      return;
    }
    const channelUrls = activeProfile.exportChannels
      ? vh.captureChannels(capW, capH, undefined, activeProfile.depthRange) || undefined
      : undefined;
    const preset = CAMERA_PRESETS.find((c) => c.id === activeSceneId);
    const title = preset ? preset.name : 'Current View';
    const view = await buildResultView({
      title,
      profileName: activeProfileName,
      width: activeProfile.finalW,
      height: activeProfile.finalH,
      finalUrl: captured,
      channelUrls,
    });
    setPreviewResult(view);
    const chNote = channelUrls ? ' + channels' : '';
    showToast(`Rendered "${title}" (${activeProfile.finalW}×${activeProfile.finalH} px${chNote}).`);
  }, [activeProfile, activeProfileName, activeSceneId, buildResultView, showToast]);

  // Progressive batch queue render loop
  useEffect(() => {
    if (!renderJob || renderJob.paused) return;

    const timer = window.setInterval(() => {
      const job = renderJobRef.current;
      if (!job || job.paused) return;
      const currentId = job.ids[job.idx];
      if (currentId === undefined) {
        setRenderJob(null);
        return;
      }
      if (finishingIdRef.current === currentId) return;

      const item = queueRef.current.find((q) => q.id === currentId);
      if (!item) {
        if (job.idx + 1 >= job.ids.length) {
          setRenderJob(null);
        } else {
          setRenderJob({ ...job, idx: job.idx + 1 });
        }
        return;
      }

      const nextProg = Math.min(100, item.progress + 18);
      if (nextProg < 100) {
        setQueue((prev) =>
          prev.map((q) =>
            q.id === currentId
              ? { ...q, status: 'Rendering', progress: nextProg, errorMessage: undefined }
              : q,
          ),
        );
        return;
      }

      // Finish this item: capture crisp frame using THAT SCENE's assigned saved Profile (up to 4K!)
      finishingIdRef.current = currentId;
      const allProfs = profilesRef.current;
      const assignedName = allProfs[item.profileName] ? item.profileName : activeProfileNameRef.current;
      const prof = allProfs[assignedName] || activeProfileRef.current;
      const preset = CAMERA_PRESETS.find((c) => c.id === item.sceneId);
      const pose =
        item.cameraPosition && item.cameraTarget
          ? { position: item.cameraPosition, target: item.cameraTarget, fov: preset?.fov ?? 45 }
          : preset
            ? { position: preset.position, target: preset.target, fov: preset.fov }
            : undefined;
      const finalUrl =
        viewportRef.current?.captureFrame(prof.finalW, prof.finalH, pose, prof) ||
        item.thumbnailUrl ||
        '';
      const thumbUrl =
        viewportRef.current?.captureFrame(384, 216, pose, prof) || item.thumbnailUrl || finalUrl;
      const channelUrls = prof.exportChannels
        ? viewportRef.current?.captureChannels(prof.finalW, prof.finalH, pose, prof.depthRange) ||
          undefined
        : undefined;

      void (async () => {
        const draftUrl = finalUrl ? await synthesizeDraftNoisyImage(finalUrl, 24) : '';
        const renderedAt = new Date().toLocaleTimeString();
        setQueue((prev) =>
          prev.map((q) =>
            q.id === currentId
              ? {
                  ...q,
                  status: 'Done',
                  progress: 100,
                  profileName: assignedName,
                  width: prof.finalW,
                  height: prof.finalH,
                  thumbnailUrl: thumbUrl || q.thumbnailUrl,
                  renderedUrl: finalUrl || q.renderedUrl,
                  draftUrl: draftUrl || q.draftUrl,
                  channelUrls,
                  renderedAt,
                }
              : q,
          ),
        );
        finishingIdRef.current = null;

        const latestJob = renderJobRef.current;
        if (!latestJob) return;
        if (latestJob.idx + 1 >= latestJob.ids.length) {
          setRenderJob(null);
          showToast(
            latestJob.ids.length === 1
              ? `Render complete: "${item.name}".`
              : `Batch render complete (${latestJob.ids.length} views).`,
          );
        } else {
          setRenderJob({ ...latestJob, idx: latestJob.idx + 1 });
        }
      })();
    }, 220);

    return () => window.clearInterval(timer);
  }, [renderJob, showToast]);

  // --- Profile handlers ---
  const handleSelectProfile = useCallback(
    (name: string) => {
      if (!profiles[name]) return;
      setActiveProfileName(name);
      setProfileDirty(false);
    },
    [profiles],
  );

  const handleUpdateProfile = useCallback(
    (patch: Partial<RenderProfile>) => {
      setProfiles((prev) => {
        const cur = prev[activeProfileName];
        if (!cur) return prev;
        return { ...prev, [activeProfileName]: { ...cur, ...patch } };
      });
      setProfileDirty(true);
    },
    [activeProfileName],
  );

  const handleSaveAsProfile = useCallback(() => {
    setModalConfig({
      title: 'Save Profile As',
      inputLabel: 'Profile Name',
      initialValue: makeUniqueProfileName(Object.keys(profiles), `${activeProfileName} Copy`),
      okText: 'Save',
      onConfirm: (raw) => {
        const name = (raw || '').trim();
        if (!name) return false;
        const unique = profiles[name]
          ? makeUniqueProfileName(Object.keys(profiles), name)
          : name;
        setProfiles((prev) => ({ ...prev, [unique]: { ...activeProfile } }));
        setActiveProfileName(unique);
        setProfileDirty(false);
        showToast(`Saved profile "${unique}".`);
      },
    });
  }, [profiles, activeProfileName, activeProfile, showToast]);

  const handleDuplicateProfile = useCallback(() => {
    const unique = makeUniqueProfileName(Object.keys(profiles), `${activeProfileName} Copy`);
    setProfiles((prev) => ({ ...prev, [unique]: { ...activeProfile } }));
    setActiveProfileName(unique);
    setProfileDirty(false);
    showToast(`Duplicated as "${unique}".`);
  }, [profiles, activeProfileName, activeProfile, showToast]);

  const handleRenameProfile = useCallback(() => {
    setModalConfig({
      title: 'Rename Profile',
      inputLabel: 'New Name',
      initialValue: activeProfileName,
      okText: 'Rename',
      onConfirm: (raw) => {
        const next = (raw || '').trim();
        if (!next || next === activeProfileName) return;
        if (profiles[next]) {
          showToast(`Profile "${next}" already exists.`);
          return false;
        }
        setProfiles((prev) => {
          const copy: Record<string, RenderProfile> = {};
          for (const [k, v] of Object.entries(prev)) {
            copy[k === activeProfileName ? next : k] = v;
          }
          return copy;
        });
        setActiveProfileName(next);
        setQueue((prev) =>
          prev.map((q) => (q.profileName === activeProfileName ? { ...q, profileName: next } : q)),
        );
        showToast(`Renamed to "${next}".`);
      },
    });
  }, [activeProfileName, profiles, showToast]);

  const handleSaveProfile = useCallback(() => {
    setProfileDirty(false);
    const linkedCount = queueRef.current.filter((q) => q.profileName === activeProfileName).length;
    setQueue((prev) =>
      prev.map((q) =>
        q.profileName === activeProfileName
          ? {
              ...q,
              width: activeProfile.finalW,
              height: activeProfile.finalH,
              renderedUrl: undefined,
              draftUrl: undefined,
              channelUrls: undefined,
              status: q.status === 'Done' ? 'Queued' : q.status,
              progress: q.status === 'Done' ? 0 : q.progress,
            }
          : q,
      ),
    );
    showToast(
      linkedCount > 0
        ? `Saved "${activeProfileName}" — updated ${linkedCount} linked scene${linkedCount === 1 ? '' : 's'}.`
        : `Saved profile "${activeProfileName}" (${activeProfile.finalW}×${activeProfile.finalH} px).`,
    );
  }, [activeProfileName, activeProfile, showToast]);

  const handleChangeQueueProfile = useCallback(
    (id: number, profileName: string) => {
      const targetProf = profiles[profileName];
      if (!targetProf) return;
      setQueue((prev) =>
        prev.map((q) =>
          q.id === id
            ? {
                ...q,
                profileName,
                width: targetProf.finalW,
                height: targetProf.finalH,
                renderedUrl: undefined,
                draftUrl: undefined,
                status: q.status === 'Done' ? 'Queued' : q.status,
                progress: q.status === 'Done' ? 0 : q.progress,
              }
            : q,
        ),
      );
    },
    [profiles],
  );

  const handleDeleteProfile = useCallback(() => {
    if (Object.keys(profiles).length <= 1) {
      showToast('At least one profile must remain.');
      return;
    }
    setModalConfig({
      title: 'Delete Profile',
      message: `Remove "${activeProfileName}"? Scenes using it will switch to another saved profile.`,
      okText: 'Delete',
      danger: true,
      onConfirm: () => {
        const remaining = Object.keys(profiles).filter((k) => k !== activeProfileName);
        const fallback = remaining[0];
        const fallbackProf = profiles[fallback];
        setProfiles((prev) => {
          const copy = { ...prev };
          delete copy[activeProfileName];
          return copy;
        });
        setQueue((prev) =>
          prev.map((q) =>
            q.profileName === activeProfileName
              ? {
                  ...q,
                  profileName: fallback,
                  width: fallbackProf.finalW,
                  height: fallbackProf.finalH,
                }
              : q,
          ),
        );
        setActiveProfileName(fallback);
        setProfileDirty(false);
        showToast(`Deleted "${activeProfileName}".`);
      },
    });
  }, [profiles, activeProfileName, showToast]);

  const handleExportProfileJson = useCallback(() => {
    const blob = new Blob([JSON.stringify({ name: activeProfileName, profile: activeProfile }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const slug = activeProfileName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    triggerDownload(url, `nexa-profile-${slug}.json`);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Exported "${activeProfileName}".json.`);
  }, [activeProfileName, activeProfile, showToast]);

  const handleImportProfileJson = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const rawProfile = parsed?.profile || parsed;
        const rawName = parsed?.name || file.name.replace(/\.json$/i, '');
        const clean = sanitizeProfileImport(rawProfile, activeProfile);
        const unique = makeUniqueProfileName(Object.keys(profiles), String(rawName));
        setProfiles((prev) => ({ ...prev, [unique]: clean }));
        setActiveProfileName(unique);
        setProfileDirty(false);
        showToast(`Imported profile "${unique}".`);
      } catch {
        showToast('Invalid profile JSON file.');
      }
    },
    [activeProfile, profiles, showToast],
  );

  // --- Material handlers ---
  const handleUpdateMaterial = useCallback((id: string, patch: Partial<MaterialItem>) => {
    setMaterials((prev) =>
      prev.map((m) => (m.id === id ? { ...m, ...patch, modified: true } : m)),
    );
  }, []);

  const handlePickMaterial = useCallback(
    (materialId: string, objectLabel: string) => {
      setSelectedMaterialId(materialId);
      setPickMode(false);
      setActiveTab('materials');
      if (layout === 'preview') setLayout('split');
      const mat = materials.find((m) => m.id === materialId);
      showToast(`Selected "${mat?.name || objectLabel}" from Preview.`);
    },
    [layout, materials, showToast],
  );

  // --- Light handlers ---
  const handleAddLight = useCallback(
    (type: LightType) => {
      if (lights.length >= MAX_LIGHTS) {
        showToast(`Light slot limit reached (${MAX_LIGHTS}).`);
        return;
      }
      const idx = lights.filter((l) => l.type === type).length + 1;
      const offset = (lights.length % 5) * 0.45 - 0.9;
      const id = `light-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const newLight: LightItem = {
        id,
        name: `${type} Light ${idx}`,
        type,
        enabled: true,
        gizmo: true,
        power: type === 'Rect' ? 85 : type === 'Spot' ? 140 : 90,
        radius: 0.25,
        width: 1.4,
        height: 0.7,
        cone: 42,
        edgeBlend: 0.3,
        kelvin: type === 'Point' ? 3500 : 4000,
        color: kelvinToHex(type === 'Point' ? 3500 : 4000),
        position: [offset, type === 'Rect' ? 2.85 : 2.55, type === 'Spot' ? -1.4 : 0.2],
        target: [offset * 0.6, 0.7, -0.8],
        iesProfile: null,
      };
      setLights((prev) => [...prev, newLight]);
      setSelectedLightId(id);
      showToast(`Added ${newLight.name}.`);
    },
    [lights, showToast],
  );

  const handleUpdateLight = useCallback((id: string, next: LightItem) => {
    setLights((prev) => prev.map((l) => (l.id === id ? next : l)));
  }, []);

  const handleDeleteLight = useCallback(
    (id: string) => {
      const target = lights.find((l) => l.id === id);
      if (!target) return;
      setModalConfig({
        title: 'Delete Light',
        message: `Remove "${target.name}" from the scene?`,
        okText: 'Delete',
        danger: true,
        onConfirm: () => {
          setLights((prev) => {
            const next = prev.filter((l) => l.id !== id);
            if (selectedLightId === id && next.length > 0) {
              setSelectedLightId(next[0].id);
            }
            return next;
          });
          showToast(`Deleted "${target.name}".`);
        },
      });
    },
    [lights, selectedLightId, showToast],
  );

  // --- Queue handlers ---
  const handleAddCurrentView = useCallback(() => {
    const vh = viewportRef.current;
    const cam = vh?.getCameraState();
    const id = nextQueueIdRef.current++;
    const thumb = vh?.captureFrame(320, 180) || undefined;
    const preset = CAMERA_PRESETS.find((c) => c.id === activeSceneId);
    const label = preset ? `${preset.name} (Copy)` : `Saved View ${id}`;
    const item: QueueItem = {
      id,
      name: label,
      sceneId: activeSceneId,
      status: 'Queued',
      progress: 0,
      selected: true,
      profileName: activeProfileName,
      width: activeProfile.finalW,
      height: activeProfile.finalH,
      thumbnailUrl: thumb,
      cameraPosition: cam?.position,
      cameraTarget: cam?.target,
    };
    setQueue((prev) => [...prev, item]);
    showToast(`Added "${item.name}" to Render Queue.`);
  }, [activeSceneId, activeProfileName, activeProfile, showToast]);

  const handleToggleQueueSelect = useCallback((id: number) => {
    setQueue((prev) => prev.map((q) => (q.id === id ? { ...q, selected: !q.selected } : q)));
  }, []);

  const handleToggleSelectAll = useCallback(() => {
    setQueue((prev) => {
      const allSelected = prev.length > 0 && prev.every((q) => q.selected);
      return prev.map((q) => ({ ...q, selected: !allSelected }));
    });
  }, []);

  const handleMoveQueue = useCallback((fromIndex: number, toIndex: number) => {
    setQueue((prev) => reorderQueue(prev, fromIndex, toIndex));
  }, []);

  const handleRemoveQueue = useCallback((id: number) => {
    setQueue((prev) => prev.filter((q) => q.id !== id));
  }, []);

  const handleStartJob = useCallback(
    (ids: number[]) => {
      if (ids.length === 0) return;
      finishingIdRef.current = null;
      setQueue((prev) =>
        prev.map((q) =>
          ids.includes(q.id)
            ? { ...q, status: 'Queued', progress: 0, errorMessage: undefined }
            : q,
        ),
      );
      setRenderJob({ ids, idx: 0, paused: false });
      showToast(ids.length === 1 ? 'Rendering view...' : `Started batch (${ids.length} views).`);
    },
    [showToast],
  );

  const handlePauseResume = useCallback(() => {
    setRenderJob((prev) => {
      if (!prev) return null;
      const nextPaused = !prev.paused;
      const curId = prev.ids[prev.idx];
      setQueue((qPrev) =>
        qPrev.map((q) =>
          q.id === curId ? { ...q, status: nextPaused ? 'Paused' : 'Rendering' } : q,
        ),
      );
      return { ...prev, paused: nextPaused };
    });
  }, []);

  const handleStopJob = useCallback(() => {
    setRenderJob((prev) => {
      if (prev) {
        const remainingIds = prev.ids.slice(prev.idx);
        setQueue((qPrev) =>
          qPrev.map((q) =>
            remainingIds.includes(q.id) && q.status !== 'Done'
              ? { ...q, status: 'Queued', progress: 0 }
              : q,
          ),
        );
      }
      return null;
    });
    finishingIdRef.current = null;
    showToast('Render job stopped.');
  }, [showToast]);

  const handlePreviewQueueItem = useCallback(
    async (item: QueueItem) => {
      const sceneProf = profiles[item.profileName] || activeProfile;
      const preset = CAMERA_PRESETS.find((c) => c.id === item.sceneId);
      const pose =
        item.cameraPosition && item.cameraTarget
          ? { position: item.cameraPosition, target: item.cameraTarget, fov: preset?.fov ?? 45 }
          : preset
            ? { position: preset.position, target: preset.target, fov: preset.fov }
            : undefined;
      let finalUrl = item.renderedUrl || '';
      if (!finalUrl) {
        finalUrl =
          viewportRef.current?.captureFrame(
            sceneProf.finalW,
            sceneProf.finalH,
            pose,
            sceneProf,
          ) ||
          item.thumbnailUrl ||
          '';
      }
      if (!finalUrl) {
        showToast('Preview image not ready yet.');
        return;
      }
      const channelUrls = sceneProf.exportChannels
        ? item.channelUrls ||
          viewportRef.current?.captureChannels(
            sceneProf.finalW,
            sceneProf.finalH,
            pose,
            sceneProf.depthRange,
          ) ||
          undefined
        : undefined;
      const view = await buildResultView({
        title: item.name,
        profileName: profiles[item.profileName] ? item.profileName : activeProfileName,
        width: sceneProf.finalW,
        height: sceneProf.finalH,
        finalUrl,
        draftUrl: item.draftUrl,
        channelUrls,
        renderedAt: item.renderedAt,
      });
      setPreviewResult(view);
    },
    [profiles, activeProfile, activeProfileName, buildResultView, showToast],
  );

  const handleExportCompleted = useCallback(() => {
    const done = queue.filter((q) => q.status === 'Done' && q.renderedUrl);
    if (done.length === 0) {
      showToast('No completed renders ready to export yet.');
      return;
    }
    let delayIdx = 0;
    let totalFiles = 0;
    done.forEach((item) => {
      const slug = item.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const curIdx = delayIdx++;
      totalFiles += 1;
      window.setTimeout(() => {
        triggerDownload(item.renderedUrl!, `nexa-${slug}-${item.width}x${item.height}.png`);
      }, curIdx * 160);

      const sceneProf = profiles[item.profileName];
      if (sceneProf?.exportChannels && item.channelUrls) {
        for (const [chName, chUrl] of Object.entries(item.channelUrls)) {
          const chIdx = delayIdx++;
          totalFiles += 1;
          const chSlug = chName.toLowerCase().replace(/[^a-z0-9]+/g, '');
          window.setTimeout(() => {
            triggerDownload(chUrl, `nexa-${slug}-${chSlug}-${item.width}x${item.height}.png`);
          }, chIdx * 160);
        }
      }
    });
    showToast(`Exporting ${totalFiles} PNG file${totalFiles === 1 ? '' : 's'}...`);
  }, [queue, profiles, showToast]);

  // --- Checklist ---
  const handleToggleChecklist = useCallback((id: string) => {
    setChecklist((prev) => prev.map((c) => (c.id === id ? { ...c, checked: !c.checked } : c)));
  }, []);

  const handleResetChecklist = useCallback(() => {
    setChecklist(INITIAL_UAT_CHECKLIST);
    showToast('Checklist reset.');
  }, [showToast]);

  // --- Footer Reset / Apply ---
  const handleResetAll = useCallback(() => {
    setModalConfig({
      title: 'Reset Workspace',
      message: 'Restore default profiles, materials, lights, and queue?',
      okText: 'Reset',
      danger: true,
      onConfirm: () => {
        const defProfiles = createDefaultProfiles();
        const defMats = createInitialMaterials();
        const defLights = createInitialLights();
        setProfiles(defProfiles);
        setActiveProfileName(Object.keys(defProfiles)[0]);
        setProfileDirty(false);
        setMaterials(defMats);
        setSelectedMaterialId(defMats[0].id);
        setLights(defLights);
        setSelectedLightId(defLights[0].id);
        setPreviewSnapshot({
          profile: Object.values(defProfiles)[0],
          materials: defMats,
          lights: defLights,
        });
        setQueue(createInitialQueue());
        setChecklist(INITIAL_UAT_CHECKLIST);
        setRenderJob(null);
        thumbnailsSeededRef.current = false;
        localStorage.removeItem(STORAGE_KEY);
        seedInitialThumbnails();
        showToast('Workspace restored to defaults.');
      },
    });
  }, [seedInitialThumbnails, showToast]);

  const handleToggleLiveSync = useCallback(() => {
    const next = !liveSync;
    setLiveSync(next);
    setPreviewSnapshot({
      profile: activeProfile,
      materials,
      lights,
    });
    showToast(
      next
        ? 'Live Sync: ON — preview updates live.'
        : 'Live Sync: OFF — preview paused until Apply or Live Sync ON.',
    );
  }, [liveSync, activeProfile, materials, lights, showToast]);

  const handleApply = useCallback(() => {
    setProfileDirty(false);
    setPreviewSnapshot({
      profile: activeProfile,
      materials,
      lights,
    });
    showToast('Applied settings to Preview.');
  }, [activeProfile, materials, lights, showToast]);

  const showPreviewVisible = layout === 'split' || layout === 'preview';
  const showSettingsVisible = layout === 'split' || layout === 'settings';

  return (
    <div className="min-h-screen w-full bg-[#eef0f3] text-[#18181b] flex flex-col">
      {/* Slim Top Studio Bar — 3 balanced zones */}
      <header className="h-[48px] px-4 bg-white border-b border-[#e2e6ec] flex items-center justify-between gap-4 shrink-0">
        {/* Zone 1: Brand Wordmark */}
        <div className="flex items-center gap-2 shrink-0">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect x="2" y="2" width="20" height="20" rx="5" fill="#18181b" />
            <path d="M7 17V7L17 17V7" stroke="#ec6a18" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="text-[14px] font-bold tracking-[-0.02em] text-[#18181b] whitespace-nowrap">
            NEXA Render
          </span>
        </div>

        {/* Zone 2: Layout Switcher */}
        <nav aria-label="Workspace layout" className="flex items-center gap-1 bg-[#f1f5f9] border border-[#e2e6ec] rounded-[7px] p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setLayout('split')}
            className={`h-[28px] px-2.5 rounded-[5px] text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              layout === 'split'
                ? 'bg-white text-[#18181b] shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                : 'text-[#64748b] hover:text-[#18181b]'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Split</span>
          </button>
          <button
            type="button"
            onClick={() => setLayout('settings')}
            className={`h-[28px] px-2.5 rounded-[5px] text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              layout === 'settings'
                ? 'bg-white text-[#18181b] shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                : 'text-[#64748b] hover:text-[#18181b]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Settings</span>
          </button>
          <button
            type="button"
            onClick={() => setLayout('preview')}
            className={`h-[28px] px-2.5 rounded-[5px] text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              layout === 'preview'
                ? 'bg-white text-[#18181b] shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                : 'text-[#64748b] hover:text-[#18181b]'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Preview</span>
          </button>
        </nav>

        {/* Zone 3: Primary Action */}
        <button
          type="button"
          onClick={handleRenderCurrentView}
          className="h-[32px] px-3.5 rounded-[6px] border border-[#ec6a18] bg-[#ec6a18] hover:bg-[#d45c10] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          Render View
        </button>
      </header>

      {/* Main Studio Workspace */}
      <main
        className={`flex-1 w-full p-3 lg:p-4 flex gap-3 lg:gap-4 min-h-0 ${
          layout === 'settings' ? 'justify-center items-start' : 'flex-col lg:flex-row'
        }`}
      >
        {/* Live 3D Preview Window — kept mounted off-screen in Settings-only mode for captures */}
        <section
          aria-label="NEXA Render Preview Window"
          className={
            showPreviewVisible
              ? layout === 'preview'
                ? 'flex-1 min-h-[420px] lg:min-h-[calc(100vh-80px)] flex flex-col'
                : 'w-full lg:w-[44%] xl:w-[46%] min-h-[360px] lg:min-h-0 lg:h-[calc(100vh-80px)] flex flex-col shrink-0'
              : 'fixed -left-[9999px] top-0 w-[640px] h-[360px] pointer-events-none opacity-0 overflow-hidden'
          }
        >
          <div className="flex-1 min-h-0 relative flex flex-col">
            <Viewport3D
              ref={viewportRef}
              profile={liveSync ? activeProfile : previewSnapshot.profile}
              materials={liveSync ? materials : previewSnapshot.materials}
              lights={liveSync ? lights : previewSnapshot.lights}
              activeSceneId={activeSceneId}
              scenes={CAMERA_PRESETS}
              pickMode={pickMode}
              onTogglePickMode={() => setPickMode((p) => !p)}
              onPickMaterial={handlePickMaterial}
              onRendererReady={handleRendererReady}
            />
          </div>
        </section>

        {/* Settings Window — exact 5-tab prototype structure */}
        {showSettingsVisible && (
          <section
            aria-label="NEXA Render Settings Window"
            className={`bg-[#f8f9fa] border border-[#cbd2dc] rounded-[10px] shadow-[0_14px_38px_rgba(15,23,42,0.12)] flex flex-col overflow-hidden ${
              layout === 'settings'
                ? 'w-full max-w-[980px] min-h-[640px] max-h-[calc(100vh-80px)]'
                : 'flex-1 min-w-0 lg:h-[calc(100vh-80px)]'
            }`}
          >
            {/* Titlebar */}
            <div className="h-[42px] px-4 bg-white border-b border-[#e2e6ec] flex items-center justify-between gap-3 shrink-0">
              <div className="text-[13px] font-bold text-[#18181b] tracking-[-0.01em] truncate">
                NEXA Render <span className="text-[#94a3b8] font-normal mx-1">|</span> Settings
              </div>
              <button
                type="button"
                onClick={handleToggleLiveSync}
                aria-pressed={liveSync}
                title={
                  liveSync
                    ? 'Live Sync is ON — click to pause live preview updates'
                    : 'Live Sync is OFF — click to resume live preview updates'
                }
                className={`h-[24px] px-2.5 rounded-[5px] border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  liveSync
                    ? 'bg-[#f0fdf4] border-[#86efac] text-[#15803d] hover:bg-[#dcfce7]'
                    : 'bg-[#f8fafc] border-[#cbd2dc] text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#18181b]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    liveSync ? 'bg-[#16a34a]' : 'bg-[#94a3b8]'
                  }`}
                />
                <span>Live Sync: {liveSync ? 'ON' : 'OFF'}</span>
              </button>
            </div>

            {/* Strictly 5 Horizontal Tabs */}
            <div
              role="tablist"
              aria-label="NEXA Render settings tabs"
              className="flex items-stretch gap-1 px-3 bg-white border-b border-[#e2e6ec] overflow-x-auto shrink-0"
            >
              {TABS.map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(t.id)}
                    className={`h-[40px] px-3.5 text-[12.5px] font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                      active
                        ? 'border-[#ec6a18] text-[#ec6a18]'
                        : 'border-transparent text-[#64748b] hover:text-[#18181b]'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Tab Panel Body */}
            <div
              role="tabpanel"
              className="flex-1 min-h-0 overflow-y-auto p-3.5 nexa-scroll"
            >
              {activeTab === 'profil' && (
                <ProfilTab
                  profiles={profiles}
                  activeProfileName={activeProfileName}
                  dirty={profileDirty}
                  onSelectProfile={handleSelectProfile}
                  onUpdateProfile={handleUpdateProfile}
                  onSave={handleSaveProfile}
                  onSaveAs={handleSaveAsProfile}
                  onDuplicate={handleDuplicateProfile}
                  onRename={handleRenameProfile}
                  onDelete={handleDeleteProfile}
                  onExportJson={handleExportProfileJson}
                  onImportJson={handleImportProfileJson}
                  onToast={showToast}
                />
              )}

              {activeTab === 'materials' && (
                <MaterialsTab
                  materials={materials}
                  selectedId={selectedMaterialId}
                  pickMode={pickMode}
                  onSelect={setSelectedMaterialId}
                  onUpdate={handleUpdateMaterial}
                  onTogglePickMode={() => {
                    setPickMode((prev) => {
                      const next = !prev;
                      if (next && layout === 'settings') setLayout('split');
                      showToast(
                        next
                          ? 'Click any surface in Preview to pick its material.'
                          : 'Pick mode cancelled.',
                      );
                      return next;
                    });
                  }}
                  onToast={showToast}
                />
              )}

              {activeTab === 'lights' && (
                <LightsTab
                  lights={lights}
                  selectedId={selectedLightId}
                  onSelect={setSelectedLightId}
                  onAdd={handleAddLight}
                  onUpdate={handleUpdateLight}
                  onDelete={handleDeleteLight}
                  onToast={showToast}
                />
              )}

              {activeTab === 'render' && (
                <RenderTab
                  profiles={profiles}
                  queue={queue}
                  renderJob={renderJob}
                  onChangeQueueProfile={handleChangeQueueProfile}
                  onAddCurrentView={handleAddCurrentView}
                  onToggleSelect={handleToggleQueueSelect}
                  onToggleSelectAll={handleToggleSelectAll}
                  onMove={handleMoveQueue}
                  onRemove={handleRemoveQueue}
                  onStartJob={handleStartJob}
                  onPauseResume={handlePauseResume}
                  onStopJob={handleStopJob}
                  onPreviewItem={handlePreviewQueueItem}
                  onExportCompleted={handleExportCompleted}
                />
              )}

              {activeTab === 'system' && (
                <SystemTab
                  rendererInfo={rendererInfo}
                  checklist={checklist}
                  onToggleChecklist={handleToggleChecklist}
                  onResetChecklist={handleResetChecklist}
                />
              )}
            </div>

            {/* Slim Window Footer */}
            <footer className="h-[46px] px-4 bg-white border-t border-[#e2e6ec] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResetAll}
                className="h-[30px] px-3.5 rounded-[6px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] text-[#18181b] text-[12px] font-medium cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={handleApply}
                className="h-[30px] px-4 rounded-[6px] border border-[#ec6a18] bg-[#ec6a18] hover:bg-[#d45c10] text-white text-[12px] font-semibold cursor-pointer"
              >
                Apply
              </button>
            </footer>
          </section>
        )}
      </main>

      {/* Modals */}
      <InPageModal config={modalConfig} onClose={() => setModalConfig(null)} />
      <RenderPreviewModal result={previewResult} onClose={() => setPreviewResult(null)} />

      {/* Toast Stack */}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none max-w-[340px]"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="toast-enter bg-[#18181b] text-white text-[12px] font-medium px-3.5 py-2 rounded-[7px] shadow-[0_8px_24px_rgba(0,0,0,0.22)] border border-[#3f3f46]"
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
