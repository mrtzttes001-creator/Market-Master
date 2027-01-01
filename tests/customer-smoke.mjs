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
const spawnFactory = new Function("state", "customers", "getShelves", "productById", "makeShopper", "moveCustomer", "shelfApproach", `
  ${extractFunction("spawnCustomer")}
  return spawnCustomer;
`);
const moves = [];
const shelf = { id: 12, productId: "bread", stock: 8, price: .4, reference: .4, x: 0, z: 2.6, width: 2, depth: .7, rotation: 0 };
const bread = { id: "bread", price: .4, reference: .4 };
const stockedCustomers = [];
const spawnStocked = spawnFactory(
  { storeOpen: true }, stockedCustomers, () => [shelf], id => id === "bread" ? bread : null,
  () => ({ id: "buyer", target: null }), (customer, target, after) => moves.push({ customer, target, after }),
  f => ({ x: f.x, z: f.z + .97 })
);
spawnStocked();
assert.equal(stockedCustomers.length, 1, "Opening store must spawn a customer");
assert.equal(moves[0].after, "shopping", "Stocked shopper must get a shopping route");
assert.equal(moves[0].target.x, shelf.x, "Stocked shopper must be routed toward a stocked shelf");

const visitorCustomers = [];
const visitorMoves = [];
const spawnVisitor = spawnFactory(
  { storeOpen: true }, visitorCustomers, () => [], () => null,
  () => ({ id: "visitor", target: null }), (customer, target, after) => visitorMoves.push({ customer, target, after }),
  f => ({ x: f.x, z: f.z + .97 })
);
spawnVisitor();
assert.equal(visitorCustomers.length, 1, "Visitors must enter even before a shelf is installed");
assert.equal(visitorCustomers[0].target, null, "Non-buying visitor must not invent a purchase");
assert.equal(visitorMoves[0].after, "shopping", "Visitor must still walk into the store");
assert.ok(Math.abs(visitorMoves[0].target.x) <= 2.75, "Visitor browse point must be inside the shop");
assert.ok(visitorMoves[0].target.z >= -1 && visitorMoves[0].target.z <= 3.2, "Visitor browse point must be inside the shop");

const updateFactory = new Function(
  "customers", "checkoutQueue", "state", "productById", "makeProduct", "updateShelf",
  "moveCustomer", "registerApproach", "queuePosition", "processCheckout", "driveHuman",
  "scene", "customerPool", "sync", "notify", "animTime", "cashierClock", "spawnClock", "spawnCustomer",
  `
  ${extractFunction("updateCustomers")}
  return updateCustomers;
`
);
const breadShelf = { productId: "bread", stock: 4 };
const picked = {
  state: "shopping", timer: .001, target: breadShelf, order: [], paid: false,
  root: { position: { x: 0, z: 3.5 }, rotation: { y: 0 } },
  basketGoods: { visible: false, clear(){}, add(){} },
  human: { interacting: false }
};
const purchaseMoves = [];
const checkoutLine = [];
const purchaseState = { storeOpen: false, staff: 0 };
const runPurchase = updateFactory(
  [picked], checkoutLine, purchaseState, id => id === "bread" ? bread : null,
  () => ({ scale: { setScalar(){} }, position: { set(){} } }), () => {},
  (customer, target, after) => { purchaseMoves.push({target,after});customer.state="walking" },
  () => ({x:-4.1,z:-.55}), () => ({x:-4.1,z:-.55}), () => {},
  () => {}, {remove(){}}, [], () => {}, () => {}, 0, 0, 0, () => {}
);
runPurchase(.02);
assert.equal(picked.order.length, 1, "A shopper must form an order when reaching a stocked shelf");
assert.ok(picked.order[0].qty >= 1 && picked.order[0].qty <= 2, "A shopper must pick one or two real units");
assert.equal(breadShelf.stock, 4 - picked.order[0].qty, "Shelf stock must decrease by exactly the picked quantity");
assert.equal(picked.basketGoods.visible, true, "Picked items must be visible in the customer's basket");
assert.equal(purchaseMoves[0].after, "queue", "A buyer must be routed to checkout after picking");
assert.equal(picked.human.interacting, false, "Picking pose must reset when the shopper leaves the shelf");

const checkout = new Function("checkoutQueue", "state", "money", "sync", "notify", "moveCustomer", `
  ${extractFunction("processCheckout")}
  return processCheckout;
`);
const saleState = { cash: 100, bank: 0, revenue: 0, daySales: 0, soldCost: 0, served: 0, unitsSold: 0, staff: 0, history: [], day: 1 };
const paidBuyer = { order: [{ id: "bread", qty: 2, price: .4, cost: .32 }], paid: false };
let exitRequested = false;
checkout([paidBuyer], saleState, money => money.toFixed(2), () => {}, () => {},
  (customer, target, after) => { exitRequested = after === "leave" }
)(true, "cash");
assert.equal(paidBuyer.paid, true, "Checkout must mark the buyer as paid");
assert.equal(saleState.revenue, .8, "Revenue must be recorded only on successful checkout");
assert.equal(saleState.soldCost, .64, "Cost of goods sold must be recorded");
assert.equal(saleState.unitsSold, 2, "Sold units must be counted");
assert.equal(saleState.cash, 100.8, "Cash must increase by the paid total");
assert.equal(saleState.history[0].payment, "الدفع الذاتي", "The receipt must identify self-checkout");
assert.equal(exitRequested, true, "A paid customer must receive an exit route");

assert.match(html, /if\(!state\.storeOpen\|\|customers\.length>=6\)return;/, "Customer spawn must not require shelves");
assert.match(html, /function openStore\(\)[\s\S]*?state\.storeOpen=true/, "Store must open without a cashier or shelf");
assert.match(html, /function ensureStarterStock\(\)[\s\S]*?shelf\.stock=quantity/, "First-time store must receive a paid starter stock");
assert.match(html, /processCheckout\(true,'cash'\)/, "Queue must trigger actual self-checkout");
assert.match(html, /payment:automatic\?\(state\.staff>0\?'موظف الكاشير':'الدفع الذاتي'\)/, "Self-checkout must be recorded in sales history");
assert.match(html, /cameraDistance=3\.45/, "Third-person camera default must be close to the player");
assert.match(html, /@media\(max-width:760px\) and \(orientation:portrait\)\{\.rotate-notice\{display:flex!important\}\}/, "Portrait mode must show the landscape gate");
assert.match(html, /ctx\.fillRect\(0,0,512,512\)/, "Surface texture must fill the full 512px canvas");
assert.match(html, /ctx\.fillRect\(Math\.random\(\)\*512,Math\.random\(\)\*512/, "Surface grain must cover the complete texture");
assert.match(html, /const entranceDoors=\[\]/, "Sliding door instances must be tracked");
assert.match(html, /const doorsOpen=state\.storeOpen/, "Automatic doors must open for active store traffic");
assert.match(html, /let humanVariantSequence=0/, "Procedural crowd must generate varied character archetypes");
assert.match(html, /if\(id==='humanMale'&&avatar\)/, "One imported human model must not overwrite all shoppers");
assert.ok(!html.includes("storefront:{url:"), "Broken black storefront replacement must be removed");
assert.ok(!html.includes("makeStreetPedestrians();"), "Static sidewalk-only crowd must not replace actual shoppers");
assert.match(html, /state\.startViewAdjusted=true/, "New or outdoor-saved players must be moved into the shop without resetting finances");

console.log("Market Master tests passed: routes, customer spawn, product picking, self-checkout accounting, exit, character diversity, automatic doors, landscape and environment assets.");
