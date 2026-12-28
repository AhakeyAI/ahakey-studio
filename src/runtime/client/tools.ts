import { call } from "./desktop";

export type DeveloperTool =
  | "codex"
  | "claude"
  | "cursor"
  | "kimi"
  | "workBuddy"
  | "copilot"
  | "antigravity"
  | "openCode"
  | "cline"
  | "pi"
  | "openClaw"
  | "deepSeekHarness";

export interface ToolIntegrationStatus {
  installed: boolean;
  needsRepair: boolean;
  configPath: string;
  detected: boolean;
  installedAtMs: number;
}

export function hooksRequest(
  generation: number,
  method: "hooks.get" | "hooks.configure" | "hooks.decide" | "hooks.select",
  params: unknown,
): Promise<unknown> {
  return call("runtime_hooks", { generation, method, params });
}

export function hookConfig(tool: DeveloperTool): Promise<unknown> {
  return call("runtime_hook_config", { tool });
}

export function toolIntegration(
  tool: DeveloperTool,
  action: "status" | "install" | "remove",
): Promise<ToolIntegrationStatus> {
  return call("tool_integration", { tool, action });
}
