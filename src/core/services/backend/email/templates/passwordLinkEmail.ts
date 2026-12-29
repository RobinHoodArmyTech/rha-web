import type { PasswordTokenPurpose } from "@/lib/passwordToken";

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const COPY: Record<PasswordTokenPurpose, { subject: string; intro: string; cta: string; validity: string }> = {
  invite: {
    subject: "You're invited to the Robin Hood Army admin console",
    intro: "An account has been created for you on the Robin Hood Army admin console. Set your password to get started.",
    cta: "Set your password",
    validity: "This link works once and expires in 7 days.",
  },
  reset: {
    subject: "Reset your Robin Hood Army admin console password",
    intro: "An administrator has reset the password for your Robin Hood Army admin console account. Your old password no longer works.",
    cta: "Choose a new password",
    validity: "This link works once and expires in 24 hours.",
  },
};

export function passwordLinkEmail({
  purpose,
  fullName,
  email,
  link,
}: {
  purpose: PasswordTokenPurpose;
  fullName: string;
  email: string;
  link: string;
}) {
  const copy = COPY[purpose];
  const href = escapeHtml(link);
  return {
    subject: copy.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; color: #333;">
        <p>Hi ${escapeHtml(fullName)},</p>
        <p>${copy.intro}</p>
        <p>Your sign-in email is <strong>${escapeHtml(email)}</strong>.</p>
        <p style="margin: 28px 0;">
          <a href="${href}" style="background: #166534; color: #fff; padding: 12px 22px; border-radius: 10px; text-decoration: none; font-weight: bold;">${copy.cta}</a>
        </p>
        <p style="font-size: 13px; color: #666;">${copy.validity} If the button doesn't work, paste this link into your browser:<br />${href}</p>
        <p style="font-size: 13px; color: #666;">If you weren't expecting this email, you can ignore it.</p>
        <p>— Robin Hood Army</p>
      </div>
    `,
  };
}
