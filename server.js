
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const DATABASE_URL = process.env.DATABASE_URL;

if (!ADMIN_PASSWORD || !DATABASE_URL) {
  console.error("ADMIN_PASSWORD oder DATABASE_URL fehlt!");
  process.exit(1);
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const tokens = new Map();
const publicDir = path.join(__dirname, "public");

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      image TEXT DEFAULT '',
      link TEXT DEFAULT '',
      category TEXT DEFAULT '',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  console.log("Neon-Datenbank verbunden!");
}

function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 1000000) {
        reject(new Error("Request too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(new Error("Ungültige JSON-Daten"));
      }
    });
    req.on("error", reject);
  });
}

function authorized(req) {
  const header = req.headers.authorization || "";
  const token = header.replace(/^Bearer\s+/i, "");
  const expiry = tokens.get(token);
  if (!expiry || expiry < Date.now()) return false;
  return true;
}

async function handle(req, res) {
  const url = new URL(req.url, "http://localhost");
  const pathname = url.pathname;

  try {
    if (req.method === "GET" && pathname === "/api/products") {
      const result = await pool.query(
        "SELECT id, title, description, image, link, category FROM products ORDER BY created_at DESC"
      );
      return send(res, 200, result.rows);
    }

    if (req.method === "POST" && pathname === "/api/login") {
      const body = await readBody(req);

      if (body.password !== ADMIN_PASSWORD) {
        return send(res, 401, { error: "Falsches Passwort" });
      }

      const token = crypto.randomBytes(32).toString("hex");
      tokens.set(token, Date.now() + 24 * 60 * 60 * 1000);

      return send(res, 200, { token });
    }

    if (
      pathname.startsWith("/api/products") &&
      ["POST", "PUT", "DELETE"].includes(req.method)
    ) {
      if (!authorized(req)) {
        return send(res, 401, { error: "Nicht autorisiert" });
      }

      if (req.method === "POST" && pathname === "/api/products") {
        const body = await readBody(req);

        if (!body.title || !body.title.trim()) {
          return send(res, 400, { error: "Titel fehlt" });
        }

        const product = {
          id: crypto.randomUUID(),
          title: body.title.trim(),
          description: body.description || "",
          image: body.image || "",
          link: body.link || "",
          category: body.category || ""
        };

        await pool.query(
          `INSERT INTO products (id, title, description, image, link, category)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [product.id, product.title, product.description, product.image, product.link, product.category]
        );

        return send(res, 201, product);
      }

      const match = pathname.match(/^\/api\/products\/([^/]+)$/);

      if (!match) {
        return send(res, 404, { error: "Produkt nicht gefunden" });
      }

      const id = decodeURIComponent(match[1]);

      if (req.method === "PUT") {
        const body = await readBody(req);

        const result = await pool.query(
          `UPDATE products
           SET title = $1, description = $2, image = $3, link = $4, category = $5
           WHERE id = $6
           RETURNING id, title, description, image, link, category`,
          [
            body.title,
            body.description || "",
            body.image || "",
            body.link || "",
            body.category || "",
            id
          ]
        );

        if (!result.rowCount) {
          return send(res, 404, { error: "Produkt nicht gefunden" });
        }

        return send(res, 200, result.rows[0]);
      }

      if (req.method === "DELETE") {
        const result = await pool.query(
          "DELETE FROM products WHERE id = $1",
          [id]
        );

        if (!result.rowCount) {
          return send(res, 404, { error: "Produkt nicht gefunden" });
        }

        return send(res, 200, { success: true });
      }
    }

    let filePath;

    if (pathname === "/") {
      filePath = path.join(publicDir, "index.html");
    } else if (pathname === "/admin" || pathname === "/admin/") {
      filePath = path.join(publicDir, "admin.html");
    } else {
      filePath = path.join(publicDir, pathname.replace(/^\/+/, ""));
    }

    if (!filePath.startsWith(publicDir + path.sep)) {
      return send(res, 403, { error: "Verboten" });
    }

    fs.readFile(filePath, (error, content) => {
      if (error) {
        res.writeHead(404);
        return res.end("Nicht gefunden");
      }

      const ext = path.extname(filePath);
      const types = {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css",
        ".js": "application/javascript",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".svg": "image/svg+xml"
      };

      res.writeHead(200, {
        "Content-Type": types[ext] || "application/octet-stream"
      });
      res.end(content);
    });
  } catch (error) {
    console.error(error);
    if (!res.headersSent) {
      send(res, 500, { error: "Serverfehler" });
    }
  }
}

async function start() {
  await initDatabase();

  http.createServer(handle).listen(PORT, "0.0.0.0", () => {
    console.log(`SmartFinds läuft auf Port ${PORT}`);
  });
}

start().catch(error => {
  console.error("Start fehlgeschlagen:", error);
  process.exit(1);
});
