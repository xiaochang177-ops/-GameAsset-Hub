/** 进程内事件总线（架构 §3 横切 core/events）。
 *  合并口径：同时支持泛型 on(handler)/emit(event) 与主题式 on(topic, fn)/emit(topic, payload)。 */
export type HubEventKind =
  | 'task_state' | 'license_change' | 'cleanup' | 'dedup_merge' | 'export' | 'setting_change' | 'integrity'
  | 'task.state' | 'collect.candidates' | 'collect.degraded' | 'collect.handoff'
  | 'download.done' | 'download.failed';

export interface HubEvent { kind: HubEventKind; payload: Record<string, unknown> }
type Handler = (e: HubEvent) => void;

export class EventBus {
  private byKind = new Map<string, Set<Handler>>();
  private anyHandlers = new Set<Handler>();

  /** on(fn) 或 on(topic, fn) */
  on(kindOrFn: HubEventKind | Handler, fn?: Handler): () => void {
    if (typeof kindOrFn === 'function') {
      this.anyHandlers.add(kindOrFn);
      return () => { this.anyHandlers.delete(kindOrFn); };
    }
    let set = this.byKind.get(kindOrFn);
    if (!set) { set = new Set(); this.byKind.set(kindOrFn, set); }
    const h = fn as Handler;
    set.add(h);
    return () => { set!.delete(h); };
  }

  /** emit(event) 或 emit(topic, payload) */
  emit(kindOrEvent: HubEventKind | HubEvent, payload?: Record<string, unknown>): void {
    const kind: HubEventKind = typeof kindOrEvent === 'string' ? kindOrEvent : kindOrEvent.kind;
    const ev: HubEvent = typeof kindOrEvent === 'string' ? { kind, payload: payload ?? {} } : kindOrEvent;
    for (const h of [...(this.byKind.get(kind) ?? [])]) h(ev);
    for (const h of [...this.anyHandlers]) h(ev);
  }
}
