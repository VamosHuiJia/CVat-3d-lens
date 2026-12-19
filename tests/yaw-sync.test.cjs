// Synthetic test for yaw-sync.js: node tests/yaw-sync.test.cjs
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const pts = (x, yaw) => [x, 0, 0, 0, 0, yaw, 1, 2, 3, 0, 0, 0, 0, 0, 0, 0];
let server = {
    version: 7, tags: [], shapes: [],
    tracks: [{ id: 41, label_id: 1, frame: 0, group: 0, source: 'manual', attributes: [], elements: [], shapes: [
        { id: 1, type: 'cuboid', frame: 0, outside: false, occluded: false, points: pts(1, 0.5), attributes: [] },
        { id: 2, type: 'cuboid', frame: 5, outside: false, occluded: false, points: pts(2, 0.2), attributes: [] },
        { id: 3, type: 'cuboid', frame: 9, outside: true, occluded: false, points: pts(3, 1.5), attributes: [] },
    ] }],
};
const requests = [];
let reloads = 0;
const storage = new Map();
let quotaFailure=false,changeFrameOnRead=false;
const alerts=[];
const uiState = { clientID: 12, serverID: 41, objectType: 'track', frame: 5, points: pts(2, 0.2) };
const canvas = { getDrawnObjects: () => [{ data: { clientID: 12 }, state: uiState }] };
const sidebar = { id: 'cvat-objects-sidebar-state-item-12' };
const sandbox = {
    console, setTimeout: (fn) => { fn(); return 0; }, URLSearchParams, Event: class { constructor() { this.defaultPrevented = false; } },
    location: { pathname: '/tasks/53/jobs/53', reload: () => { reloads += 1; } },
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => {if(quotaFailure)throw Error('Quota exceeded');storage.set(k,String(v));}, removeItem: (k) => storage.delete(k) },
    document: {
        cookie: 'csrftoken=abc',
        createEvent: () => ({ initEvent() {}, returnValue: '', defaultPrevented: false }),
        querySelector: (sel) => (sel.includes('sidebar') ? sidebar : null),
        querySelectorAll: () => [canvas],
    },
    fetch: async (url, options) => {
        requests.push({ url, ...options });
        assert.strictEqual(options.headers['X-CSRFTOKEN'], 'abc');
        if (options.method === 'GET') {if(changeFrameOnRead)uiState.frame++;return { ok: true, json: async () => JSON.parse(JSON.stringify(server)) };}
        const body = JSON.parse(options.body);
        assert(url.includes('action=update'));
        assert.strictEqual(body.version, 7);
        server = { ...server, tracks: body.tracks };
        return { ok: true, json: async () => ({ ...server }) };
    },
    confirm: () => true,
    alert: (message) => { alerts.push(message); },
};
sandbox.window = sandbox;
sandbox.window.dispatchEvent = () => true;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'yaw-sync.js'), 'utf8'), sandbox);

(async () => {
    const api = sandbox.CVATYawSync;
    assert.match(api.getState().selection, /#12 at frame 5/);
    await api.syncSelected();
    const [shape0, shape5, shape9] = server.tracks[0].shapes;
    assert.strictEqual(shape0.points[5], 0.2, 'visible keyframe takes current-frame yaw');
    assert.deepStrictEqual(shape0.points.filter((_, i) => i !== 5), pts(1, 0).filter((_, i) => i !== 5), 'only yaw changes');
    assert.strictEqual(shape5.points[5], 0.2);
    assert.strictEqual(shape9.points[5], 1.5, 'outside keyframe untouched');
    assert.strictEqual(reloads, 1);
    assert(api.getState().canUndo);

    uiState.objectType = 'shape';
    assert.match(api.getState().selection, /single shape/);
    uiState.objectType = 'track';

    await api.undoLast();
    assert.strictEqual(server.tracks[0].shapes[0].points[5], 0.5, 'undo restores previous yaw');
    assert.strictEqual(reloads, 2);
    assert(!api.getState().canUndo);
    assert.strictEqual(requests.filter((r) => r.method === 'PATCH').length, 2);
    assert.strictEqual(alerts.length,0);
    uiState.lock=true;const beforeLock=requests.length;await api.syncSelected();
    assert.strictEqual(requests.length,beforeLock,'locked tracks never call annotation API');delete uiState.lock;
    quotaFailure=true;await api.syncSelected();quotaFailure=false;
    assert.strictEqual(requests.filter(r=>r.method==='PATCH').length,2,'cannot store recovery record => no server write');
    assert.match(alerts.at(-1),/Quota/);
    changeFrameOnRead=true;await api.syncSelected();changeFrameOnRead=false;
    assert.strictEqual(requests.filter(r=>r.method==='PATCH').length,2,'changing frame during read cancels write');
    assert.match(alerts.at(-1),/changed/);
    console.log('yaw-sync: all checks passed');
})().catch((error) => { console.error(error); process.exit(1); });
