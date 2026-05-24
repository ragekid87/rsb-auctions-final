const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 10000;
const HOST = "0.0.0.0";
const DEFAULT_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "Rooney@1987";
const ADMIN_USERS = new Map([["mike", "RSB@$#@!09"], ["arif", "RSB@$#@!09"]]);
const DATA_DIR = path.join(__dirname, "data");
const UPLOAD_DIR = path.join(__dirname, "public", "uploads");
const DB_PATH = path.join(DATA_DIR, "auction-db.json");
const PUBLIC_DIR = path.join(__dirname, "public");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp"
};

const sessions = new Map();

function ensureStorage() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    saveDb({ participants: [], users: [], lots: [], bids: [], settledLots: [], settings: { adminPassword: DEFAULT_ADMIN_PASSWORD } });
  }
}

function loadDb() {
  ensureStorage();
  const raw = fs.readFileSync(DB_PATH, "utf8").replace(/^\uFEFF/, "");
  const db = JSON.parse(raw);
  db.users ||= [];
  return db;
}

function saveDb(db) { fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2)); }
function json(res, status, val) {
  res.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
  res.end(JSON.stringify(val));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const db = loadDb();

  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Allow-Headers": "*" });
    return res.end();
  }

  const readJson = () => new Promise(resolve => {
    let b = ""; req.on("data", c => b += c); req.on("end", () => { try{resolve(JSON.parse(b));}catch(e){resolve({});} });
  });

  // ORIGINAL WEB ADMIN DASHBOARD ENDPOINTS
  if (url.pathname === "/api/admin/login" && req.method === "POST") {
    const body = await readJson();
    const isMikeOrArif = ADMIN_USERS.get(body.username) === body.password;
    const isAdmin = (body.username === "admin" && body.password === DEFAULT_ADMIN_PASSWORD);
    if (isAdmin || isMikeOrArif) {
      const token = crypto.randomBytes(16).toString("hex");
      sessions.set(token, "admin");
      res.setHeader("Set-Cookie", `admin_session=${token}; Path=/`);
      return json(res, 200, { ok: true });
    }
    return json(res, 401, { error: "Invalid login" });
  }

  // APP LOGIN / SIGNUP
  if (url.pathname === "/api/signup" && req.method === "POST") {
    const body = await readJson();
    const user = { id: crypto.randomBytes(4).toString("hex"), ...body };
    db.users.push(user);
    saveDb(db);
    return json(res, 201, { ok: true, user });
  }

  // AUCTION DATA FOR APP
  if (url.pathname === "/api/auction") {
    const liveLots = db.lots.map(l => {
        const endTime = l.startedAt ? l.startedAt + 120000 : null;
        return {
            ...l,
            status: l.startedAt ? (endTime > Date.now() ? "live" : "ended") : "waiting",
            secondsLeft: endTime ? Math.max(0, Math.ceil((endTime - Date.now())/1000)) : null,
            bidCount: db.bids.filter(b => b.lotId === l.id).length,
            highBid: db.bids.filter(b => b.lotId === l.id).sort((a,b) => b.amount - a.amount)[0] || null
        };
    });
    return json(res, 200, { lots: liveLots, settings: db.settings });
  }

  // STATIC FILES (Your original Admin Dashboard)
  let rel = url.pathname === "/" ? "/index.html" : url.pathname;
  const file = path.join(PUBLIC_DIR, rel);
  if (fs.existsSync(file) && !fs.lstatSync(file).isDirectory()) {
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "text/plain" });
    return res.end(fs.readFileSync(file));
  }

  json(res, 404, { error: "Not found" });
});

server.listen(PORT, HOST, () => console.log(`Auction Server live on port ${PORT}`));
