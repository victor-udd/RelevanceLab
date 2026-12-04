export type ReadinessProbe = {
  check(): Promise<void>;
};
