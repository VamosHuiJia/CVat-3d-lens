const assert = require('node:assert/strict');
require('../ground-math.js');
const math = globalThis.CVATGroundMath;
let checks = 0;
const check = (condition, message) => { assert(condition, message); checks++; };
const cuboid = [0, 0, -.15, 0, 0, 0, 4, 2, 2, 0, 0, 0, 0, 0, 0, 0];
function scene(a = 0, b = 0, c = -1.75, roof = true) {
    const points = [];
    for (let x = -7; x <= 7; x += .15) for (let y = -7; y <= 7; y += .15) {
        const ground = a * x + b * y + c;
        points.push([x, y, ground + .008 * Math.sin(7 * x + 3 * y)]);
        if (roof && Math.abs(x) < 2 && Math.abs(y) < 1) points.push([x, y, ground + 2]);
    }
    // Isolated below-road returns cannot become the virtual floor.
    for (let i = 0; i < 40; i++) points.push([3 * Math.sin(i * 3), 4 * Math.cos(i), -5 - i / 10]);
    points.push([NaN, 0, 0], [1, Infinity, 0]);
    return points;
}
const flat = math.estimate(scene(), cuboid, 6);
check(flat.ok, 'flat ground is recognized despite roof points and outliers');
check(Math.abs(flat.plane[2] + 1.75) < .02, 'flat ground height matches returns');
check(flat.side.length >= 4 && flat.front.length >= 4, 'both projection profiles support the surface');
check(flat.residual < .02, 'residual is small on consistent ground');
const snapped = math.snap(cuboid, flat, 2);
check(snapped.ok && Math.abs(snapped.points[2] + .75) < .02, 'cuboid bottom rests on flat floor');
check(cuboid.every((value, index) => index === 2 || value === snapped.points[index]), 'only vertical position changes');
check(cuboid[2] === -.15, 'input cuboid is not mutated');
check(!math.snap(cuboid, flat, .1).ok, 'large corrections are refused');
check(!math.snap([...cuboid.slice(0, 6), -1, 2, 2], flat).ok, 'invalid sizes are refused');
const slope = math.estimate(scene(.08, -.04), cuboid, 6);
check(slope.ok && Math.abs(slope.plane[0] - .08) < .005 && Math.abs(slope.plane[1] + .04) < .005, 'side/front slopes form one fitted plane');
const rotated = [...cuboid]; rotated[3] = .12; rotated[4] = -.08; rotated[5] = .6;
const tilted = math.snap(rotated, slope, 2);
check(tilted.ok, 'pitched, rolled and yawed cuboid is supported');
// Check all eight rotated corners, independently using sequential Z, Y, X rotations.
const signed = [];
for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    let x = sx * rotated[6] / 2, y = sy * rotated[7] / 2, z = sz * rotated[8] / 2;
    let angle = rotated[5]; [x, y] = [Math.cos(angle) * x - Math.sin(angle) * y, Math.sin(angle) * x + Math.cos(angle) * y];
    angle = rotated[4]; [x, z] = [Math.cos(angle) * x + Math.sin(angle) * z, -Math.sin(angle) * x + Math.cos(angle) * z];
    angle = rotated[3]; [y, z] = [Math.cos(angle) * y - Math.sin(angle) * z, Math.sin(angle) * y + Math.cos(angle) * z];
    x += tilted.points[0]; y += tilted.points[1]; z += tilted.points[2];
    signed.push(z - math.height(slope.plane, x, y));
}
check(Math.min(...signed) > -1e-9 && Math.min(...signed) < 1e-9, 'lowest rotated corner touches the plane and no corner penetrates');
check(math.gridLines(slope).every(Number.isFinite), 'virtual-ground vertices are finite');
check(!math.estimate([], cuboid).ok, 'empty cloud is refused');
check(!math.estimate([[1, 2, 3]], cuboid).ok, 'sparse cloud is refused');
check(!math.estimate(scene().filter((p) => p[0] > 1), cuboid).ok, 'one-sided ground does not extrapolate beneath the object');
check(!math.estimate(scene(1, 0), cuboid).ok, 'steep surfaces are refused');
const roofOnly = scene().filter((p) => Math.abs(p[0]) < 2 && Math.abs(p[1]) < 1).map((p) => [p[0], p[1], 1]);
check(!math.estimate(roofOnly, cuboid).ok, 'vehicle roof alone is not accepted as floor');
const outside = [...cuboid]; outside[0] = 100;
check(!math.snap(outside, flat).ok, 'no snapping outside supported bounds');
for(const upAxis of ['+x','-x','+y','-y','+z','-z'])for(const scale of [1,.001]) {
    const box=[0,0,0,.12,-.08,.6,1/scale,2/scale,1.5/scale];
    const basis=math.frame(upAxis,scale);
    const plane={ok:true,plane:[.08,-.04,-1.75],bounds:[[-10,10],[-10,10]]};
    const result=math.snapOriented(box,plane,upAxis,scale,5);
    check(result.ok,`oriented snap supports ${upAxis}, scale ${scale}`);
    check(result.points.every((v,i)=>i===basis.vertical || v===box[i]),'only the chosen vertical axis moves');
    const gaps=[];
    for(const sx of [-1,1])for(const sy of [-1,1])for(const sz of [-1,1]) {
        let x=sx*box[6]/2,y=sy*box[7]/2,z=sz*box[8]/2;
        let a=box[5];[x,y]=[Math.cos(a)*x-Math.sin(a)*y,Math.sin(a)*x+Math.cos(a)*y];
        a=box[4];[x,z]=[Math.cos(a)*x+Math.sin(a)*z,-Math.sin(a)*x+Math.cos(a)*z];
        a=box[3];[y,z]=[Math.cos(a)*y-Math.sin(a)*z,Math.sin(a)*y+Math.cos(a)*z];
        const p=basis.toFloor([x+result.points[0],y+result.points[1],z+result.points[2]]);
        gaps.push(p[2]-(.08*p[0]-.04*p[1]-1.75));
    }
    check(Math.abs(Math.min(...gaps))<1e-8 && gaps.every(v=>v>=-1e-8),'all rotated corners clear plane with one contact');
}
assert.throws(()=>math.frame('+z',0));assert.throws(()=>math.frame('auto'));
console.log(`ground-math: PASS: ${checks} checks`);
