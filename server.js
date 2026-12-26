const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const PRODUCTS_FILE = path.join(DATA_DIR, "products.json");

fs.mkdirSync(DATA_DIR, { recursive: true });

if (!fs.existsSync(PRODUCTS_FILE)) {
  fs.writeFileSync(PRODUCTS_FILE, "[]");
}

const server = http.createServer((req, res) => {
  const send = (status, data, type = "application/json") => {
    res.writeHead(status, { "Content-Type": type });
    res.end(type === "application/json" ? JSON.stringify(data) : data);
  };

  if (req.url === "/api/products" && req.method === "GET") {
    const products = JSON.parse(fs.readFileSync(PRODUCTS_FILE, "utf8"));
    return send(200, products);
  }

  if (req.url === "/api/products" && req.method === "POST") {
    let body = "";

    req.on("data", chunk => body += chunk);

    req.on("end", () => {
      try {
        const product = JSON.parse(body);

        if (!product.title || !product.description || !product.link) {
          return send(400, { error: "Bitte alle Felder ausfüllen." });
        }

        const products = JSON.parse(fs.readFileSync(PRODUCTS_FILE, "utf8"));
        products.push({
          id: Date.now().toString(),
          title: product.title,
          description: product.description,
          link: product.link
        });

        fs.writeFileSync(PRODUCTS_FILE, JSON.stringify(products, null, 2));
        send(201, { success: true });
      } catch {
        send(400, { error: "Ungültige Daten." });
      }
    });

    return;
  }

  const requestedPath = req.url === "/" ? "/index.html" : req.url.split("?")[0];
  const filePath = path.resolve(PUBLIC_DIR, "." + decodeURIComponent(requestedPath));

  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
    return send(403, { error: "Zugriff verweigert." });
  }

  fs.readFile(filePath, (err, content) => {
    if (err) return send(404, { error: "Datei nicht gefunden." });

    const ext = path.extname(filePath);
    const types = {
      ".html": "text/html",
      ".css": "text/css",
      ".js": "application/javascript",
      ".json": "application/json"
    };

    send(200, content.toString(), types[ext] || "text/plain");
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`SmartFinds läuft auf Port ${PORT}`);
});
