"use client";
import * as React from "react";
import { apiFetch, apiWrite } from "@neton/application-front-runtime/client";
import { usePermission } from "@neton/application-front-runtime/client-context";
import { useDescribeError } from "@neton/application-front-runtime/errors";
import { useT } from "@neton/application-front-runtime/i18n";
import { Button, Input } from "@neton/application-front-kit";

interface Row {
  id: number; sid: string; user: number; key: number; channel?: number; model: string;
  state: string; charged: number; original: number; cost?: number; costStatus: string;
  protocol?: string; source?: string; received?: string; terminal?: string; upstreamRef?: string;
  upstreamBytes?: number; downstreamBytes?: number; stage?: string; origin?: string;
  decisions?: string; usageLog?: number; created: number;
}
const metrics = ["margin","unknown","exposedRevenue","estimated","estimatedCost","lost","pending"] as const;
type Report = Record<typeof metrics[number], number> & {
  alerts: { dimension: string; subject: number; hits: number }[]; rows: Row[];
};
const path = "/admin/gateway/settlement/metering";

function Decision({ row, saved }: { row: Row; saved: () => void }) {
  const t = useT("gateway");
  const describe = useDescribeError("gateway");
  const [action, choose] = React.useState("");
  const [reason, explain] = React.useState("");
  const [amount, price] = React.useState("");
  const [busy, wait] = React.useState(false);
  const [error, fail] = React.useState("");
  if (!["FINALIZED","RELEASED"].includes(row.state) || ["RECONCILED","NOT_INCURRED"].includes(row.costStatus)) return null;
  const priced = action === "ESTIMATED" || action === "RECONCILED";
  const valid = action && reason.trim() && (!priced || (/^\d+$/.test(amount) && Number.isSafeInteger(Number(amount))));
  async function save() {
    if (!valid || busy || !window.confirm([row.sid, action, priced ? amount : "", reason, t("meter.notice")].join("\n"))) return;
    wait(true);
    try {
      await apiWrite(path+"/decision", "POST", { sid: row.sid, decision: action, reason, amount: priced ? Number(amount) : null });
      saved();
    } catch (e) { fail(describe(e)); } finally { wait(false); }
  }
  return <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <select aria-label={t("meter.action")} value={action} onChange={e=>choose(e.target.value)}>
      <option value="">{t("meter.action")}</option>
      {!row.decisions && row.costStatus==="UNKNOWN" && <option value="ACK_UNKNOWN">{t("meter.unknownAck")}</option>}
      {!row.decisions && (row.cost ?? 0)>row.charged && <option value="ACK_LOSS">{t("meter.lossAck")}</option>}
      {row.costStatus==="UNKNOWN" && <option value="ESTIMATED">{t("meter.estimate")}</option>}
      <option value="RECONCILED">{t("meter.verify")}</option>
    </select>
    {priced && <Input placeholder={t("meter.amount")} value={amount} onChange={e=>price(e.target.value)} />}
    {action && <><Input maxLength={500} placeholder={t("settlement.reason")} value={reason} onChange={e=>explain(e.target.value)} />
      <Button disabled={!valid || busy} onClick={save}>{t("meter.save")}</Button></>}
    {error && <span role="alert">{error}</span>}
  </div>;
}

export function Metering() {
  const t = useT("gateway");
  const describe = useDescribeError("gateway");
  const canResolve = usePermission("gateway:settlement:resolve");
  const [report, show] = React.useState<Report>();
  const [error, fail] = React.useState("");
  const [order, search] = React.useState("");
  const [filter, select] = React.useState("pending");
  const [busy, wait] = React.useState(false);
  async function load(before = 0, mode = filter) {
    wait(true); fail(""); show(undefined);
    try {
      show(await apiFetch<Report>(path+"?filter="+mode+"&before="+before+"&orderId="+(order || "0")));
    } catch(e) { fail(describe(e)); } finally { wait(false); }
  }
  React.useEffect(()=>{ void load(); }, []);
  return <section style={{margin:"24px 0",overflowWrap:"anywhere"}}>
    <h2>{t("meter.title")}</h2><p>{t("meter.notice")}</p>
    <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
      <select disabled={busy} aria-label={t("meter.title")} value={filter} onChange={e=>{select(e.target.value); void load(0,e.target.value);}}>
        {["pending","unknown","history","all"].map(x=><option value={x} key={x}>{t("meter."+x)}</option>)}
      </select>
      <Input placeholder={t("meter.order")} value={order} onChange={e=>search(e.target.value.replace(/\D/g,"").slice(0,15))}/>
      <Button disabled={busy} onClick={()=>load()}>{t("meter.refresh")}</Button>
    </div>
    {error && <p role="alert">{error}</p>}
    {report && <>
      <div style={{display:"flex",gap:18,flexWrap:"wrap",margin:"16px 0"}}>
        {metrics.map(m=><div key={m}>{t("meter."+m)}<br/><strong>{report[m]}</strong></div>)}
      </div>
      {report.alerts.length>0 && <p>{t("meter.alert")} {report.alerts.map(a=>a.dimension+" #"+a.subject+" × "+a.hits).join(" · ")}</p>}
      {report.rows.length===0 && <p>{t("meter.empty")}</p>}
      {report.rows.map(r=><details key={r.sid} style={{padding:"10px 0",borderTop:"1px solid #8884"}}>
        <summary style={{cursor:"pointer"}}>#{r.id} · {r.model} · {r.state} · {r.costStatus} · {t("meter.money")} {r.charged} / {r.original} / {r.cost ?? "?"}</summary>
        <p>{new Date(r.created).toLocaleString()} · {r.sid} · {t("meter.ids")} {[r.user,r.key,r.channel,r.usageLog].map(x=>x??"—").join(" / ")}</p>
        <p>{t("meter.trace")} {[r.protocol,r.upstreamRef,r.source,r.received,r.terminal,r.upstreamBytes,r.downstreamBytes,r.origin,r.stage].map(x=>x??"—").join(" / ")}</p>
        {r.decisions && <p style={{whiteSpace:"pre-wrap"}}>{t("meter.record")}<br/>{r.decisions}</p>}
        {canResolve && <Decision row={r} saved={()=>void load()}/>}
      </details>)}
      {report.rows.length===50 && <Button disabled={busy} onClick={()=>load(report.rows[49].id)}>{t("meter.next")}</Button>}
    </>}
  </section>;
}
