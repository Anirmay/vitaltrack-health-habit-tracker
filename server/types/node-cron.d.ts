declare module 'node-cron' {
  export interface ScheduledTask {
    start(): void;
    stop(): void;
  }
  export function schedule(
    cronExpression: string,
    func: () => void | Promise<void>,
  ): ScheduledTask;
}
