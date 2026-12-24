import "dotenv/config";
import http from "http";
import { connectDB } from "./config/db.js";
import { initSocket } from "./socket.js";
import { createApp } from "./app.js";
import { startScheduler } from "./services/jobs.js";

const PORT = process.env.PORT || 5000;

const secretKey = process.env.CLERK_SECRET_KEY || "";
const isDummySecret = !secretKey || secretKey.includes("replace_me") || secretKey.includes("your_clerk");

// Without a real secret no session token can be verified, so refuse to start
// (the old code silently fell back to trusting unsigned JWTs).
if (isDummySecret) {
  console.error(
    "❌ CLERK_SECRET_KEY is missing or a placeholder. Set a real key in server/.env — auth cannot be verified without it."
  );
  process.exit(1);
}

if (!process.env.MONGODB_URI) {
  console.error("❌ MONGODB_URI is not set in server/.env");
  process.exit(1);
}

if (!process.env.SUPER_ADMIN_EMAILS) {
  console.warn("⚠️  SUPER_ADMIN_EMAILS is empty — nobody can create campuses from /platform.");
}

const app = createApp();
const httpServer = http.createServer(app);
initSocket(httpServer);

connectDB(process.env.MONGODB_URI)
  .then(() => {
    httpServer.listen(PORT, () => {
      console.log(`Server & WebSocket running on http://localhost:${PORT}`);
      startScheduler();
    });
  })
  .catch((error) => {
    console.error("Failed to start server:", error);
    process.exit(1);
  });
