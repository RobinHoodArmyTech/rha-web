"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search, ListFilter, Pencil, Trash2, X, Info, KeyRound, Copy, Check, AlertTriangle, Mail, Send } from "lucide-react";
import { useAdminSession } from "@/components/admin/AdminSessionProvider";
import { api } from "@/lib/http";
import DataTable, { type Column } from "@/components/ui/DataTable";
import { ADMIN_ROLES, Role } from "@/core/config/constants";
import { roleRequiresCity } from "@/core/validators/userValidation";
import {
  USER_ACCESS_STATUS_LABEL,
  needsInvite,
  userAccessStatus,
  type UserAccessStatus,
} from "@/lib/userAccessStatus";

type AdminUser = {
  id: number;
  fullName: string;
  email: string;
  cityId: number | null;
  cityName: string | null;
  roleName: Role | null;
  lastLoginAt: string | null;
  createdAt: string;
  passwordSetAt: string | null;
  pendingLinkExpiresAt: string | null;
  lastLinkSentAt: string | null;
};

type LinkResult = { userId: number; email: string; ok: boolean; purpose?: "invite" | "reset"; error?: string };

/** Mirrors PASSWORD_LINK_BATCH_SIZE on the server (kept local: that module is server-only). */
const INVITE_BATCH_SIZE = 50;

const STATUS_STYLES: Record<UserAccessStatus, string> = {
  active: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300",
  reset_sent: "bg-sky-100 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300",
  invited: "bg-sky-100 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300",
  invite_expired: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  not_invited: "bg-slate-100 text-slate-600 dark:bg-green-900/30 dark:text-slate-300",
};

type CityForSelect = { id: number; cityName: string };

/** Shown once after "Generate password" (fallback when email fails) — never persisted client-side. */
type RevealedPassword = { fullName: string; email: string; password: string };

const USER_PATH = "/admin/user";
const CITY_PATH = "/admin/city";

const ALL_ROLES = Object.values(Role);
const roleLabel = (r: Role | null) => (r ? r.replace(/_/g, " ") : "No role");

const inputBase =
  "w-full rounded-xl border bg-slate-50 px-4 py-2.5 text-sm text-slate-900 placeholder-slate-400 transition-all focus:outline-none focus:ring-2 focus:ring-[#22c55e] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-green-950/30 dark:text-white";
const inputBorder = (hasError?: boolean) =>
  hasError ? "border-rose-400 dark:border-rose-500" : "border-slate-200 dark:border-green-800/40";

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

const formatDateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "Never";

const emptyForm = { fullName: "", email: "", roleName: "" as Role | "", cityId: "", sendInvite: true };

export default function UsersPage() {
  const router = useRouter();
  const { roleName, userId: currentUserId } = useAdminSession();
  const isAuthorized = ADMIN_ROLES.includes(roleName);

  const [rows, setRows] = useState<AdminUser[]>([]);
  const [cities, setCities] = useState<CityForSelect[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<Role | "All">("All");
  const [statusFilter, setStatusFilter] = useState<UserAccessStatus | "All">("All");

  // Modal state — at most one of these is active at a time.
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [deleting, setDeleting] = useState<AdminUser | null>(null);
  const [resetting, setResetting] = useState<AdminUser | null>(null);
  const [linking, setLinking] = useState<AdminUser | null>(null);
  const [isBulkInviteOpen, setIsBulkInviteOpen] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number; failed: LinkResult[] } | null>(null);
  const [revealed, setRevealed] = useState<RevealedPassword | null>(null);
  const [copied, setCopied] = useState(false);

  const [formData, setFormData] = useState(emptyForm);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isConfirmingEdit, setIsConfirmingEdit] = useState(false);

  useEffect(() => {
    if (!isAuthorized) router.replace("/sites/admin");
  }, [isAuthorized, router]);

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [uRes, cRes] = await Promise.all([
        api.get<{ data: AdminUser[] }>(USER_PATH),
        api.get<{ data: CityForSelect[] }>(CITY_PATH),
      ]);
      setRows(uRes.data ?? []);
      setCities(
        (cRes.data ?? [])
          .map((c) => ({ id: c.id, cityName: c.cityName }))
          .sort((a, b) => a.cityName.localeCompare(b.cityName)),
      );
    } catch (err) {
      console.error(err);
      setLoadError(errorMessage(err, "Failed to load users"));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthorized) load();
  }, [isAuthorized, load]);

  /** Re-fetch users without the table loading state (e.g. after sending links, to refresh statuses). */
  const refreshUsers = useCallback(async () => {
    try {
      const res = await api.get<{ data: AdminUser[] }>(USER_PATH);
      setRows(res.data ?? []);
    } catch (err) {
      console.error(err);
    }
  }, []);

  const pendingInvites = useMemo(() => rows.filter(needsInvite), [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((u) => {
      const matchSearch = !q || u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
      const matchRole = roleFilter === "All" || u.roleName === roleFilter;
      const matchStatus = statusFilter === "All" || userAccessStatus(u) === statusFilter;
      return matchSearch && matchRole && matchStatus;
    });
  }, [rows, search, roleFilter, statusFilter]);

  const isEditingSelf = editing?.id === currentUserId;
  const cityRequired = formData.roleName !== "" && roleRequiresCity(formData.roleName);

  const openAddModal = () => {
    setFormData(emptyForm);
    setEditing(null);
    setSubmitted(false);
    setTouched({});
    setIsConfirmingEdit(false);
    setIsFormOpen(true);
  };

  const openEditModal = (u: AdminUser) => {
    setFormData({
      fullName: u.fullName,
      email: u.email,
      roleName: u.roleName ?? "",
      cityId: u.cityId ? String(u.cityId) : "",
      sendInvite: false,
    });
    setEditing(u);
    setSubmitted(false);
    setTouched({});
    setIsConfirmingEdit(false);
    setIsFormOpen(true);
  };

  const closeModals = () => {
    setIsFormOpen(false);
    setEditing(null);
    setDeleting(null);
    setResetting(null);
    setLinking(null);
    setIsBulkInviteOpen(false);
    setBulkProgress(null);
    setRevealed(null);
    setCopied(false);
    setIsConfirmingEdit(false);
    setSubmitted(false);
    setTouched({});
  };

  const touch = (k: string) => setTouched((p) => ({ ...p, [k]: true }));

  function formValidation() {
    const errs: Record<string, string | undefined> = {};
    if (!formData.fullName.trim()) errs.fullName = "Full name is required";
    if (!formData.email.trim()) errs.email = "Email is required";
    else if (!/^\S+@\S+\.\S+$/.test(formData.email.trim())) errs.email = "Invalid email";
    if (!formData.roleName) errs.roleName = "Role is required";
    if (cityRequired && !formData.cityId) errs.cityId = "City is required for this role";
    return Object.fromEntries(Object.entries(errs).filter(([, v]) => v));
  }
  const visibleError = (key: string) => (submitted || touched[key] ? formValidation()[key] : undefined);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSubmitted(true);
    if (Object.keys(formValidation()).length > 0) return;

    if (editing && !isConfirmingEdit) {
      setIsConfirmingEdit(true);
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        fullName: formData.fullName.trim(),
        email: formData.email.trim(),
        roleName: formData.roleName,
        cityId: formData.cityId ? Number(formData.cityId) : null,
      };

      if (editing) {
        const res = await api.patch<{ data: AdminUser }>(`${USER_PATH}/${editing.id}`, payload);
        setRows((prev) => prev.map((u) => (u.id === editing.id ? res.data : u)));
        closeModals();
      } else {
        const res = await api.post<{ data: { user: AdminUser; invite?: LinkResult } }>(USER_PATH, {
          ...payload,
          sendInvite: formData.sendInvite,
        });
        const { user, invite } = res.data;
        closeModals();
        await refreshUsers();
        if (invite && !invite.ok) {
          alert(`${user.fullName} was added, but the invite email couldn't be sent. Use "Send invite" to try again.`);
        }
      }
    } catch (err) {
      console.error(err);
      alert(errorMessage(err, editing ? "Failed to update user" : "Failed to add user"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setIsSubmitting(true);
    try {
      await api.delete(`${USER_PATH}/${deleting.id}`);
      setRows((prev) => prev.filter((u) => u.id !== deleting.id));
      closeModals();
    } catch (err) {
      console.error(err);
      alert(errorMessage(err, "Failed to delete user"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSetPassword = async () => {
    if (!resetting) return;
    setIsSubmitting(true);
    try {
      const res = await api.post<{ data: { password: string } }>(`${USER_PATH}/${resetting.id}/password`, {});
      const target = resetting;
      closeModals();
      setRevealed({ fullName: target.fullName, email: target.email, password: res.data.password });
      refreshUsers();
    } catch (err) {
      console.error(err);
      alert(errorMessage(err, "Failed to set password"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendLink = async () => {
    if (!linking) return;
    setIsSubmitting(true);
    try {
      await api.post(`${USER_PATH}/${linking.id}/invite`, {});
      closeModals();
      await refreshUsers();
    } catch (err) {
      console.error(err);
      alert(errorMessage(err, "Failed to send email"));
    } finally {
      setIsSubmitting(false);
    }
  };

  /** Sends invites to everyone pending, in server-sized batches, showing progress. */
  const handleBulkInvite = async () => {
    const targets = pendingInvites.map((u) => u.id);
    const failed: LinkResult[] = [];
    setIsSubmitting(true);
    setBulkProgress({ done: 0, total: targets.length, failed });
    try {
      for (let i = 0; i < targets.length; i += INVITE_BATCH_SIZE) {
        const userIds = targets.slice(i, i + INVITE_BATCH_SIZE);
        try {
          const res = await api.post<{ data: { results: LinkResult[] } }>(`${USER_PATH}/invite`, { userIds });
          failed.push(...res.data.results.filter((r) => !r.ok));
        } catch (err) {
          failed.push(...userIds.map((userId) => ({ userId, email: rows.find((u) => u.id === userId)?.email ?? "", ok: false, error: errorMessage(err, "Request failed") })));
        }
        setBulkProgress({ done: Math.min(i + INVITE_BATCH_SIZE, targets.length), total: targets.length, failed: [...failed] });
      }
    } finally {
      setIsSubmitting(false);
      refreshUsers();
    }
  };

  const handleCopy = async () => {
    if (!revealed) return;
    try {
      await navigator.clipboard.writeText(revealed.password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked (permissions / insecure context) — the password stays visible to copy by hand.
    }
  };

  const iconButton =
    "rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#1a6b3c] dark:hover:bg-green-900/30 dark:hover:text-green-300";

  const columns: Column<AdminUser>[] = [
    {
      key: "fullName",
      header: "Name",
      cellClassName: "font-medium text-slate-900 dark:text-white",
      render: (u) => (
        <span className="inline-flex items-center gap-2">
          {u.fullName}
          {u.id === currentUserId && (
            <span className="rounded-full bg-[#155e3a]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#1a6b3c] dark:bg-[#4ade80]/10 dark:text-[#4ade80]">
              You
            </span>
          )}
        </span>
      ),
    },
    { key: "email", header: "Email" },
    {
      key: "roleName",
      header: "Role",
      render: (u) => (
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-green-900/30 dark:text-slate-200">
          {roleLabel(u.roleName)}
        </span>
      ),
    },
    {
      key: "city",
      header: "City",
      render: (u) => u.cityName ?? (u.roleName && ADMIN_ROLES.includes(u.roleName) ? "All cities" : "—"),
    },
    {
      key: "status",
      header: "Status",
      render: (u) => {
        const status = userAccessStatus(u);
        return (
          <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[status]}`}>
            {USER_ACCESS_STATUS_LABEL[status]}
          </span>
        );
      },
    },
    { key: "lastLoginAt", header: "Last Login", render: (u) => formatDateTime(u.lastLoginAt) },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (u) => (
        <div className="flex justify-end gap-1">
          {u.id !== currentUserId && (
            <>
              <button
                type="button"
                onClick={() => setLinking(u)}
                className={iconButton}
                title={userAccessStatus(u) === "active" || userAccessStatus(u) === "reset_sent" ? "Send reset link" : "Send invite"}
              >
                <Mail className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => setResetting(u)} className={iconButton} title="Generate password">
                <KeyRound className="h-4 w-4" />
              </button>
            </>
          )}
          <button type="button" onClick={() => openEditModal(u)} className={iconButton} title="Edit">
            <Pencil className="h-4 w-4" />
          </button>
          {u.id !== currentUserId && (
            <button
              type="button"
              onClick={() => setDeleting(u)}
              className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30 dark:hover:text-rose-400"
              title="Delete"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      ),
    },
  ];

  if (!isAuthorized) return null;

  const linkIsReset = linking ? ["active", "reset_sent"].includes(userAccessStatus(linking)) : false;

  const modalTitle = revealed
    ? "New Password"
    : isBulkInviteOpen
      ? "Send Invites"
      : linking
        ? linkIsReset ? "Send Reset Link" : "Send Invite"
        : resetting
      ? "Generate Password"
      : deleting
        ? "Delete User"
        : editing
          ? isConfirmingEdit ? "Confirm Changes" : "Edit User"
          : "Add User";

  const isModalOpen = isFormOpen || deleting || resetting || revealed || linking || isBulkInviteOpen;

  return (
    <>
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Users</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Manage who can sign in to the admin space, their roles and passwords.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {pendingInvites.length > 0 && (
            <button
              type="button"
              onClick={() => setIsBulkInviteOpen(true)}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:text-[#1a6b3c] dark:border-green-800/40 dark:bg-[#0f2818] dark:text-slate-200"
            >
              <Send className="h-4 w-4" />
              Send Invites ({pendingInvites.length})
            </button>
          )}
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#1a6b3c] to-[#166534] px-4 py-2.5 text-sm font-semibold text-white shadow-md"
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} />
            Add User
          </button>
        </div>
      </div>

      <div className="mt-6">
        <DataTable
          columns={columns}
          data={filteredRows}
          rowKey={(u) => u.id}
          isLoading={isLoading}
          error={loadError}
          onRetry={load}
          emptyMessage="No users found."
          resetKey={`${search}|${roleFilter}|${statusFilter}`}
          toolbar={
            <>
              <div className="relative w-full md:w-72">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder-slate-400 transition-all focus:outline-none focus:ring-2 focus:ring-[#22c55e]"
                  placeholder="Search by name or email..."
                  type="text"
                />
              </div>

              <div className="flex items-center gap-2">
                <ListFilter className="h-4 w-4 text-slate-400" />
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as Role | "All")}
                  className="cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-900"
                >
                  <option value="All">All Roles</option>
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {roleLabel(r)}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as UserAccessStatus | "All")}
                  aria-label="Filter by status"
                  className="cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-900"
                >
                  <option value="All">All Statuses</option>
                  {(Object.keys(USER_ACCESS_STATUS_LABEL) as UserAccessStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {USER_ACCESS_STATUS_LABEL[st]}
                    </option>
                  ))}
                </select>
              </div>
            </>
          }
        />
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          {/* The password reveal can't be dismissed by a stray backdrop click — the password would be lost. */}
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={revealed || (bulkProgress && isSubmitting) ? undefined : closeModals} />
          <div className="relative flex w-[95vw] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:w-[520px] dark:border-green-800/30 dark:bg-[#0f2818]">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-green-800/30">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">{modalTitle}</h3>
              <button type="button" onClick={closeModals} disabled={Boolean(bulkProgress && isSubmitting)} className="rounded-full p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-green-900/30">
                <X className="h-5 w-5" />
              </button>
            </div>

            {revealed ? (
              <div className="space-y-5 p-6">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  New password for 
                  <span className="font-semibold text-slate-900 dark:text-white">{revealed.fullName}</span> ({revealed.email}).
                  Share this password with them securely.
                </p>
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 pl-4 dark:border-green-800/40 dark:bg-green-950/30">
                  <code className="flex-1 select-all break-all font-mono text-base tracking-wider text-slate-900 dark:text-white">{revealed.password}</code>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:text-[#1a6b3c] dark:border-green-800/40 dark:bg-[#0f2818] dark:text-slate-200"
                  >
                    {copied ? <Check className="h-4 w-4 text-[#1a6b3c] dark:text-[#4ade80]" /> : <Copy className="h-4 w-4" />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
                <div className="flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>This password won&apos;t be shown again. They can change it after signing in from the user menu. Prefer &quot;Send reset link&quot; when email works.</span>
                </div>
                <div className="flex justify-end pt-2">
                  <button type="button" onClick={closeModals} className="rounded-xl bg-gradient-to-r from-[#1a6b3c] to-[#166534] px-5 py-2.5 text-sm font-semibold text-white">
                    Done
                  </button>
                </div>
              </div>
            ) : isBulkInviteOpen ? (
              <div className="space-y-5 p-6">
                {!bulkProgress ? (
                  <div className="py-4 text-center">
                    <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-green-100 dark:bg-green-900/40">
                      <Send className="h-6 w-6 text-[#1a6b3c] dark:text-green-300" />
                    </div>
                    <h4 className="mb-2 text-lg font-semibold text-slate-900 dark:text-white">
                      Email invites to {pendingInvites.length} user{pendingInvites.length === 1 ? "" : "s"}?
                    </h4>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Everyone who is <strong>Not invited</strong> or whose <strong>invite expired</strong> gets a link to set their password (valid 7 days). Keep this window open until it finishes.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 py-2">
                    <div className="flex justify-between text-sm text-slate-700 dark:text-slate-200">
                      <span>{isSubmitting ? "Sending…" : "Finished"}</span>
                      <span>
                        {bulkProgress.done} / {bulkProgress.total}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-green-950/40">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#1a6b3c] to-[#22c55e] transition-all"
                        style={{ width: `${bulkProgress.total ? (bulkProgress.done / bulkProgress.total) * 100 : 0}%` }}
                      />
                    </div>
                    {!isSubmitting && (
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        Sent {bulkProgress.total - bulkProgress.failed.length}
                        {bulkProgress.failed.length > 0 && `, ${bulkProgress.failed.length} failed`}.
                      </p>
                    )}
                    {bulkProgress.failed.length > 0 && (
                      <div className="max-h-40 overflow-y-auto rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900/40 dark:bg-rose-950/30 dark:text-rose-300">
                        {bulkProgress.failed.map((f) => (
                          <div key={f.userId}>
                            {f.email || `User #${f.userId}`}: {f.error}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <div className="flex justify-end gap-3 pt-2">
                  {!bulkProgress ? (
                    <>
                      <button type="button" onClick={closeModals} className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-medium text-slate-700">Cancel</button>
                      <button type="button" onClick={handleBulkInvite} className="rounded-xl bg-gradient-to-r from-[#1a6b3c] to-[#166534] px-5 py-2.5 text-sm font-semibold text-white">
                        Send Invites
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={closeModals} disabled={isSubmitting} className="rounded-xl bg-gradient-to-r from-[#1a6b3c] to-[#166534] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
                      Done
                    </button>
                  )}
                </div>
              </div>
            ) : linking ? (
              <div className="space-y-5 p-6">
                <div className="py-4 text-center">
                  <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-green-100 dark:bg-green-900/40">
                    <Mail className="h-6 w-6 text-[#1a6b3c] dark:text-green-300" />
                  </div>
                  <h4 className="mb-2 text-lg font-semibold text-slate-900 dark:text-white">
                    {linkIsReset ? `Reset password for ${linking.fullName}?` : `Invite ${linking.fullName}?`}
                  </h4>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {linkIsReset
                      ? `Their current password stops working and they're signed out everywhere right away. A link to choose a new password (valid 24 hours) is emailed to ${linking.email}.`
                      : `A link to set their password (valid 7 days) is emailed to ${linking.email}. Any earlier link stops working.`}
                  </p>
                </div>
                <div className="flex justify-end gap-3 pt-2">
                  <button type="button" onClick={closeModals} className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-medium text-slate-700">Cancel</button>
                  <button type="button" onClick={handleSendLink} disabled={isSubmitting} className="rounded-xl bg-gradient-to-r from-[#1a6b3c] to-[#166534] px-5 py-2.5 text-sm font-semibold text-white">
                    {isSubmitting ? "Sending..." : linkIsReset ? "Reset & Send Link" : "Send Invite"}
                  </button>
                </div>
              </div>
            ) : resetting ? (
              <div className="space-y-5 p-6">
                <div className="py-4 text-center">
                  <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-green-100 dark:bg-green-900/40">
                    <KeyRound className="h-6 w-6 text-[#1a6b3c] dark:text-green-300" />
                  </div>
                  <h4 className="mb-2 text-lg font-semibold text-slate-900 dark:text-white">Generate a password for {resetting.fullName}?</h4>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Use this only if email isn&apos;t reaching them. A password is generated and shown to you once for you to share. Their current password stops working and they&apos;re signed out everywhere.
                  </p>
                </div>
                <div className="flex justify-end gap-3 pt-2">
                  <button type="button" onClick={closeModals} className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-medium text-slate-700">Cancel</button>
                  <button type="button" onClick={handleSetPassword} disabled={isSubmitting} className="rounded-xl bg-gradient-to-r from-[#1a6b3c] to-[#166534] px-5 py-2.5 text-sm font-semibold text-white">
                    {isSubmitting ? "Generating..." : "Generate Password"}
                  </button>
                </div>
              </div>
            ) : deleting ? (
              <div className="space-y-5 p-6">
                <div className="py-4 text-center">
                  <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 dark:bg-rose-950/30">
                    <Trash2 className="h-6 w-6 text-rose-500 dark:text-rose-400" />
                  </div>
                  <h4 className="mb-2 text-lg font-semibold text-slate-900 dark:text-white">Delete {deleting.fullName}?</h4>
                  <p className="text-sm text-slate-500 dark:text-slate-400">They will no longer be able to sign in. This action cannot be undone.</p>
                </div>
                <div className="flex justify-end gap-3 pt-2">
                  <button type="button" onClick={closeModals} className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-medium text-slate-700">Cancel</button>
                  <button type="button" onClick={handleDelete} disabled={isSubmitting} className="rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white">
                    {isSubmitting ? "Deleting..." : "Yes, Delete"}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="space-y-5 p-6">
                {isConfirmingEdit ? (
                  <div className="py-4 text-center">
                    <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-green-100 dark:bg-green-900/40">
                      <Info className="h-7 w-7 text-[#1a6b3c] dark:text-green-300" />
                    </div>
                    <h4 className="mb-2 text-lg font-semibold text-slate-900 dark:text-white">Are you sure?</h4>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      You are about to save changes. Changing someone&apos;s role, city or email signs them out; they&apos;ll pick up the change when they sign in again.
                    </p>
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">Full Name <span className="text-rose-500">*</span></label>
                      <input
                        type="text"
                        value={formData.fullName}
                        onChange={(e) => setFormData((p) => ({ ...p, fullName: e.target.value }))}
                        onBlur={() => touch("fullName")}
                        className={`${inputBase} ${inputBorder(Boolean(visibleError("fullName")))}`}
                        placeholder="e.g. Priya Sharma"
                      />
                      {visibleError("fullName") && <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{visibleError("fullName")}</p>}
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">Email <span className="text-rose-500">*</span></label>
                      <input
                        type="email"
                        value={formData.email}
                        onChange={(e) => setFormData((p) => ({ ...p, email: e.target.value }))}
                        onBlur={() => touch("email")}
                        className={`${inputBase} ${inputBorder(Boolean(visibleError("email")))}`}
                        placeholder="e.g. priya@robinhoodarmy.com"
                      />
                      {visibleError("email") && <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{visibleError("email")}</p>}
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">Role <span className="text-rose-500">*</span></label>
                      <select
                        value={formData.roleName}
                        onChange={(e) => setFormData((p) => ({ ...p, roleName: e.target.value as Role }))}
                        onBlur={() => touch("roleName")}
                        disabled={isEditingSelf}
                        className={`${inputBase} ${inputBorder(Boolean(visibleError("roleName")))} cursor-pointer`}
                      >
                        <option value="" disabled>
                          Select a role
                        </option>
                        {ALL_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {roleLabel(r)}
                          </option>
                        ))}
                      </select>
                      {isEditingSelf && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">You can&apos;t change your own role.</p>}
                      {visibleError("roleName") && <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{visibleError("roleName")}</p>}
                    </div>

                    {formData.roleName !== "" && (
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          City {cityRequired ? <span className="text-rose-500">*</span> : <span className="font-normal text-slate-400">(optional)</span>}
                        </label>
                        <select
                          value={formData.cityId}
                          onChange={(e) => setFormData((p) => ({ ...p, cityId: e.target.value }))}
                          onBlur={() => touch("cityId")}
                          className={`${inputBase} ${inputBorder(Boolean(visibleError("cityId")))} cursor-pointer`}
                        >
                          <option value="" disabled={cityRequired}>
                            {cityRequired ? "Select a city" : "No city"}
                          </option>
                          {cities.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.cityName}
                            </option>
                          ))}
                        </select>
                        {cityRequired && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">This user will only see data for this city.</p>}
                        {visibleError("cityId") && <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{visibleError("cityId")}</p>}
                      </div>
                    )}

                    {!editing && (
                      <label className="flex cursor-pointer gap-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-green-950/30 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={formData.sendInvite}
                          onChange={(e) => setFormData((p) => ({ ...p, sendInvite: e.target.checked }))}
                          className="mt-0.5 h-4 w-4 accent-[#166534]"
                        />
                        <span>
                          <span className="font-semibold text-slate-800 dark:text-slate-100">Email an invite now</span>
                          <br />
                          They get a link to set their own password (valid 7 days). Untick to invite later, e.g. in bulk.
                        </span>
                      </label>
                    )}
                  </>
                )}

                <div className="flex justify-end gap-3 pt-2">
                  <button type="button" onClick={() => (isConfirmingEdit ? setIsConfirmingEdit(false) : closeModals())} className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-medium text-slate-700">
                    {isConfirmingEdit ? "Back" : "Cancel"}
                  </button>
                  <button type="submit" disabled={isSubmitting} className="rounded-xl bg-gradient-to-r from-[#1a6b3c] to-[#166534] px-5 py-2.5 text-sm font-semibold text-white">
                    {isSubmitting ? (editing ? "Saving..." : "Adding...") : isConfirmingEdit ? "Confirm & Save" : editing ? "Save Changes" : "Add User"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
