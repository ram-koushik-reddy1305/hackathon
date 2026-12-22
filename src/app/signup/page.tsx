import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Create an account" };

export default function SignupPage() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
      <div className="max-w-md">
        <h1 className="text-3xl font-bold sm:text-4xl">Create an account</h1>
        <p className="mt-2 text-muted">
          Next you&rsquo;ll tell us your diet, allergies and city. Every search and order is checked against them.
        </p>
        <div className="mt-8">
          <AuthForm mode="signup" />
        </div>
      </div>
    </main>
  );
}
