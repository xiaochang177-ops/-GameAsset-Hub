import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { DownloadJob } from "../api/types";
import { ConfirmBtn, EmptyState, Progress, Skeleton } from "../components/ui";

const fmtBytes = (n: number) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)}MB` : `${Math.round(n / 1024)}KB`);
const PHASE_ZH: Record<DownloadJob["phase"], string> = { cache: "缓存写入", verify: "校验", unpack: "解包" };

export default function DownloadsPage() {
  const [jobs, setJobs] = useState<DownloadJob[] | null>(null);
  const reload = () => api.listDownloads().then(setJobs).catch(() => setJobs([]));
  useEffect(() => { void reload(); }, []);

  const act = (id: number, a: "pause" | "resume" | "cancel") => api.downloadAction(id, a).then(reload);

  return (
    <div>
      <div className="gh-rowhead"><h1>下载中心</h1><button className="gh-btn ghost sm" onClick={reload}>刷新</button></div>
      {!jobs ? <Skeleton rows={4} /> : jobs.length === 0 ? <EmptyState text="没有下载任务" hint="采集任务产生的文件传输会出现在这里" /> : (
        <table className="gh-dltable">
          <thead><tr><th>文件</th><th>阶段</th><th>状态</th><th>进度</th><th>速度</th><th>标记</th><th>操作</th></tr></thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id}>
                <td title={j.fileName}>{j.fileName}</td>
                <td>{PHASE_ZH[j.phase]}</td>
                <td><span className={`gh-statuspill ${j.status === "active" ? "run" : j.status === "done" ? "done" : j.status === "paused" ? "queued" : "failed"}`}>{j.status}</span></td>
                <td style={{ minWidth: 160 }}>
                  <Progress value={j.bytes ? (j.receivedBytes / j.bytes) * 100 : 0} label={`${fmtBytes(j.receivedBytes)}/${fmtBytes(j.bytes)}`} />
                </td>
                <td>{j.status === "active" ? `${(j.speedBps / 1024).toFixed(0)}KB/s` : "—"}</td>
                <td>
                  {j.degraded ? <span className="gh-chip warn gh-badge-degraded" data-tip="缺 7z/rar 外部工具，仅登记不解包">降级</span> : null}
                  {j.bigFilePending ? <span className="gh-chip info gh-badge-bigfile" data-tip="超过 50MB 待人工确认">大文件</span> : null}
                  {j.resumed ? <span className="gh-chip ok">续传</span> : null}
                </td>
                <td>
                  <div className="btnrow">
                    {j.status === "active" ? <button className="gh-btn ghost sm" onClick={() => act(j.id, "pause")}>暂停</button> : null}
                    {j.status === "paused" ? <button className="gh-btn ghost sm" onClick={() => act(j.id, "resume")}>继续</button> : null}
                    {j.status === "active" || j.status === "paused" ? <ConfirmBtn label="取消" danger confirmLabel="确认？" onOk={() => act(j.id, "cancel")} /> : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
