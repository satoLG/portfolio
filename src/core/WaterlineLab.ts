/**
 * WaterlineLab.ts — the horizon falls apart at eye level. Find out which part.
 *
 * Park the camera within a few centimetres of y=0 and the far horizon stops
 * being a line: strips of sky and of hazed ocean interleave with the near
 * swell's crests, and gaps open between the waves. Four different mechanisms can
 * each produce something that looks like that, and they are impossible to tell
 * apart by staring:
 *
 *   · the EYE IS INSIDE THE SWELL. Amplitude is 0.05, so between roughly
 *     y = -0.06 and +0.06 some crests are above the eye and some troughs below
 *     it. The surface writes no depth (OceanMaterial.ts), so where it folds over
 *     itself in screen space the folds draw in mesh order rather than by
 *     distance — the far fold can land on top of the near one.
 *   · the ABOVE/BELOW-WATER BRANCH is per fragment (cameraPosition.y >
 *     _elevation), so at that height it flips from one wave to the next and
 *     neighbouring pixels of the same swell take opposite code paths.
 *   · the HORIZON HAZE is driven by the grazing angle alone. From sea level
 *     EVERYTHING past a few units is grazing, so the veil meant for the plane's
 *     far edge is painted across most of the ocean instead — in sky colour.
 *   · the UNDERWATER FOG BOX (`volume`) is opaque, writes depth, and its near
 *     wall stands at world z=0, less than two units in front of the camera. It
 *     discards near-horizontal rays and keeps the rest, which puts a hard,
 *     angle-shaped edge right where the artifact lives.
 *
 * So: one panel, every suspect on its own switch, and a slider for each
 * candidate fix — live, no reload, nothing to recompile. Turn one off, look at
 * the horizon, decide. `tint` answers "which mesh is that pixel?" outright.
 *
 * When a combination looks right, `copiar` writes it out as the config block to
 * paste into OceanConfig.ts, which is where these values actually live — this
 * panel only overrides them for the session.
 *
 * ── Opening it ──────────────────────────────────────────────────────────────
 *
 *   DESKTOP:  the O key, or ?agua=1, or __agua.enable().
 *   PHONE:    ?agua=1 — the three-finger tap already belongs to StutterProbe.
 *
 * It stays open across reloads until closed, so a reload-and-look pass does not
 * need re-arming. Off by default and free when off: one boolean per frame.
 */

import type { Object3D } from 'three';
import * as OceanMat from '../materials/OceanMaterial';
import { surface, patchMesh, volume } from '../scene/Ocean';
import * as OceanConfig from '../scene/config/OceanConfig';
import { getCameraY, scrollCameraToY } from './Control';

const STORAGE_KEY = 'portfolio-agua';
/** Camera heights worth jumping straight to — the artifact lives at the middle one. */
const PARK_YS = [0.6, 0.3, 0.05, -0.3] as const;

// ── State ────────────────────────────────────────────────────────────────────

/** Everything the panel can change, in one object so it saves and restores whole. */
interface LabState {
    // Candidate fixes (mirror the OceanConfig block of the same names).
    waveFade: number;
    surfaceFade: number;
    hazeDist: number;
    flatBranch: number;
    // Swell shape, so "less swell" can be compared against "no swell near the line".
    amplitude: number;
    steepness: number;
    range: number;
    // The grazing band the haze uses.
    hazeEnd: number;
    // Suspects, each removable on its own.
    showPlane: boolean;
    showPatch: boolean;
    showVolume: boolean;
    depthWrite: boolean;
    tint: boolean;
}

function defaults(): LabState {
    return {
        waveFade:    OceanConfig.waveWaterlineFade,
        surfaceFade: OceanConfig.surfaceWaterlineFade,
        hazeDist:    OceanConfig.horizonHazeMinDist,
        flatBranch:  OceanConfig.flatWaterlineBranch,
        amplitude:   OceanConfig.surfaceWaveAmplitude,
        steepness:   OceanConfig.surfaceWaveSteepness,
        range:       OceanConfig.surfaceWaveRange,
        hazeEnd:     OceanConfig.horizonFadeEnd,
        showPlane:   true,
        showPatch:   true,
        showVolume:  true,
        depthWrite:  false,
        tint:        false,
    };
}

let _state = defaults();
let _enabled = false;
/** Which meshes this panel is the one holding hidden. */
const _hidden = { plane: false, patch: false, volume: false };

/** Hide `mesh`, or un-hide it only if `wasHidden` says we are the ones who hid it. */
function setHidden(mesh: Object3D, wasHidden: boolean, hide: boolean): boolean {
    if (hide) { mesh.visible = false; return true; }
    if (wasHidden) mesh.visible = true;
    return false;
}

/** Push the whole state into the live uniforms / materials. */
function apply(): void {
    OceanMat.waveWaterlineFadeUniform.value    = _state.waveFade;
    OceanMat.surfaceWaterlineFadeUniform.value = _state.surfaceFade;
    OceanMat.horizonHazeMinDistUniform.value   = _state.hazeDist;
    OceanMat.flatWaterlineBranchUniform.value  = _state.flatBranch;
    OceanMat.surfaceWaveAmplitudeUniform.value = _state.amplitude;
    OceanMat.surfaceWaveSteepnessUniform.value = _state.steepness;
    OceanMat.surfaceWaveRangeUniform.value     = _state.range;
    OceanMat.horizonFadeEndUniform.value       = _state.hazeEnd;
    OceanMat.debugTintUniform.value            = _state.tint ? 1 : 0;

    OceanMat.surface.depthWrite = _state.depthWrite;
    OceanMat.patch.depthWrite   = _state.depthWrite;

    // Scene.ts owns `surface.visible` — it is hidden until the intro finishes and
    // while the cabana is sealed — so a mesh is only ever shown again if THIS
    // panel is what hid it. Otherwise opening the overlay during the intro would
    // hand the scene an ocean it had deliberately switched off.
    _hidden.plane  = setHidden(surface,   _hidden.plane,  !_state.showPlane);
    _hidden.patch  = setHidden(patchMesh, _hidden.patch,  !_state.showPatch);
    _hidden.volume = setHidden(volume,    _hidden.volume, !_state.showVolume);

    save();
}

function save(): void {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(_state)); } catch { /* private mode */ }
}

function load(): boolean {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return false;
        _state = { ...defaults(), ...JSON.parse(raw) as Partial<LabState> };
        return true;
    } catch { return false; }
}

// ── Panel ────────────────────────────────────────────────────────────────────

let _root: HTMLDivElement | null = null;
let _body: HTMLDivElement | null = null;
let _readout: HTMLDivElement | null = null;
let _collapsed = false;
let _shownY = NaN;
const _repaint: (() => void)[] = [];

const BTN_CSS = [
    'pointer-events:auto', 'font:inherit', 'color:#dfe9f5',
    'background:rgba(255,255,255,0.10)', 'border:1px solid rgba(255,255,255,0.20)',
    'border-radius:6px', 'padding:4px 8px', 'touch-action:manipulation', 'cursor:pointer',
].join(';');

function mkButton(label: string, onTap: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = BTN_CSS;
    // pointerdown, not click: the scene's own canvas listeners are aggressive
    // about swallowing taps, and the panel must respond mid-interaction.
    b.addEventListener('pointerdown', (e) => { e.stopPropagation(); onTap(); });
    return b;
}

/** A labelled slider bound to one numeric field of the state. */
function mkSlider(
    label: string, key: keyof LabState, min: number, max: number, step: number, hint: string,
): HTMLDivElement {
    const row = document.createElement('div');
    row.style.cssText = 'margin-top:5px;pointer-events:auto';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;gap:6px;align-items:baseline;font-size:10px';
    const name = document.createElement('span');
    name.textContent = label;
    name.style.cssText = 'flex:1;opacity:0.7';
    name.title = hint;
    const value = document.createElement('span');
    value.style.cssText = 'font-variant-numeric:tabular-nums';

    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min); input.max = String(max); input.step = String(step);
    input.style.cssText = 'width:100%;margin:2px 0 0;accent-color:#4dabf7;pointer-events:auto';

    const paint = () => {
        const v = _state[key] as number;
        input.value = String(v);
        value.textContent = v.toFixed(step < 0.01 ? 4 : step < 1 ? 2 : 0);
    };
    input.addEventListener('input', (e) => {
        e.stopPropagation();
        (_state[key] as number) = parseFloat(input.value);
        paint();
        apply();
    });
    // The scene scrolls the camera on wheel/touchmove anywhere on the page —
    // dragging a slider must not also dive.
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    input.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: true });
    input.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

    _repaint.push(paint);
    paint();

    head.append(name, value);
    row.append(head, input);
    return row;
}

/** An on/off pill bound to one boolean (or 0/1) field of the state. */
function mkToggle(label: string, key: keyof LabState, hint: string): HTMLButtonElement {
    const isNumeric = typeof _state[key] === 'number';
    const read = () => (isNumeric ? (_state[key] as number) > 0 : _state[key] as boolean);
    const b = document.createElement('button');
    b.style.cssText = BTN_CSS + ';font-size:10px';
    b.title = hint;
    const paint = () => {
        const on = read();
        b.innerHTML = `<span style="opacity:0.55">${label}</span> ${on ? 'on' : 'off'}`;
        b.style.background = on ? 'rgba(77,171,247,0.28)' : 'rgba(255,255,255,0.10)';
    };
    b.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        const next = !read();
        (_state[key] as boolean | number) = isNumeric ? (next ? 1 : 0) : next;
        paint();
        apply();
    });
    _repaint.push(paint);
    paint();
    return b;
}

function section(title: string): HTMLDivElement {
    const d = document.createElement('div');
    d.textContent = title;
    d.style.cssText = 'margin-top:9px;padding-top:7px;border-top:1px solid rgba(255,255,255,0.12);'
                    + 'font-size:10px;letter-spacing:1px;opacity:0.5';
    return d;
}

function pillRow(): HTMLDivElement {
    const r = document.createElement('div');
    r.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;margin-top:5px';
    return r;
}

function build(): void {
    if (_root) return;
    _repaint.length = 0;

    const root = document.createElement('div');
    root.id = 'waterline-lab';
    root.style.cssText = [
        'position:fixed',
        // Right-hand side: StutterProbe parks itself on the left, and the two
        // are worth having open at the same time.
        'top:calc(72px + env(safe-area-inset-top,0px))',
        'right:calc(8px + env(safe-area-inset-right,0px))',
        'width:min(280px,80vw)',
        // Deliberately not the full height: on a phone the panel and the
        // horizon have to be on screen at the same time, or every adjustment
        // is made blind. Collapse the panel (tap the title) for a clean look.
        'max-height:min(58vh,calc(100vh - 140px))',
        'overflow-y:auto',
        'z-index:2147483000',
        // The panel owns its own touches — it has to, to scroll its own body on
        // a phone. Input.ts excludes #waterline-lab from the camera scroll for
        // the same reason, so a drag here never also dives the camera.
        'pointer-events:auto',
        'overscroll-behavior:contain',
        '-webkit-overflow-scrolling:touch',
        'font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace',
        'color:#dfe9f5',
        'background:rgba(8,12,18,0.88)',
        '-webkit-backdrop-filter:blur(3px)',
        'backdrop-filter:blur(3px)',
        'border:1px solid rgba(255,255,255,0.16)',
        'border-radius:9px',
        'padding:8px 9px',
        'box-shadow:0 4px 18px rgba(0,0,0,0.45)',
        'user-select:none',
        '-webkit-user-select:none',
    ].join(';');

    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;gap:6px;align-items:center';
    const title = document.createElement('div');
    title.style.cssText = 'flex:1;letter-spacing:1px;opacity:0.65;font-weight:700;'
                        + 'pointer-events:auto;cursor:pointer;padding:2px 0';
    // Tap the title to collapse to the header line alone. This is the only way
    // to get the panel out of the way on a phone — there is no keyboard there,
    // and ✕ (which removes it outright) would need one to bring it back.
    const paintTitle = () => { title.textContent = _collapsed ? 'ÁGUA ▸' : 'ÁGUA ▾'; };
    title.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        _collapsed = !_collapsed;
        try { localStorage.setItem(STORAGE_KEY + '-collapsed', _collapsed ? '1' : '0'); } catch { /* private mode */ }
        paintTitle();
        applyCollapsed();
    });
    paintTitle();
    bar.append(title, mkButton('✕', disable));

    // Camera height is the whole experiment — the artifact only exists in a
    // band a few centimetres wide, and finding it by scrolling is luck.
    const readout = document.createElement('div');
    readout.style.cssText = 'margin-top:4px;font-size:10px;opacity:0.75;font-variant-numeric:tabular-nums';
    _readout = readout;

    const parkRow = pillRow();
    for (const y of PARK_YS) {
        parkRow.appendChild(mkButton(`y ${y.toFixed(2)}`, () => {
            if (!scrollCameraToY(y)) console.warn('[agua] scroll bloqueado (zoom/diálogo/intro ativo)');
        }));
    }

    const fixes = document.createElement('div');
    fixes.append(
        section('CORREÇÕES'),
        mkSlider('achatar onda',  'waveFade',    0, 1.5,  0.01,
            'Faixa de |Y| da câmera em que a ondulação some (0 = nunca).'),
        mkSlider('sumir superfície', 'surfaceFade', 0, 1.5, 0.01,
            'Faixa de |Y| em que a malha da água some por completo (0 = nunca).'),
        mkSlider('névoa a partir de', 'hazeDist',  0, 300,  5,
            'Distância do olho a partir da qual a névoa rasante vale (0 = vale em tudo). '
            + 'A borda do plano fica a 200u+, a ondulação a 18u.'),
    );
    const fixPills = pillRow();
    fixPills.append(mkToggle('ramo plano', 'flatBranch',
        'Decide acima/abaixo d’água no nível do mar em vez de crista a crista.'));
    fixes.appendChild(fixPills);

    const swell = document.createElement('div');
    swell.append(
        section('ONDA'),
        mkSlider('amplitude', 'amplitude', 0, 0.3, 0.005, 'Altura da ondulação perto da câmera.'),
        mkSlider('inclinação', 'steepness', 0, 1,   0.01,  'Peso da onda cruzada — quanto mais, mais dobra.'),
        mkSlider('alcance',   'range',     4, 40,  1,     'Raio em que a ondulação vira água plana.'),
        mkSlider('névoa ângulo', 'hazeEnd', 0, 0.2, 0.002, 'horizonFadeEnd: largura da faixa rasante da névoa.'),
    );

    const diag = document.createElement('div');
    diag.appendChild(section('DIAGNÓSTICO'));
    const diagPills = pillRow();
    diagPills.append(
        mkToggle('plano',  'showPlane',  'A malha 400×400 plana, fora do raio da ondulação.'),
        mkToggle('patch',  'showPatch',  'A malha densa que segue a câmera e carrega a ondulação.'),
        mkToggle('volume', 'showVolume', 'A caixa opaca de névoa submersa — a parede dela fica a ~1.8u da câmera.'),
        mkToggle('depth',  'depthWrite', 'Escreve profundidade na água: resolve dobra sobre dobra, pode ocultar peixe/bolha.'),
        mkToggle('tint',   'tint',       'Pinta patch de magenta e plano de ciano.'),
    );
    diag.appendChild(diagPills);

    const foot = pillRow();
    foot.style.marginTop = '9px';
    foot.append(
        mkButton('copiar', copyConfig),
        mkButton('padrão', () => { _state = defaults(); apply(); for (const p of _repaint) p(); }),
    );

    const body = document.createElement('div');
    body.append(readout, parkRow, fixes, swell, diag, foot);
    _body = body;

    root.append(bar, body);
    document.body.appendChild(root);
    _root = root;
    applyCollapsed();
}

/** Collapsed shows the header line only, so the panel can be parked out of the
 *  way with one tap and brought back with another. */
function applyCollapsed(): void {
    if (_body) _body.hidden = _collapsed;
    if (_root) _root.style.width = _collapsed ? 'auto' : 'min(280px,80vw)';
}

/** The config block for OceanConfig.ts, with whatever is on screen right now. */
function copyConfig(): void {
    const s = _state;
    const text =
`export const waveWaterlineFade    = ${s.waveFade.toFixed(4)};  // camera |Y| band where the swell tapers to flat water
export const surfaceWaterlineFade = ${s.surfaceFade.toFixed(4)};  // camera |Y| band where the surface mesh dissolves entirely
export const horizonHazeMinDist   = ${s.hazeDist.toFixed(4)};  // eye distance (world units) before the grazing haze may apply
export const flatWaterlineBranch  = ${s.flatBranch};       // 1 = decide above/below water at sea level, not per crest

// and, if these moved too:
export const surfaceWaveAmplitude   = ${s.amplitude.toFixed(4)};
export const surfaceWaveSteepness   = ${s.steepness.toFixed(4)};
export const surfaceWaveRange       = ${s.range.toFixed(4)};
export const horizonFadeEnd    = ${s.hazeEnd.toFixed(4)};`;

    navigator.clipboard?.writeText(text).catch(() => { /* fall through to the log */ });
    console.log('%c[agua] cole em src/scene/config/OceanConfig.ts:', 'font-weight:bold');
    console.log(text);
}

// ── Public ───────────────────────────────────────────────────────────────────

export function enable(): void {
    if (_enabled) return;
    _enabled = true;
    build();
    apply();
}

export function disable(): void {
    _enabled = false;
    // Leave the scene exactly as the config says, so closing the panel is never
    // itself a change to look at.
    _state = defaults();
    apply();
    _root?.remove();
    _root = null;
    _readout = null;
    _repaint.length = 0;
}

export function toggle(): void { _enabled ? disable() : enable(); }

export function Start(): void {
    (window as unknown as { __agua: unknown }).__agua = { enable, disable, toggle };

    document.addEventListener('keydown', (e: KeyboardEvent) => {
        // Never steal a keystroke meant for a text field (the post-it wall).
        const el = document.activeElement;
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable)) return;
        if (e.key === 'o' || e.key === 'O') toggle();
    });

    load();
    try { _collapsed = localStorage.getItem(STORAGE_KEY + '-collapsed') === '1'; } catch { /* private mode */ }

    // ON BY DEFAULT, on every URL. This is a tuning session, not a feature: the
    // artifact only exists on a real device at a camera height a few
    // centimetres wide, so the panel has to be there the moment the page opens
    // on a phone — where there is no keyboard to press O with and no address
    // bar anyone wants to type ?agua=1 into. Tap the title to collapse it.
    //
    // It must NOT reach visitors. Delete this call (and the module) once the
    // waterline values are settled — see the OceanConfig block it writes.
    enable();
}

export function Update(): void {
    if (!_enabled) return;

    // Scene.ts and the intro can both re-show a mesh this panel is holding
    // hidden, so the hide flags are re-asserted rather than set once.
    if (_hidden.plane)  surface.visible   = false;
    if (_hidden.patch)  patchMesh.visible = false;
    if (_hidden.volume) volume.visible    = false;

    if (_readout) {
        const y = getCameraY();
        if (Math.abs(y - _shownY) > 0.0005) {
            _shownY = y;
            const band = Math.abs(y - OceanConfig.waterlineY) < OceanConfig.surfaceWaveAmplitude * 1.5;
            _readout.innerHTML = `câmera y <b>${y.toFixed(3)}</b>`
                + (band ? ' <span style="color:#ffa94d">· dentro da onda</span>' : '');
        }
    }
}
