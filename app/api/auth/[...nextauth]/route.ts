import { authConfigured, handlers } from "@/auth";
import type { NextRequest } from "next/server";

function handle(request: NextRequest) {
  if (!authConfigured()) {
    return Response.json({ error: "El acceso todavía no está configurado." }, { status: 503 });
  }
  return request.method === "GET" ? handlers.GET(request) : handlers.POST(request);
}

export { handle as GET, handle as POST };
