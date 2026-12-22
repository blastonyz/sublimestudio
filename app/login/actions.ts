"use server";

import { AuthError } from "next-auth";
import { authConfigured, signIn, signOut } from "@/auth";

export async function login(_: string, form: FormData): Promise<string> {
  if (!authConfigured()) return "El acceso todavía no está configurado.";
  try {
    await signIn("credentials", {
      email: form.get("email"),
      password: form.get("password"),
      redirectTo: "/login",
    });
  } catch (error) {
    if (!(error instanceof AuthError)) throw error;
    return error.type === "CredentialsSignin"
      ? "No pudimos iniciar sesión. Revisá tu correo y contraseña e intentá de nuevo."
      : "El acceso no está disponible. Probá de nuevo en unos minutos.";
  }
  return "";
}

export async function logout() {
  if (authConfigured()) await signOut({ redirectTo: "/login" });
}
