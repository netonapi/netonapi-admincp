"use client";
import * as React from "react";
import { Metering } from "./metering";
import { MediaCenter } from "./media-center";
import { apiFetch, apiWrite } from "@neton/application-front-runtime/client";
import {
  Button, DataTable, Field, Input, PageHeader,
  type DataColumn,
} from "@neton/application-front-kit";
import { usePermission } from "@neton/application-front-runtime/client-context";
import { useDescribeError } from "@neton/application-front-runtime/errors";
import { useT } from "@neton/application-front-runtime/i18n";

interface Settlement {
  id: number; settlementId: string; userId: number; tokenId: number;
  requestModel: string; endpoint: string; status: string; retryAction?: string | null;
  reservedAmount: number; charged: number; attempts: number;
  usageJson?: string | null; pricingSnapshot: string; cost: number; upstreamModel: string; channelId?: number | null;
  lastError?: string | null; createdAt?: number | null;
}

interface TickResponse {
  claimed: number; finalized: number; released: number; manualReview: number; retried: number;
}

/**
 * 待人工处理的结算。这些记录仍持有用户预留额度——网关在调用上游后失联，
 * 无法判断上游是否已计费，所以既不自动扣款也不自动退款，必须人工裁定。
 */
export default function Page() {
  const describeError = useDescribeError("gateway");
  const t = useT("gateway");
  const canResolve = usePermission("gateway:settlement:resolve");
  const canTick = usePermission("gateway:settlement:tick");
  const [review, setReview] = React.useState<Settlement | null>(null);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [included, setIncluded] = React.useState(true);
  const [usage, setUsage] = React.useState({promptTokens: 0, completionTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0});
  const [result, setResult] = React.useState<Settlement | null>(null);
  const [rows, setRows] = React.useState<Settlement[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [tick, setTick] = React.useState<TickResponse | null>(null);
  const [lookup, setLookup] = React.useState("");

  const load = React.useCallback(async () => {
    setLoading(true); setError(null);
    try {
      setRows(await apiFetch<Settlement[]>("/admin/gateway/settlement/manual-review"));
    } catch (cause) { setError(describeError(cause)); } finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  async function runTick() {
    setError(null);
    try {
      setTick(await apiWrite<TickResponse>("/admin/gateway/settlement/tick", "POST", {}));
      void load();
    } catch (cause) { setError(describeError(cause)); }
  }

  async function find() {
    if (!lookup.trim()) return;
    setError(null);
    try {
      const one = await apiFetch<Settlement | null>(`/admin/gateway/settlement/get/${lookup.trim()}`);
      setRows(one ? [one] : []);
    } catch (cause) { setError(describeError(cause)); }
  }

  function begin(row: Settlement) {
    setReview(row);
    setReason("");
    setResult(null);
    setIncluded(true);
    setUsage({promptTokens: 0, completionTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0});
  }

  const unmeteredMedia = !!review && !review.usageJson &&
    ["/v1/images/generations", "/v1/images/edits", "/v1/videos"].includes(review.endpoint);
  const canCharge = review?.retryAction === "FINALIZE" && !unmeteredMedia;

  async function resolve(action: "FINALIZE" | "RELEASE") {
    if (!review || busy || !reason.trim() || (action === "FINALIZE" && !canCharge)) return;
    const label = action === "FINALIZE" ? t("settlement.finalize") : t("settlement.release");
    if (!window.confirm(t("settlement.confirm", { action: label, id: review.settlementId }))) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await apiWrite<Settlement>("/admin/gateway/settlement/resolve", "POST", {
        settlementId: review.settlementId, action, reason: reason.trim(),
        ...(action === "FINALIZE" && !review.usageJson ? { ...usage, promptIncludesCache: included } : {}),
      });
      setResult(saved);
      setReview(null);
      await load();
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }

  const columns: DataColumn<Settlement>[] = [
    { key: "settlementId", header: t("settlement.column.settlementId"), cell: (r) => r.settlementId },
    { key: "userId", header: t("common.field.user"), cell: (r) => r.userId },
    { key: "requestModel", header: t("common.field.model"), cell: (r) => r.requestModel },
    { key: "status", header: t("common.field.status"), cell: (r) => r.status },
    { key: "retryAction", header: t("settlement.column.retryAction"), cell: (r) => r.retryAction ?? "-" },
    { key: "reservedAmount", header: t("settlement.column.reservedAmount"), cell: (r) => r.reservedAmount },
    { key: "attempts", header: t("settlement.column.attempts"), cell: (r) => r.attempts },
    { key: "lastError", header: t("settlement.column.lastError"), cell: (r) => r.lastError ?? "-" },
    { key: "review", header: t("settlement.review"), cell: (r) => canResolve && r.status === "MANUAL_REVIEW"
      ? <Button disabled={busy} onClick={() => begin(r)}>{t("settlement.review")}</Button> : null },
  ];

  return (
    <div>
      <PageHeader
        eyebrow={t("common.eyebrow")}
        title={t("settlement.title")}
        description={t("settlement.description")}
      />
      {error ? <p role="alert">{error}</p> : null}
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end", margin: "12px 0" }}>
        {canTick && <Button onClick={() => void runTick()}>{t("settlement.action.runTick")}</Button>}
        <Button onClick={() => void load()}>{t("common.action.refresh")}</Button>
        <Field label={t("settlement.field.lookup")}><Input value={lookup} onChange={(e) => setLookup(e.target.value)} /></Field>
        <Button onClick={() => void find()}>{t("common.action.search")}</Button>
      </div>
      {tick ? (
        <p>
          {t("settlement.tick.summary", { claimed: tick.claimed, finalized: tick.finalized, released: tick.released, manualReview: tick.manualReview, retried: tick.retried })}
        </p>
      ) : null}
      {result && <p role="status">{result.settlementId} · {result.status} · {result.status === "FINALIZED" ? result.charged : 0} μUSD</p>}
      {review && canResolve && (
        <fieldset disabled={busy} style={{ padding: 16, marginBottom: 16 }}>
          <legend>{t("settlement.review")} · {review.settlementId}</legend>
          <p>{review.requestModel} → {review.upstreamModel} · #{review.channelId} · {review.reservedAmount} μUSD</p>
          <p>{t(unmeteredMedia ? "media.unverified" : "settlement.instructions")}</p>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{review.pricingSnapshot}</pre>
          {review.usageJson ? <p>{review.usageJson} · {review.charged} μUSD</p> : canCharge && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
              {(["promptTokens", "completionTokens", "cacheReadTokens", "cacheWriteTokens"] as const).map(key => (
                <Field key={key} label={t("settlement." + key)}>
                  <Input type="number" min={0} step={1} value={usage[key]}
                    onChange={e => setUsage({...usage, [key]: Number(e.target.value)})} />
                </Field>
              ))}
              <label><input type="checkbox" checked={included} onChange={e => setIncluded(e.target.checked)} /> {t("settlement.included")}</label>
            </div>
          )}
          <Field label={t("settlement.reason")}><Input maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></Field>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            {canCharge && <Button disabled={!reason.trim()} onClick={() => void resolve("FINALIZE")}>{t("settlement.finalize")}</Button>}
            <Button disabled={!reason.trim()} onClick={() => void resolve("RELEASE")}>{t("settlement.release")}</Button>
            <Button onClick={() => setReview(null)}>{t("common.action.cancel")}</Button>
          </div>
        </fieldset>
      )}
      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.settlementId} />
      <Metering />
      <MediaCenter />
    </div>
  );
}
