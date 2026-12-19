/* CVAT 2.84 track yaw sync. Writes annotations: only rotation z (points[5]) of one track's visible keyframes. */
(() => {
    'use strict';
    if (window.CVATYawSync) return;

    const VERSION = '2.3.0';
    const UNDO_KEY = 'cvat-yaw-sync-undo-v1';
    const YAW = 5; // CVAT cuboid points: [x, y, z, rx, ry, rz, sx, sy, sz, ...]
    const EPS = 1e-9;
    const state = { busy: false, message: '' };
    let destroyed=false;
    const listeners = new Set();
    const notify = (message) => { state.message = message; listeners.forEach((fn) => { try { fn(); } catch (_) { /* ignore */ } }); };
    const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const deg = (rad) => (rad * 180 / Math.PI).toFixed(2);

    function jobID() {
        const match = location.pathname.match(/\/jobs\/(\d+)/);
        return match ? Number(match[1]) : null;
    }
    function perspectiveCanvas() {
        return [...document.querySelectorAll('.cvat-canvas3d-perspective canvas')]
            .find((canvas) => typeof canvas.getDrawnObjects === 'function') || null;
    }
    function selectedClientID() {
        const active = document.querySelector('.cvat-objects-sidebar-state-active-item[id^="cvat-objects-sidebar-state-item-"]');
        const fromSidebar = active ? Number(active.id.match(/(\d+)$/)?.[1]) : NaN;
        if (Number.isInteger(fromSidebar)) return fromSidebar;
        const fromMarkers = window.CVATCameraIndicator?.getState()?.clientID;
        return Number.isInteger(fromMarkers) ? fromMarkers : null;
    }
    function stateByClient(clientID) {
        const canvas = perspectiveCanvas();
        if (clientID === null || !canvas) return null;
        return canvas.getDrawnObjects()
            .find((object) => (object.state?.clientID ?? object.data?.clientID) === clientID)?.state || null;
    }
    const selectedState = () => stateByClient(selectedClientID());

    // CVAT's own beforeunload handler reports unsaved job changes through returnValue.
    function hasUnsavedChanges() {
        let event;
        try { event = document.createEvent('BeforeUnloadEvent'); event.initEvent('beforeunload', false, true); }
        catch (_) { event = new Event('beforeunload', { cancelable: true }); }
        window.dispatchEvent(event);
        return Boolean(event.defaultPrevented || (typeof event.returnValue === 'string' && event.returnValue));
    }
    async function saveJob() {
        if (!hasUnsavedChanges()) return;
        const button = document.querySelector('.cvat-annotation-header-save-button');
        if (!button) throw new Error('CVAT Save button not found; save manually (Ctrl+S) and retry.');
        notify('Saving job…');
        button.click();
        const started = Date.now();
        while (Date.now() - started < 120000) {
            await delay(250);
            if(destroyed)throw Error('Tool was disabled.');
            const saving = document.querySelector('.cvat-annotation-header-save-button')
                ?.classList.contains('cvat-annotation-disabled-header-button');
            if (!saving && !hasUnsavedChanges()) return;
        }
        throw new Error('Job still has unsaved changes; nothing was synced.');
    }

    function csrfToken() {
        return document.cookie.split('; ').find((item) => item.startsWith('csrftoken='))?.slice(10) || '';
    }
    async function api(method, job, body) {
        const params = new URLSearchParams({ org: localStorage.getItem('currentOrganization') || '' });
        if (method === 'PATCH') params.set('action', 'update');
        const response = await fetch(`/api/jobs/${job}/annotations?${params}`, {
            method,
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-CSRFTOKEN': decodeURIComponent(csrfToken()) },
            body: body ? JSON.stringify(body) : undefined,
        });
        if (!response.ok) throw new Error(`${method} annotations HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
        return response.json();
    }
    async function patchTrack(job, annotations, track) {
        const result = await api('PATCH', job, { version: annotations.version, tags: [], shapes: [], tracks: [track] });
        const saved = result.tracks?.find((item) => item.id === track.id);
        if (!saved) throw new Error('Server response does not contain the updated track.');
        return saved;
    }
    const visible = (shape) => !shape.outside;

    async function run(task) {
        if (state.busy) return;
        state.busy = true;
        try { await task(); }
        catch (error) { notify(`Yaw sync failed: ${error.message}`); window.alert(state.message); }
        finally { state.busy = false; notify(state.message); }
    }

    function syncSelected() {
        return run(async () => {
            const job = jobID();
            const object = selectedState();
            if (!job) throw new Error('Open a CVAT job first.');
            if (!object) throw new Error('Select a cuboid in the 3D view or object list first.');
            if (object.objectType !== 'track') throw new Error(`#${object.clientID} is a single shape, not a track.`);
            if(object.lock || object.hidden || object.outside)throw Error('Select a visible, unlocked track cuboid.');
            const yaw = object.points?.[YAW];
            if (!Number.isFinite(yaw)) throw new Error(`#${object.clientID} has no 3D rotation.`);
            const { clientID, frame } = object;
            if (!window.confirm(`Sync yaw for track #${clientID}?\n\nYaw ${yaw.toFixed(6)} rad (${deg(yaw)}°), taken from frame ${frame}, ` +
                'will be written to every visible keyframe of this track. Position, size, outside and attributes are kept.\n\n' +
                'The job is saved first, and the page reloads afterwards.')) { notify('Yaw sync cancelled.'); return; }

            await saveJob();
            let serverID = stateByClient(clientID)?.serverID;
            // A new track gets its server ID once CVAT redraws after saving.
            for (let i = 0; i < 20 && !Number.isInteger(serverID); i += 1) {
                await delay(250);
                serverID = stateByClient(clientID)?.serverID;
            }
            if (!Number.isInteger(serverID)) throw new Error('Track has no server ID after saving.');
            notify('Reading track from server…');
            const annotations = await api('GET', job);
            const current=selectedState();
            if(jobID()!==job || current?.clientID!==clientID || current?.frame!==frame || current?.lock || current?.hidden || current?.outside || current?.points?.[YAW]!==yaw || hasUnsavedChanges())throw Error('Job, selection or edits changed. Nothing was synced; retry.');
            const track = annotations.tracks.find((item) => item.id === serverID);
            if (!track) throw new Error(`Track ${serverID} not found in job ${job}.`);
            if(track.shapes.some(shape=>shape.type!=='cuboid' || !Array.isArray(shape.points) || shape.points.length<9 || !shape.points.slice(0,9).every(Number.isFinite)))throw Error('Track contains invalid or non-cuboid keyframes.');
            const changed = track.shapes.filter((shape) => visible(shape) && Math.abs(shape.points[YAW] - yaw) > EPS);
            if (!changed.length) { notify(`Track #${clientID}: all visible keyframes already use ${deg(yaw)}°.`); return; }
            const undo = { job, serverID, clientID, yaw, at: new Date().toISOString(),
                before: changed.map((shape) => ({ frame: shape.frame, yaw: shape.points[YAW] })) };
            const updated = { ...track, shapes: track.shapes.map((shape) => (visible(shape) ?
                { ...shape, points: shape.points.map((value, index) => (index === YAW ? yaw : value)) } : shape)) };

            notify(`Writing yaw to ${changed.length} keyframe(s)…`);
            // Refuse the server write if the recovery record cannot be kept locally.
            localStorage.setItem(UNDO_KEY, JSON.stringify(undo));
            const saved = await patchTrack(job, annotations, updated);
            const wrong = saved.shapes.filter((shape) => visible(shape) && Math.abs(shape.points[YAW] - yaw) > EPS);
            if (wrong.length) throw new Error(`Server kept a different yaw on ${wrong.length} keyframe(s); reload and inspect.`);
            notify(`Track #${clientID}: ${changed.length} keyframe(s) set to ${deg(yaw)}°. Reloading…`);
            setTimeout(() => {if(!destroyed && jobID()===job)location.reload();}, 600);
        });
    }
    function lastUndo() {
        try {
            const undo = JSON.parse(localStorage.getItem(UNDO_KEY));
            return undo && undo.job === jobID() && Array.isArray(undo.before) ? undo : null;
        } catch (_) { return null; }
    }
    function undoLast() {
        return run(async () => {
            const undo = lastUndo();
            if (!undo) throw new Error('No yaw sync to undo in this job.');
            if (!window.confirm(`Undo the yaw sync of track #${undo.clientID} (${undo.at})?\n\n` +
                `${undo.before.length} keyframe(s) return to their previous yaw, unless they were edited since. ` +
                'The job is saved first, and the page reloads afterwards.')) { notify('Undo cancelled.'); return; }
            await saveJob();
            const annotations = await api('GET', undo.job);
            if(jobID()!==undo.job || hasUnsavedChanges())throw Error('Job or edits changed; undo cancelled.');
            const track = annotations.tracks.find((item) => item.id === undo.serverID);
            if (!track) throw new Error(`Track ${undo.serverID} no longer exists.`);
            const previous = new Map(undo.before.map((item) => [item.frame, item.yaw]));
            let restored = 0;
            const updated = { ...track, shapes: track.shapes.map((shape) => {
                if (!previous.has(shape.frame) || Math.abs(shape.points[YAW] - undo.yaw) > EPS) return shape;
                restored += 1;
                return { ...shape, points: shape.points.map((value, index) => (index === YAW ? previous.get(shape.frame) : value)) };
            }) };
            if (restored) await patchTrack(undo.job, annotations, updated);
            localStorage.removeItem(UNDO_KEY);
            notify(`Undo: ${restored}/${undo.before.length} keyframe(s) restored. Reloading…`);
            setTimeout(() => {if(!destroyed && jobID()===undo.job)location.reload();}, 600);
        });
    }

    function describe() {
        const object = selectedState();
        if (!object) return 'Select a track cuboid to sync its yaw.';
        if (object.objectType !== 'track') return `#${object.clientID} is a single shape; yaw sync needs a track.`;
        const yaw = object.points?.[YAW];
        return Number.isFinite(yaw) ? `#${object.clientID} at frame ${object.frame}: yaw ${deg(yaw)}°.` : `#${object.clientID} has no rotation.`;
    }

    window.CVATYawSync = Object.freeze({
        version: VERSION,
        syncSelected,
        undoLast,
        getState: () => ({ busy: state.busy, message: state.message, canUndo: Boolean(lastUndo()), selection: describe() }),
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        destroy() { if(state.busy)throw Error('Wait for yaw sync to finish.');destroyed=true;listeners.clear(); delete window.CVATYawSync; },
    });
})();
