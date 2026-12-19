import { useState } from "react";
import { Copy, Eye, EyeOff, KeyRound } from "lucide-react";
import type { AdminUser } from "@/lib/adminApi";
import { generateOrgUserPassword, passwordsMatch } from "@/features/organizations/orgPassword";

function PasswordField({
  label,
  value,
  visible,
  onChange,
  onToggleVisible,
}: {
  label: string;
  value: string;
  visible: boolean;
  onChange: (value: string) => void;
  onToggleVisible: () => void;
}) {
  return (
    <label className="mb-3 block text-xs font-medium text-slate-600 dark:text-slate-300">
      {label}
      <div className="relative mt-1">
        <input
          className="input w-full pr-10"
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="btn-ghost absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 p-0"
          onClick={onToggleVisible}
          aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </label>
  );
}

type Props = {
  user: AdminUser;
  isPending: boolean;
  error: string;
  resultPassword: string | null;
  onClose: () => void;
  onSubmit: (payload: { generate: boolean; password: string; confirm_password: string }) => void;
};

export function OrgResetPasswordModal({
  user,
  isPending,
  error,
  resultPassword,
  onClose,
  onSubmit,
}: Props) {
  const [mode, setMode] = useState<"define" | "generate">("define");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [localError, setLocalError] = useState("");
  const [copied, setCopied] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const applyGenerated = () => {
    const next = generateOrgUserPassword();
    setPassword(next);
    setConfirm(next);
    setLocalError("");
  };

  const handleSubmit = () => {
    setLocalError("");
    if (password.length < 8) {
      setLocalError("Le mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    if (!passwordsMatch(password, confirm)) {
      setLocalError("La confirmation du mot de passe ne correspond pas.");
      return;
    }
    onSubmit({ generate: false, password, confirm_password: confirm });
  };

  const copyResult = async () => {
    if (!resultPassword) return;
    try {
      await navigator.clipboard.writeText(resultPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl border border-border-soft bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h3 className="m-0 flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-slate-100">
              <KeyRound size={20} className="text-brand-purple-600" />
              Réinitialiser le mot de passe
            </h3>
            <p className="m-0 mt-1 text-sm text-slate-500">
              {user.full_name || user.email} · {user.email}
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost h-9 w-9 p-0" aria-label="Fermer">
            ×
          </button>
        </div>

        {resultPassword ? (
          <div className="grid gap-3">
            <p className="m-0 text-sm text-slate-600 dark:text-slate-300">
              Mot de passe mis à jour. Copiez-le maintenant pour vous connecter au compte client. Il ne sera plus
              réaffiché.
            </p>
            <div className="flex items-center gap-2 rounded-xl border border-border-soft bg-neutral-1 px-3 py-2">
              <span className="flex-1 break-all font-mono text-sm text-neutral-9">{resultPassword}</span>
              <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => void copyResult()}>
                <Copy size={14} className="mr-1 inline" />
                {copied ? "Copié" : "Copier"}
              </button>
            </div>
            <div className="flex justify-end">
              <button type="button" className="btn-magenta" onClick={onClose}>
                Fermer
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">
              Définissez un mot de passe ou générez-en un, confirmez-le, puis utilisez-le pour diagnostiquer le compte
              client. Les sessions en cours seront invalidées.
            </p>

            <div className="mb-4 flex gap-2">
              <button
                type="button"
                className={`btn-secondary flex-1 text-xs ${mode === "define" ? "ring-2 ring-brand-purple-400" : ""}`}
                onClick={() => setMode("define")}
              >
                Définir
              </button>
              <button
                type="button"
                className={`btn-secondary flex-1 text-xs ${mode === "generate" ? "ring-2 ring-brand-purple-400" : ""}`}
                onClick={() => {
                  setMode("generate");
                  applyGenerated();
                }}
              >
                Générer
              </button>
            </div>

            {mode === "generate" ? (
              <button type="button" className="btn-secondary mb-3 w-full text-xs" onClick={applyGenerated}>
                Régénérer
              </button>
            ) : null}

            <PasswordField
              label="Nouveau mot de passe"
              value={password}
              visible={showPassword}
              onChange={setPassword}
              onToggleVisible={() => setShowPassword((v) => !v)}
            />
            <PasswordField
              label="Confirmer le mot de passe"
              value={confirm}
              visible={showConfirm}
              onChange={setConfirm}
              onToggleVisible={() => setShowConfirm((v) => !v)}
            />

            {localError || error ? (
              <p className="mb-3 text-sm text-red-700 dark:text-red-300">{localError || error}</p>
            ) : null}

            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={onClose} disabled={isPending}>
                Annuler
              </button>
              <button type="button" className="btn-magenta" onClick={handleSubmit} disabled={isPending}>
                Continuer
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
