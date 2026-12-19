import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, Plus, Send, X } from "lucide-react";
import { FilterBar, FilterButton, FilterSelect, SearchInput } from "@/components/ui/FilterBar";
import { ListPageShell, PageHeader } from "@/components/ui/PageHeader";
import { useConfirmDialog } from "@/hooks/useConfirmDialog";
import {
  adminApi,
  type ProspectionCabinet,
  type ProspectionCabinetCreate,
} from "@/lib/adminApi";
import { getErrorMessage } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { EmailTemplatePanel } from "./EmailTemplatePanel";

const STATUT_OPTIONS = [
  { value: "nouveau", label: "Nouveau" },
  { value: "email_manquant", label: "Email manquant" },
  { value: "email_a_verifier", label: "Email à vérifier" },
  { value: "pret", label: "Prêt à envoyer" },
  { value: "contacte", label: "Contacté" },
  { value: "relance_1", label: "Relancé (1)" },
  { value: "relance_2", label: "Relancé (2)" },
  { value: "repondu", label: "A répondu" },
  { value: "partenaire", label: "Partenaire" },
  { value: "refuse", label: "Refusé" },
];

const STATUT_CLASS: Record<string, string> = {
  nouveau: "bg-slate-100 text-slate-800",
  email_manquant: "bg-amber-100 text-amber-900",
  email_a_verifier: "bg-orange-100 text-orange-900",
  pret: "bg-sky-100 text-sky-900",
  contacte: "bg-indigo-100 text-indigo-900",
  relance_1: "bg-violet-100 text-violet-900",
  relance_2: "bg-purple-100 text-purple-900",
  repondu: "bg-emerald-100 text-emerald-900",
  partenaire: "bg-green-100 text-green-900",
  refuse: "bg-red-100 text-red-800",
};

const PAYS_CHOICES = [
  "Bénin",
  "Côte d'Ivoire",
  "Togo",
  "Sénégal",
  "Mali",
  "Burkina Faso",
  "Niger",
  "Guinée",
  "Cameroun",
];

function statutLabel(value: string) {
  return STATUT_OPTIONS.find((item) => item.value === value)?.label ?? value;
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
}

function looksLikeEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

const STOPPED = new Set(["repondu", "refuse", "partenaire"]);
const EMAIL_PENDING = new Set(["email_manquant", "email_a_verifier"]);

const LOG_LABEL: Record<string, string> = {
  envoi_initial: "Envoi initial",
  relance_1: "Relance J+7",
  relance_2: "Relance J+30",
  reponse: "Réponse reçue",
};

function addDays(value: string, days: number) {
  const date = new Date(value);
  date.setDate(date.getDate() + days);
  return date;
}

function daysUntil(date: Date) {
  return Math.ceil((date.getTime() - Date.now()) / 86_400_000);
}

type Cadence = { kind: "email" | "send" | "wait" | "due" | "done"; label: string };

function waitLabel(days: number, autoRelances: boolean) {
  const when = days <= 1 ? "demain" : `dans ${days} j`;
  return autoRelances ? `Relance auto ${when}` : `Relance manuelle ${when}`;
}

function cabinetCadence(cabinet: ProspectionCabinet, autoRelances: boolean): Cadence {
  if (EMAIL_PENDING.has(cabinet.statut) && !looksLikeEmail(cabinet.email)) {
    return { kind: "email", label: "Email à compléter" };
  }
  if (STOPPED.has(cabinet.statut)) {
    return { kind: "done", label: statutLabel(cabinet.statut) };
  }
  if (!cabinet.date_envoi) {
    return { kind: "send", label: "Premier envoi à valider" };
  }
  if (!cabinet.date_relance_1) {
    const when = addDays(cabinet.date_envoi, 7);
    if (when.getTime() <= Date.now()) return { kind: "due", label: "Relance 1 due" };
    const n = daysUntil(when);
    return { kind: "wait", label: waitLabel(n, autoRelances) };
  }
  if (!cabinet.date_relance_2) {
    const when = addDays(cabinet.date_envoi, 30);
    if (when.getTime() <= Date.now()) return { kind: "due", label: "Relance 2 due" };
    const n = daysUntil(when);
    return { kind: "wait", label: waitLabel(n, autoRelances) };
  }
  return { kind: "done", label: "Cadence terminée" };
}

const CADENCE_CLASS: Record<Cadence["kind"], string> = {
  email: "bg-amber-100 text-amber-900",
  send: "bg-sky-100 text-sky-900",
  wait: "bg-slate-100 text-slate-700",
  due: "bg-orange-100 text-orange-900",
  done: "bg-emerald-50 text-emerald-800",
};

export function ProspectionPage() {
  const queryClient = useQueryClient();
  const [pays, setPays] = useState("");
  const [statut, setStatut] = useState("");
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkStatut, setBulkStatut] = useState("contacte");
  const [bulkActionProgress, setBulkActionProgress] = useState<{ done: number; total: number } | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [pageError, setPageError] = useState("");
  const [pageInfo, setPageInfo] = useState("");

  const listQuery = useQuery({
    queryKey: ["prospection-cabinets", pays, statut, q],
    queryFn: () =>
      adminApi.prospectionCabinets({
        pays: pays || undefined,
        statut: statut || undefined,
        q: q || undefined,
      }),
  });

  const statsQuery = useQuery({
    queryKey: ["prospection-stats"],
    queryFn: () => adminApi.prospectionStats(),
  });

  const automationQuery = useQuery({
    queryKey: ["prospection-automation"],
    queryFn: () => adminApi.prospectionAutomation(),
  });
  const automation = automationQuery.data;
  const autoRelances = automation?.auto_relances ?? true;
  const readyCount = automation?.ready_count ?? 0;
  const templateQuery = useQuery({
    queryKey: ["prospection-email-template"],
    queryFn: () => adminApi.prospectionEmailTemplate(),
  });
  const repliesSync = useQuery({
    queryKey: ["prospection-sync-replies"],
    queryFn: () => adminApi.syncProspectionReplies(),
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    if (repliesSync.isSuccess) {
      void queryClient.invalidateQueries({ queryKey: ["prospection-cabinets"] });
      void queryClient.invalidateQueries({ queryKey: ["prospection-stats"] });
    }
  }, [repliesSync.isSuccess, repliesSync.dataUpdatedAt, queryClient]);

  const cabinets = listQuery.data ?? [];
  const selected = cabinets.find((item) => item.id === selectedId) ?? null;
  const paysOptions = useMemo(() => {
    const fromList = (listQuery.data ?? []).map((item) => item.pays);
    const values = [...new Set([...PAYS_CHOICES, ...fromList].filter(Boolean))];
    return values.sort((a, b) => a.localeCompare(b, "fr")).map((value) => ({ value, label: value }));
  }, [listQuery.data]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["prospection-cabinets"] });
    await queryClient.invalidateQueries({ queryKey: ["prospection-stats"] });
    await queryClient.invalidateQueries({ queryKey: ["prospection-automation"] });
  };

  const { ask, close, renderDialog } = useConfirmDialog();
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);

  const automationMutation = useMutation({
    mutationFn: adminApi.updateProspectionAutomation,
    onSuccess: (updated) => {
      setPageError("");
      queryClient.setQueryData(["prospection-automation"], updated);
    },
    onError: (err: unknown) => setPageError(getErrorMessage(err)),
  });

  const bulkSend = useMutation({
    mutationFn: async () => {
      let sent = 0;
      const failed: string[] = [];
      let refused = 0;
      let afterId = 0;
      let remaining = readyCount;
      let interrupted = "";
      setBulkProgress({ done: 0, total: readyCount });
      while (remaining > 0) {
        try {
          const batch = await adminApi.sendProspectionReadyBatch(afterId);
          const errors = batch.results.filter((row) => row.status !== "envoyé");
          sent += batch.results.length - errors.length;
          failed.push(...errors.map((row) => `${row.nom_cabinet} — ${row.status.replace(/^erreur: /, "")}`));
          refused += errors.filter((row) => row.address_refused).length;
          afterId = batch.last_id;
          remaining = batch.remaining;
          const done = sent + failed.length;
          setBulkProgress({ done, total: done + remaining });
          // Tout un lot en échec : la boîte d'envoi est probablement en panne, inutile d'insister.
          const outages = errors.filter((row) => !row.address_refused);
          if (remaining > 0 && outages.length > 1 && outages.length === batch.results.length) {
            interrupted = "Envoi interrompu : plusieurs échecs de suite.";
            break;
          }
        } catch (err) {
          interrupted = `Envoi interrompu : ${getErrorMessage(err)}`;
          break;
        }
      }
      return { sent, failed, refused, interrupted };
    },
    onSuccess: ({ sent, failed, refused, interrupted }) => {
      setPageInfo(sent > 0 ? `${sent} email${sent > 1 ? "s" : ""} envoyé${sent > 1 ? "s" : ""}.` : "");
      setPageError(
        [
          interrupted,
          failed.length ? `Non envoyés (${failed.length}) :\n${failed.join("\n")}` : "",
          refused ? `Adresses refusées : ${refused}, à corriger dans « Email à vérifier ».` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    },
    onSettled: async () => {
      setBulkProgress(null);
      await refresh();
    },
  });

  const allVisibleSelected = cabinets.length > 0 && cabinets.every((item) => selectedIds.has(item.id));
  const toggleSelectAll = () => {
    setSelectedIds(allVisibleSelected ? new Set() : new Set(cabinets.map((item) => item.id)));
  };
  const toggleSelected = (id: number, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const bulkStatusMutation = useMutation({
    mutationFn: async (nextStatut: string) => {
      const ids = [...selectedIds];
      setBulkActionProgress({ done: 0, total: ids.length });
      const failed: string[] = [];
      for (const [index, id] of ids.entries()) {
        const cabinet = cabinets.find((item) => item.id === id);
        try {
          await adminApi.updateProspectionCabinet(id, { statut: nextStatut });
        } catch (err) {
          failed.push(`${cabinet?.nom_cabinet ?? id} — ${getErrorMessage(err)}`);
        }
        setBulkActionProgress({ done: index + 1, total: ids.length });
      }
      return { total: ids.length, failed };
    },
    onSuccess: ({ total, failed }) => {
      setPageInfo(`${total - failed.length}/${total} cabinet${total > 1 ? "s" : ""} passé${total > 1 ? "s" : ""} en « ${statutLabel(bulkStatut)} ».`);
      setPageError(failed.length ? `Échecs (${failed.length}) :\n${failed.join("\n")}` : "");
    },
    onSettled: async () => {
      setBulkActionProgress(null);
      setSelectedIds(new Set());
      await refresh();
    },
  });

  const bulkResendMutation = useMutation({
    mutationFn: async () => {
      const idsToSend = [...selectedIds].filter((id) => {
        const cabinet = cabinets.find((item) => item.id === id);
        return cabinet && looksLikeEmail(cabinet.email) && cabinet.statut !== "refuse";
      });
      const skipped = selectedIds.size - idsToSend.length;
      setBulkActionProgress({ done: 0, total: idsToSend.length });
      const failed: string[] = [];
      let sent = 0;
      for (const [index, id] of idsToSend.entries()) {
        const cabinet = cabinets.find((item) => item.id === id);
        try {
          await adminApi.sendProspectionCabinetEmail(id);
          sent += 1;
        } catch (err) {
          failed.push(`${cabinet?.nom_cabinet ?? id} — ${getErrorMessage(err)}`);
        }
        setBulkActionProgress({ done: index + 1, total: idsToSend.length });
      }
      return { sent, failed, skipped };
    },
    onSuccess: ({ sent, failed, skipped }) => {
      setPageInfo(sent > 0 ? `${sent} email${sent > 1 ? "s" : ""} envoyé${sent > 1 ? "s" : ""} à la sélection.` : "");
      setPageError(
        [
          failed.length ? `Non envoyés (${failed.length}) :\n${failed.join("\n")}` : "",
          skipped > 0 ? `${skipped} cabinet${skipped > 1 ? "s" : ""} ignoré${skipped > 1 ? "s" : ""} (email invalide ou refusé).` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    },
    onSettled: async () => {
      setBulkActionProgress(null);
      setSelectedIds(new Set());
      await refresh();
    },
  });

  const previewSend = useMutation({
    mutationFn: () => adminApi.sendProspectionPreview(selectedId ?? undefined),
    onSuccess: (result) => {
      setPageError("");
      setPageInfo(`Aperçu envoyé à ${result.to}.`);
    },
    onError: (err: unknown) => {
      setPageInfo("");
      setPageError(getErrorMessage(err));
    },
  });

  return (
    <ListPageShell>
      <PageHeader
        title="Prospection cabinets comptables"
        description="Premier contact, puis relances à J+7 et J+30, puis plus rien. Les cases ci-dessous décident de ce qui part automatiquement."
        actions={
          <>
            <button
              type="button"
              className="btn-secondary"
              disabled={previewSend.isPending}
              title="Envoie le modèle à kadersaka@gmail.com, sans changer le statut du cabinet."
              onClick={() => previewSend.mutate()}
            >
              <Mail size={16} />
              {previewSend.isPending ? "Envoi de l’aperçu…" : "M’envoyer l’aperçu"}
            </button>
            <button type="button" className="btn-primary" onClick={() => setIsCreateOpen(true)}>
              <Plus size={16} />
              Ajouter un prospect
            </button>
          </>
        }
      />

      <EmailTemplatePanel />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-900">
        <fieldset
          className="flex flex-wrap items-center gap-x-6 gap-y-2"
          disabled={!automation || automationMutation.isPending}
        >
          <legend className="sr-only">Envoi automatique</legend>
          <span className="font-medium">Envoi automatique (chaque jour à 9h)</span>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={automation?.auto_premier_contact ?? false}
              onChange={(e) => {
                if (!e.target.checked) {
                  automationMutation.mutate({ auto_premier_contact: false });
                  return;
                }
                ask({
                  title: "Activer le premier contact automatique ?",
                  description:
                    "Chaque jour à 9h, les cabinets « Prêt à envoyer » recevront le courrier sans validation de votre part (30 par jour maximum).",
                  confirmText: "Activer",
                  action: () => {
                    close();
                    automationMutation.mutate({ auto_premier_contact: true });
                  },
                });
              }}
            />
            Premier contact aux cabinets prêts
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={autoRelances}
              onChange={(e) => automationMutation.mutate({ auto_relances: e.target.checked })}
            />
            Relances J+7 et J+30
          </label>
          {automationQuery.isError ? (
            <span className="text-xs text-red-700">Réglages indisponibles : {getErrorMessage(automationQuery.error)}</span>
          ) : null}
        </fieldset>
        <button
          type="button"
          className="text-xs text-primary-1 underline"
          disabled={repliesSync.isFetching}
          onClick={() => void repliesSync.refetch()}
        >
          {repliesSync.isFetching ? "Lecture des réponses…" : "Actualiser les réponses"}
        </button>
        {repliesSync.isError ? (
          <span className="text-xs text-amber-800">
            Réponses non actualisées : {getErrorMessage(repliesSync.error)}
          </span>
        ) : null}
        <button
          type="button"
          className="btn-secondary sm:ml-auto"
          disabled={bulkSend.isPending || readyCount === 0}
          title="Envoie le premier contact à tous les cabinets « Prêt à envoyer »."
          onClick={() =>
            ask({
              title: `Envoyer à ${readyCount} cabinet${readyCount > 1 ? "s" : ""} ?`,
              description: `Le premier contact va partir à tous les cabinets « Prêt à envoyer », tous pays confondus, sans tenir compte des filtres. ${
                autoRelances ? "Les relances J+7 et J+30 suivront automatiquement. " : ""
              }Gardez cette page ouverte pendant l’envoi.`,
              confirmText: "Tout envoyer",
              action: () => {
                close();
                setPageError("");
                setPageInfo("");
                bulkSend.mutate();
              },
            })
          }
        >
          <Send size={16} />
          {bulkProgress
            ? `Envoi ${bulkProgress.done}/${bulkProgress.total}…`
            : `Envoyer à tous les prêts (${readyCount})`}
        </button>
      </div>

      <div className="flex flex-wrap gap-2 text-xs text-neutral-6">
        {(statsQuery.data ?? []).map((row) => (
          <button
            key={row.statut}
            type="button"
            className={cn(
              "rounded-full px-2 py-1",
              statut === row.statut ? "bg-primary-1 text-white" : "bg-neutral-1",
            )}
            onClick={() => {
              setStatut((current) => (current === row.statut ? "" : row.statut));
              setSelectedIds(new Set());
            }}
          >
            {statutLabel(row.statut)} · {row.total}
          </button>
        ))}
      </div>

      {pageError ? <p className="whitespace-pre-line text-xs text-red-700">{pageError}</p> : null}
      {pageInfo ? <p className="text-xs text-emerald-700">{pageInfo}</p> : null}

      <FilterBar>
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            setSelectedIds(new Set());
          }}
          placeholder="Nom, email, ville, notes…"
        />
        <FilterSelect
          value={pays}
          onChange={(v) => {
            setPays(v);
            setSelectedIds(new Set());
          }}
          options={paysOptions}
          placeholder="Tous les pays"
        />
        <FilterSelect
          value={statut}
          onChange={(v) => {
            setStatut(v);
            setSelectedIds(new Set());
          }}
          options={STATUT_OPTIONS}
          placeholder="Tous les statuts"
        />
        <FilterButton
          active={statut === "pret"}
          onClick={() => {
            setStatut(statut === "pret" ? "" : "pret");
            setSelectedIds(new Set());
          }}
        >
          Prêts à envoyer
        </FilterButton>
      </FilterBar>

      {selectedIds.size > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary-1/40 bg-primary-5/10 px-3 py-2 text-xs">
          <span className="font-medium">{selectedIds.size} sélectionné{selectedIds.size > 1 ? "s" : ""}</span>
          <button type="button" className="text-neutral-6 underline" onClick={() => setSelectedIds(new Set())}>
            Vider la sélection
          </button>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <select
              className="input-control h-8 text-xs"
              value={bulkStatut}
              onChange={(e) => setBulkStatut(e.target.value)}
              disabled={bulkStatusMutation.isPending || bulkResendMutation.isPending}
            >
              {STATUT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn-secondary"
              disabled={bulkStatusMutation.isPending || bulkResendMutation.isPending}
              onClick={() =>
                ask({
                  title: `Changer le statut de ${selectedIds.size} cabinet${selectedIds.size > 1 ? "s" : ""} ?`,
                  description: `Les cabinets sélectionnés passeront en « ${statutLabel(bulkStatut)} ».`,
                  confirmText: "Changer le statut",
                  action: () => {
                    close();
                    setPageError("");
                    setPageInfo("");
                    bulkStatusMutation.mutate(bulkStatut);
                  },
                })
              }
            >
              {bulkActionProgress && bulkStatusMutation.isPending
                ? `${bulkActionProgress.done}/${bulkActionProgress.total}…`
                : "Changer le statut"}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={bulkStatusMutation.isPending || bulkResendMutation.isPending}
              onClick={() =>
                ask({
                  title: `Envoyer un email à ${selectedIds.size} cabinet${selectedIds.size > 1 ? "s" : ""} ?`,
                  description:
                    "Un email sera envoyé à chaque cabinet sélectionné ayant un email valide (les cabinets « refusé » ou sans email seront ignorés).",
                  confirmText: "Envoyer",
                  action: () => {
                    close();
                    setPageError("");
                    setPageInfo("");
                    bulkResendMutation.mutate();
                  },
                })
              }
            >
              <Send size={14} />
              {bulkActionProgress && bulkResendMutation.isPending
                ? `Envoi ${bulkActionProgress.done}/${bulkActionProgress.total}…`
                : "Envoyer à la sélection"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(360px,480px)]">
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-neutral-6">
                <th className="px-3 py-2">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    aria-label="Tout sélectionner"
                  />
                </th>
                <th className="px-3 py-2">Cabinet</th>
                <th className="px-3 py-2">Pays</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Téléphone</th>
                <th className="px-3 py-2">Statut</th>
                <th className="px-3 py-2">Prochaine étape</th>
                <th className="px-3 py-2">Dernier contact</th>
              </tr>
            </thead>
            <tbody>
              {listQuery.isLoading ? (
                <tr>
                  <td className="px-3 py-6 text-neutral-6" colSpan={8}>
                    Chargement…
                  </td>
                </tr>
              ) : cabinets.length === 0 ? (
                <tr>
                  <td className="px-3 py-6 text-neutral-6" colSpan={8}>
                    Aucun cabinet.
                  </td>
                </tr>
              ) : (
                cabinets.map((cabinet) => {
                  const cadence = cabinetCadence(cabinet, autoRelances);
                  return (
                  <tr
                    key={cabinet.id}
                    className={cn(
                      "cursor-pointer border-b last:border-0 hover:bg-neutral-1",
                      selectedId === cabinet.id && "bg-primary-5/40",
                    )}
                    onClick={() => setSelectedId(cabinet.id)}
                  >
                    <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(cabinet.id)}
                        onChange={(e) => toggleSelected(cabinet.id, e.target.checked)}
                        aria-label={`Sélectionner ${cabinet.nom_cabinet}`}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium">{cabinet.nom_cabinet}</div>
                      <div className="text-xs text-neutral-6">{cabinet.ville || "—"}</div>
                    </td>
                    <td className="px-3 py-2">{cabinet.pays}</td>
                    <td className="px-3 py-2">{cabinet.email || "—"}</td>
                    <td className="px-3 py-2">{cabinet.telephone || "—"}</td>
                    <td className="px-3 py-2">
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUT_CLASS[cabinet.statut] || "bg-slate-100")}>
                        {statutLabel(cabinet.statut)}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", CADENCE_CLASS[cadence.kind])}>
                        {cadence.label}
                      </span>
                    </td>
                    <td className="px-3 py-2">{formatDate(cabinet.last_contact)}</td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

            <CabinetDetail
              cabinet={selected}
              autoRelances={autoRelances}
              templateUpdatedAt={templateQuery.data?.updated_at ?? null}
              sendLocked={bulkSend.isPending}
          onSendFailed={async (message) => {
            setPageInfo("");
            setPageError(message);
            await refresh();
          }}
          onSaved={async (updated) => {
            if (
              (statut === "email_manquant" || statut === "email_a_verifier" || statut === "pret") &&
              (updated.statut === "pret" || updated.statut === "contacte")
            ) {
              setStatut("");
            }
            await refresh();
          }}
        />
      </div>

      {isCreateOpen ? (
        <AddCabinetDialog
          onClose={() => setIsCreateOpen(false)}
          onCreated={async (created, sent) => {
            setPageError(sent === "failed" ? "Prospect créé, mais l’email n’a pas pu être envoyé. Réessayez depuis le panneau." : "");
            setPays("");
            setStatut("");
            setQ("");
            setSelectedId(created.id);
            setIsCreateOpen(false);
            await refresh();
          }}
        />
      ) : null}
      {renderDialog()}
    </ListPageShell>
  );
}

function AddCabinetDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (cabinet: ProspectionCabinet, sent: "yes" | "no" | "failed") => Promise<void>;
}) {
  const [form, setForm] = useState<ProspectionCabinetCreate>({
    pays: "Bénin",
    ville: "",
    nom_cabinet: "",
    site_web: "",
    email: "",
    telephone: "",
    notes: "",
  });
  const [sendNow, setSendNow] = useState(false);
  const [error, setError] = useState("");

  const canSend = looksLikeEmail(form.email || "");

  const mutation = useMutation({
    mutationFn: async () => {
      const created = await adminApi.createProspectionCabinet({
        ...form,
        nom_cabinet: form.nom_cabinet.trim(),
        email: (form.email || "").trim(),
        ville: (form.ville || "").trim(),
        telephone: (form.telephone || "").trim(),
        site_web: (form.site_web || "").trim(),
        notes: (form.notes || "").trim(),
      });
      if (sendNow && looksLikeEmail(created.email)) {
        try {
          const sent = await adminApi.sendProspectionCabinetEmail(created.id);
          return { cabinet: sent, sent: "yes" as const };
        } catch {
          return { cabinet: created, sent: "failed" as const };
        }
      }
      return { cabinet: created, sent: "no" as const };
    },
    onSuccess: ({ cabinet, sent }) => {
      void onCreated(cabinet, sent);
    },
    onError: (err: unknown) => setError(getErrorMessage(err)),
  });

  const setField = (key: keyof ProspectionCabinetCreate, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold">Nouveau prospect</h3>
          <button type="button" className="btn-ghost h-9 w-9 p-0 text-slate-400" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {error ? <p className="mb-3 text-xs text-red-700">{error}</p> : null}
        <div className="space-y-3">
          <label className="block text-xs font-medium">
            Cabinet *
            <input
              className="mt-1 h-9 w-full rounded-lg border border-neutral-4 px-2 text-sm"
              value={form.nom_cabinet}
              onChange={(e) => setField("nom_cabinet", e.target.value)}
              placeholder="Nom du cabinet"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium">
              Pays *
              <select
                className="mt-1 h-9 w-full rounded-lg border border-neutral-4 px-2 text-sm"
                value={form.pays}
                onChange={(e) => setField("pays", e.target.value)}
              >
                {PAYS_CHOICES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium">
              Ville
              <input
                className="mt-1 h-9 w-full rounded-lg border border-neutral-4 px-2 text-sm"
                value={form.ville}
                onChange={(e) => setField("ville", e.target.value)}
              />
            </label>
          </div>
          <label className="block text-xs font-medium">
            Email
            <input
              className="mt-1 h-9 w-full rounded-lg border border-neutral-4 px-2 text-sm"
              type="email"
              value={form.email}
              onChange={(e) => setField("email", e.target.value)}
              placeholder="contact@cabinet.com"
            />
          </label>
          <label className="block text-xs font-medium">
            Téléphone
            <input
              className="mt-1 h-9 w-full rounded-lg border border-neutral-4 px-2 text-sm"
              value={form.telephone}
              onChange={(e) => setField("telephone", e.target.value)}
            />
          </label>
          <label className="block text-xs font-medium">
            Site web
            <input
              className="mt-1 h-9 w-full rounded-lg border border-neutral-4 px-2 text-sm"
              value={form.site_web}
              onChange={(e) => setField("site_web", e.target.value)}
              placeholder="https://"
            />
          </label>
          <label className="block text-xs font-medium">
            Notes
            <textarea
              className="mt-1 min-h-20 w-full rounded-lg border border-neutral-4 px-2 py-1 text-sm"
              value={form.notes}
              onChange={(e) => setField("notes", e.target.value)}
            />
          </label>
          <label className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={sendNow && canSend}
              disabled={!canSend}
              onChange={(e) => setSendNow(e.target.checked)}
            />
            <span>
              Envoyer le premier contact maintenant. Sinon le cabinet reste en « Prêt à envoyer » pour validation.
              {!canSend ? " Saisissez un email valide pour activer l’envoi." : ""}
            </span>
          </label>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn-secondary px-4" onClick={onClose}>
            Annuler
          </button>
          <button
            type="button"
            className="btn-primary px-4"
            disabled={mutation.isPending || !form.nom_cabinet.trim()}
            onClick={() => {
              setError("");
              mutation.mutate();
            }}
          >
            {mutation.isPending
              ? sendNow && canSend
                ? "Création et envoi…"
                : "Création…"
              : sendNow && canSend
                ? "Créer et envoyer"
                : "Créer le prospect"}
          </button>
        </div>
      </div>
    </div>
  );
}

function CabinetDetail({
  cabinet,
  autoRelances,
  templateUpdatedAt,
  sendLocked,
  onSendFailed,
  onSaved,
}: {
  cabinet: ProspectionCabinet | null;
  autoRelances: boolean;
  templateUpdatedAt: string | null;
  /** Envoi groupé en cours : la fiche affichée peut être périmée. */
  sendLocked: boolean;
  /** Le statut a pu changer (adresse refusée) : la page affiche l'erreur et recharge. */
  onSendFailed: (message: string) => Promise<void>;
  onSaved: (updated: ProspectionCabinet) => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [statut, setStatut] = useState("");
  const { ask, close, renderDialog } = useConfirmDialog();

  useEffect(() => {
    if (!cabinet) return;
    setEmail(cabinet.email);
    setNotes(cabinet.notes);
    setStatut(cabinet.statut);
  }, [cabinet]);

  const pendingEmail = statut === "email_manquant" || statut === "email_a_verifier";
  const canValidateEmail = pendingEmail && looksLikeEmail(email);
  const canSendFirst = Boolean(cabinet && looksLikeEmail(email) && !cabinet.date_envoi && statut !== "refuse");
  const cadence = cabinet ? cabinetCadence(cabinet, autoRelances) : null;
  const canForceRelance = Boolean(cabinet && looksLikeEmail(email) && cadence?.kind === "due" && statut !== "refuse");

  const previewQuery = useQuery({
    queryKey: [
      "prospection-email-preview",
      cabinet?.id,
      cabinet?.email,
      cabinet?.date_envoi,
      cabinet?.date_relance_1,
      templateUpdatedAt,
    ],
    queryFn: () => adminApi.prospectionEmailPreview(cabinet!.id),
    enabled: Boolean(cabinet?.id && looksLikeEmail(cabinet.email) && cabinet.statut !== "refuse"),
  });

  const mutation = useMutation({
    mutationFn: (nextStatut: string) => {
      if (!cabinet) throw new Error("Aucun cabinet");
      return adminApi.updateProspectionCabinet(cabinet.id, { email: email.trim(), notes, statut: nextStatut });
    },
    onSuccess: (updated) => {
      setStatut(updated.statut);
      setEmail(updated.email);
      void onSaved(updated);
    },
  });

  const sendMutation = useMutation({
    mutationFn: async () => {
      if (!cabinet) throw new Error("Aucun cabinet");
      if (email.trim() !== cabinet.email || notes !== cabinet.notes || canValidateEmail) {
        await adminApi.updateProspectionCabinet(cabinet.id, {
          email: email.trim(),
          notes,
          statut: canValidateEmail ? "pret" : statut,
        });
      }
      return adminApi.sendProspectionCabinetEmail(cabinet.id);
    },
    onSuccess: (updated) => {
      close();
      setStatut(updated.statut);
      setEmail(updated.email);
      void onSaved(updated);
    },
    onError: (err: unknown) => {
      close();
      void onSendFailed(getErrorMessage(err));
    },
  });

  if (!cabinet) {
    return (
      <div className="rounded-xl border border-dashed border-neutral-4 p-4 text-sm text-neutral-6">
        Sélectionnez un cabinet. Le premier envoi se fait ici
        {autoRelances ? " ; les relances J+7 et J+30 partent ensuite automatiquement." : ". Les relances automatiques sont désactivées."}
      </div>
    );
  }

  const relance1At = cabinet.date_envoi ? addDays(cabinet.date_envoi, 7) : null;
  const relance2At = cabinet.date_envoi ? addDays(cabinet.date_envoi, 30) : null;

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div>
        <h2 className="text-sm font-semibold">{cabinet.nom_cabinet}</h2>
        <p className="text-xs text-neutral-6">
          {cabinet.ville ? `${cabinet.ville} · ` : ""}
          {cabinet.pays}
        </p>
        {cabinet.site_web ? (
          <a className="text-xs text-primary-1 underline" href={cabinet.site_web} target="_blank" rel="noreferrer">
            {cabinet.site_web}
          </a>
        ) : null}
      </div>

      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-6">Historique</h3>
        {cabinet.logs.length === 0 ? (
          <p className="text-xs text-neutral-6">Aucun événement pour l’instant.</p>
        ) : (
          <ul className="space-y-2 text-xs">
            {cabinet.logs.map((log) => (
              <li
                key={log.id}
                className={
                  log.type_event === "reponse"
                    ? "rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-2"
                    : "rounded-lg bg-neutral-1 px-2 py-1.5"
                }
              >
                <div className="font-medium">
                  {LOG_LABEL[log.type_event] ?? log.type_event} · {formatDate(log.date)}
                </div>
                {log.objet ? <div>{log.objet}</div> : null}
                {log.extrait ? (
                  <div
                    className={
                      log.type_event === "reponse"
                        ? "mt-1 whitespace-pre-wrap break-words text-sm text-neutral-8"
                        : "whitespace-pre-wrap break-words text-neutral-6"
                    }
                  >
                    {log.extrait}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-lg bg-slate-50 px-2 py-2 text-xs dark:bg-slate-800">
        <p className="mb-1.5 font-semibold uppercase tracking-wide text-neutral-6">Cadence</p>
        <ul className="space-y-1 text-neutral-7">
          <li>Envoi initial : {cabinet.date_envoi ? formatDate(cabinet.date_envoi) : "à valider manuellement"}</li>
          <li>
            Relance J+7 :{" "}
            {cabinet.date_relance_1
              ? formatDate(cabinet.date_relance_1)
              : relance1At
                ? `${autoRelances ? "auto" : "à envoyer"} le ${formatDate(relance1At.toISOString())}`
                : "après le premier envoi"}
          </li>
          <li>
            Relance J+30 :{" "}
            {cabinet.date_relance_2
              ? formatDate(cabinet.date_relance_2)
              : relance2At
                ? `${autoRelances ? "auto" : "à envoyer"} le ${formatDate(relance2At.toISOString())}`
                : "après le premier envoi"}
          </li>
        </ul>
        {cadence ? <p className="mt-1.5 font-medium">{cadence.label}</p> : null}
      </div>

      {pendingEmail ? (
        <p className="rounded-lg bg-amber-50 px-2 py-1.5 text-xs text-amber-950">
          {statut === "email_manquant"
            ? "Email manquant : saisissez une adresse puis validez ou envoyez le courrier."
            : "Email à vérifier : confirmez ou corrigez l’adresse puis validez ou envoyez."}
        </p>
      ) : null}

      <label className="block text-xs font-medium">
        Email
        <input
          className="mt-1 h-9 w-full rounded-lg border border-neutral-4 px-2 text-sm"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label className="block text-xs font-medium">
        Statut
        <select
          className="mt-1 h-9 w-full rounded-lg border border-neutral-4 px-2 text-sm"
          value={statut}
          onChange={(e) => setStatut(e.target.value)}
        >
          {STATUT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-medium">
        Notes
        <textarea
          className="mt-1 min-h-24 w-full rounded-lg border border-neutral-4 px-2 py-1 text-sm"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>

      {previewQuery.data ? (
        <div className="overflow-hidden rounded-lg border border-neutral-4 bg-white text-xs dark:border-slate-700 dark:bg-slate-800">
          <div className="border-b border-neutral-4 px-2 py-1.5 font-medium">{previewQuery.data.subject}</div>
          {previewQuery.data.body_html ? (
            <iframe
              title="Aperçu du courrier"
              className="h-80 w-full bg-white"
              sandbox=""
              srcDoc={previewQuery.data.body_html}
            />
          ) : (
            <div className="whitespace-pre-wrap px-2 py-1.5 text-neutral-6">{previewQuery.data.body}</div>
          )}
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        {canSendFirst ? (
          <button
            type="button"
            className="h-9 rounded-lg bg-indigo-700 px-3 text-sm font-medium text-white disabled:opacity-60"
            disabled={sendLocked || sendMutation.isPending || mutation.isPending}
            onClick={() =>
              ask({
                title: "Envoyer le premier contact ?",
                description: `Un email de partenariat va partir vers ${email.trim()}.${autoRelances ? " Les relances J+7 et J+30 suivront automatiquement." : ""}`,
                confirmText: "Envoyer",
                action: () => sendMutation.mutate(),
              })
            }
          >
            {sendMutation.isPending ? "Envoi…" : "Envoyer le premier contact"}
          </button>
        ) : null}
        {canForceRelance ? (
          <button
            type="button"
            className="h-9 rounded-lg border border-indigo-200 px-3 text-sm font-medium text-indigo-800 disabled:opacity-60"
            disabled={sendLocked || sendMutation.isPending || mutation.isPending}
            onClick={() => sendMutation.mutate()}
          >
            {sendMutation.isPending ? "Envoi…" : "Envoyer la relance maintenant"}
          </button>
        ) : null}
        {cabinet.date_envoi && !canForceRelance && !STOPPED.has(statut) && !cabinet.date_relance_2 ? (
          <p className="text-xs text-neutral-6">
            {autoRelances
              ? "Les relances suivantes partiront automatiquement. Rien à faire ici."
              : "Relances automatiques désactivées : le bouton d’envoi apparaîtra ici à l’échéance."}
          </p>
        ) : null}
        {cabinet.date_relance_2 ? (
          <p className="text-xs text-neutral-6">Cadence terminée : plus de relance automatique.</p>
        ) : null}
        {pendingEmail ? (
          <button
            type="button"
            className="h-9 rounded-lg bg-emerald-700 px-3 text-sm font-medium text-white disabled:opacity-60"
            disabled={mutation.isPending || !canValidateEmail}
            onClick={() => mutation.mutate("pret")}
          >
            {mutation.isPending ? "Validation…" : "Valider l’email → Prêt à envoyer"}
          </button>
        ) : null}
        <button
          type="button"
          className="h-9 rounded-lg bg-primary-1 px-3 text-sm font-medium text-white disabled:opacity-60"
          disabled={mutation.isPending || sendMutation.isPending}
          onClick={() => mutation.mutate(canValidateEmail ? "pret" : statut)}
        >
          {mutation.isPending ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>
      {pendingEmail && !canValidateEmail ? (
        <p className="text-xs text-amber-800">Indiquez un email valide (ex. contact@cabinet.com) pour débloquer l’envoi.</p>
      ) : null}
      {mutation.isError ? <p className="text-xs text-red-700">Impossible d’enregistrer.</p> : null}
      {sendMutation.isSuccess ? <p className="text-xs text-emerald-700">Email envoyé. Le statut a été mis à jour.</p> : null}
      {renderDialog(sendMutation.isPending)}
    </div>
  );
}
