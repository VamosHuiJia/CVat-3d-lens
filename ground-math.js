/* Local lower-envelope ground estimation. No CVAT or browser dependencies. */
((root) => {
    'use strict';
    const quantile = (values, fraction) => {
        const sorted = [...values].sort((a, b) => a - b);
        return sorted[Math.floor((sorted.length - 1) * fraction)];
    };
    function plane3(p, q, r) {
        const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2];
        const vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
        const nz = ux * vy - uy * vx;
        if (Math.abs(nz) < 1e-6) return null;
        const a = (uz * vy - uy * vz) / nz;
        const b = (ux * vz - uz * vx) / nz;
        return [a, b, p[2] - a * p[0] - b * p[1]];
    }
    const height = (plane, x, y) => plane[0] * x + plane[1] * y + plane[2];
    function leastSquares(points) {
        const mean = [0, 1, 2].map((axis) => points.reduce((sum, p) => sum + p[axis], 0) / points.length);
        let xx = 0, xy = 0, yy = 0, xz = 0, yz = 0;
        for (const p of points) {
            const x = p[0] - mean[0], y = p[1] - mean[1], z = p[2] - mean[2];
            xx += x * x; xy += x * y; yy += y * y; xz += x * z; yz += y * z;
        }
        const determinant = xx * yy - xy * xy;
        if (determinant < 1e-6) return null;
        const a = (xz * yy - yz * xy) / determinant;
        const b = (yz * xx - xz * xy) / determinant;
        return [a, b, mean[2] - a * mean[0] - b * mean[1]];
    }
    function lowerProfile(points, axis, cell) {
        const bins = new Map();
        for (const p of points) {
            const key = Math.floor(p[axis] / cell);
            if (!bins.has(key) || p[2] < bins.get(key)[2]) bins.set(key, p);
        }
        return [...bins.values()].sort((a, b) => a[axis] - b[axis]);
    }
    function estimate(points, center, radius = 6, excludedBounds = null) {
        if (!Number.isFinite(radius) || radius < 2 || radius > 20 || !center?.slice(0, 2).every(Number.isFinite)) {
            return { ok: false, reason: 'Invalid floor search region.' };
        }
        const cell = Math.max(.5, radius / 12);
        const cells = new Map();
        let count = 0;
        for (const p of points) {
            if (!p || !p.slice(0, 3).every(Number.isFinite)) continue;
            const x = p[0] - center[0], y = p[1] - center[1];
            if (x * x + y * y > radius * radius) continue;
            if (excludedBounds) {
                if(excludedBounds.every(([min,max],i)=>p[i]>=min-.25 && p[i]<=max+.25)) continue;
            } else if (center.length >= 9) {
                // Ground under a vehicle is often occluded. Do not fit its roof as floor.
                const yaw = center[5], localX = Math.cos(yaw) * x + Math.sin(yaw) * y;
                const localY = -Math.sin(yaw) * x + Math.cos(yaw) * y;
                if (Math.abs(localX) < center[6] / 2 + .25 && Math.abs(localY) < center[7] / 2 + .25) continue;
            }
            const key = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
            if (!cells.has(key)) cells.set(key, []);
            cells.get(key).push(p);
            count++;
        }
        // A supported low return per XY cell, rather than a single noisy global minimum.
        const low = [];
        for (const group of cells.values()) {
            if (group.length < 3) continue;
            const z = quantile(group.map((p) => p[2]), .15);
            low.push(group.find((p) => p[2] === z));
        }
        if (low.length < 16) return { ok: false, reason: 'Too few supported ground cells. Increase the search radius.' };
        // Side XZ and front YZ lower profiles provide hypotheses for a shared surface.
        const side = lowerProfile(low, 0, cell), front = lowerProfile(low, 1, cell);
        const seeds = [...new Set([...side, ...front, ...low])];
        let random = 93517;
        const next = () => { random = (Math.imul(random, 1664525) + 1013904223) >>> 0; return random / 4294967296; };
        let best = null, bestScore = -Infinity;
        for (let iteration = 0; iteration < 220; iteration++) {
            const plane = plane3(...Array.from({ length: 3 }, () => seeds[Math.floor(next() * seeds.length)]));
            if (!plane || Math.hypot(plane[0], plane[1]) > .47) continue;
            let support = 0, below = 0;
            for (const p of low) {
                const residual = p[2] - height(plane, p[0], p[1]);
                if (Math.abs(residual) <= .12) support++;
                if (residual < -.18) below++;
            }
            const score = support - 2 * below;
            if (score > bestScore) { best = plane; bestScore = score; }
        }
        if (!best) return { ok: false, reason: 'No consistent floor plane in both projections.' };
        let support = low.filter((p) => Math.abs(p[2] - height(best, p[0], p[1])) <= .12);
        for (let iteration = 0; iteration < 2; iteration++) {
            best = leastSquares(support);
            if (!best) return { ok: false, reason: 'Ground support is too narrow to define a surface.' };
            support = low.filter((p) => Math.abs(p[2] - height(best, p[0], p[1])) <= .12);
        }
        const sideSupport = lowerProfile(support, 0, cell), frontSupport = lowerProfile(support, 1, cell);
        if (support.length < 12 || support.length < low.length * .25 || sideSupport.length < 4 || frontSupport.length < 4 || Math.hypot(best[0], best[1]) > .47) {
            return { ok: false, reason: 'Ground evidence is sparse, steep, or inconsistent across side/front.' };
        }
        const bounds = [0, 1].map((axis) => [Math.min(...support.map((p) => p[axis])), Math.max(...support.map((p) => p[axis]))]);
        if (bounds.some(([min, max], axis) => max - min < 1.5 || center[axis] < min || center[axis] > max)) {
            return { ok: false, reason: 'Ground returns must surround the cuboid in both projections.' };
        }
        const residual = Math.sqrt(support.reduce((sum, p) => sum + (p[2] - height(best, p[0], p[1])) ** 2, 0) / support.length);
        return { ok: true, plane: best, bounds, side: sideSupport, front: frontSupport, support: support.length, cells: low.length, pointCount: count, residual, center: center.slice(0, 2), radius };
    }
    function snap(points, model, maxCorrection = 2) {
        if (!model?.ok) return { ok: false, reason: model?.reason || 'Preview a floor first.' };
        if (!Array.isArray(points) || points.length < 9 || !points.slice(0, 9).every(Number.isFinite) || points.slice(6, 9).some((size) => size <= 0)) {
            return { ok: false, reason: 'The cuboid has invalid dimensions or rotation.' };
        }
        if (!Number.isFinite(maxCorrection) || maxCorrection <= 0) return { ok: false, reason: 'Invalid maximum correction.' };
        if (model.bounds.some(([min, max], axis) => points[axis] < min || points[axis] > max)) return { ok: false, reason: 'Cuboid is outside the supported floor.' };
        // Euler XYZ, matching THREE.Euler's default. Support distance includes pitch/roll.
        const [rx, ry, rz] = points.slice(3, 6);
        const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz);
        const columns = [[c * e, a * f + b * e * d, b * f - a * e * d], [-c * f, a * e - b * f * d, b * e + a * f * d], [d, -b * c, a * c]];
        const normal = [-model.plane[0], -model.plane[1], 1];
        const offset = columns.reduce((sum, column, i) => sum + Math.abs(column.reduce((dot, value, axis) => dot + normal[axis] * value, 0)) * points[6 + i] / 2, 0);
        const z = height(model.plane, points[0], points[1]) + offset;
        const delta = z - points[2];
        if (Math.abs(delta) > maxCorrection) return { ok: false, reason: `Correction ${delta.toFixed(2)} m exceeds the ${maxCorrection.toFixed(2)} m limit.` };
        const updated = [...points]; updated[2] = z;
        return { ok: true, points: updated, delta };
    }
    function gridLines(model) {
        const vertices = [];
        const [[xmin, xmax], [ymin, ymax]] = model.bounds;
        const add = (x, y) => vertices.push(x, y, height(model.plane, x, y));
        for (let step = 0; step <= 12; step++) {
            const x = xmin + (xmax - xmin) * step / 12, y = ymin + (ymax - ymin) * step / 12;
            add(x, ymin); add(x, ymax); add(xmin, y); add(xmax, y);
        }
        return vertices;
    }
    function frame(upAxis, metersPerUnit = 1) {
        if(!/^[+-][xyz]$/.test(upAxis) || !Number.isFinite(metersPerUnit) || metersPerUnit<=0) throw Error('Chọn trục hướng lên và đơn vị hợp lệ.');
        const vertical='xyz'.indexOf(upAxis[1]), sign=upAxis[0]==='+'?1:-1;
        const horizontal=[0,1,2].filter(i=>i!==vertical);
        return {
            vertical, sign,
            toFloor:p=>[p[horizontal[0]]*metersPerUnit,p[horizontal[1]]*metersPerUnit,p[vertical]*sign*metersPerUnit],
            fromFloor:p=>{const v=[];v[horizontal[0]]=p[0]/metersPerUnit;v[horizontal[1]]=p[1]/metersPerUnit;v[vertical]=p[2]*sign/metersPerUnit;return v;},
        };
    }
    function corners(points) {
        const [x,y,z,rx,ry,rz,sx,sy,sz]=points;
        const a=Math.cos(rx),b=Math.sin(rx),c=Math.cos(ry),d=Math.sin(ry),e=Math.cos(rz),f=Math.sin(rz);
        const R=[[c*e,-c*f,d],[a*f+b*e*d,a*e-b*f*d,-b*c],[b*f-a*e*d,b*e+a*f*d,a*c]];
        const vertices=[];
        for(const i of [-1,1])for(const j of [-1,1])for(const k of [-1,1]) {
            const local=[i*sx/2,j*sy/2,k*sz/2];
            vertices.push(R.map((row,n)=>row.reduce((sum,v,m)=>sum+v*local[m],0)+[x,y,z][n]));
        }
        return vertices;
    }
    function snapOriented(points, model, upAxis, metersPerUnit = 1, maxCorrection = 2) {
        if(!model?.ok)return {ok:false,reason:model?.reason || 'Xem trước mặt đất trước khi đặt box.'};
        if(!Array.isArray(points) || points.length<9 || !points.slice(0,9).every(Number.isFinite) || points.slice(6,9).some(v=>v<=0))return {ok:false,reason:'Cuboid không hợp lệ.'};
        if(!Number.isFinite(maxCorrection) || maxCorrection<=0)return {ok:false,reason:'Giới hạn dịch chuyển không hợp lệ.'};
        let basis;try{basis=frame(upAxis,metersPerUnit);}catch(error){return {ok:false,reason:error.message};}
        const center=basis.toFloor(points);
        if(model.bounds.some(([min,max],axis)=>center[axis]<min || center[axis]>max))return {ok:false,reason:'Cuboid nằm ngoài vùng mặt đất hỗ trợ.'};
        const vertices=corners(points).map(basis.toFloor);
        const delta=Math.max(...vertices.map(p=>height(model.plane,p[0],p[1])-p[2]));
        if(Math.abs(delta)>maxCorrection)return {ok:false,reason:`Correction ${delta.toFixed(2)} m exceeds the ${maxCorrection.toFixed(2)} m limit.`};
        const updated=[...points];updated[basis.vertical]+=basis.sign*delta/metersPerUnit;
        return {ok:true,points:updated,delta};
    }
    root.CVATGroundMath = Object.freeze({ estimate, snap, height, gridLines, frame, corners, snapOriented });
})(typeof window === 'undefined' ? globalThis : window);
