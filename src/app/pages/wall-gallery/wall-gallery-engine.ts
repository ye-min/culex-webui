// Wall gallery blueprint & realistic preview engine adapted from demo/wall_gallery.html.

type EdgeType = 'door' | 'outer' | 'inner';
type LightingMode = 'side' | 'spot';
type ViewMode = 'blueprint' | 'preview';
type AlignDir = 'left' | 'right' | 'top' | 'bottom';
type SpecField = 'w' | 'h' | 'depth';

interface SpecItem {
  id: string;
  w: number;
  h: number;
  depth: number;
}

interface FrameItem {
  id: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  rotated: boolean;
}

interface SlotData {
  wallW: number;
  wallH: number;
  targetGap: number;
  specs: SpecItem[];
  frames: FrameItem[];
  nextSeq: Record<string, number>;
  leftEdge: EdgeType;
  rightEdge: EdgeType;
  lighting: LightingMode;
}

interface GuideLine {
  axis: 'v' | 'h';
  pos: number;
}

interface FrameWarning {
  out: boolean;
  overlap: boolean;
}

interface HGap {
  x1: number;
  x2: number;
  y: number;
  dist: number;
}

interface VGap {
  y1: number;
  y2: number;
  x: number;
  dist: number;
}

interface DragBounds {
  minX: number;
  minY: number;
  bw: number;
  bh: number;
}

interface DragOrigFrame {
  id: string;
  x: number;
  y: number;
}

interface AppState {
  mode: ViewMode;
  activeSlot: number;
  slots: SlotData[];
  histories: SlotData[][];
  historyIdx: number[];
  snapEnabled: boolean;
  showVisualCenter: boolean;
  groupMoveMode: boolean;
  selectedIds: Set<string>;
  activeGuides: GuideLine[];
  zoom: number;
  pxPerCm: number;
  spacePressed: boolean;
}

function isEdgeType(val: unknown): val is EdgeType {
  return val === 'door' || val === 'outer' || val === 'inner';
}

function isLightingMode(val: unknown): val is LightingMode {
  return val === 'side' || val === 'spot';
}

function isAlignDir(val: string | null): val is AlignDir {
  return val === 'left' || val === 'right' || val === 'top' || val === 'bottom';
}

function isSpecField(val: string | null): val is SpecField {
  return val === 'w' || val === 'h' || val === 'depth';
}

function isEditableEventTarget(e: KeyboardEvent): boolean {
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  const first = (path[0] ?? e.target) as HTMLElement | null;
  if (!first || !(first instanceof HTMLElement)) return false;
  return first.tagName === 'INPUT' || first.tagName === 'TEXTAREA' || first.isContentEditable;
}

export function mountWallGallery(root: ShadowRoot): () => void {
  const controller = new AbortController();
  const { signal } = controller;

  // =====================================================================
  // 1. 常量与工具函数
  // =====================================================================
  const STORAGE_KEY = 'gallery_wall_v7';
  const SPEC_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
  const MAX_SPECS = 6;
  const MAX_HISTORY = 50;
  const PAD_T = 68;
  const PAD_B = 82;
  const PAD_L = 92;
  const PAD_R = 128;
  const SNAP_RADIUS = 1.6;
  const DOOR_W_CM = 82.0;
  const CORNER_W_CM = 38.0;
  const CEILING_H_CM = 18.0;
  const FLOOR_H_CM = 24.0;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const COL_GREEN = '#2f855a';
  const COL_AMBER = '#b7791f';
  const COL_ROSE = '#be185d';
  const COL_RED = '#dc2626';
  const COL_DIM = '#52525b';
  const COL_OUTLINE = '#3f3f46';

  const r1 = (n: number): number => Math.round(n * 10) / 10;
  const fmt1 = (n: number): string => r1(n).toFixed(1);
  const $ = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
    root.getElementById(id) as T | null;
  const $svg = (id: string): SVGSVGElement | null =>
    root.getElementById(id) as unknown as SVGSVGElement | null;
  const clone = <T>(obj: T): T => JSON.parse(JSON.stringify(obj)) as T;

  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
  let rafId = 0;

  function showToast(msg: string): void {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }

  function syncShellOffset(): void {
    const shell = $('wallGalleryShell');
    if (!shell) return;
    const navEl = document.querySelector('app-navbar');
    const navHeight = navEl ? navEl.getBoundingClientRect().height : 0;
    shell.style.setProperty('--wg-top', `${Math.ceil(navHeight)}px`);
  }

  // =====================================================================
  // 2. 数据模型与 localStorage 持久化 (gallery_wall_v7)
  // =====================================================================
  function createDefaultSpecs(): SpecItem[] {
    return [
      { id: 'A', w: 27.0, h: 27.0, depth: 4.5 },
      { id: 'B', w: 15.5, h: 20.5, depth: 3.5 },
      { id: 'C', w: 14.0, h: 18.5, depth: 3.5 }
    ];
  }

  function createSlotData(withDemo: boolean): SlotData {
    const wallW = 80.0;
    const wallH = 215.0;
    const specs = createDefaultSpecs();
    let frames: FrameItem[] = [];
    let nextSeq: Record<string, number> = { A: 1, B: 1, C: 1, D: 1, E: 1, F: 1 };

    if (withDemo) {
      // 蒙德里安非对称咬合构图 (A/B/C 混合，严格 5.0cm 净距，视觉中心距地 145.0cm)
      const mx = r1((wallW - 52.5) / 2);
      const my = r1(wallH - 145.0 - 68.0 / 2);
      frames = [
        { id: 'A1', type: 'A', x: r1(mx + 0.0),  y: r1(my + 0.0),  w: 27.0, h: 27.0, depth: 4.5, rotated: false },
        { id: 'B1', type: 'B', x: r1(mx + 32.0), y: r1(my + 0.0),  w: 20.5, h: 15.5, depth: 3.5, rotated: true  },
        { id: 'B2', type: 'B', x: r1(mx + 32.0), y: r1(my + 20.5), w: 20.5, h: 15.5, depth: 3.5, rotated: true  },
        { id: 'C1', type: 'C', x: r1(mx + 2.0),  y: r1(my + 32.0), w: 18.5, h: 14.0, depth: 3.5, rotated: true  },
        { id: 'B3', type: 'B', x: r1(mx + 0.0),  y: r1(my + 51.0), w: 20.5, h: 15.5, depth: 3.5, rotated: true  },
        { id: 'A2', type: 'A', x: r1(mx + 25.5), y: r1(my + 41.0), w: 27.0, h: 27.0, depth: 4.5, rotated: false }
      ];
      nextSeq = { A: 3, B: 4, C: 2, D: 1, E: 1, F: 1 };
    }

    return {
      wallW,
      wallH,
      targetGap: 5.0,
      specs,
      frames,
      nextSeq,
      leftEdge: 'door',
      rightEdge: 'door',
      lighting: 'side'
    };
  }

  const app: AppState = {
    mode: 'blueprint',
    activeSlot: 0,
    slots: [createSlotData(true), createSlotData(false), createSlotData(false)],
    histories: [[], [], []],
    historyIdx: [-1, -1, -1],
    snapEnabled: true,
    showVisualCenter: true,
    groupMoveMode: false,
    selectedIds: new Set<string>(),
    activeGuides: [],
    zoom: 1.0,
    pxPerCm: 2.5,
    spacePressed: false
  };

  function cur(): SlotData {
    return app.slots[app.activeSlot];
  }

  function snapshotData(d: SlotData): SlotData {
    return clone({
      wallW: d.wallW,
      wallH: d.wallH,
      targetGap: d.targetGap,
      specs: d.specs,
      frames: d.frames,
      nextSeq: d.nextSeq,
      leftEdge: d.leftEdge,
      rightEdge: d.rightEdge,
      lighting: d.lighting
    });
  }

  function saveToStorage(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        activeSlot: app.activeSlot,
        slots: app.slots
      }));
      const dot = $('autosaveDot');
      if (dot) {
        dot.classList.add('saved');
        clearTimeout(autosaveTimer);
        autosaveTimer = setTimeout(() => dot.classList.remove('saved'), 900);
      }
    } catch {
      // Ignore storage quota or security errors
    }
  }

  function loadFromStorage(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { activeSlot?: unknown; slots?: unknown };
      if (parsed && Array.isArray(parsed.slots) && parsed.slots.length === 3) {
        app.slots = parsed.slots.map((s: unknown, idx: number): SlotData => {
          const base = createSlotData(idx === 0);
          if (!s || typeof s !== 'object') return base;
          const rec = s as Record<string, unknown>;
          const wallW = typeof rec['wallW'] === 'number' && Number.isFinite(rec['wallW']) && rec['wallW'] >= 30 && rec['wallW'] <= 500
            ? rec['wallW'] : base.wallW;
          const wallH = typeof rec['wallH'] === 'number' && Number.isFinite(rec['wallH']) && rec['wallH'] >= 50 && rec['wallH'] <= 400
            ? rec['wallH'] : base.wallH;
          const targetGap = typeof rec['targetGap'] === 'number' && Number.isFinite(rec['targetGap']) && rec['targetGap'] >= 0.5 && rec['targetGap'] <= 30
            ? rec['targetGap'] : base.targetGap;
          const specs = Array.isArray(rec['specs']) ? (rec['specs'] as SpecItem[]) : base.specs;
          const frames = Array.isArray(rec['frames']) ? (rec['frames'] as FrameItem[]) : base.frames;
          const nextSeq = rec['nextSeq'] && typeof rec['nextSeq'] === 'object'
            ? (rec['nextSeq'] as Record<string, number>) : base.nextSeq;
          const leftEdge = isEdgeType(rec['leftEdge']) ? rec['leftEdge'] : base.leftEdge;
          const rightEdge = isEdgeType(rec['rightEdge']) ? rec['rightEdge'] : base.rightEdge;
          const lighting = isLightingMode(rec['lighting']) ? rec['lighting'] : base.lighting;
          return { wallW, wallH, targetGap, specs, frames, nextSeq, leftEdge, rightEdge, lighting };
        });
        app.activeSlot = Math.max(0, Math.min(2, Number(parsed.activeSlot) || 0));
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  function initSlotHistory(slotIdx: number): void {
    app.histories[slotIdx] = [snapshotData(app.slots[slotIdx])];
    app.historyIdx[slotIdx] = 0;
  }

  function updateUndoRedoButtons(): void {
    const sIdx = app.activeSlot;
    const btnUndo = $<HTMLButtonElement>('btnUndo');
    const btnRedo = $<HTMLButtonElement>('btnRedo');
    if (btnUndo) btnUndo.disabled = app.historyIdx[sIdx] <= 0;
    if (btnRedo) btnRedo.disabled = app.historyIdx[sIdx] >= app.histories[sIdx].length - 1;
  }

  function commitHistory(): void {
    const sIdx = app.activeSlot;
    const stack = app.histories[sIdx];
    const idx = app.historyIdx[sIdx];
    const snap = snapshotData(app.slots[sIdx]);
    if (idx >= 0 && JSON.stringify(stack[idx]) === JSON.stringify(snap)) {
      saveToStorage();
      return;
    }
    stack.splice(idx + 1);
    stack.push(snap);
    if (stack.length > MAX_HISTORY) stack.shift();
    app.historyIdx[sIdx] = stack.length - 1;
    updateUndoRedoButtons();
    saveToStorage();
  }

  function undo(): void {
    const sIdx = app.activeSlot;
    if (app.historyIdx[sIdx] <= 0) return;
    app.historyIdx[sIdx]--;
    app.slots[sIdx] = snapshotData(app.histories[sIdx][app.historyIdx[sIdx]]);
    app.selectedIds.clear();
    syncControlsFromSlot();
    refreshAll();
    updateUndoRedoButtons();
    saveToStorage();
    showToast('已撤销');
  }

  function redo(): void {
    const sIdx = app.activeSlot;
    if (app.historyIdx[sIdx] >= app.histories[sIdx].length - 1) return;
    app.historyIdx[sIdx]++;
    app.slots[sIdx] = snapshotData(app.histories[sIdx][app.historyIdx[sIdx]]);
    app.selectedIds.clear();
    syncControlsFromSlot();
    refreshAll();
    updateUndoRedoButtons();
    saveToStorage();
    showToast('已重做');
  }

  function switchSlot(nextSlot: number): void {
    if (nextSlot === app.activeSlot) return;
    saveToStorage();
    app.activeSlot = nextSlot;
    app.selectedIds.clear();
    app.groupMoveMode = false;
    if (app.histories[nextSlot].length === 0) initSlotHistory(nextSlot);
    root.querySelectorAll('#slotSwitcher button').forEach((b) => {
      b.classList.toggle('active', Number(b.getAttribute('data-slot')) === nextSlot);
    });
    syncControlsFromSlot();
    refreshAll();
    updateUndoRedoButtons();
    saveToStorage();
    showToast(`已切换至方案 ${nextSlot + 1}`);
  }

  function syncControlsFromSlot(): void {
    const d = cur();
    const inpWallW = $<HTMLInputElement>('inpWallW');
    const inpWallH = $<HTMLInputElement>('inpWallH');
    const inpTargetGap = $<HTMLInputElement>('inpTargetGap');
    const legendGapText = $('legendGapText');
    if (inpWallW) inpWallW.value = String(d.wallW);
    if (inpWallH) inpWallH.value = String(d.wallH);
    if (inpTargetGap) inpTargetGap.value = fmt1(d.targetGap);
    if (legendGapText) legendGapText.textContent = fmt1(d.targetGap);

    root.querySelectorAll('#leftEdgeSeg button').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-edge') === d.leftEdge);
    });
    root.querySelectorAll('#rightEdgeSeg button').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-edge') === d.rightEdge);
    });
    root.querySelectorAll('#lightingSeg button').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-light') === d.lighting);
    });
    renderSpecList();
  }

  // =====================================================================
  // 3. 比例尺计算与缩放平移
  // =====================================================================
  function computeBaseScale(): number {
    const d = cur();
    const viewport = $('canvasViewport');
    const cw = Math.max((viewport && viewport.clientWidth) || 0, 500);
    const ch = Math.max((viewport && viewport.clientHeight) || 0, 500);

    let s: number;
    if (app.mode === 'blueprint') {
      s = Math.min(
        (cw - (PAD_L + PAD_R) - 44) / Math.max(d.wallW, 1),
        (ch - (PAD_T + PAD_B) - 44) / Math.max(d.wallH, 1)
      );
    } else {
      const leftW = d.leftEdge === 'door' ? DOOR_W_CM : CORNER_W_CM;
      const rightW = d.rightEdge === 'door' ? DOOR_W_CM : CORNER_W_CM;
      const totalW = leftW + d.wallW + rightW;
      const totalH = CEILING_H_CM + d.wallH + FLOOR_H_CM;
      s = Math.min((cw - 64) / Math.max(totalW, 1), (ch - 96) / Math.max(totalH, 1));
    }

    if (!Number.isFinite(s)) s = 2.0;
    return Math.max(1.2, Math.min(12, s));
  }

  function renderStageLayout(): void {
    const baseScale = computeBaseScale();
    app.pxPerCm = Math.max(1.2, baseScale * app.zoom);
    const zoomValText = $('zoomValText');
    if (zoomValText) zoomValText.textContent = `${Math.round(app.zoom * 100)}%`;

    if (app.mode === 'blueprint') renderBlueprintStage();
    else renderPreviewStage();
  }

  function setZoom(nextZoom: number, pivotClientX?: number, pivotClientY?: number): void {
    const clamped = Math.max(0.5, Math.min(3.0, Math.round(nextZoom * 100) / 100));
    if (Math.abs(clamped - app.zoom) < 0.001) return;

    const viewport = $('canvasViewport');
    if (!viewport) return;
    const oldZoom = app.zoom;
    const rect = viewport.getBoundingClientRect();
    const px = typeof pivotClientX === 'number' ? (pivotClientX - rect.left) : rect.width / 2;
    const py = typeof pivotClientY === 'number' ? (pivotClientY - rect.top) : rect.height / 2;
    const contentX = viewport.scrollLeft + px;
    const contentY = viewport.scrollTop + py;

    app.zoom = clamped;
    renderStageLayout();

    const ratio = clamped / oldZoom;
    viewport.scrollLeft = contentX * ratio - px;
    viewport.scrollTop = contentY * ratio - py;
  }

  function resetZoomAndPan(): void {
    app.zoom = 1.0;
    renderStageLayout();
    const viewport = $('canvasViewport');
    if (viewport) {
      viewport.scrollLeft = 0;
      viewport.scrollTop = 0;
    }
  }

  // =====================================================================
  // 4. 蓝图舞台渲染 (严格扁平层级：墙面 1 -> 标注线 2 -> 标注字 3 -> 画框 10 -> 参考线 40)
  // =====================================================================
  function createSvgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function getFrameWarnings(): Record<string, FrameWarning> {
    const d = cur();
    const map: Record<string, FrameWarning> = {};
    d.frames.forEach((f) => {
      const out =
        f.x < -0.05 || f.y < -0.05 ||
        f.x + f.w > d.wallW + 0.05 || f.y + f.h > d.wallH + 0.05;
      let overlap = false;
      for (const o of d.frames) {
        if (o.id === f.id) continue;
        if (
          f.x < o.x + o.w - 0.05 && f.x + f.w > o.x + 0.05 &&
          f.y < o.y + o.h - 0.05 && f.y + f.h > o.y + 0.05
        ) {
          overlap = true;
          break;
        }
      }
      map[f.id] = { out, overlap };
    });
    return map;
  }

  function computeAdjacentGaps(): { hGaps: HGap[]; vGaps: VGap[] } {
    const frames = cur().frames;
    const hGaps: HGap[] = [];
    const vGaps: VGap[] = [];

    for (let i = 0; i < frames.length; i++) {
      const a = frames[i];
      for (let j = 0; j < frames.length; j++) {
        if (i === j) continue;
        const b = frames[j];

        const hDist = r1(b.x - (a.x + a.w));
        if (hDist > 0.05 && hDist <= 45) {
          const ovTop = Math.max(a.y, b.y);
          const ovBot = Math.min(a.y + a.h, b.y + b.h);
          if (ovBot - ovTop > 1.0) {
            const blocked = frames.some((c) =>
              c.id !== a.id && c.id !== b.id &&
              c.x < b.x - 0.05 && c.x + c.w > a.x + a.w + 0.05 &&
              c.y < ovBot - 0.05 && c.y + c.h > ovTop + 0.05
            );
            if (!blocked) hGaps.push({ x1: a.x + a.w, x2: b.x, y: (ovTop + ovBot) / 2, dist: hDist });
          }
        }

        const vDist = r1(b.y - (a.y + a.h));
        if (vDist > 0.05 && vDist <= 45) {
          const ovLeft = Math.max(a.x, b.x);
          const ovRight = Math.min(a.x + a.w, b.x + b.w);
          if (ovRight - ovLeft > 1.0) {
            const blocked = frames.some((c) =>
              c.id !== a.id && c.id !== b.id &&
              c.y < b.y - 0.05 && c.y + c.h > a.y + a.h + 0.05 &&
              c.x < ovRight - 0.05 && c.x + c.w > ovLeft + 0.05
            );
            if (!blocked) vGaps.push({ y1: a.y + a.h, y2: b.y, x: (ovLeft + ovRight) / 2, dist: vDist });
          }
        }
      }
    }
    return { hGaps, vGaps };
  }

  function renderBlueprintStage(): void {
    const d = cur();
    const stage = $('blueprintStage');
    const wall = $('blueprintWall');
    const framesLayer = $('bpFramesLayer');
    if (!stage || !wall || !framesLayer) return;

    const p = app.pxPerCm;
    const wallWpx = d.wallW * p;
    const wallHpx = d.wallH * p;
    const stageW = wallWpx + PAD_L + PAD_R;
    const stageH = wallHpx + PAD_T + PAD_B;

    stage.style.width = `${stageW}px`;
    stage.style.height = `${stageH}px`;

    wall.style.left = `${PAD_L}px`;
    wall.style.top = `${PAD_T}px`;
    wall.style.width = `${wallWpx}px`;
    wall.style.height = `${wallHpx}px`;
    wall.style.backgroundSize = `${10 * p}px ${10 * p}px`;

    framesLayer.style.left = `${PAD_L}px`;
    framesLayer.style.top = `${PAD_T}px`;
    framesLayer.style.width = `${wallWpx}px`;
    framesLayer.style.height = `${wallHpx}px`;

    const warnings = getFrameWarnings();
    const singleSelId = (!app.groupMoveMode && app.selectedIds.size === 1) ? [...app.selectedIds][0] : null;

    let html = d.frames.map((f) => {
      const isSel = !app.groupMoveMode && app.selectedIds.has(f.id);
      const isSingle = f.id === singleSelId;
      const isSquare = Math.abs(f.w - f.h) < 0.05;
      const wInfo = warnings[f.id];
      const hasWarn = Boolean(wInfo && (wInfo.out || wInfo.overlap));
      const warnText = wInfo && wInfo.overlap && wInfo.out
        ? '重叠/越界'
        : (wInfo && wInfo.overlap ? '重叠' : '越界');
      const cls = `bp-frame${isSel ? ' selected' : ''}${isSingle ? ' single-selected' : ''}${hasWarn ? ' has-warning' : ''}`;
      return `
        <div class="${cls}" data-frame-id="${f.id}"
             style="left:${f.x * p}px; top:${f.y * p}px; width:${f.w * p}px; height:${f.h * p}px;">
          ${!isSquare ? `<button class="bp-action-btn bp-btn-rotate" data-action="rotate" data-id="${f.id}" title="旋转 90° (R)">↻</button>` : ''}
          <button class="bp-action-btn bp-btn-delete" data-action="delete" data-id="${f.id}" title="删除 (Del)">×</button>
          <span class="bp-frame-id mono">${f.id}</span>
          <span class="bp-frame-dim mono">${f.w}×${f.h}</span>
          ${hasWarn ? `<span class="bp-warn-tag">${warnText}</span>` : ''}
        </div>
      `;
    }).join('');

    if (app.groupMoveMode && d.frames.length > 0) {
      const minX = Math.min(...d.frames.map((f) => f.x));
      const maxX = Math.max(...d.frames.map((f) => f.x + f.w));
      const minY = Math.min(...d.frames.map((f) => f.y));
      const maxY = Math.max(...d.frames.map((f) => f.y + f.h));
      html += `
        <div class="bp-group-box" data-group-box="1"
             style="left:${minX * p}px; top:${minY * p}px; width:${(maxX - minX) * p}px; height:${(maxY - minY) * p}px;">
          <span class="bp-group-badge">整体移动 · 拖拽整组</span>
        </div>
      `;
    }
    framesLayer.innerHTML = html;

    renderBlueprintAnnotations(stageW, stageH);
  }

  function renderBlueprintAnnotations(stageW: number, stageH: number): void {
    const d = cur();
    const svg = $svg('annotationSvg');
    const guidesSvg = $svg('guidesSvg');
    const labelsWrap = $('annotationLabels');
    const gapLabelsWrap = $('gapLabels');
    if (!svg || !labelsWrap) return;

    svg.setAttribute('width', String(stageW));
    svg.setAttribute('height', String(stageH));
    svg.setAttribute('viewBox', `0 0 ${stageW} ${stageH}`);
    svg.innerHTML = '';

    if (guidesSvg) {
      guidesSvg.setAttribute('width', String(stageW));
      guidesSvg.setAttribute('height', String(stageH));
      guidesSvg.setAttribute('viewBox', `0 0 ${stageW} ${stageH}`);
      guidesSvg.innerHTML = '';
    }

    const labelHtml: string[] = [];
    const gapLabelHtml: string[] = [];
    const p = app.pxPerCm;
    const sx = (cx: number): number => PAD_L + cx * p;
    const sy = (cy: number): number => PAD_T + cy * p;
    const OUTER_BG = '#f5f5f6';
    const GAP_BG = 'rgba(255, 255, 255, 0.92)';

    const pushLabel = (x: number, y: number, text: string, color: string, bgColor: string, extraClass = ''): void => {
      labelHtml.push(
        `<div class="dim-label ${extraClass}" style="left:${x}px; top:${y}px; color:${color}; background:${bgColor};">${text}</div>`
      );
    };

    const pushGapLabel = (x: number, y: number, text: string, color: string): void => {
      const target = gapLabelsWrap ? gapLabelHtml : labelHtml;
      target.push(
        `<div class="dim-label dim-label-gap" style="left:${x}px; top:${y}px; color:${color}; background:${GAP_BG};">${text}</div>`
      );
    };

    const drawDimH = (x1: number, x2: number, y: number, label: string, color: string, bgColor: string, isGap = false): void => {
      svg.appendChild(createSvgEl('line', { x1, y1: y, x2, y2: y, stroke: color, 'stroke-width': 0.75 }));
      svg.appendChild(createSvgEl('line', { x1, y1: y - 2.5, x2: x1, y2: y + 2.5, stroke: color, 'stroke-width': 0.75 }));
      svg.appendChild(createSvgEl('line', { x1: x2, y1: y - 2.5, x2: x2, y2: y + 2.5, stroke: color, 'stroke-width': 0.75 }));
      if (isGap) pushGapLabel((x1 + x2) / 2, y, label, color);
      else pushLabel((x1 + x2) / 2, y, label, color, bgColor);
    };

    const drawDimV = (y1: number, y2: number, x: number, label: string, color: string, bgColor: string, isGap = false): void => {
      svg.appendChild(createSvgEl('line', { x1: x, y1, x2: x, y2, stroke: color, 'stroke-width': 0.75 }));
      svg.appendChild(createSvgEl('line', { x1: x - 2.5, y1, x2: x + 2.5, y2: y1, stroke: color, 'stroke-width': 0.75 }));
      svg.appendChild(createSvgEl('line', { x1: x - 2.5, y1: y2, x2: x + 2.5, y2: y2, stroke: color, 'stroke-width': 0.75 }));
      if (isGap) pushGapLabel(x, (y1 + y2) / 2, label, color);
      else pushLabel(x, (y1 + y2) / 2, label, color, bgColor);
    };

    // 1. 墙面总宽 & 总高
    drawDimH(sx(0), sx(d.wallW), PAD_T - 44, `墙宽 ${fmt1(d.wallW)}`, COL_DIM, OUTER_BG);
    drawDimV(sy(0), sy(d.wallH), PAD_L - 44, `墙高 ${fmt1(d.wallH)}`, COL_DIM, OUTER_BG);

    // 2. 吸附参考线 (位于顶层 guidesSvg)
    if (guidesSvg) {
      app.activeGuides.forEach((g) => {
        if (g.axis === 'v') {
          guidesSvg.appendChild(createSvgEl('line', {
            x1: sx(g.pos), y1: sy(0), x2: sx(g.pos), y2: sy(d.wallH),
            stroke: COL_ROSE, 'stroke-width': 0.8, 'stroke-dasharray': '4 3'
          }));
        } else {
          guidesSvg.appendChild(createSvgEl('line', {
            x1: sx(0), y1: sy(g.pos), x2: sx(d.wallW), y2: sy(g.pos),
            stroke: COL_ROSE, 'stroke-width': 0.8, 'stroke-dasharray': '4 3'
          }));
        }
      });
    }

    // 3. 外轮廓、四周边距、内部净间距 & 外层视觉中心
    if (d.frames.length > 0) {
      const minX = Math.min(...d.frames.map((f) => f.x));
      const maxX = Math.max(...d.frames.map((f) => f.x + f.w));
      const minY = Math.min(...d.frames.map((f) => f.y));
      const maxY = Math.max(...d.frames.map((f) => f.y + f.h));
      const bw = r1(maxX - minX);
      const bh = r1(maxY - minY);
      const leftM = r1(minX);
      const rightM = r1(d.wallW - maxX);
      const topM = r1(minY);
      const bottomM = r1(d.wallH - maxY);

      svg.appendChild(createSvgEl('rect', {
        x: sx(minX), y: sy(minY), width: bw * p, height: bh * p,
        fill: 'none', stroke: '#a1a1aa', 'stroke-width': 0.75, 'stroke-dasharray': '5 4'
      }));

      drawDimH(sx(minX), sx(maxX), PAD_T - 18, `外轮廓 ${fmt1(bw)}×${fmt1(bh)}`, COL_OUTLINE, OUTER_BG);

      const midY = sy((minY + maxY) / 2);
      if (leftM >= 0.5) drawDimH(sx(0), sx(minX), midY, `左 ${fmt1(leftM)}`, COL_DIM, GAP_BG, true);
      if (rightM >= 0.5) drawDimH(sx(maxX), sx(d.wallW), midY, `右 ${fmt1(rightM)}`, COL_DIM, GAP_BG, true);

      const rightAxis = sx(d.wallW) + 28;
      if (topM >= 0.5) drawDimV(sy(0), sy(minY), rightAxis, `顶 ${fmt1(topM)}`, COL_DIM, OUTER_BG);
      if (bottomM >= 0.5) drawDimV(sy(maxY), sy(d.wallH), rightAxis, `底 ${fmt1(bottomM)}`, COL_DIM, OUTER_BG);

      const { hGaps, vGaps } = computeAdjacentGaps();
      hGaps.forEach((g) => {
        const color = Math.abs(g.dist - d.targetGap) <= 0.05 ? COL_GREEN : COL_AMBER;
        drawDimH(sx(g.x1), sx(g.x2), sy(g.y), fmt1(g.dist), color, GAP_BG, true);
      });
      vGaps.forEach((g) => {
        const color = Math.abs(g.dist - d.targetGap) <= 0.05 ? COL_GREEN : COL_AMBER;
        drawDimV(sy(g.y1), sy(g.y2), sx(g.x), fmt1(g.dist), color, GAP_BG, true);
      });

      if (app.showVisualCenter) {
        const vcx = (minX + maxX) / 2;
        const vcy = (minY + maxY) / 2;
        const vcxPx = sx(vcx);
        const vcyPx = sy(vcy);
        const floorY = sy(d.wallH);
        const wallRightX = sx(d.wallW);
        const centerFromFloor = r1(d.wallH - vcy);
        const dxCenter = r1(vcx - d.wallW / 2);
        const horizText = Math.abs(dxCenter) <= 0.05
          ? '水平居中'
          : (dxCenter < 0 ? `偏左 ${fmt1(Math.abs(dxCenter))}` : `偏右 ${fmt1(dxCenter)}`);

        const vcAxisX = wallRightX + 82;
        svg.appendChild(createSvgEl('polygon', {
          points: `${wallRightX + 2},${vcyPx} ${wallRightX + 9},${vcyPx - 3.5} ${wallRightX + 9},${vcyPx + 3.5}`,
          fill: COL_ROSE
        }));
        svg.appendChild(createSvgEl('line', { x1: vcAxisX, y1: vcyPx, x2: vcAxisX, y2: floorY, stroke: COL_ROSE, 'stroke-width': 0.75 }));
        svg.appendChild(createSvgEl('line', { x1: vcAxisX - 3.5, y1: vcyPx, x2: vcAxisX + 3.5, y2: vcyPx, stroke: COL_ROSE, 'stroke-width': 0.75 }));
        svg.appendChild(createSvgEl('line', { x1: vcAxisX - 3.5, y1: floorY, x2: vcAxisX + 3.5, y2: floorY, stroke: COL_ROSE, 'stroke-width': 0.75 }));
        pushLabel(vcAxisX, (vcyPx + floorY) / 2, `视觉中心<br>${fmt1(centerFromFloor)}`, COL_ROSE, OUTER_BG, 'dim-label-vc');

        svg.appendChild(createSvgEl('polygon', {
          points: `${vcxPx},${floorY + 2} ${vcxPx - 3.5},${floorY + 9} ${vcxPx + 3.5},${floorY + 9}`,
          fill: COL_ROSE
        }));
        pushLabel(vcxPx, floorY + 22, horizText, COL_ROSE, OUTER_BG, 'dim-label-vc');
      }
    }

    labelsWrap.innerHTML = labelHtml.join('');
    if (gapLabelsWrap) gapLabelsWrap.innerHTML = gapLabelHtml.join('');
  }

  // =====================================================================
  // 5. 纯白实景预览舞台渲染 (对称自然阴角 + 阳角 + 完整极简白门 + 3D 厚度光影)
  // =====================================================================
  function buildDoorSvg(side: 'left' | 'right', x0: number, yTop: number, wingW: number, wallH: number, p: number): string {
    const d = cur();
    const doorH = Math.min(d.wallH - 10, d.wallH * 0.95) * p;
    const doorY = yTop + wallH - doorH;
    const casing = 6 * p;
    const leafX = x0 + casing;
    const leafY = doorY + casing;
    const leafW = wingW - casing * 2;
    const leafH = doorH - casing;
    const handleY = yTop + wallH - Math.min(100, (doorH / p) * 0.48) * p;
    const isLeft = side === 'left';
    const handleX = isLeft ? (leafX + leafW - 7 * p) : (leafX + 7 * p);
    const leverDir = isLeft ? -1 : 1;
    const hingeX = isLeft ? leafX : (leafX + leafW - 0.8 * p);
    const h1 = leafY + leafH * 0.14;
    const h2 = leafY + leafH * 0.84;

    return `
      <rect x="${x0}" y="${yTop}" width="${wingW}" height="${wallH}" fill="url(#pvWallGrad)" />
      <rect x="${x0}" y="${doorY}" width="${wingW}" height="${doorH}" fill="#f1f0ec" stroke="rgba(24,24,27,0.12)" stroke-width="0.9" />
      <line x1="${x0 + 1}" y1="${doorY + 1}" x2="${x0 + wingW - 1}" y2="${doorY + 1}" stroke="rgba(255,255,255,0.85)" stroke-width="1" />
      <rect x="${leafX - 0.75}" y="${leafY - 0.75}" width="${leafW + 1.5}" height="${leafH + 0.75}" fill="rgba(24,24,27,0.22)" />
      <rect x="${leafX}" y="${leafY}" width="${leafW}" height="${leafH}" fill="url(#pvDoorGrad)" />
      <circle cx="${handleX}" cy="${handleY}" r="${Math.max(2.2, 1.5 * p)}" fill="#d4d4d8" stroke="#a1a1aa" stroke-width="0.7" />
      <rect x="${leverDir < 0 ? handleX - Math.max(8, 6 * p) : handleX}" y="${handleY - Math.max(1.2, 0.75 * p)}"
            width="${Math.max(8, 6 * p)}" height="${Math.max(2.4, 1.5 * p)}" rx="1.2"
            fill="#c4c4ca" stroke="#9ca3af" stroke-width="0.5" />
      <rect x="${hingeX}" y="${h1}" width="${Math.max(1.2, 0.8 * p)}" height="${Math.max(6, 5 * p)}" fill="#d4d4d8" />
      <rect x="${hingeX}" y="${h2}" width="${Math.max(1.2, 0.8 * p)}" height="${Math.max(6, 5 * p)}" fill="#d4d4d8" />
    `;
  }

  function buildCornerSvg(
    side: 'left' | 'right',
    type: EdgeType,
    x0: number,
    yTop: number,
    wingW: number,
    wallH: number,
    p: number,
    lighting: LightingMode
  ): string {
    const bbH = 7 * p;
    const isLeft = side === 'left';
    const isSpot = lighting === 'spot';
    const edgeX = isLeft ? (x0 + wingW) : x0;
    const farX = isLeft ? x0 : (x0 + wingW);

    if (type === 'outer') {
      const drop = Math.min(wallH * 0.085, 20 * p);
      return `
        <polygon points="${edgeX},${yTop} ${farX},${yTop} ${farX},${yTop + drop}" fill="#e1e1dd" />
        <polygon points="${edgeX},${yTop + wallH} ${farX},${yTop + wallH} ${farX},${yTop + wallH - drop}" fill="#d2c1a7" />
        <polygon points="${edgeX},${yTop} ${farX},${yTop + drop} ${farX},${yTop + wallH - drop} ${edgeX},${yTop + wallH}" fill="url(#pvOuter_${side})" />
        <polygon points="${edgeX},${yTop + wallH - bbH} ${farX},${yTop + wallH - drop - bbH * 0.88} ${farX},${yTop + wallH - drop} ${edgeX},${yTop + wallH}" fill="#dcdbd6" />
        <line x1="${edgeX}" y1="${yTop + wallH - bbH}" x2="${farX}" y2="${yTop + wallH - drop - bbH * 0.88}" stroke="rgba(24,24,27,0.12)" stroke-width="0.9" />
        <line x1="${edgeX}" y1="${yTop}" x2="${farX}" y2="${yTop + drop}" stroke="rgba(24,24,27,0.15)" stroke-width="1" />
        <line x1="${edgeX}" y1="${yTop + wallH}" x2="${farX}" y2="${yTop + wallH - drop}" stroke="rgba(24,24,27,0.16)" stroke-width="1" />
        <line x1="${edgeX}" y1="${yTop}" x2="${edgeX}" y2="${yTop + wallH}" stroke="rgba(255,255,255,0.92)" stroke-width="1.4" />
      `;
    }

    const ceilH = CEILING_H_CM * p;
    const flrH = FLOOR_H_CM * p;
    const aoW = wingW * 0.22;
    const aoX = isLeft ? (edgeX - aoW) : (edgeX + aoW);
    const ceilAoH = Math.max(4, 3.2 * p);
    const floorAoH = Math.max(3, 2.2 * p);
    const spotVerticalLayer = isSpot
      ? `<polygon points="${edgeX},${yTop} ${farX},${yTop - ceilH} ${farX},${yTop + wallH + flrH} ${edgeX},${yTop + wallH}" fill="url(#pvInnerSpotV)" />`
      : '';

    return `
      <polygon points="${edgeX},${yTop} ${farX},${yTop - ceilH} ${farX},${yTop + wallH + flrH} ${edgeX},${yTop + wallH}" fill="url(#pvInner_${side})" />
      ${spotVerticalLayer}
      <polygon points="${edgeX},${yTop} ${aoX},${yTop - ceilH * 0.22} ${aoX},${yTop + wallH + flrH * 0.22} ${edgeX},${yTop + wallH}" fill="url(#pvAo_${side})" />
      <polygon points="${edgeX},${yTop} ${farX},${yTop - ceilH} ${farX},${yTop - ceilH + ceilAoH} ${edgeX},${yTop + ceilAoH}" fill="url(#pvInnerCeilAo)" />
      <polygon points="${edgeX},${yTop + wallH - bbH} ${farX},${yTop + wallH + flrH - bbH * 1.15} ${farX},${yTop + wallH + flrH} ${edgeX},${yTop + wallH}" fill="url(#pvInnerBb_${side})" />
      <line x1="${edgeX}" y1="${yTop + wallH - bbH}" x2="${farX}" y2="${yTop + wallH + flrH - bbH * 1.15}" stroke="rgba(30,41,59,0.055)" stroke-width="0.8" />
      <polygon points="${edgeX},${yTop + wallH - floorAoH * 0.35} ${farX},${yTop + wallH + flrH - floorAoH * 0.4} ${farX},${yTop + wallH + flrH + floorAoH} ${edgeX},${yTop + wallH + floorAoH}" fill="rgba(30,41,59,0.065)" />
      <line x1="${edgeX}" y1="${yTop}" x2="${edgeX}" y2="${yTop + wallH}" stroke="rgba(30,41,59,0.09)" stroke-width="1" />
    `;
  }

  function getFrameShadowStyle(depthCm: number, lighting: LightingMode, p: number): string {
    const d = Math.max(1.0, depthCm || 3.5);
    const rim = Math.max(3, Math.round(1.6 * p));
    if (lighting === 'spot') {
      const dy = r1(d * 2.4 * (p / 2.5));
      const blur = r1(d * 3.8 * (p / 2.5));
      return `
        box-shadow:
          0px ${dy}px ${blur}px rgba(24, 24, 27, 0.24),
          0px ${r1(dy * 0.35)}px ${r1(blur * 0.35)}px rgba(24, 24, 27, 0.14),
          inset 0 1.5px 0 rgba(255, 255, 255, 0.98),
          inset 0 0 0 ${rim}px #ffffff,
          inset 0 ${r1(d * 0.8)}px ${r1(d * 1.6)}px rgba(24, 24, 27, 0.09);
        border-top-color: #ffffff;
      `;
    }
    const dx = r1(d * 1.45 * (p / 2.5));
    const dy = r1(d * 1.85 * (p / 2.5));
    const blur = r1(d * 3.4 * (p / 2.5));
    return `
      box-shadow:
        ${dx}px ${dy}px ${blur}px rgba(24, 24, 27, 0.15),
        ${r1(dx * 0.35)}px ${r1(dy * 0.35)}px ${r1(blur * 0.3)}px rgba(24, 24, 27, 0.08),
        inset 0 0 0 ${rim}px #ffffff,
        inset ${r1(d * 0.5)}px ${r1(d * 0.6)}px ${r1(d * 1.4)}px rgba(24, 24, 27, 0.07);
    `;
  }

  function renderPreviewStage(): void {
    const d = cur();
    const stage = $('previewStage');
    const svg = $svg('previewSvg');
    const framesLayer = $('previewFramesLayer');
    if (!stage || !svg || !framesLayer) return;

    const p = app.pxPerCm;
    const leftW = (d.leftEdge === 'door' ? DOOR_W_CM : CORNER_W_CM) * p;
    const rightW = (d.rightEdge === 'door' ? DOOR_W_CM : CORNER_W_CM) * p;
    const wallW = d.wallW * p;
    const wallH = d.wallH * p;
    const ceilH = CEILING_H_CM * p;
    const flrH = FLOOR_H_CM * p;
    const bbH = 7 * p;

    const totalW = leftW + wallW + rightW;
    const totalH = ceilH + wallH + flrH;

    stage.style.width = `${totalW}px`;
    stage.style.height = `${totalH}px`;
    svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);

    const leftWing = d.leftEdge === 'door'
      ? buildDoorSvg('left', 0, ceilH, leftW, wallH, p)
      : buildCornerSvg('left', d.leftEdge, 0, ceilH, leftW, wallH, p, d.lighting);

    const rightWing = d.rightEdge === 'door'
      ? buildDoorSvg('right', leftW + wallW, ceilH, rightW, wallH, p)
      : buildCornerSvg('right', d.rightEdge, leftW + wallW, ceilH, rightW, wallH, p, d.lighting);

    const isSpot = d.lighting === 'spot';
    const spotOverlay = isSpot ? `
      <rect x="${leftW}" y="${ceilH}" width="${wallW}" height="${wallH}" fill="url(#pvSpotWash1)" />
      <rect x="${leftW}" y="${ceilH}" width="${wallW}" height="${wallH}" fill="url(#pvSpotWash2)" />
    ` : '';

    const mainAoW = 5.5 * p;
    const mainInnerAoLeft = d.leftEdge === 'inner'
      ? `<rect x="${leftW}" y="${ceilH}" width="${mainAoW}" height="${wallH}" fill="url(#pvMainInnerAo_left)" />`
      : '';
    const mainInnerAoRight = d.rightEdge === 'inner'
      ? `<rect x="${leftW + wallW - mainAoW}" y="${ceilH}" width="${mainAoW}" height="${wallH}" fill="url(#pvMainInnerAo_right)" />`
      : '';

    svg.innerHTML = `
      <defs>
        <linearGradient id="pvCeilGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${isSpot ? '#d7d5cf' : '#e3e3df'}" />
          <stop offset="100%" stop-color="${isSpot ? '#e5e3dd' : '#ededeb'}" />
        </linearGradient>
        <linearGradient id="pvWallGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${isSpot ? '#f0efe9' : '#f9f9f8'}" />
          <stop offset="55%" stop-color="${isSpot ? '#eae8e2' : '#f5f5f3'}" />
          <stop offset="100%" stop-color="${isSpot ? '#e3e1da' : '#f3f3f1'}" />
        </linearGradient>
        <radialGradient id="pvSpotWash1" cx="35%" cy="0%" r="72%" fx="35%" fy="0%">
          <stop offset="0%" stop-color="rgba(255, 244, 218, 0.72)" />
          <stop offset="45%" stop-color="rgba(255, 246, 226, 0.28)" />
          <stop offset="100%" stop-color="rgba(255, 246, 226, 0)" />
        </radialGradient>
        <radialGradient id="pvSpotWash2" cx="65%" cy="0%" r="72%" fx="65%" fy="0%">
          <stop offset="0%" stop-color="rgba(255, 244, 218, 0.72)" />
          <stop offset="45%" stop-color="rgba(255, 246, 226, 0.28)" />
          <stop offset="100%" stop-color="rgba(255, 246, 226, 0)" />
        </radialGradient>
        <linearGradient id="pvDoorGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f6f6f4" />
          <stop offset="100%" stop-color="#e9e8e3" />
        </linearGradient>
        <linearGradient id="pvFloorGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#dfd2be" />
          <stop offset="55%" stop-color="#d5c4aa" />
          <stop offset="100%" stop-color="#cbb79a" />
        </linearGradient>
        <linearGradient id="pvOuter_left" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0%" stop-color="#dfdfd9" />
          <stop offset="100%" stop-color="#c6c6c0" />
        </linearGradient>
        <linearGradient id="pvOuter_right" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#dfdfd9" />
          <stop offset="100%" stop-color="#c6c6c0" />
        </linearGradient>
        <linearGradient id="pvInner_left" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0%" stop-color="${isSpot ? '#ecebe6' : '#f0f0ee'}" />
          <stop offset="28%" stop-color="${isSpot ? '#f2f1ed' : '#f5f5f3'}" />
          <stop offset="100%" stop-color="${isSpot ? '#f7f6f3' : '#f9f9f7'}" />
        </linearGradient>
        <linearGradient id="pvInner_right" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="${isSpot ? '#ecebe6' : '#f0f0ee'}" />
          <stop offset="28%" stop-color="${isSpot ? '#f2f1ed' : '#f5f5f3'}" />
          <stop offset="100%" stop-color="${isSpot ? '#f7f6f3' : '#f9f9f7'}" />
        </linearGradient>
        <linearGradient id="pvAo_left" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0%" stop-color="rgba(28,36,48,0.065)" />
          <stop offset="45%" stop-color="rgba(28,36,48,0.025)" />
          <stop offset="100%" stop-color="rgba(28,36,48,0)" />
        </linearGradient>
        <linearGradient id="pvAo_right" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="rgba(28,36,48,0.065)" />
          <stop offset="45%" stop-color="rgba(28,36,48,0.025)" />
          <stop offset="100%" stop-color="rgba(28,36,48,0)" />
        </linearGradient>
        <linearGradient id="pvInnerSpotV" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="rgba(255,248,232,0.22)" />
          <stop offset="42%" stop-color="rgba(255,255,255,0)" />
          <stop offset="100%" stop-color="rgba(24,28,36,0.075)" />
        </linearGradient>
        <linearGradient id="pvInnerCeilAo" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="rgba(30,41,59,0.055)" />
          <stop offset="100%" stop-color="rgba(30,41,59,0)" />
        </linearGradient>
        <linearGradient id="pvInnerBb_left" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0%" stop-color="${isSpot ? '#e7e6e1' : '#ecece8'}" />
          <stop offset="100%" stop-color="${isSpot ? '#f3f2ee' : '#f6f6f4'}" />
        </linearGradient>
        <linearGradient id="pvInnerBb_right" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="${isSpot ? '#e7e6e1' : '#ecece8'}" />
          <stop offset="100%" stop-color="${isSpot ? '#f3f2ee' : '#f6f6f4'}" />
        </linearGradient>
        <linearGradient id="pvMainInnerAo_left" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="rgba(28,36,48,0.06)" />
          <stop offset="45%" stop-color="rgba(28,36,48,0.025)" />
          <stop offset="100%" stop-color="rgba(28,36,48,0)" />
        </linearGradient>
        <linearGradient id="pvMainInnerAo_right" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0%" stop-color="rgba(28,36,48,0.06)" />
          <stop offset="45%" stop-color="rgba(28,36,48,0.025)" />
          <stop offset="100%" stop-color="rgba(28,36,48,0)" />
        </linearGradient>
      </defs>

      <rect x="0" y="0" width="${totalW}" height="${ceilH}" fill="url(#pvCeilGrad)" />
      <rect x="0" y="${ceilH + wallH}" width="${totalW}" height="${flrH}" fill="url(#pvFloorGrad)" />
      <line x1="0" y1="${ceilH}" x2="${totalW}" y2="${ceilH}" stroke="rgba(24,24,27,0.08)" stroke-width="1" />

      <rect x="${leftW}" y="${ceilH}" width="${wallW}" height="${wallH}" fill="url(#pvWallGrad)" />
      ${spotOverlay}
      ${mainInnerAoLeft}
      ${mainInnerAoRight}
      <rect x="${leftW}" y="${ceilH + wallH - bbH}" width="${wallW}" height="${bbH}" fill="#f7f7f5" />
      <line x1="${leftW}" y1="${ceilH + wallH - bbH}" x2="${leftW + wallW}" y2="${ceilH + wallH - bbH}" stroke="rgba(24,24,27,0.07)" stroke-width="0.9" />
      <rect x="0" y="${ceilH + wallH}" width="${totalW}" height="${Math.max(4, 3 * p)}" fill="rgba(24,24,27,0.055)" />

      ${leftWing}
      ${rightWing}
    `;

    framesLayer.style.left = `${leftW}px`;
    framesLayer.style.top = `${ceilH}px`;
    framesLayer.style.width = `${wallW}px`;
    framesLayer.style.height = `${wallH}px`;

    framesLayer.innerHTML = d.frames.map((f) => {
      const shadow = getFrameShadowStyle(f.depth, d.lighting, p);
      return `<div class="preview-frame" style="left:${f.x * p}px; top:${f.y * p}px; width:${f.w * p}px; height:${f.h * p}px; ${shadow}"></div>`;
    }).join('');
  }

  // =====================================================================
  // 6. 高清原生 Canvas PNG 导出 (蓝图先画标注再画画框；实景完整渲染)
  // =====================================================================
  function triggerCanvasDownload(canvas: HTMLCanvasElement, filename: string): void {
    const a = document.createElement('a');
    a.download = filename;
    a.href = canvas.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast(`已导出 ${filename}`);
  }

  function exportHighResPng(): void {
    const d = cur();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (app.mode === 'blueprint') {
      const padL = 250;
      const padR = 350;
      const padT = 185;
      const padB = 215;
      const p = Math.max(8, Math.ceil((2200 - padT - padB) / Math.max(d.wallH, 1)));
      const wallWpx = d.wallW * p;
      const wallHpx = d.wallH * p;
      canvas.width = Math.round(wallWpx + padL + padR);
      canvas.height = Math.round(wallHpx + padT + padB);

      ctx.fillStyle = '#f5f5f6';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(padL, padT, wallWpx, wallHpx);
      ctx.strokeStyle = '#f0f0f2';
      ctx.lineWidth = 1.5;
      for (let x = 10; x < d.wallW; x += 10) {
        ctx.beginPath();
        ctx.moveTo(padL + x * p, padT);
        ctx.lineTo(padL + x * p, padT + wallHpx);
        ctx.stroke();
      }
      for (let y = 10; y < d.wallH; y += 10) {
        ctx.beginPath();
        ctx.moveTo(padL, padT + y * p);
        ctx.lineTo(padL + wallWpx, padT + y * p);
        ctx.stroke();
      }
      ctx.strokeStyle = '#a1a1aa';
      ctx.lineWidth = 2;
      ctx.strokeRect(padL, padT, wallWpx, wallHpx);

      const sx = (cx: number): number => padL + cx * p;
      const sy = (cy: number): number => padT + cy * p;
      const deferredGapLabels: Array<{ x: number; y: number; text: string; color: string }> = [];
      const drawLabel = (
        x: number,
        y: number,
        lines: string[],
        color: string,
        bg: string,
        font = '200 19px -apple-system, "PingFang SC", sans-serif',
        lineH = 23
      ): void => {
        ctx.font = font;
        const maxW = Math.max(...lines.map((t) => ctx.measureText(t).width));
        const boxW = maxW + 10;
        const boxH = lines.length * lineH + 6;
        ctx.fillStyle = bg;
        ctx.fillRect(x - boxW / 2, y - boxH / 2, boxW, boxH);
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        lines.forEach((t, idx) => {
          ctx.fillText(t, x, y - ((lines.length - 1) * lineH) / 2 + idx * lineH);
        });
      };
      const drawDimH = (x1: number, x2: number, y: number, text: string, color: string, bg: string, deferLabel = false): void => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
        ctx.moveTo(x1, y - 6);
        ctx.lineTo(x1, y + 6);
        ctx.moveTo(x2, y - 6);
        ctx.lineTo(x2, y + 6);
        ctx.stroke();
        if (deferLabel) deferredGapLabels.push({ x: (x1 + x2) / 2, y, text, color });
        else drawLabel((x1 + x2) / 2, y, [text], color, bg);
      };
      const drawDimV = (y1: number, y2: number, x: number, text: string, color: string, bg: string, deferLabel = false): void => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x, y1);
        ctx.lineTo(x, y2);
        ctx.moveTo(x - 6, y1);
        ctx.lineTo(x + 6, y1);
        ctx.moveTo(x - 6, y2);
        ctx.lineTo(x + 6, y2);
        ctx.stroke();
        if (deferLabel) deferredGapLabels.push({ x, y: (y1 + y2) / 2, text, color });
        else drawLabel(x, (y1 + y2) / 2, [text], color, bg);
      };

      drawDimH(sx(0), sx(d.wallW), padT - 115, `墙宽 ${fmt1(d.wallW)}`, COL_DIM, '#f5f5f6');
      drawDimV(sy(0), sy(d.wallH), padL - 115, `墙高 ${fmt1(d.wallH)}`, COL_DIM, '#f5f5f6');

      if (d.frames.length > 0) {
        const minX = Math.min(...d.frames.map((f) => f.x));
        const maxX = Math.max(...d.frames.map((f) => f.x + f.w));
        const minY = Math.min(...d.frames.map((f) => f.y));
        const maxY = Math.max(...d.frames.map((f) => f.y + f.h));
        const bw = r1(maxX - minX);
        const bh = r1(maxY - minY);

        ctx.save();
        ctx.setLineDash([12, 10]);
        ctx.strokeStyle = '#a1a1aa';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(sx(minX), sy(minY), bw * p, bh * p);
        ctx.restore();

        drawDimH(sx(minX), sx(maxX), padT - 48, `外轮廓 ${fmt1(bw)}×${fmt1(bh)}`, COL_OUTLINE, '#f5f5f6');
        const midY = sy((minY + maxY) / 2);
        if (minX >= 0.5) drawDimH(sx(0), sx(minX), midY, `左 ${fmt1(minX)}`, COL_DIM, '#ffffff', true);
        if (d.wallW - maxX >= 0.5) drawDimH(sx(maxX), sx(d.wallW), midY, `右 ${fmt1(d.wallW - maxX)}`, COL_DIM, '#ffffff', true);
        if (minY >= 0.5) drawDimV(sy(0), sy(minY), sx(d.wallW) + 82, `顶 ${fmt1(minY)}`, COL_DIM, '#f5f5f6');
        if (d.wallH - maxY >= 0.5) drawDimV(sy(maxY), sy(d.wallH), sx(d.wallW) + 82, `底 ${fmt1(d.wallH - maxY)}`, COL_DIM, '#f5f5f6');

        const { hGaps, vGaps } = computeAdjacentGaps();
        hGaps.forEach((g) => {
          const c = Math.abs(g.dist - d.targetGap) <= 0.05 ? COL_GREEN : COL_AMBER;
          drawDimH(sx(g.x1), sx(g.x2), sy(g.y), fmt1(g.dist), c, '#ffffff', true);
        });
        vGaps.forEach((g) => {
          const c = Math.abs(g.dist - d.targetGap) <= 0.05 ? COL_GREEN : COL_AMBER;
          drawDimV(sy(g.y1), sy(g.y2), sx(g.x), fmt1(g.dist), c, '#ffffff', true);
        });

        if (app.showVisualCenter) {
          const vcx = (minX + maxX) / 2;
          const vcy = (minY + maxY) / 2;
          const vcxPx = sx(vcx);
          const vcyPx = sy(vcy);
          const floorY = sy(d.wallH);
          const wallRightX = sx(d.wallW);
          const vcAxisX = wallRightX + 225;
          ctx.fillStyle = COL_ROSE;
          ctx.beginPath();
          ctx.moveTo(wallRightX + 6, vcyPx);
          ctx.lineTo(wallRightX + 24, vcyPx - 10);
          ctx.lineTo(wallRightX + 24, vcyPx + 10);
          ctx.fill();
          ctx.strokeStyle = COL_ROSE;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(vcAxisX, vcyPx);
          ctx.lineTo(vcAxisX, floorY);
          ctx.moveTo(vcAxisX - 10, vcyPx);
          ctx.lineTo(vcAxisX + 10, vcyPx);
          ctx.moveTo(vcAxisX - 10, floorY);
          ctx.lineTo(vcAxisX + 10, floorY);
          ctx.stroke();
          drawLabel(vcAxisX, (vcyPx + floorY) / 2, ['视觉中心', fmt1(d.wallH - vcy)], COL_ROSE, '#f5f5f6');

          const dxC = r1(vcx - d.wallW / 2);
          const hText = Math.abs(dxC) <= 0.05
            ? '水平居中'
            : (dxC < 0 ? `偏左 ${fmt1(Math.abs(dxC))}` : `偏右 ${fmt1(dxC)}`);
          ctx.fillStyle = COL_ROSE;
          ctx.beginPath();
          ctx.moveTo(vcxPx, floorY + 6);
          ctx.lineTo(vcxPx - 10, floorY + 24);
          ctx.lineTo(vcxPx + 10, floorY + 24);
          ctx.fill();
          drawLabel(vcxPx, floorY + 58, [hText], COL_ROSE, '#f5f5f6');
        }
      }

      const warnings = getFrameWarnings();
      d.frames.forEach((f) => {
        const fx = padL + f.x * p;
        const fy = padT + f.y * p;
        const fw = f.w * p;
        const fh = f.h * p;
        const wInfo = warnings[f.id];
        const warn = Boolean(wInfo && (wInfo.out || wInfo.overlap));
        ctx.fillStyle = warn ? '#fef2f2' : '#ffffff';
        ctx.fillRect(fx, fy, fw, fh);
        ctx.strokeStyle = warn ? COL_RED : '#d4d4d8';
        ctx.lineWidth = 3;
        ctx.strokeRect(fx, fy, fw, fh);

        ctx.fillStyle = '#18181b';
        ctx.font = `600 ${Math.round(p * 3.1)}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(f.id, fx + fw / 2, fy + fh / 2 - p * 1.8);
        ctx.fillStyle = '#71717a';
        ctx.font = `400 ${Math.round(p * 2.4)}px ui-monospace, monospace`;
        ctx.fillText(`${f.w}×${f.h}`, fx + fw / 2, fy + fh / 2 + p * 1.8);
      });

      deferredGapLabels.forEach((lbl) => {
        drawLabel(
          lbl.x,
          lbl.y,
          [lbl.text],
          lbl.color,
          'rgba(255, 255, 255, 0.92)',
          '500 14px ui-monospace, SFMono-Regular, Menlo, monospace',
          17
        );
      });

      ctx.fillStyle = COL_DIM;
      ctx.font = '400 18px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText('单位: cm', canvas.width - 36, canvas.height - 28);

      triggerCanvasDownload(canvas, `wall-gallery-blueprint-plan-${app.activeSlot + 1}.png`);
    } else {
      const leftWcm = d.leftEdge === 'door' ? DOOR_W_CM : CORNER_W_CM;
      const rightWcm = d.rightEdge === 'door' ? DOOR_W_CM : CORNER_W_CM;
      const totalWcm = leftWcm + d.wallW + rightWcm;
      const totalHcm = CEILING_H_CM + d.wallH + FLOOR_H_CM;
      const p = Math.max(8, Math.ceil(2200 / totalHcm));
      canvas.width = Math.round(totalWcm * p);
      canvas.height = Math.round(totalHcm * p);

      const svgEl = $svg('previewSvg');
      if (!svgEl) return;
      const cloneSvg = svgEl.cloneNode(true) as SVGSVGElement;
      cloneSvg.setAttribute('width', String(canvas.width));
      cloneSvg.setAttribute('height', String(canvas.height));
      const svgStr = new XMLSerializer().serializeToString(cloneSvg);
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const ox = leftWcm * p;
        const oy = CEILING_H_CM * p;
        d.frames.forEach((f) => {
          const fx = ox + f.x * p;
          const fy = oy + f.y * p;
          const fw = f.w * p;
          const fh = f.h * p;
          const depth = Math.max(1.0, f.depth || 3.5);
          ctx.save();
          if (d.lighting === 'spot') {
            ctx.shadowColor = 'rgba(24,24,27,0.26)';
            ctx.shadowOffsetX = 0;
            ctx.shadowOffsetY = depth * 1.1 * p;
            ctx.shadowBlur = depth * 1.8 * p;
          } else {
            ctx.shadowColor = 'rgba(24,24,27,0.17)';
            ctx.shadowOffsetX = depth * 0.65 * p;
            ctx.shadowOffsetY = depth * 0.85 * p;
            ctx.shadowBlur = depth * 1.6 * p;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(fx, fy, fw, fh);
          ctx.restore();

          ctx.strokeStyle = '#e5e3de';
          ctx.lineWidth = Math.max(2, 0.35 * p);
          ctx.strokeRect(fx, fy, fw, fh);

          const rim = 1.6 * p;
          ctx.strokeStyle = 'rgba(24,24,27,0.06)';
          ctx.lineWidth = Math.max(2, 0.4 * p);
          ctx.strokeRect(fx + rim, fy + rim, fw - rim * 2, fh - rim * 2);
        });
        triggerCanvasDownload(canvas, `wall-gallery-preview-plan-${app.activeSlot + 1}.png`);
      };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);
    }
  }

  // =====================================================================
  // 7. 规格库、画框增删改、多选对齐与智能吸附
  // =====================================================================
  function updateSpecCounts(): void {
    const counts: Record<string, number> = {};
    cur().frames.forEach((f) => {
      counts[f.type] = (counts[f.type] || 0) + 1;
    });
    root.querySelectorAll('[data-spec-count]').forEach((el) => {
      const id = el.getAttribute('data-spec-count') ?? '';
      el.textContent = `×${counts[id] || 0}`;
    });
  }

  function renderSpecList(): void {
    const d = cur();
    const listEl = $('specList');
    if (!listEl) return;
    listEl.innerHTML = d.specs.map((s) => `
      <div class="spec-row" draggable="true" data-drag-spec="${s.id}">
        <div class="spec-top">
          <div class="spec-ident">
            <span class="spec-badge">${s.id}</span>
            <span class="spec-count mono" data-spec-count="${s.id}">×0</span>
          </div>
          <div class="spec-btns">
            <button class="spec-add" data-add-spec="${s.id}">+ 添加</button>
            <button class="spec-del" data-del-spec="${s.id}" title="删除规格 ${s.id}">×</button>
          </div>
        </div>
        <div class="grid-3">
          <label class="micro-field" title="宽 (cm)">
            <span class="micro-prefix">W</span>
            <input class="micro-input spec-dim-input" type="number" min="3" max="200" step="0.5" value="${s.w}" data-spec-id="${s.id}" data-field="w" />
          </label>
          <label class="micro-field" title="高 (cm)">
            <span class="micro-prefix">H</span>
            <input class="micro-input spec-dim-input" type="number" min="3" max="200" step="0.5" value="${s.h}" data-spec-id="${s.id}" data-field="h" />
          </label>
          <label class="micro-field" title="厚度 (cm)">
            <span class="micro-prefix">D</span>
            <input class="micro-input spec-dim-input" type="number" min="0.5" max="15" step="0.5" value="${s.depth || 3.5}" data-spec-id="${s.id}" data-field="depth" />
          </label>
        </div>
      </div>
    `).join('');

    const btnAdd = $<HTMLButtonElement>('btnAddSpec');
    if (btnAdd) {
      btnAdd.disabled = d.specs.length >= MAX_SPECS;
      btnAdd.textContent = d.specs.length >= MAX_SPECS ? '已满 6 个' : '+ 新增';
    }
    updateSpecCounts();
  }

  function renderInspector(): void {
    const d = cur();
    const singleSec = $('selSingleSec');
    const multiSec = $('selMultiSec');
    const btnGroup = $('btnGroupMove');
    const groupNote = $('groupActiveNote');

    if (btnGroup) btnGroup.classList.toggle('btn-active-dark', app.groupMoveMode);
    if (groupNote) groupNote.classList.toggle('hidden', !app.groupMoveMode);

    if (app.groupMoveMode || app.selectedIds.size === 0) {
      singleSec?.classList.add('hidden');
      multiSec?.classList.add('hidden');
      return;
    }

    if (app.selectedIds.size === 1) {
      const id = [...app.selectedIds][0];
      const sel = d.frames.find((f) => f.id === id);
      if (!sel) {
        singleSec?.classList.add('hidden');
        multiSec?.classList.add('hidden');
        return;
      }
      singleSec?.classList.remove('hidden');
      multiSec?.classList.add('hidden');
      const selMeta = $('selMeta');
      if (selMeta) selMeta.textContent = `${sel.id} · ${sel.w}×${sel.h}`;
      const inpX = $<HTMLInputElement>('inpSelX');
      const inpY = $<HTMLInputElement>('inpSelY');
      if (inpX && root.activeElement !== inpX) inpX.value = fmt1(sel.x);
      if (inpY && root.activeElement !== inpY) inpY.value = fmt1(sel.y);
    } else {
      singleSec?.classList.add('hidden');
      multiSec?.classList.remove('hidden');
      const multiCountText = $('multiCountText');
      if (multiCountText) multiCountText.textContent = `已选 ${app.selectedIds.size} 个画框`;
    }
  }

  function refreshAll(): void {
    updateSpecCounts();
    renderInspector();
    renderStageLayout();
  }

  function toggleGroupMove(forceVal?: boolean): void {
    const next = typeof forceVal === 'boolean' ? forceVal : !app.groupMoveMode;
    if (next && cur().frames.length === 0) {
      showToast('画布中暂无画框');
      return;
    }
    app.groupMoveMode = next;
    if (next) app.selectedIds.clear();
    refreshAll();
    showToast(next ? '已开启整体移动 (按 G 退出)' : '已退出整体移动');
  }

  function centerAllHorizontally(): void {
    const d = cur();
    if (d.frames.length === 0) {
      showToast('画布中暂无画框');
      return;
    }
    const minX = Math.min(...d.frames.map((f) => f.x));
    const maxX = Math.max(...d.frames.map((f) => f.x + f.w));
    const dx = r1(r1((d.wallW - (maxX - minX)) / 2) - minX);
    d.frames.forEach((f) => {
      f.x = r1(f.x + dx);
    });
    commitHistory();
    refreshAll();
    showToast('已将整组画框水平居中');
  }

  function alignSelected(dir: AlignDir): void {
    const d = cur();
    const list = d.frames.filter((f) => app.selectedIds.has(f.id));
    if (list.length < 2) return;
    if (dir === 'left') {
      const v = Math.min(...list.map((f) => f.x));
      list.forEach((f) => { f.x = r1(v); });
    } else if (dir === 'right') {
      const v = Math.max(...list.map((f) => f.x + f.w));
      list.forEach((f) => { f.x = r1(v - f.w); });
    } else if (dir === 'top') {
      const v = Math.min(...list.map((f) => f.y));
      list.forEach((f) => { f.y = r1(v); });
    } else {
      const v = Math.max(...list.map((f) => f.y + f.h));
      list.forEach((f) => { f.y = r1(v - f.h); });
    }
    commitHistory();
    refreshAll();
  }

  function addFrameAt(specId: string, centerX?: number, centerY?: number): void {
    const d = cur();
    const spec = d.specs.find((s) => s.id === specId);
    if (!spec) return;
    if (!d.nextSeq[specId]) d.nextSeq[specId] = 1;
    const id = `${specId}${d.nextSeq[specId]++}`;

    let x: number;
    let y: number;
    if (typeof centerX === 'number' && typeof centerY === 'number') {
      x = r1(centerX - spec.w / 2);
      y = r1(centerY - spec.h / 2);
    } else {
      const offset = ((d.frames.length % 5) - 2) * 2.5;
      x = r1((d.wallW - spec.w) / 2 + offset);
      y = r1((d.wallH - spec.h) / 2 - 10 + offset);
    }

    x = r1(Math.max(0, Math.min(Math.max(0, d.wallW - spec.w), x)));
    y = r1(Math.max(0, Math.min(Math.max(0, d.wallH - spec.h), y)));

    app.groupMoveMode = false;
    d.frames.push({ id, type: specId, x, y, w: spec.w, h: spec.h, depth: spec.depth || 3.5, rotated: false });
    app.selectedIds = new Set([id]);
    commitHistory();
    refreshAll();
    showToast(`已添加 ${id} (${spec.w}×${spec.h})`);
  }

  function addNewSpec(): void {
    const d = cur();
    if (d.specs.length >= MAX_SPECS) return;
    const used = new Set(d.specs.map((s) => s.id));
    const nextId = SPEC_LETTERS.find((l) => !used.has(l));
    if (!nextId) return;
    d.specs.push({ id: nextId, w: 20.0, h: 25.0, depth: 3.5 });
    d.nextSeq[nextId] = 1;
    commitHistory();
    renderSpecList();
    showToast(`已新增规格 ${nextId} (20×25)`);
  }

  function deleteSpec(specId: string): void {
    const d = cur();
    d.specs = d.specs.filter((s) => s.id !== specId);
    const removedIds = new Set(d.frames.filter((f) => f.type === specId).map((f) => f.id));
    d.frames = d.frames.filter((f) => f.type !== specId);
    removedIds.forEach((id) => app.selectedIds.delete(id));
    commitHistory();
    renderSpecList();
    refreshAll();
    showToast(`已删除规格 ${specId}`);
  }

  function updateSpecDim(specId: string, field: SpecField, rawVal: string, commit: boolean): void {
    const d = cur();
    const spec = d.specs.find((s) => s.id === specId);
    if (!spec) return;
    let val = parseFloat(rawVal);
    const minV = field === 'depth' ? 0.5 : 3;
    const maxV = field === 'depth' ? 15 : 200;
    if (isNaN(val)) {
      if (commit) renderSpecList();
      return;
    }
    if (val < minV || val > maxV) {
      if (!commit) return;
      val = Math.max(minV, Math.min(maxV, val));
    }
    spec[field] = r1(val);
    d.frames.forEach((f) => {
      if (f.type === specId) {
        f.w = f.rotated ? spec.h : spec.w;
        f.h = f.rotated ? spec.w : spec.h;
        f.depth = spec.depth;
      }
    });
    if (commit) {
      renderSpecList();
      commitHistory();
    }
    refreshAll();
  }

  function rotateFrame(frameId: string): void {
    const f = cur().frames.find((item) => item.id === frameId);
    if (!f) return;
    if (Math.abs(f.w - f.h) < 0.05) {
      showToast(`${f.id} 为正方形，无需旋转`);
      return;
    }
    const cx = f.x + f.w / 2;
    const cy = f.y + f.h / 2;
    const tmp = f.w;
    f.w = f.h;
    f.h = tmp;
    f.rotated = !f.rotated;
    f.x = r1(cx - f.w / 2);
    f.y = r1(cy - f.h / 2);
    commitHistory();
    refreshAll();
  }

  function deleteSelectedFrames(idsToRemove?: string[]): void {
    const d = cur();
    const set = idsToRemove ? new Set(idsToRemove) : new Set(app.selectedIds);
    if (set.size === 0) return;
    d.frames = d.frames.filter((f) => !set.has(f.id));
    set.forEach((id) => app.selectedIds.delete(id));
    commitHistory();
    refreshAll();
    showToast(`已删除 ${set.size} 个画框`);
  }

  function computeSubsetSnap(
    movingIdsSet: Set<string>,
    bounds: DragBounds,
    rawDx: number,
    rawDy: number,
    isFullGroup: boolean
  ): { dx: number; dy: number; guides: GuideLine[] } {
    const d = cur();
    const dx = r1(rawDx);
    const dy = r1(rawDy);
    const guides: GuideLine[] = [];
    if (!app.snapEnabled) return { dx, dy, guides };

    const { minX, minY, bw, bh } = bounds;
    const curMinX = minX + dx;
    const curMinY = minY + dy;
    const others = d.frames.filter((o) => !movingIdsSet.has(o.id));
    const gap = d.targetGap;

    let bestDx = SNAP_RADIUS + 0.001;
    let snapDx = dx;
    let guideX: GuideLine | null = null;
    let bestDy = SNAP_RADIUS + 0.001;
    let snapDy = dy;
    let guideY: GuideLine | null = null;

    const testX = (targetMinX: number, guidePos: number): void => {
      const dist = Math.abs(targetMinX - curMinX);
      if (dist < bestDx) {
        bestDx = dist;
        snapDx = r1(targetMinX - minX);
        guideX = { axis: 'v', pos: guidePos };
      }
    };
    const testY = (targetMinY: number, guidePos: number): void => {
      const dist = Math.abs(targetMinY - curMinY);
      if (dist < bestDy) {
        bestDy = dist;
        snapDy = r1(targetMinY - minY);
        guideY = { axis: 'h', pos: guidePos };
      }
    };

    testX(d.wallW / 2 - bw / 2, d.wallW / 2);
    testX(0, 0);
    testX(d.wallW - bw, d.wallW);
    testY(0, 0);
    testY(d.wallH - bh, d.wallH);

    if (isFullGroup) {
      const vc145 = d.wallH - 145.0;
      const vc150 = d.wallH - 150.0;
      testY(vc145 - bh / 2, vc145);
      testY(vc150 - bh / 2, vc150);
    }

    others.forEach((o) => {
      testX(o.x, o.x);
      testX(o.x + o.w - bw, o.x + o.w);
      testX(o.x + o.w / 2 - bw / 2, o.x + o.w / 2);
      testY(o.y, o.y);
      testY(o.y + o.h - bh, o.y + o.h);
      testY(o.y + o.h / 2 - bh / 2, o.y + o.h / 2);

      if (Math.min(curMinY + bh, o.y + o.h) - Math.max(curMinY, o.y) > -2) {
        testX(o.x + o.w + gap, o.x + o.w + gap);
        testX(o.x - gap - bw, o.x - gap);
      }
      if (Math.min(curMinX + bw, o.x + o.w) - Math.max(curMinX, o.x) > -2) {
        testY(o.y + o.h + gap, o.y + o.h + gap);
        testY(o.y - gap - bh, o.y - gap);
      }
    });

    if (guideX) guides.push(guideX);
    if (guideY) guides.push(guideY);
    return { dx: snapDx, dy: snapDy, guides };
  }

  // =====================================================================
  // 8. 模式切换与坐标弹窗
  // =====================================================================
  function switchMode(nextMode: ViewMode): void {
    app.mode = nextMode;
    const isBp = nextMode === 'blueprint';

    $('btnModeBlueprint')?.classList.toggle('active', isBp);
    $('btnModePreview')?.classList.toggle('active', !isBp);
    root.querySelectorAll('.bp-only').forEach((el) => el.classList.toggle('hidden', !isBp));
    $('leftSidebar')?.classList.toggle('hidden', !isBp);
    $('blueprintStage')?.classList.toggle('hidden', !isBp);
    $('previewStage')?.classList.toggle('hidden', isBp);
    $('previewDock')?.classList.toggle('hidden', isBp);
    $('statusLegend')?.classList.toggle('hidden', !isBp);
    $('viewportWrap')?.classList.toggle('is-preview', !isBp);

    resetZoomAndPan();
  }

  function openExportModal(): void {
    const d = cur();
    const tbody = $('exportTbody');
    if (!tbody) return;
    const exportMeta = $('exportMeta');
    if (exportMeta) {
      exportMeta.textContent = `方案 ${app.activeSlot + 1} · 墙面 ${d.wallW}×${d.wallH} · 目标间距 ${fmt1(d.targetGap)}`;
    }

    const exportSummary = $('exportSummary');
    if (d.frames.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:20px; color:var(--text-muted);">画布中暂无画框</td></tr>';
      if (exportSummary) exportSummary.textContent = '共 0 个画框';
    } else {
      const sorted = [...d.frames].sort((a, b) => a.y - b.y || a.x - b.x);
      tbody.innerHTML = sorted.map((f, idx) => {
        const bottomDist = r1(d.wallH - (f.y + f.h));
        return `
          <tr>
            <td style="font-weight:600;">#${idx + 1} (${f.id})</td>
            <td>${f.type} 框</td>
            <td>${f.w}×${f.h}</td>
            <td class="text-right">${fmt1(f.x)}</td>
            <td class="text-right">${fmt1(f.y)}</td>
            <td class="text-right" style="font-weight:600;">${fmt1(bottomDist)}</td>
          </tr>
        `;
      }).join('');

      const minX = Math.min(...sorted.map((f) => f.x));
      const maxX = Math.max(...sorted.map((f) => f.x + f.w));
      const minY = Math.min(...sorted.map((f) => f.y));
      const maxY = Math.max(...sorted.map((f) => f.y + f.h));
      const vcyFromFloor = r1(d.wallH - (minY + maxY) / 2);
      if (exportSummary) {
        exportSummary.textContent = `共 ${sorted.length} 个 · 外轮廓 ${fmt1(maxX - minX)}×${fmt1(maxY - minY)} · 视觉中心距地 ${fmt1(vcyFromFloor)}`;
      }
    }
    $('exportModal')?.classList.add('open');
  }

  function copyCoordinates(): void {
    const d = cur();
    if (d.frames.length === 0) {
      showToast('暂无可复制的坐标');
      return;
    }
    const sorted = [...d.frames].sort((a, b) => a.y - b.y || a.x - b.x);
    const minX = Math.min(...sorted.map((f) => f.x));
    const maxX = Math.max(...sorted.map((f) => f.x + f.w));
    const minY = Math.min(...sorted.map((f) => f.y));
    const maxY = Math.max(...sorted.map((f) => f.y + f.h));
    const vcyFromFloor = r1(d.wallH - (minY + maxY) / 2);

    const lines = [
      `方案 ${app.activeSlot + 1} · 墙面 ${d.wallW}×${d.wallH} 画框施工定位坐标 (单位: cm)`,
      `外轮廓: ${fmt1(maxX - minX)}×${fmt1(maxY - minY)} | 视觉中心距地: ${fmt1(vcyFromFloor)} | 目标净距: ${fmt1(d.targetGap)}`,
      '编号\t规格\t宽×高\t左距X\t顶距Y\t底距(距地)',
      ...sorted.map((f, idx) => {
        const bottomDist = r1(d.wallH - (f.y + f.h));
        return `#${idx + 1}(${f.id})\t${f.type}框\t${f.w}×${f.h}\t${fmt1(f.x)}\t${fmt1(f.y)}\t${fmt1(bottomDist)}`;
      })
    ];
    const ta = document.createElement('textarea');
    ta.value = lines.join('\n');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast('已复制施工坐标文本');
    } catch {
      showToast('复制失败，请手动复制');
    }
    document.body.removeChild(ta);
  }

  // =====================================================================
  // 9. 交互事件绑定
  // =====================================================================
  const dragState: {
    active: boolean;
    moved: boolean;
    isFullGroup: boolean;
    movingIds: Set<string>;
    origFrames: DragOrigFrame[];
    bounds: DragBounds | null;
    startClientX: number;
    startClientY: number;
  } = {
    active: false,
    moved: false,
    isFullGroup: false,
    movingIds: new Set<string>(),
    origFrames: [],
    bounds: null,
    startClientX: 0,
    startClientY: 0
  };

  const marqueeState: {
    active: boolean;
    startX: number;
    startY: number;
    stageRect: DOMRect | null;
  } = { active: false, startX: 0, startY: 0, stageRect: null };

  const panState = {
    active: false,
    startClientX: 0,
    startClientY: 0,
    startScrollLeft: 0,
    startScrollTop: 0
  };

  let ro: ResizeObserver | undefined;

  function bindEvents(): void {
    $('btnModeBlueprint')?.addEventListener('click', () => switchMode('blueprint'), { signal });
    $('btnModePreview')?.addEventListener('click', () => switchMode('preview'), { signal });

    $('slotSwitcher')?.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest<HTMLButtonElement>('button[data-slot]');
      if (btn) switchSlot(Number(btn.getAttribute('data-slot')));
    }, { signal });

    $('btnUndo')?.addEventListener('click', undo, { signal });
    $('btnRedo')?.addEventListener('click', redo, { signal });
    $('btnExportPng')?.addEventListener('click', exportHighResPng, { signal });
    $('btnExport')?.addEventListener('click', openExportModal, { signal });
    $('btnClear')?.addEventListener('click', () => {
      const d = cur();
      if (d.frames.length === 0) return;
      d.frames = [];
      d.nextSeq = { A: 1, B: 1, C: 1, D: 1, E: 1, F: 1 };
      app.selectedIds.clear();
      app.groupMoveMode = false;
      commitHistory();
      refreshAll();
      showToast('已清空当前方案画布');
    }, { signal });

    const handleWall = (commit: boolean): void => {
      const d = cur();
      const inpW = $<HTMLInputElement>('inpWallW');
      const inpH = $<HTMLInputElement>('inpWallH');
      const w = parseFloat(inpW?.value ?? '');
      const h = parseFloat(inpH?.value ?? '');
      if (!isNaN(w) && w >= 30 && w <= 500) d.wallW = r1(w);
      else if (commit && inpW) {
        d.wallW = r1(Math.max(30, Math.min(500, isNaN(w) ? 80 : w)));
        inpW.value = String(d.wallW);
      }
      if (!isNaN(h) && h >= 50 && h <= 400) d.wallH = r1(h);
      else if (commit && inpH) {
        d.wallH = r1(Math.max(50, Math.min(400, isNaN(h) ? 215 : h)));
        inpH.value = String(d.wallH);
      }
      if (commit) commitHistory();
      refreshAll();
    };
    $('inpWallW')?.addEventListener('input', () => handleWall(false), { signal });
    $('inpWallW')?.addEventListener('change', () => handleWall(true), { signal });
    $('inpWallH')?.addEventListener('input', () => handleWall(false), { signal });
    $('inpWallH')?.addEventListener('change', () => handleWall(true), { signal });

    const handleGap = (commit: boolean): void => {
      const d = cur();
      const inpGap = $<HTMLInputElement>('inpTargetGap');
      const v = parseFloat(inpGap?.value ?? '');
      if (!isNaN(v) && v >= 0.5 && v <= 30) d.targetGap = r1(v);
      else if (commit && inpGap) {
        d.targetGap = r1(Math.max(0.5, Math.min(30, isNaN(v) ? 5.0 : v)));
        inpGap.value = fmt1(d.targetGap);
      }
      const legendGapText = $('legendGapText');
      if (legendGapText) legendGapText.textContent = fmt1(d.targetGap);
      if (commit) commitHistory();
      renderStageLayout();
    };
    $('inpTargetGap')?.addEventListener('input', () => handleGap(false), { signal });
    $('inpTargetGap')?.addEventListener('change', () => handleGap(true), { signal });

    $<HTMLInputElement>('chkSnap')?.addEventListener('change', (e: Event) => {
      const target = e.target as HTMLInputElement;
      app.snapEnabled = target.checked;
    }, { signal });
    $<HTMLInputElement>('chkVisualCenter')?.addEventListener('change', (e: Event) => {
      const target = e.target as HTMLInputElement;
      app.showVisualCenter = target.checked;
      renderStageLayout();
    }, { signal });
    $('btnGroupMove')?.addEventListener('click', () => toggleGroupMove(), { signal });
    $('btnCenterH')?.addEventListener('click', centerAllHorizontally, { signal });

    $('leftEdgeSeg')?.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest<HTMLButtonElement>('button[data-edge]');
      const edge = btn?.getAttribute('data-edge');
      if (!btn || !isEdgeType(edge)) return;
      cur().leftEdge = edge;
      root.querySelectorAll('#leftEdgeSeg button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      saveToStorage();
      renderStageLayout();
    }, { signal });

    $('rightEdgeSeg')?.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest<HTMLButtonElement>('button[data-edge]');
      const edge = btn?.getAttribute('data-edge');
      if (!btn || !isEdgeType(edge)) return;
      cur().rightEdge = edge;
      root.querySelectorAll('#rightEdgeSeg button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      saveToStorage();
      renderStageLayout();
    }, { signal });

    $('lightingSeg')?.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest<HTMLButtonElement>('button[data-light]');
      const light = btn?.getAttribute('data-light');
      if (!btn || !isLightingMode(light)) return;
      cur().lighting = light;
      root.querySelectorAll('#lightingSeg button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      saveToStorage();
      renderStageLayout();
    }, { signal });

    const specList = $('specList');
    specList?.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const addBtn = target?.closest<HTMLElement>('[data-add-spec]');
      if (addBtn) {
        const specId = addBtn.getAttribute('data-add-spec');
        if (specId) addFrameAt(specId);
        return;
      }
      const delBtn = target?.closest<HTMLElement>('[data-del-spec]');
      if (delBtn) {
        const specId = delBtn.getAttribute('data-del-spec');
        if (specId) deleteSpec(specId);
      }
    }, { signal });

    specList?.addEventListener('input', (e: Event) => {
      const target = e.target as HTMLElement | null;
      const inp = target?.closest<HTMLInputElement>('.spec-dim-input');
      if (!inp) return;
      const specId = inp.getAttribute('data-spec-id');
      const field = inp.getAttribute('data-field');
      if (specId && isSpecField(field)) updateSpecDim(specId, field, inp.value, false);
    }, { signal });

    specList?.addEventListener('change', (e: Event) => {
      const target = e.target as HTMLElement | null;
      const inp = target?.closest<HTMLInputElement>('.spec-dim-input');
      if (!inp) return;
      const specId = inp.getAttribute('data-spec-id');
      const field = inp.getAttribute('data-field');
      if (specId && isSpecField(field)) updateSpecDim(specId, field, inp.value, true);
    }, { signal });

    specList?.addEventListener('dragstart', (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      const row = target?.closest<HTMLElement>('[data-drag-spec]');
      if (!row || target?.tagName === 'INPUT' || !e.dataTransfer) return;
      const specId = row.getAttribute('data-drag-spec');
      if (!specId) return;
      e.dataTransfer.setData('text/plain', specId);
      e.dataTransfer.effectAllowed = 'copy';
    }, { signal });

    $('btnAddSpec')?.addEventListener('click', addNewSpec, { signal });

    $('inpSelX')?.addEventListener('input', (e: Event) => {
      const target = e.target as HTMLInputElement;
      const id = [...app.selectedIds][0];
      const sel = cur().frames.find((f) => f.id === id);
      const v = parseFloat(target.value);
      if (sel && !isNaN(v)) {
        sel.x = r1(v);
        renderBlueprintStage();
      }
    }, { signal });
    $('inpSelX')?.addEventListener('change', commitHistory, { signal });

    $('inpSelY')?.addEventListener('input', (e: Event) => {
      const target = e.target as HTMLInputElement;
      const id = [...app.selectedIds][0];
      const sel = cur().frames.find((f) => f.id === id);
      const v = parseFloat(target.value);
      if (sel && !isNaN(v)) {
        sel.y = r1(v);
        renderBlueprintStage();
      }
    }, { signal });
    $('inpSelY')?.addEventListener('change', commitHistory, { signal });

    $('btnRotateSel')?.addEventListener('click', () => {
      const id = [...app.selectedIds][0];
      if (id) rotateFrame(id);
    }, { signal });
    $('btnDeleteSel')?.addEventListener('click', () => deleteSelectedFrames(), { signal });
    $('btnDeleteMulti')?.addEventListener('click', () => deleteSelectedFrames(), { signal });
    $('selMultiSec')?.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest<HTMLButtonElement>('button[data-align]');
      const dir = btn?.getAttribute('data-align') ?? null;
      if (isAlignDir(dir)) alignSelected(dir);
    }, { signal });

    const bpStage = $('blueprintStage');
    const bpWall = $('blueprintWall');
    bpStage?.addEventListener('dragover', (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      bpWall?.classList.add('drag-over');
    }, { signal });
    bpStage?.addEventListener('dragleave', (e: DragEvent) => {
      if (!bpStage.contains(e.relatedTarget as Node | null)) bpWall?.classList.remove('drag-over');
    }, { signal });
    bpStage?.addEventListener('drop', (e: DragEvent) => {
      e.preventDefault();
      bpWall?.classList.remove('drag-over');
      if (!e.dataTransfer || !bpWall) return;
      const specId = e.dataTransfer.getData('text/plain');
      if (!specId || !cur().specs.some((s) => s.id === specId)) return;
      const rect = bpWall.getBoundingClientRect();
      addFrameAt(specId, (e.clientX - rect.left) / app.pxPerCm, (e.clientY - rect.top) / app.pxPerCm);
    }, { signal });

    const bpFramesLayer = $('bpFramesLayer');
    bpFramesLayer?.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0 || app.spacePressed) return;
      const d = cur();
      const target = e.target as HTMLElement | null;

      if (app.groupMoveMode) {
        if (!target?.closest('.bp-group-box') && !target?.closest('.bp-frame')) return;
        if (d.frames.length === 0) return;
        e.stopPropagation();
        const minX = Math.min(...d.frames.map((f) => f.x));
        const maxX = Math.max(...d.frames.map((f) => f.x + f.w));
        const minY = Math.min(...d.frames.map((f) => f.y));
        const maxY = Math.max(...d.frames.map((f) => f.y + f.h));
        dragState.active = true;
        dragState.moved = false;
        dragState.isFullGroup = true;
        dragState.movingIds = new Set(d.frames.map((f) => f.id));
        dragState.origFrames = d.frames.map((f) => ({ id: f.id, x: f.x, y: f.y }));
        dragState.bounds = { minX, minY, bw: maxX - minX, bh: maxY - minY };
        dragState.startClientX = e.clientX;
        dragState.startClientY = e.clientY;
        try { bpFramesLayer.setPointerCapture(e.pointerId); } catch {}
        return;
      }

      const actBtn = target?.closest<HTMLElement>('.bp-action-btn');
      if (actBtn) {
        e.stopPropagation();
        const act = actBtn.getAttribute('data-action');
        const id = actBtn.getAttribute('data-id');
        if (id && act === 'rotate') rotateFrame(id);
        else if (id && act === 'delete') deleteSelectedFrames([id]);
        return;
      }

      const item = target?.closest<HTMLElement>('.bp-frame');
      if (!item) return;
      e.stopPropagation();
      const id = item.getAttribute('data-frame-id');
      if (!id) return;

      if (e.shiftKey) {
        if (app.selectedIds.has(id)) app.selectedIds.delete(id);
        else app.selectedIds.add(id);
        refreshAll();
        return;
      }

      if (!app.selectedIds.has(id)) app.selectedIds = new Set([id]);

      const movingList = d.frames.filter((f) => app.selectedIds.has(f.id));
      const minX = Math.min(...movingList.map((f) => f.x));
      const maxX = Math.max(...movingList.map((f) => f.x + f.w));
      const minY = Math.min(...movingList.map((f) => f.y));
      const maxY = Math.max(...movingList.map((f) => f.y + f.h));

      dragState.active = true;
      dragState.moved = false;
      dragState.isFullGroup = false;
      dragState.movingIds = new Set(app.selectedIds);
      dragState.origFrames = movingList.map((f) => ({ id: f.id, x: f.x, y: f.y }));
      dragState.bounds = { minX, minY, bw: maxX - minX, bh: maxY - minY };
      dragState.startClientX = e.clientX;
      dragState.startClientY = e.clientY;
      try { bpFramesLayer.setPointerCapture(e.pointerId); } catch {}
      refreshAll();
    }, { signal });

    bpFramesLayer?.addEventListener('pointermove', (e: PointerEvent) => {
      if (!dragState.active || !dragState.bounds) return;
      const rawDx = (e.clientX - dragState.startClientX) / app.pxPerCm;
      const rawDy = (e.clientY - dragState.startClientY) / app.pxPerCm;
      if (Math.abs(rawDx) > 0.05 || Math.abs(rawDy) > 0.05) dragState.moved = true;

      const snapped = computeSubsetSnap(dragState.movingIds, dragState.bounds, rawDx, rawDy, dragState.isFullGroup);
      const d = cur();
      dragState.origFrames.forEach((orig) => {
        const target = d.frames.find((f) => f.id === orig.id);
        if (target) {
          target.x = r1(orig.x + snapped.dx);
          target.y = r1(orig.y + snapped.dy);
        }
      });
      app.activeGuides = snapped.guides;
      renderInspector();
      renderBlueprintStage();
    }, { signal });

    const endFrameDrag = (): void => {
      if (!dragState.active) return;
      const didMove = dragState.moved;
      dragState.active = false;
      app.activeGuides = [];
      if (didMove) commitHistory();
      renderBlueprintStage();
    };
    bpFramesLayer?.addEventListener('pointerup', endFrameDrag, { signal });
    bpFramesLayer?.addEventListener('pointercancel', endFrameDrag, { signal });

    const viewport = $('canvasViewport');
    viewport?.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button === 1 || (e.button === 0 && (app.spacePressed || app.mode === 'preview'))) {
        panState.active = true;
        panState.startClientX = e.clientX;
        panState.startClientY = e.clientY;
        panState.startScrollLeft = viewport.scrollLeft;
        panState.startScrollTop = viewport.scrollTop;
        viewport.classList.add('panning');
        try { viewport.setPointerCapture(e.pointerId); } catch {}
        return;
      }

      if (e.button === 0 && app.mode === 'blueprint' && !app.groupMoveMode) {
        const target = e.target as HTMLElement | null;
        if (target?.closest('.bp-frame') || target?.closest('.bp-action-btn') || target?.closest('.bp-group-box')) return;
        const stage = $('blueprintStage');
        if (!stage) return;
        const rect = stage.getBoundingClientRect();
        marqueeState.active = true;
        marqueeState.stageRect = rect;
        marqueeState.startX = e.clientX - rect.left;
        marqueeState.startY = e.clientY - rect.top;
        if (!e.shiftKey) {
          app.selectedIds.clear();
          refreshAll();
        }
        const box = $('marqueeBox');
        if (box) {
          box.style.display = 'block';
          box.style.left = `${marqueeState.startX}px`;
          box.style.top = `${marqueeState.startY}px`;
          box.style.width = '0px';
          box.style.height = '0px';
        }
        try { viewport.setPointerCapture(e.pointerId); } catch {}
      }
    }, { signal });

    viewport?.addEventListener('pointermove', (e: PointerEvent) => {
      if (panState.active) {
        viewport.scrollLeft = panState.startScrollLeft - (e.clientX - panState.startClientX);
        viewport.scrollTop = panState.startScrollTop - (e.clientY - panState.startClientY);
        return;
      }
      if (marqueeState.active && marqueeState.stageRect) {
        const rect = marqueeState.stageRect;
        const curX = e.clientX - rect.left;
        const curY = e.clientY - rect.top;
        const x = Math.min(marqueeState.startX, curX);
        const y = Math.min(marqueeState.startY, curY);
        const w = Math.abs(curX - marqueeState.startX);
        const h = Math.abs(curY - marqueeState.startY);
        const box = $('marqueeBox');
        if (box) {
          box.style.left = `${x}px`;
          box.style.top = `${y}px`;
          box.style.width = `${w}px`;
          box.style.height = `${h}px`;
        }
        const p = app.pxPerCm;
        const d = cur();
        const hit = new Set<string>();
        d.frames.forEach((f) => {
          const fx1 = PAD_L + f.x * p;
          const fy1 = PAD_T + f.y * p;
          const fx2 = fx1 + f.w * p;
          const fy2 = fy1 + f.h * p;
          if (fx1 < x + w && fx2 > x && fy1 < y + h && fy2 > y) hit.add(f.id);
        });
        app.selectedIds = hit;
        renderInspector();
        renderBlueprintStage();
      }
    }, { signal });

    const endViewportPointer = (): void => {
      if (panState.active) {
        panState.active = false;
        viewport?.classList.remove('panning');
      }
      if (marqueeState.active) {
        marqueeState.active = false;
        const box = $('marqueeBox');
        if (box) box.style.display = 'none';
        refreshAll();
      }
    };
    viewport?.addEventListener('pointerup', endViewportPointer, { signal });
    viewport?.addEventListener('pointercancel', endViewportPointer, { signal });

    $('btnZoomOut')?.addEventListener('click', () => setZoom(app.zoom - 0.15), { signal });
    $('btnZoomIn')?.addEventListener('click', () => setZoom(app.zoom + 0.15), { signal });
    $('zoomValText')?.addEventListener('click', resetZoomAndPan, { signal });
    viewport?.addEventListener('wheel', (e: WheelEvent) => {
      e.preventDefault();
      setZoom(app.zoom + (e.deltaY < 0 ? 0.15 : -0.15), e.clientX, e.clientY);
    }, { passive: false, signal });

    $('btnCloseModal')?.addEventListener('click', () => $('exportModal')?.classList.remove('open'), { signal });
    $('btnCloseModal2')?.addEventListener('click', () => $('exportModal')?.classList.remove('open'), { signal });
    $('btnCopyCoords')?.addEventListener('click', copyCoordinates, { signal });
    $('exportModal')?.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.id === 'exportModal') $('exportModal')?.classList.remove('open');
    }, { signal });

    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isEditableEventTarget(e)) {
        e.preventDefault();
        app.spacePressed = true;
        $('canvasViewport')?.classList.add('space-pan');
        return;
      }
      if (app.mode !== 'blueprint') return;
      if (isEditableEventTarget(e)) return;

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (e.key.toLowerCase() === 'g') {
        e.preventDefault();
        toggleGroupMove();
        return;
      }

      const d = cur();
      const step = e.shiftKey ? 1.0 : 0.1;
      const targets = app.groupMoveMode
        ? d.frames
        : d.frames.filter((f) => app.selectedIds.has(f.id));

      if (targets.length === 0) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        targets.forEach((f) => { f.x = r1(f.x - step); });
        commitHistory();
        refreshAll();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        targets.forEach((f) => { f.x = r1(f.x + step); });
        commitHistory();
        refreshAll();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        targets.forEach((f) => { f.y = r1(f.y - step); });
        commitHistory();
        refreshAll();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        targets.forEach((f) => { f.y = r1(f.y + step); });
        commitHistory();
        refreshAll();
      } else if (e.key.toLowerCase() === 'r' && !app.groupMoveMode && targets.length === 1) {
        e.preventDefault();
        rotateFrame(targets[0].id);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !app.groupMoveMode) {
        e.preventDefault();
        deleteSelectedFrames();
      }
    }, { signal });

    window.addEventListener('keyup', (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        app.spacePressed = false;
        $('canvasViewport')?.classList.remove('space-pan');
      }
    }, { signal });

    window.addEventListener('resize', syncShellOffset, { signal });

    if (viewport && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => renderStageLayout());
      ro.observe(viewport);
    }
  }

  // =====================================================================
  // 10. 启动初始化
  // =====================================================================
  syncShellOffset();
  loadFromStorage();
  for (let i = 0; i < 3; i++) initSlotHistory(i);
  root.querySelectorAll('#slotSwitcher button').forEach((b) => {
    b.classList.toggle('active', Number(b.getAttribute('data-slot')) === app.activeSlot);
  });
  syncControlsFromSlot();
  bindEvents();
  updateUndoRedoButtons();
  switchMode('blueprint');
  rafId = requestAnimationFrame(() => renderStageLayout());

  return () => {
    controller.abort();
    ro?.disconnect();
    clearTimeout(toastTimer);
    clearTimeout(autosaveTimer);
    cancelAnimationFrame(rafId);
  };
}
