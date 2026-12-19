/* Ground constraint through CVAT's regular canvas draw/edit events; no API writes. */
(() => {
    'use strict';
    if (window.CVATAutoFloor) return;
    const math = window.CVATGroundMath;
    const state = { enabled: false, showGuide: true, upAxis: 'auto', metersPerUnit: 1, radius: 6, maxCorrection: 2, message: 'Chọn box, hướng lên và đơn vị rồi xem trước mặt đất.' };
    let tracked = null, destroyed = false, preview = false, cache = null, model = null;
    let lastSelection = null;
    let contextKey=location.pathname;
    const guides = [];
    const listeners = new Set();
    const notify = (message) => { state.message = message; listeners.forEach((fn) => {try{fn();}catch(_){/* subscriber isolation */}}); };
    function upAxis() {
        if(state.upAxis!=='auto')return state.upAxis;
        const config=window.CVATCameraIndicator?.getConfiguration?.();
        const directions=config?.systems?.[config.sourceSystem]?.directions;
        const index=directions?.findIndex(d=>d==='out' || d==='in');
        return index>=0?`${directions[index]==='out'?'+':'-'}${'xyz'[index]}`:null;
    }
    const canvas = () => [...document.querySelectorAll('.cvat-canvas3d-perspective canvas')].find((view) => typeof view.getDrawnObjects === 'function');
    function selected() {
        const sidebar = document.querySelector('.cvat-objects-sidebar-state-active-item[id^="cvat-objects-sidebar-state-item-"]');
        const id = sidebar ? Number(sidebar.id.match(/(\d+)$/)?.[1]) : window.CVATCameraIndicator?.getState().clientID ?? lastSelection;
        return canvas()?.getDrawnObjects().find((object) => (object.state?.clientID ?? object.data?.clientID) === id)?.state || null;
    }
    const editable = (object) => object && object.shapeType === 'cuboid' && !object.lock && !object.hidden && !object.outside;
    function cloud() {
        let best = null;
        canvas()?.scene?.traverse((object) => {
            const position = object.geometry?.attributes?.position;
            if (object.isPoints && !object.userData?.cvatAutoFloor && position?.count > (best?.geometry.attributes.position.count || 0)) best = object;
        });
        return best;
    }
    function clearGuides() {
        for (const guide of guides) {
            guide.parent?.remove(guide);
            guide.geometry.dispose();
            guide.material.dispose();
        }
        guides.length = 0;
    }
    function drawGuide(source) {
        clearGuides();
        if (!model?.ok || !state.showGuide) return;
        let template = null;
        canvas()?.scene.traverse((object) => { if (!template && object.isLineSegments && !object.userData?.cvatAutoFloor) template = object; });
        if (!template?.clone) return;
        const attribute = source.geometry.attributes.position;
        const basis=math.frame(upAxis(),state.metersPerUnit);
        const lines=math.gridLines(model),vertices=[];
        for(let i=0;i<lines.length;i+=3)vertices.push(...basis.fromFloor(lines.slice(i,i+3)));
        const scenes = new Set([...document.querySelectorAll('canvas')].map((view) => view.scene).filter((scene) => scene?.isScene));
        for (const scene of scenes) {
            const guide = template.clone(false);
            guide.name = 'cvat-auto-floor-guide';
            guide.userData = { cvatAutoFloor: true };
            guide.geometry = new source.geometry.constructor();
            guide.geometry.setAttribute('position', new attribute.constructor(new Float32Array(vertices), 3));
            guide.material = (Array.isArray(template.material) ? template.material[0] : template.material).clone();
            Object.assign(guide.material, { vertexColors: false, transparent: true, opacity: .8, depthTest: false, depthWrite: false, visible: true });
            guide.material.color.set('#6dffc1');
            // Vertices are already in annotation/world coordinates.
            guide.position.set?.(0,0,0); guide.rotation.set?.(0,0,0); guide.scale.set?.(1,1,1);
            guide.visible = true; guide.frustumCulled = false; guide.renderOrder = 999;
            guide.matrixAutoUpdate=true;guide.updateMatrix?.();
            // A display-only guide must never intercept CVAT cuboid picking.
            guide.raycast = () => {};
            scene.add(guide); guides.push(guide);
        }
    }
    function estimateFor(points, force = false) {
        const axis=upAxis();
        if(!axis) { model=null;cache=null;clearGuides();return {ok:false,reason:'Chọn trục hướng lên hoặc khai báo hệ trục box trong Box → ảnh 2D.'}; }
        const basis=math.frame(axis,state.metersPerUnit);
        const source = cloud(), attribute = source?.geometry.attributes.position;
        if (!attribute || !points?.slice(0, 2).every(Number.isFinite)) {
            model = null; clearGuides();
            return { ok: false, reason: 'Point cloud or cuboid coordinates are unavailable.' };
        }
        source.updateWorldMatrix?.(true,false);
        const key = JSON.stringify([points.slice(0,9), axis, state.metersPerUnit, state.radius, attribute.version, source.matrixWorld?.elements, canvas()?.getAttribute('data-frame-number')]);
        if (!force && cache?.attribute === attribute && cache.key === key) return model;
        const region = [];
        const center=basis.toFloor(points),matrix=source.matrixWorld?.elements;
        for (let i = 0; i < attribute.count; i++) {
            let p=[attribute.getX(i),attribute.getY(i),attribute.getZ(i)];
            if(matrix)p=[0,1,2].map(row=>matrix[row]*p[0]+matrix[row+4]*p[1]+matrix[row+8]*p[2]+matrix[row+12]);
            p=basis.toFloor(p);
            if((p[0]-center[0])**2+(p[1]-center[1])**2<=state.radius**2)region.push(p);
        }
        const vertices=math.corners(points).map(basis.toFloor);
        const excluded=[0,1].map(axis=>[Math.min(...vertices.map(v=>v[axis])),Math.max(...vertices.map(v=>v[axis]))]);
        model = math.estimate(region, center, state.radius, excluded);
        cache = { attribute, key };
        drawGuide(source);
        return model;
    }
    function summary(result) {
        return result.ok ? `Floor: ${result.support}/${result.cells} cells, fit error ${(result.residual * 100).toFixed(1)} cm.` : result.reason;
    }
    function previewSelected() {
        const object = selected();
        if (!object) { notify('Select a cuboid to preview its local floor.'); return; }
        preview = true;
        notify(summary(estimateFor(object.points, true)));
    }
    function snapSelected() {
        if(contextKey!==location.pathname) {refresh();notify('Job đã đổi; kiểm tra lại trục hướng lên và đơn vị trước khi đặt box.');return;}
        if (window.CVATYawSync?.getState().busy) { notify('Wait for yaw sync to finish.'); return; }
        const object = selected();
        if (!editable(object)) { notify('Select a visible, unlocked cuboid first.'); return; }
        preview = true;
        const floor = estimateFor(object.points, true);
        const result = math.snapOriented(object.points, floor, upAxis(), state.metersPerUnit, state.maxCorrection);
        if (!result.ok) { notify(result.reason); return; }
        if (Math.abs(result.delta) < .001) { notify('Cuboid already rests on the estimated floor.'); return; }
        const view = canvas();
        if (typeof view.updatePosition === 'function') view.updatePosition(object, result.points);
        else view.dispatchEvent(new CustomEvent('canvas.edited', { cancelable: true, detail: { state: object, points: result.points } }));
        notify(`Moved cuboid ${result.delta.toFixed(3)} m vertically. Use CVAT Undo or Save as usual.`);
    }
    function constrain(event) {
        if(contextKey!==location.pathname) {refresh();return;}
        if (!state.enabled || destroyed || window.CVATYawSync?.getState().busy) return;
        const object = event.detail?.state;
        if (!editable(object)) return;
        const points = event.type === 'canvas.edited' ? event.detail.points : object.points;
        const result = math.snapOriented(points, estimateFor(points), upAxis(), state.metersPerUnit, state.maxCorrection);
        if (!result.ok) { notify(`Auto floor skipped: ${result.reason}`); return; }
        // Capture runs before CVAT's edit/draw listener; only z changes in this action.
        if (event.type === 'canvas.edited') event.detail.points = result.points;
        else object.points = result.points;
        notify(`Auto floor: ${result.delta.toFixed(3)} m vertical correction. Save in CVAT as usual.`);
    }
    function onSetup() {
        cache = null; model = null; clearGuides();
        // Never write during frame changes, playback, selection, or periodic refresh.
    }
    function onSelected(event) { lastSelection = event.detail?.clientID ?? null; cache = null; }
    function bind() {
        const view = canvas();
        if (view === tracked) return;
        if (tracked) {
            tracked.removeEventListener('canvas.edited', constrain, true);
            tracked.removeEventListener('canvas.drawn', constrain, true);
            tracked.removeEventListener('canvas.setup', onSetup);
            tracked.removeEventListener('canvas.selected', onSelected);
        }
        tracked = view; onSetup();
        if (tracked) {
            tracked.addEventListener('canvas.edited', constrain, true);
            tracked.addEventListener('canvas.drawn', constrain, true);
            tracked.addEventListener('canvas.setup', onSetup);
            tracked.addEventListener('canvas.selected', onSelected);
        }
    }
    function refresh() {
        if (destroyed) return;
        if(contextKey!==location.pathname) {
            contextKey=location.pathname;state.enabled=false;state.upAxis='auto';state.metersPerUnit=1;preview=false;lastSelection=null;onSetup();
            notify('Đã đổi job/trang; tự bám đất được tắt. Kiểm tra lại trục và đơn vị.');
        }
        bind();
        const object = selected();
        if ((preview || state.enabled) && object) {
            const result = estimateFor(object.points);
            if (cache?.announced !== model) { cache && (cache.announced = model); notify(summary(result)); }
        } else if (!object) { model = null; cache = null; clearGuides(); }
    }
    window.CVATAutoFloor = Object.freeze({
        version: '2.3.0', previewSelected, snapSelected, refresh,
        getState: () => ({ ...state, resolvedUpAxis:upAxis(), hasFloor: Boolean(model?.ok) }),
        configure(patch) {
            if(patch.upAxis!=null && patch.upAxis!=='auto' && !/^[+-][xyz]$/.test(patch.upAxis))throw Error('Trục hướng lên không hợp lệ.');
            if(patch.metersPerUnit!=null && (!Number.isFinite(patch.metersPerUnit) || patch.metersPerUnit<=0))throw Error('Đơn vị phải lớn hơn 0.');
            if(patch.upAxis!=null)state.upAxis=patch.upAxis;
            if(patch.metersPerUnit!=null)state.metersPerUnit=patch.metersPerUnit;
            if (typeof patch.enabled === 'boolean') state.enabled = patch.enabled;
            if (typeof patch.showGuide === 'boolean') state.showGuide = patch.showGuide;
            if (Number.isFinite(patch.radius)) state.radius = Math.max(2, Math.min(20, patch.radius));
            if (Number.isFinite(patch.maxCorrection)) state.maxCorrection = Math.max(.05, Math.min(10, patch.maxCorrection));
            cache = null; refresh();
            notify(state.enabled ? 'Auto floor on for completed cuboid draw/move/resize actions.' : 'Auto floor off. Preview and Snap selected remain available.');
        },
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        destroy() { destroyed = true; clearInterval(timer); state.enabled = false; const old = tracked; tracked = null;
            if (old) { old.removeEventListener('canvas.edited', constrain, true); old.removeEventListener('canvas.drawn', constrain, true); old.removeEventListener('canvas.setup', onSetup); old.removeEventListener('canvas.selected', onSelected); }
            clearGuides(); listeners.clear(); delete window.CVATAutoFloor;
        },
    });
    const timer = setInterval(refresh, 600);
    bind();
})();
