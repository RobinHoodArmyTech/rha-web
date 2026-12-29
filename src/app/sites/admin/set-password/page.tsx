"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { Shield, Lock, Eye, EyeOff, CheckCircle2, AlertTriangle, KeyRound } from "lucide-react";
import { api } from "@/lib/http";

type LinkInfo = { fullName: string; email: string; purpose: "invite" | "reset" };

const MIN_LENGTH = 8;
const inputClass =
  "w-full rounded-xl border border-gray-200 bg-gray-50 py-3 pl-10 pr-10 text-sm text-gray-900 placeholder-gray-400 transition-all focus:border-transparent focus:outline-none focus:ring-2 focus:ring-[#22c55e] dark:border-green-800/40 dark:bg-green-950/30 dark:text-white";

function Message({ tone, title, children }: { tone: "error" | "success"; title: string; children: React.ReactNode }) {
  const Icon = tone === "error" ? AlertTriangle : CheckCircle2;
  return (
    <div className="space-y-4 px-6 py-8 text-center">
      <div
        className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full ${
          tone === "error" ? "bg-rose-100 text-rose-600 dark:bg-rose-950/40" : "bg-green-100 text-green-700 dark:bg-green-900/40"
        }`}
      >
        <Icon className="h-6 w-6" />
      </div>
      <p className="font-semibold text-gray-900 dark:text-white">{title}</p>
      <p className="text-sm text-gray-600 dark:text-gray-300">{children}</p>
      <Link href="/sites/admin/login" className="inline-block text-sm font-semibold text-[#166534] hover:underline dark:text-green-400">
        Go to sign in
      </Link>
    </div>
  );
}

function SetPasswordCard() {
  const token = useSearchParams().get("token") ?? "";
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [linkError, setLinkError] = useState<string | null>(token ? null : "This link is missing its token.");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) return;
    api
      .get<{ data: LinkInfo }>(`/auth/set-password?token=${encodeURIComponent(token)}`)
      .then((res) => setInfo(res.data))
      .catch((err) => setLinkError(err instanceof Error ? err.message : "This link is invalid or has expired."));
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_LENGTH) return setError(`Password must be at least ${MIN_LENGTH} characters`);
    if (password !== confirm) return setError("Passwords don't match");
    setLoading(true);
    try {
      await api.post("/auth/set-password", { token, password });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't set your password");
    } finally {
      setLoading(false);
    }
  };

  let body: React.ReactNode;
  if (done) {
    body = <Message tone="success" title="Password set">You can now sign in with your new password.</Message>;
  } else if (linkError) {
    body = <Message tone="error" title="Link not valid">{linkError}</Message>;
  } else if (!info) {
    body = (
      <div className="flex justify-center px-6 py-12">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-green-200 border-t-[#166534]" />
      </div>
    );
  } else {
    body = (
      <form onSubmit={handleSubmit} className="space-y-4 px-6 py-6">
        <div>
          <p className="font-semibold text-gray-900 dark:text-white">
            {info.purpose === "invite" ? `Welcome, ${info.fullName}` : `Reset password for ${info.fullName}`}
          </p>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
            Choose a password for <strong>{info.email}</strong>. You&apos;ll use it to sign in.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 dark:border-rose-900/40 dark:bg-rose-950/30 dark:text-rose-300">
            {error}
          </div>
        )}

        {(
          [
            ["New password", password, setPassword, "new-password"],
            ["Confirm password", confirm, setConfirm, "new-password"],
          ] as const
        ).map(([label, value, setValue, autoComplete]) => (
          <div key={label} className="space-y-1">
            <label className="text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400">{label}</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={MIN_LENGTH}
                autoComplete={autoComplete}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="••••••••"
                className={inputClass}
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        ))}
        <p className="text-xs text-gray-500 dark:text-gray-400">At least {MIN_LENGTH} characters.</p>

        <motion.button
          type="submit"
          disabled={loading}
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#1a6b3c] to-[#166534] py-3 font-semibold text-white shadow-md transition-all hover:from-[#22c55e] hover:to-[#16a34a] disabled:opacity-60"
        >
          {loading ? (
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          ) : (
            <>
              <KeyRound className="h-4 w-4" />
              Set Password
            </>
          )}
        </motion.button>
      </form>
    );
  }

  return (
    <div className="w-full max-w-md overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xl shadow-green-900/20 dark:border-green-800/30 dark:bg-[#0f2818]">
      <div className="bg-gradient-to-br from-[#155e3a] to-[#0d3d27] px-6 pt-8 pb-10">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/20">
            <Shield className="h-5 w-5 text-white" strokeWidth={2.5} />
          </div>
          <div>
            <p className="font-bold text-white">Robin Hood Army</p>
            <p className="text-xs text-green-100">Admin Console</p>
          </div>
        </div>
      </div>
      {body}
    </div>
  );
}

/** Public page reached from an emailed invite/reset link. */
export default function SetPasswordPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 dark:bg-[#0a1a0f]">
      <Suspense>
        <SetPasswordCard />
      </Suspense>
    </div>
  );
}
