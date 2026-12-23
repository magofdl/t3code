import { WS_METHODS } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { createEnvironmentRpcCommand } from "./runtime.ts";
import type { EnvironmentRegistry } from "../connection/registry.ts";

export function createShellEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    defaultFileApplication: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:shell:default-file-application",
      tag: WS_METHODS.shellDefaultFileApplication,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId, input }) => JSON.stringify([environmentId, input.path]),
      },
    }),
    openInEditor: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:shell:open-in-editor",
      tag: WS_METHODS.shellOpenInEditor,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId, input }) =>
          input.editor === "file-manager" && input.fileApplication !== undefined && !input.reveal
            ? JSON.stringify([environmentId, input.cwd, input.fileApplication])
            : undefined,
      },
    }),
  };
}
