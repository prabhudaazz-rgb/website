import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("pharmacy.db");

// Initialize database
db.exec(`
  CREATE TABLE IF NOT EXISTS wards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    status TEXT DEFAULT 'active'
  );

  CREATE TABLE IF NOT EXISTS supplies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT,
    stock_level INTEGER DEFAULT 0,
    unit TEXT
  );

  CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ward_id INTEGER,
    supply_id INTEGER,
    quantity INTEGER,
    status TEXT DEFAULT 'pending',
    requested_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    delivered_at DATETIME,
    FOREIGN KEY(ward_id) REFERENCES wards(id),
    FOREIGN KEY(supply_id) REFERENCES supplies(id)
  );
`);

// Seed data if empty
const wardCount = db.prepare("SELECT COUNT(*) as count FROM wards").get() as { count: number };
if (wardCount.count === 0) {
  const insertWard = db.prepare("INSERT INTO wards (name) VALUES (?)");
  ["ICU", "Emergency", "Pediatrics", "Maternity", "Surgical", "General Ward A"].forEach(name => insertWard.run(name));

  const insertSupply = db.prepare("INSERT INTO supplies (name, category, stock_level, unit) VALUES (?, ?, ?, ?)");
  [
    ["Amoxicillin 500mg", "Antibiotics", 500, "capsules"],
    ["Paracetamol 500mg", "Analgesics", 1000, "tablets"],
    ["Insulin Glargine", "Endocrine", 50, "vials"],
    ["Saline 0.9% 500ml", "Fluids", 200, "bags"],
    ["Morphine 10mg/ml", "Controlled", 30, "ampoules"],
    ["Epinephrine 1mg/ml", "Emergency", 100, "ampoules"]
  ].forEach(data => insertSupply.run(...data));
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  app.get("/api/dashboard/stats", (req, res) => {
    const totalRequests = db.prepare("SELECT COUNT(*) as count FROM requests").get() as { count: number };
    const pendingRequests = db.prepare("SELECT COUNT(*) as count FROM requests WHERE status = 'pending'").get() as { count: number };
    const lowStock = db.prepare("SELECT COUNT(*) as count FROM supplies WHERE stock_level < 50").get() as { count: number };
    const activeWards = db.prepare("SELECT COUNT(*) as count FROM wards WHERE status = 'active'").get() as { count: number };

    res.json({
      totalRequests: totalRequests.count,
      pendingRequests: pendingRequests.count,
      lowStock: lowStock.count,
      activeWards: activeWards.count
    });
  });

  app.get("/api/wards", (req, res) => {
    const wards = db.prepare("SELECT * FROM wards").all();
    res.json(wards);
  });

  app.get("/api/supplies", (req, res) => {
    const supplies = db.prepare("SELECT * FROM supplies").all();
    res.json(supplies);
  });

  app.get("/api/requests", (req, res) => {
    const requests = db.prepare(`
      SELECT r.*, w.name as ward_name, s.name as supply_name 
      FROM requests r
      JOIN wards w ON r.ward_id = w.id
      JOIN supplies s ON r.supply_id = s.id
      ORDER BY r.requested_at DESC
    `).all();
    res.json(requests);
  });

  app.post("/api/requests", (req, res) => {
    const { ward_id, supply_id, quantity } = req.body;
    const info = db.prepare("INSERT INTO requests (ward_id, supply_id, quantity) VALUES (?, ?, ?)").run(ward_id, supply_id, quantity);
    res.json({ id: info.lastInsertRowid });
  });

  app.patch("/api/requests/:id", (req, res) => {
    const { id } = req.params;
    const { status } = req.body;
    const delivered_at = status === 'delivered' ? new Date().toISOString() : null;
    
    if (status === 'delivered') {
      const request = db.prepare("SELECT * FROM requests WHERE id = ?").get() as any;
      if (request) {
        db.prepare("UPDATE supplies SET stock_level = stock_level - ? WHERE id = ?").run(request.quantity, request.supply_id);
      }
    }

    db.prepare("UPDATE requests SET status = ?, delivered_at = ? WHERE id = ?").run(status, delivered_at, id);
    res.json({ success: true });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
