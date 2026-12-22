import { defineConfig } from "@playwright/test"

export default defineConfig({
  testMatch: "**/*.spec.ts",
  webServer: {
    command: "npm run start -- -H 127.0.0.1 -p 3281",
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3282",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "mock-anon",
      SUPABASE_SERVICE_ROLE_KEY: "mock-service",
      AUTH_SECRET: "mock-auth-secret-for-local-testing-only",
      AUTH_URL: "http://127.0.0.1:3281",
      RESEND_API_KEY: "",
    },
    url: "http://127.0.0.1:3281",
  },
})
