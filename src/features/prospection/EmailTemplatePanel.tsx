import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useConfirmDialog } from "@/hooks/useConfirmDialog";
import { adminApi, type ProspectionEmailTemplate } from "@/lib/adminApi";
import { getErrorMessage } from "@/lib/ui";

const FIELDS: { key: keyof Omit<ProspectionEmailTemplate, "updated_at">; label: string; rows?: number }[] = [
  { key: "subject_initial", label: "Objet — premier contact" },
  { key: "subject_relance_1", label: "Objet — relance J+7" },
  { key: "subject_relance_2", label: "Objet — relance J+30" },
  { key: "greeting", label: "Salutation" },
  { key: "opening_initial", label: "Ouverture — premier contact", rows: 3 },
  { key: "opening_relance_1", label: "Ouverture — relance J+7", rows: 3 },
  { key: "opening_relance_2", label: "Ouverture — relance J+30", rows: 3 },
  { key: "paragraph_cabinet", label: "Paragraphe cabinet", rows: 3 },
  { key: "paragraph_product", label: "Paragraphe produit", rows: 3 },
  { key: "paragraph_collab", label: "Paragraphe collaboration", rows: 3 },
  { key: "paragraph_trial", label: "Paragraphe essai", rows: 2 },
  { key: "paragraph_meeting", label: "Paragraphe rendez-vous", rows: 3 },
  { key: "paragraph_closing", label: "Formule de politesse", rows: 2 },
  { key: "signature_name", label: "Signature — nom" },
  { key: "signature_role", label: "Signature — fonction" },
  { key: "signature_phone", label: "Signature — téléphone" },
  { key: "signature_site", label: "Signature — site" },
];

type Draft = Omit<ProspectionEmailTemplate, "updated_at">;

function toDraft(data: ProspectionEmailTemplate): Draft {
  const { updated_at: _updated, ...rest } = data;
  return rest;
}

export function EmailTemplatePanel() {
  const queryClient = useQueryClient();
  const { ask, close, renderDialog } = useConfirmDialog();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const query = useQuery({
    queryKey: ["prospection-email-template"],
    queryFn: () => adminApi.prospectionEmailTemplate(),
  });

  useEffect(() => {
    if (query.data) setDraft(toDraft(query.data));
  }, [query.data]);

  const saveMutation = useMutation({
    mutationFn: (payload: Draft) => adminApi.updateProspectionEmailTemplate(payload),
    onSuccess: async (saved) => {
      setError("");
      setInfo("Modèle enregistré. Les prochains envois et l’aperçu utilisent ce texte.");
      setDraft(toDraft(saved));
      queryClient.setQueryData(["prospection-email-template"], saved);
      await queryClient.invalidateQueries({ queryKey: ["prospection-email-preview"] });
    },
    onError: (err: unknown) => {
      setInfo("");
      setError(getErrorMessage(err));
    },
  });

  const resetMutation = useMutation({
    mutationFn: () =>
      adminApi.updateProspectionEmailTemplate(
        Object.fromEntries(FIELDS.map((field) => [field.key, ""])) as Partial<ProspectionEmailTemplate>,
      ),
    onSuccess: async (saved) => {
      close();
      setError("");
      setInfo("Texte d’origine rétabli.");
      setDraft(toDraft(saved));
      queryClient.setQueryData(["prospection-email-template"], saved);
      await queryClient.invalidateQueries({ queryKey: ["prospection-email-preview"] });
    },
    onError: (err: unknown) => {
      close();
      setInfo("");
      setError(getErrorMessage(err));
    },
  });

  return (
    <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <button
        type="button"
        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span>Modèle du courrier de partenariat</span>
        <span className="inline-flex items-center gap-1 text-xs font-normal text-neutral-6">
          {open ? "Masquer" : "Voir modèle"}
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </span>
      </button>
      {open ? (
        <div className="space-y-3 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="space-y-1 text-xs text-neutral-6">
            <p>Ces textes sont ceux envoyés aujourd’hui. Vous pouvez les modifier, y compris la signature.</p>
            <p>
              {"{nom}"} est le nom du cabinet. {"{site}"} est le site de la signature.
              « Signature — nom » peut rester vide : le nom n’apparaît que s’il est renseigné.
              Les autres champs vidés reprennent la valeur d’origine.
            </p>
          </div>
          {query.isError ? (
            <p className="text-xs text-red-700">Modèle indisponible : {getErrorMessage(query.error)}</p>
          ) : null}
          {draft ? (
            <div className="grid gap-3 md:grid-cols-2">
              {FIELDS.map((field) => (
                <label key={field.key} className="block text-xs font-medium">
                  {field.label}
                  {field.rows ? (
                    <textarea
                      className="mt-1 w-full rounded-lg border border-neutral-4 px-2 py-1 text-sm"
                      rows={field.rows}
                      value={draft[field.key]}
                      onChange={(e) => setDraft({ ...draft, [field.key]: e.target.value })}
                    />
                  ) : (
                    <input
                      className="mt-1 h-9 w-full rounded-lg border border-neutral-4 px-2 text-sm"
                      value={draft[field.key]}
                      onChange={(e) => setDraft({ ...draft, [field.key]: e.target.value })}
                    />
                  )}
                </label>
              ))}
            </div>
          ) : (
            <p className="text-xs text-neutral-6">Chargement du modèle…</p>
          )}
          {error ? <p className="text-xs text-red-700">{error}</p> : null}
          {info ? <p className="text-xs text-emerald-700">{info}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={!draft || saveMutation.isPending || resetMutation.isPending}
              onClick={() => draft && saveMutation.mutate(draft)}
            >
              {saveMutation.isPending ? "Enregistrement…" : "Enregistrer le modèle"}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={resetMutation.isPending || saveMutation.isPending}
              onClick={() =>
                ask({
                  title: "Rétablir le texte d’origine ?",
                  description:
                    "Le modèle reprendra les textes d’origine. Le nom de signature restera vide, et le téléphone redeviendra +229 01 96 06 24 48.",
                  confirmText: "Rétablir",
                  action: () => resetMutation.mutate(),
                })
              }
            >
              Rétablir le texte d’origine
            </button>
          </div>
        </div>
      ) : null}
      {renderDialog(resetMutation.isPending)}
    </section>
  );
}
