const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const PRODUCTS_FILE = path.join(DATA_DIR, "products.json");

fs.mkdirSync(DATA_DIR, { recursive: true });

if (!fs.existsSync(PRODUCTS_FILE)) {
  fs.writeFileSync(PRODUCTS_FILE, "[]");
}

const sessions = new Map();

function readProducts() {
  return JSON.parse(fs.readFileSync(PRODUCTS_FILE, "utf8"));
}

function saveProducts(products) {
  fs.writeFileSync(PRODUCTS_FILE, JSON.stringify(products, null, 2));
}

function send(res, status, data, type = "application/json") {
  res.writeHead(status, { "Content-Type": type });
  res.end(type === "application/json" ? JSON.stringify(data) : data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 100000) {
        reject(new Error("Daten zu groß"));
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

function isAuthorized(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const expires = sessions.get(token);

  if (!expires || expires < Date.now()) {
    sessions.delete(token);
    return false;
  }

  return true;
}

function validProduct(product) {
  if (
    !product.title?.trim() ||
    !product.description?.trim() ||
    !product.link?.trim()
  ) return false;

  try {
    const link = new URL(product.link);
    if (!["http:", "https:"].includes(link.protocol)) return false;

    if (product.image) {
      const image = new URL(product.image);
      if (!["http:", "https:"].includes(image.protocol)) return false;
    }

    return true;
  } catch {
    return false;
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const route = url.pathname;

  try {
    if (route === "/api/products" && req.method === "GET") {
      return send(res, 200, readProducts());
    }

    if (route === "/api/login" && req.method === "POST") {
      if (!process.env.ADMIN_PASSWORD) {
        return send(res, 503, { error: "Admin-Passwort ist noch nicht eingerichtet." });
      }

      const body = await readBody(req);

      if (body.password !== process.env.ADMIN_PASSWORD) {
        return send(res, 401, { error: "Falsches Passwort." });
      }

      const token = crypto.randomBytes(32).toString("hex");
      sessions.set(token, Date.now() + 24 * 60 * 60 * 1000);

      return send(res, 200, { token });
    }

    if (route.startsWith("/api/products") && req.method !== "GET") {
      if (!isAuthorized(req)) {
        return send(res, 401, { error: "Nicht angemeldet." });
      }

      if (route === "/api/products" && req.method === "POST") {
        const body = await readBody(req);

        if (!validProduct(body)) {
          return send(res, 400, { error: "Bitte Titel, Beschreibung und gültigen Link eingeben." });
        }

        const products = readProducts();
        const product = {
          id: crypto.randomUUID(),
          title: body.title.trim(),
          description: body.description.trim(),
          image: body.image || "",
          link: body.link.trim(),
          category: body.category || "Sonstiges"
        };

        products.push(product);
        saveProducts(products);
        return send(res, 201, { success: true, product });
      }

      const match = route.match(/^\/api\/products\/([^/]+)$/);

      if (match && req.method === "PUT") {
        const body = await readBody(req);
        if (!validProduct(body)) {
          return send(res, 400, { error: "Bitte alle Pflichtfelder korrekt ausfüllen." });
        }

        const products = readProducts();
        const index = products.findIndex(p => p.id === match[1]);

        if (index === -1) return send(res, 404, { error: "Produkt nicht gefunden." });

        products[index] = {
          ...products[index],
          title: body.title.trim(),
          description: body.description.trim(),
          image: body.image || "",
          link: body.link.trim(),
          category: body.category || "Sonstiges"
        };

        saveProducts(products);
        return send(res, 200, { success: true });
      }

      if (match && req.method === "DELETE") {
        const products = readProducts();
        const filtered = products.filter(p => p.id !== match[1]);

        if (filtered.length === products.length) {
          return send(res, 404, { error: "Produkt nicht gefunden." });
        }

        saveProducts(filtered);
        return send(res, 200, { success: true });
      }

      return send(res, 404, { error: "API-Endpunkt nicht gefunden." });
    }

    const requestedPath = route === "/" ? "/index.html" :
      route === "/admin" ? "/admin.html" : route;

    const filePath = path.resolve(PUBLIC_DIR, "." + decodeURIComponent(requestedPath));

    if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
      return send(res, 403, { error: "Zugriff verweigert." });
    }

    fs.readFile(filePath, (err, content) => {
      if (err) return send(res, 404, "Datei nicht gefunden.", "text/plain");

      const ext = path.extname(filePath);
      const types = {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css",
        ".js": "application/javascript",
        ".json": "application/json"
      };

      send(res, 200, content.toString(), types[ext] || "text/plain");
    });
  } catch {
    if (!res.headersSent) send(res, 400, { error: "Anfrage konnte nicht verarbeitet werden." });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`SmartFinds läuft auf Port ${PORT}`);
});
