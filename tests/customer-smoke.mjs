import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync("index.html", "utf8");

function extractFunction(name) {
  const start = html.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Missing function: ${name}`);
  const open = html.indexOf("{", start);
  let depth = 0, quote = null, escaped = false, lineComment = false, blockComment = false;
  for (let i = open; i < html.length; i++) {
    const ch = html[i], next = html[i + 1];
    if (lineComment) { if (ch === "\n") lineComment = false; continue; }
    if (blockComment) { if (ch === "*" && next === "/") { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "/" && next === "/") { lineComment = true; i++; continue; }
    if (ch === "/" && next === "*") { blockComment = true; i++; continue; }
    if (ch === "'" || ch === '"' || ch === "`") { quote = ch; continue; }
    if (ch === "{") depth++;
    if (ch === "}" && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error(`Unclosed function: ${name}`);
}

class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  clone() { return new Vector3(this.x, this.y, this.z); }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
}
const THREE = {
  Vector3,
  MathUtils: { lerp: (a, b, t) => a + (b - a) * t }
};

const fixtureFns = [
  "fixtureSize", "isBlocked", "cellFor", "heapPush", "heapPop", "segmentClear",
  "pathfind", "shelfApproachCandidates", "appendCustomerSegment", "buildCustomerRoute"
].map(extractFunction).join("\n");

const fixtures = [
  { id: 1, type: "table", x: -4.1, z: -2.3, width: 2.2, depth: 1.15, rotation: 0 },
];
const exteriorObstacles = [
  { x: -7.1, z: 9.9, radius: 1.1 },
  { x: 7.1, z: 9.9, radius: 1.1 },
  { x: -11.2, z: 24.6, radius: 1.2 },
  { x: 11.2, z: 24.6, radius: 1.2 },
];

const api = new Function("THREE", "fixtures", "exteriorObstacles", `
  const GRID = .5, GRID_MIN_Z = -14, GRID_MAX_Z = 110;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  ${fixtureFns}
  return { buildCustomerRoute, shelfApproachCandidates };
`)(THREE, fixtures, exteriorObstacles);

const table = fixtures[0];
for (const rotation of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
  const shelf = { id: 2, type: "shelf", x: 0, z: 1, width: 2, depth: .7, rotation, stock: 8, productId: "bread" };
  fixtures.push(shelf);
  const shopper = { root: { position: { x: .8, z: 10.9 } }, target: shelf };
  const route = api.buildCustomerRoute(shopper, api.shelfApproachCandidates(shelf)[0], "shopping");
  assert.ok(route.length >= 3, `Shopper route failed for shelf rotation ${rotation}`);
  assert.ok(route.some(p => Math.abs(p.z - 9.05) < .08), "Route must reach the exterior door approach");
  assert.ok(route.some(p => Math.abs(p.z - 7.05) < .08), "Route must cross the store entrance");
  const candidates = api.shelfApproachCandidates(shelf);
  const last = route.at(-1);
  assert.ok(candidates.some(p => Math.hypot(p.x - last.x, p.z - last.z) < .12), "Shopper must reach a valid shelf face");

  const counter = { x: table.x, z: table.z + 1.75 };
  const toCounter = api.buildCustomerRoute({ root: { position: { x: last.x, z: last.z } } }, counter, "queue");
  assert.ok(toCounter.length > 0, "Shopper must be able to reach checkout");

  const counterEnd = toCounter.at(-1);
  const exitRoute = api.buildCustomerRoute({ root: { position: { x: counterEnd.x, z: counterEnd.z } } }, { x: 0, z: 11.35 }, "leave");
  assert.ok(exitRoute.length >= 3, "Paid shopper must be able to leave");
  assert.ok(Math.abs(exitRoute.at(-1).x) < .08 && Math.abs(exitRoute.at(-1).z - 11.35) < .08, "Exit route must end outside the store");
  fixtures.pop();
}

assert.match(html, /if\(checkoutQueue\.length\)[\s\S]*?processCheckout\(true,'cash'\)/, "Queue must trigger actual self-checkout");
assert.match(html, /payment:automatic\?\(state\.staff>0\?'موظف الكاشير':'الدفع الذاتي'\)/, "Self-checkout must be recorded in sales history");
assert.match(html, /if\(!state\.storeOpen\|\|!shelvesToBrowse\.length\|\|customers\.length>=7\)return;/, "Customers must enter when the store has a shelf even before it is stocked");
assert.match(html, /if\(!getShelves\(\)\.length\)/, "Opening the store must not require a cashier or pre-stocked items");
assert.match(html, /cameraDistance=3\.45/, "Third-person camera default must be close to the player");

console.log("Customer AI smoke tests passed: entrance, 4 shelf orientations, checkout path, exit path, self-checkout and HUD camera distance.");
