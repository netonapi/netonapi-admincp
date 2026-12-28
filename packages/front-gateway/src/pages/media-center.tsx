"use client";
import * as React from "react";
import { apiFetch, apiWrite } from "@neton/application-front-runtime/client";
import { Button, DataTable, Field, Input, type DataColumn } from "@neton/application-front-kit";
import { usePermission } from "@neton/application-front-runtime/client-context";
import { useDescribeError } from "@neton/application-front-runtime/errors";
import { useT } from "@neton/application-front-runtime/i18n";

interface MediaRow {
  id: string; model: string; userId: number; tokenId: number; channelId?: number;
  state: string; settlement: string; reserved: number; charged: number; cost: number;
  progress?: number; protocol?: string; parentId?: string; evidence?: string; createdAt: number; endpoint: string;
}
interface KlingSpec {
  version:string; seconds:number; mode:string; audio:string; saleBps:number; costBps:number;
}
interface Rate { kling?: KlingSpec[]; model: string; unit: string; sizes: Record<string,number> }
const base = "/admin/gateway/settlement/media";

export function MediaCenter() {
  const t = useT("gateway");
  const describe = useDescribeError("gateway");
  const canPrice = usePermission("gateway:price:update");
  const [data,setData] = React.useState<MediaRow[]>([]);
  const [rates,setRates] = React.useState<Rate[]>([]);
  const [busy,setBusy] = React.useState(false);
  const [error,setError] = React.useState("");
  const [filter,setFilter] = React.useState("");
  const [model,setModel] = React.useState("");
  const [unit,setUnit] = React.useState("IMAGE");
  const [kling,setKling] = React.useState<KlingSpec[]>([]);
  const [sizes,setSizes] = React.useState("{}");
  const [saved,setSaved] = React.useState(false);
  async function load() {
    setBusy(true); setError("");
    try {
      const [rows,prices] = await Promise.all([apiFetch<MediaRow[]>(base),apiFetch<Rate[]>(base+"-rates")]);
      setData(rows); setRates(prices);
    } catch (e) { setError(describe(e)); } finally { setBusy(false); }
  }
  React.useEffect(() => { void load(); }, []);
  function choose(r: Rate) {
    setKling(r.kling ?? []); setModel(r.model); setUnit(r.unit); setSizes(JSON.stringify(r.sizes)); setSaved(false);
  }
  async function save() {
    let parsed;
    try {
      parsed = JSON.parse(sizes);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
          Object.entries(parsed).some(([key,value]) => !/^[1-9]\d{0,4}x[1-9]\d{0,4}$/.test(key) ||
            typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 1000)) throw Error();
    } catch { setError(t("media.invalid")); return; }
    if (kling.length && (unit !== "REQUEST" || Object.keys(parsed).length ||
        new Set(kling.map(k=>[k.version,k.seconds,k.mode,k.audio].join("/"))).size !== kling.length ||
        kling.some(k=>!/^kling-[a-zA-Z0-9._-]{1,64}$/.test(k.version) ||
          !Number.isInteger(k.seconds) || k.seconds<1 || k.seconds>3600 ||
          [k.saleBps,k.costBps].some(v=>!Number.isInteger(v)||v<1||v>1000000)))) {
      setError(t("media.specInvalid"));return;
    }
    if (!window.confirm(t("media.confirm")+" "+model+" · "+unit+" · "+sizes+" "+JSON.stringify(kling))) return;
    setBusy(true); setSaved(false);
    try {
      await apiWrite<Rate>(base+"-rate","POST",{ model:model.trim(),unit,sizes:parsed,kling });
      await load(); setSaved(true);
    } catch (e) { setError(describe(e)); } finally { setBusy(false); }
  }
  const columns: DataColumn<MediaRow>[] = [
    {key:"id",header:t("media.task"),cell:r=><><code>{r.id}</code>{r.parentId && <small><br/>↳ {r.parentId}</small>}<br/>{new Date(r.createdAt).toLocaleString()}</>},
    {key:"model",header:t("media.model"),cell:r=><>{r.model}<br/>{r.endpoint} {r.protocol}</>},
    {key:"userId",header:t("media.owner"),cell:r=>[r.userId,r.tokenId,r.channelId??"-"].join(" / ")},
    {key:"state",header:t("media.state"),cell:r=><>{r.state} {r.progress != null ? r.progress+"%" : ""}<br/>{r.settlement}</>},
    {key:"evidence",header:t("media.quantity"),cell:r=>{
      if (!r.evidence) return "—";
      try {
        const e=JSON.parse(r.evidence);
        if (e.kling) return <span title={r.evidence}>{[e.kling.version,e.kling.seconds+"s",e.kling.mode,e.kling.audio].join(" · ")}</span>;
        if (e.unit === "TOKEN") return <span title={r.evidence}>Token ↑{e.prompt} ↓{e.completion} ×{e.factor}</span>;
        return <span title={r.evidence}>{[e.unit,e.quantity,e.size,e.factor && "×"+e.factor].filter(Boolean).join(" ") || r.evidence}</span>;
      } catch { return "—"; }
    }},
    {key:"reserved",header:t("media.reserve"),cell:r=>r.reserved},
    {key:"charged",header:t("media.money"),cell:r=>r.settlement==="FINALIZED" ?
      <span style={{color:r.charged<r.cost?"var(--destructive)":undefined}}>{r.charged} / {r.cost} / {r.charged-r.cost}</span>:"—"},
  ];
  return <section style={{marginTop:32}}>
    <h2>{t("media.title")}</h2>
    <p>{t("media.help")}</p>
    <div style={{display:"flex",gap:8,alignItems:"end",flexWrap:"wrap",marginBlock:12}}>
      <Field label={t("media.filter")}><Input value={filter} onChange={e=>setFilter(e.target.value)}/></Field>
      <Button disabled={busy} onClick={()=>void load()}>{t("media.refresh")}</Button>
    </div>
    {error && <p role="alert">{error}</p>}
    <DataTable columns={columns} rows={data.filter(r=>[r.id,r.model,r.state,r.settlement,String(r.userId),r.parentId??"",r.protocol??""].some(v=>v.includes(filter.trim())))}
      loading={busy} rowKey={r=>r.id}/>
    <h3>{t("media.rates")}</h3>
    <p>{t("media.policy")}</p>
    <p>{t("media.videoPolicy")}</p>
    {rates.map(r=><div key={r.model}><Button disabled={!canPrice} onClick={()=>choose(r)}>{r.model} · {r.unit} · {JSON.stringify(r.sizes)} {r.kling?.length ? "Kling ×"+r.kling.length : ""}</Button></div>)}
    {canPrice && <div style={{display:"flex",gap:10,alignItems:"end",flexWrap:"wrap",marginTop:12}} onChange={()=>setSaved(false)}>
      <Field label={t("media.model")}><Input value={model} onChange={e=>setModel(e.target.value)}/></Field>
      <Field label={t("media.unit")}><select value={unit} onChange={e=>setUnit(e.target.value)}>
        {["IMAGE","SECOND","REQUEST","TOKEN"].map(u=><option key={u} value={u}>{t("media."+u)}</option>)}
      </select></Field>
      <Field label={t("media.sizes")}><Input value={sizes} onChange={e=>setSizes(e.target.value)}/></Field>
      {(unit==="REQUEST" || kling.length>0) && <fieldset style={{width:"100%"}}>
        <legend>{t("media.specs")}</legend>
        {kling.map((k,i)=>{
          const change=(patch:Partial<KlingSpec>)=>{setSaved(false);setKling(rows=>rows.map((row,j)=>j===i?{...row,...patch}:row));};
          return <div key={i} style={{display:"flex",flexWrap:"wrap",alignItems:"end",gap:8}}>
            <Field label={t("media.version")}><Input value={k.version} onChange={e=>change({version:e.target.value})}/></Field>
            <Field label={t("media.seconds")}><Input type="number" min={1} value={k.seconds} onChange={e=>change({seconds:Number(e.target.value)})}/></Field>
            {(["mode","audio"] as const).map(key=><Field key={key} label={t("media."+key)}>
              <select value={k[key]} onChange={e=>change({[key]:e.target.value})}>
                {(key==="mode"?["std","pro","4k"]:["off","on","voice"]).map(v=><option key={v}>{v}</option>)}
              </select></Field>)}
            {(["saleBps","costBps"] as const).map(key=><Field key={key} label={t("media."+key)}>
              <Input type="number" min={1} max={1000000} value={k[key]} onChange={e=>change({[key]:Number(e.target.value)})}/>
            </Field>)}
            <Button onClick={()=>{setKling(kling.filter((_,j)=>i!==j));setSaved(false)}}>{t("media.removeSpec")}</Button>
          </div>
        })}
        <Button disabled={kling.length>=128||unit!=="REQUEST"} onClick={()=>{setSaved(false);setKling([...kling,
          {version:"kling-v2-5-turbo",seconds:5,mode:"std",audio:"off",saleBps:10000,costBps:10000}])}}>{t("media.addSpec")}</Button>
      </fieldset>}
      <Button disabled={busy||!model.trim()} onClick={()=>void save()}>{t("media.save")}</Button>
      {saved && <span role="status">{t("media.saved")}</span>}
    </div>}
  </section>;
}
